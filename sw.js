/* 图片长缓存 Service Worker。
   策略：/imgs/ 走 CacheStorage cache-first；site_ver.json 是部署版本门——
   按 **imgs 的一级子目录**各自记版本号：某目录的图变了 ⇒ 只有该目录的版本号变 ⇒
   该目录下的图各做一次条件复验（ETag/Last-Modified，304 不重下，200 才换字节）；
   其余目录版本没变 ⇒ 命中即返回（零网络、跨会话长期有效）。
   兼容旧格式 `{"v":"<ts>"}`：那时一个全局版本统管全部图片。
   只接管 /imgs/ 的 GET；HTML/JS/JSON 一律不碰（它们各有 ?v= 戳 / av() 内容哈希）。 */
const IMG_CACHE = 'hp-img-v1';
const META_CACHE = 'hp-img-meta-v1';

let verState = null;    // {mode:'dirs', map:{...}, max} | {mode:'global', v} | null
let verPromise = null;

function normalizeVer(j) {
    if (!j || typeof j !== 'object') return null;
    if (j.dirs && typeof j.dirs === 'object') {
        return { mode: 'dirs', map: j.dirs, max: (typeof j.v === 'string' ? j.v : null) };
    }
    if (typeof j.v === 'string') return { mode: 'global', v: j.v };
    return null;
}

function probeVersion() {
    verPromise = fetch('site_ver.json', { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then(j => { verState = normalizeVer(j); return verState; })
        .catch(() => verState);
    return verPromise;
}

/* /imgs/avatar/x.webp → 'imgs/avatar/'；/imgs/x.webp → 'imgs/' */
function dirOf(pathname) {
    const seg = pathname.replace(/^\/+/, '').split('/');
    return seg.length > 2 ? seg[0] + '/' + seg[1] + '/' : 'imgs/';
}

/* 这张图按哪个版本号判断"新鲜" */
function verFor(pathname) {
    if (!verState) return null;
    if (verState.mode === 'global') return verState.v;
    return verState.map[dirOf(pathname)] || verState.map['imgs/'] || verState.max || null;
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
    // 每次整页导航探一次版本（no-store 绕过 Pages 的 max-age=600）；站内无刷新切换不探。
    if (req.mode === 'navigate') { probeVersion(); return; }
    if (!url.pathname.startsWith('/imgs/')) return;
    if (req.headers.has('range')) return;
    e.respondWith(handleImage(req.url));
});

async function handleImage(key) {
    await (verPromise || probeVersion());
    const ver = verFor(new URL(key).pathname);
    const cache = await caches.open(IMG_CACHE);
    const metaCache = await caches.open(META_CACHE);
    const metaRes = await metaCache.match(key);
    const meta = metaRes ? await metaRes.json() : null;
    const hit = await cache.match(key);
    // 版本不明（site_ver.json 没取到）时不敢直接交付缓存，走条件请求兜底。
    if (hit && meta && ver !== null && meta.v === ver) return hit;

    const headers = {};
    if (meta && meta.etag) headers['If-None-Match'] = meta.etag;
    if (meta && meta.lm) headers['If-Modified-Since'] = meta.lm;
    let res;
    try {
        // cache:'reload' ⇒ 条件头真的到服务器，不被浏览器 HTTP 缓存（Pages 600s）截答。
        res = await fetch(key, { headers, cache: 'reload' });
    } catch (err) {
        if (hit) return hit;
        throw err;
    }
    if (res.status === 304) {
        if (hit) {
            await putMeta(metaCache, key, Object.assign({}, meta, { v: ver }));
            return hit;
        }
        res = await fetch(key, { cache: 'reload' });   //  body 被配额清掉了：补全量
    }
    if (res.ok && res.status === 200 && res.type === 'basic') {
        const next = { v: ver, etag: res.headers.get('ETag'), lm: res.headers.get('Last-Modified') };
        try {
            await cache.put(key, res.clone());
            await putMeta(metaCache, key, next);
        } catch (err) { /* 配额满：本次不入库，下次再试 */ }
    }
    return res;
}

function putMeta(metaCache, key, meta) {
    return metaCache.put(key, new Response(JSON.stringify(meta), {
        headers: { 'Content-Type': 'application/json' }
    }));
}
