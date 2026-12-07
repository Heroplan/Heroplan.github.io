/* 图片长缓存 Service Worker：/imgs/ 走 cache-first，命中即出图，版本对齐全部在后台完成。
   - 只接管同源 /imgs/ 的 GET（跳过 Range）；HTML/JS/JSON 不碰（它们各有 ?v= 戳 / av() 内容哈希）。
   - 命中路径不允许出现任何网络等待：版本号只用于后台复验，改过的图在下次加载生效。
   - 缓存名与 meta 格式固定：hp-img-v1 存 body，hp-img-meta-v1 存 {v, etag, lm}。 */
const IMG_CACHE = 'hp-img-v1';
const META_CACHE = 'hp-img-meta-v1';

const PROBE_TIMEOUT = 1500;                 // 探针超时：超过即按"版本未知"处理，继续用缓存
const PROBE_TTL = 10 * 1000;                // 版本号 / 失败记录的有效期，避免每张图各探一次
const CACHE_TIMEOUT = 1500;                 // CacheStorage 无响应就退回网络，不让图片卡在缓存上
const BG_FETCH_TIMEOUT = 8000;              // 后台复验的网络超时，避免慢连接长期占用并发槽
const MAX_STORE_BYTES = 1024 * 1024;        // 超过 1MB 的图不入库，避免少数大图挤占配额
const MAX_BG = 6;                           // 后台复验并发上限
const BG_GAP = 30 * 1000;                   // 同一张图两次后台复验的最短间隔

let verState = null;    // {mode:'dirs', map:{...}, max} | {mode:'global', v} | null
let verAt = 0;          // 上次成功取到版本的时间
let verTriedAt = 0;     // 上次发起探针的时间（失败也记）
let verPromise = null;

let imgCacheP = null;   // caches.open 只做一次，后续复用同一个 promise
let metaCacheP = null;
const openImg = () => (imgCacheP || (imgCacheP = caches.open(IMG_CACHE).catch(e => { imgCacheP = null; throw e; })));
const openMeta = () => (metaCacheP || (metaCacheP = caches.open(META_CACHE).catch(e => { metaCacheP = null; throw e; })));

const bgJobs = new Map();   // key -> Promise，同一张图的后台复验只跑一份
const bgQueue = [];
let bgActive = 0;
const bgAt = new Map();     // key -> 上次后台复验时间

/* CacheStorage 偶发无响应：超过 ms 就当作不可用，调用方退回网络 */
function withTimeout(p, ms) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('cache timeout')), ms);
        p.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
    });
}

function normalizeVer(j) {
    if (!j || typeof j !== 'object') return null;
    if (j.dirs && typeof j.dirs === 'object') {
        return { mode: 'dirs', map: j.dirs, max: (typeof j.v === 'string' ? j.v : null) };
    }
    if (typeof j.v === 'string') return { mode: 'global', v: j.v };
    return null;
}

/* force=true 用于整页导航；非 force 走 TTL 复用（成功与失败都算），避免图片请求各自去探。
   失败/超时保留上一次的版本号。 */
function probeVersion(force) {
    if (verPromise) return verPromise;
    if (!force) {
        if (verState && Date.now() - verAt < PROBE_TTL) return Promise.resolve(verState);
        if (Date.now() - verTriedAt < PROBE_TTL) return Promise.resolve(verState);
    }
    verTriedAt = Date.now();
    verPromise = (async () => {
        const ctl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctl ? setTimeout(() => ctl.abort(), PROBE_TIMEOUT) : null;
        try {
            const r = await fetch('site_ver.json', { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
            if (r.ok) {
                const j = normalizeVer(await r.json());
                if (j) { verState = j; verAt = Date.now(); }
            }
        } catch (err) {
            /* 超时/离线：沿用旧版本号；从未成功过则为 null，调用方按"版本未知"处理 */
        } finally {
            if (timer) clearTimeout(timer);
            verPromise = null;
        }
        return verState;
    })();
    return verPromise;
}

/* /imgs/avatar/x.webp → 'imgs/avatar/'；/imgs/x.webp → 'imgs/' */
function dirOf(pathname) {
    const seg = pathname.replace(/^\/+/, '').split('/');
    return seg.length > 2 ? seg[0] + '/' + seg[1] + '/' : 'imgs/';
}

/* 这张图按哪个版本号判断"新鲜"；版本未知返回 null */
function verFor(pathname) {
    if (!verState) return null;
    if (verState.mode === 'global') return verState.v;
    return verState.map[dirOf(pathname)] || verState.map['imgs/'] || verState.max || null;
}

function putMeta(key, meta) {
    return openMeta().then(c => c.put(key, new Response(JSON.stringify(meta), {
        headers: { 'Content-Type': 'application/json' }
    })));
}

async function readMeta(key) {
    try {
        const m = await (await openMeta()).match(key);
        return m ? await m.json() : null;
    } catch (err) { return null; }
}

/* body 进 IMG_CACHE，ETag/Last-Modified/版本进 META_CACHE；失败静默，不影响出图 */
async function storeResponse(key, res) {
    try {
        const len = Number(res.headers.get('content-length') || 0);
        if (len > MAX_STORE_BYTES) return;
        await (await openImg()).put(key, res);
        await putMeta(key, {
            v: verFor(new URL(key).pathname),
            etag: res.headers.get('ETag'),
            lm: res.headers.get('Last-Modified')
        });
    } catch (err) { /* 配额满/写失败：本次不入库 */ }
}

/* 条件复验：304 只更新 meta，200 才换字节；网络异常/超时退回已缓存的那份。
   bg=true 表示后台复验（响应没人用）：304 时不补全量。 */
async function revalidate(key, meta, hit, bg) {
    const headers = {};
    if (meta && meta.etag) headers['If-None-Match'] = meta.etag;
    if (meta && meta.lm) headers['If-Modified-Since'] = meta.lm;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), BG_FETCH_TIMEOUT) : null;
    let res;
    try {
        // cache:'reload'：条件头必须到服务器，不能被浏览器 HTTP 缓存截答
        res = await fetch(key, { headers, cache: 'reload', signal: ctl ? ctl.signal : undefined });
    } catch (err) {
        if (hit) return hit;
        throw err;
    } finally {
        if (timer) clearTimeout(timer);
    }
    const ver = verFor(new URL(key).pathname);
    if (res.status === 304) {
        if (meta) await putMeta(key, Object.assign({}, meta, { v: ver }));
        if (hit) return hit;
        if (bg) return null;
        res = await fetch(key, { cache: 'reload' });   // body 已被配额清掉：补全量
    }
    if (res.ok && res.status === 200 && res.type === 'basic') await storeResponse(key, res.clone());
    return res;
}

/* 后台任务调度：并发上限 + 同 key 去重 + 同 key 最短间隔 */
function scheduleBg(key, fn) {
    if (bgJobs.has(key)) return bgJobs.get(key);
    if (Date.now() - (bgAt.get(key) || 0) < BG_GAP) return Promise.resolve(null);
    bgAt.set(key, Date.now());

    const job = new Promise(resolve => {
        const start = () => {
            bgActive++;
            Promise.resolve().then(fn).catch(() => {}).then(v => {
                bgActive--;
                bgJobs.delete(key);
                const next = bgQueue.shift();
                if (next) next();
                resolve(v);
            });
        };
        if (bgActive < MAX_BG) start(); else bgQueue.push(start);
    });
    bgJobs.set(key, job);
    return job;
}

/* 命中后调用：等本次导航的探针落地，版本确实变了才在后台补一次复验 */
function ensureFresh(key, meta) {
    return probeVersion(false).then(() => {
        const ver = verFor(new URL(key).pathname);
        if (ver === null) return null;
        if (meta && meta.v === ver) return null;
        return scheduleBg(key, () => revalidate(key, meta, null, true));
    });
}

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', e => {
    e.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys
            .filter(k => k.startsWith('hp-') && k !== IMG_CACHE && k !== META_CACHE)
            .map(k => caches.delete(k)));
        await probeVersion();
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    // 导航：后台预热版本，不挡导航
    if (req.mode === 'navigate') { e.waitUntil(probeVersion(true)); return; }
    if (!url.pathname.startsWith('/imgs/')) return;
    if (req.headers.has('range')) return;

    // 入库等后台活交给 waitUntil，先把响应还给页面
    let release;
    const bg = new Promise(r => { release = r; });
    e.respondWith(handleImage(req, release));
    e.waitUntil(bg);
});

async function handleImage(req, release) {
    const key = req.url;
    let released = false;
    const releaseOnce = p => {
        if (released) return;
        released = true;
        release(p && typeof p.then === 'function' ? p.catch(() => {}) : undefined);
    };

    try {
        try {
            const cache = await withTimeout(openImg(), CACHE_TIMEOUT);
            const hit = await withTimeout(cache.match(key), CACHE_TIMEOUT);
            if (hit) {
                const meta = await withTimeout(readMeta(key), CACHE_TIMEOUT).catch(() => null);
                // 先出图：版本对齐一律交给后台，命中路径不等任何网络
                releaseOnce(ensureFresh(key, meta));
                return hit;
            }
        } catch (err) { /* CacheStorage 不可用或超时：退化成纯网络 */ }

        const res = await fetch(req);
        if (res && res.status === 200 && res.type === 'basic') releaseOnce(storeResponse(key, res.clone()));
        return res;
    } finally {
        releaseOnce(null);
    }
}
