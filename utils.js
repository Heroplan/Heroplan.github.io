// utils.js: 包含通用的辅助函数。

/**
 * 数据档（`data/*.json`、`langs_json/*.json`）的统一取数 URL。
 *
 * 版本来自 `asset_ver.js` 里的 `window.AV`（每个文件的**内容哈希**）。
 * 这样缓存是**按文件各自**判断的：
 *   · 文件没变 ⇒ 哈希不变 ⇒ URL 不变 ⇒ 命中缓存，一次请求都不发；
 *   · 文件变了 ⇒ 哈希变 ⇒ URL 变 ⇒ 立刻拿到新内容，不存在"等缓存过期"的陈旧窗口。
 * ⚠ 别改回 `?v=${Date.now()}`：URL 每次都不同 ⇒ 浏览器缓存与 Pages 的 CDN 全被作废。
 * ⚠ 没登记在表里（或 `asset_ver.js` 没加载到）时**退回 `Date.now()`** ⇒ 顶多少缓存，
 *   不会取到错数据，也不会因为这张表缺失而整站取数失败。
 * @param {string} rel 站点根起的相对路径，如 'data/characters.json'。
 * @returns {string} 带版本查询串的 URL。
 */
function av(rel) {
    const v = (typeof window !== 'undefined' && window.AV && window.AV[rel]) || Date.now();
    return rel + '?v=' + v;
}

/** 用户可控文本（聊天输入、分享链接队伍名等）拼进 innerHTML 前必须过这里。 */
function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Cookie 读写统一入口。
 *
 * 背景：旧实现直接把值拼进 document.cookie，带 JSON 的偏好（收藏颜色等）
 * 遇到分号/空格/非 ASCII 会被截断；读取时也没有解码。这里统一：
 *   · 名称和值都 encodeURIComponent / decodeURIComponent；
 *   · 兼容旧 Cookie：解码失败时按原文返回；
 *   · 天数 <= 0 视为删除，未传天数保持会话 Cookie；
 *   · HTTPS 下自动带 Secure，全部限定 SameSite=Lax、Path=/。
 */
function _cookieDecode(value) {
    try {
        return decodeURIComponent(value);
    } catch (e) {
        return value;
    }
}

function _cookieSecureSuffix() {
    try {
        return location.protocol === 'https:' ? '; Secure' : '';
    } catch (e) {
        return '';
    }
}

/**
 * 读取 Cookie 名称列表（名称同样兼容编码后的值）。
 * @returns {string[]}
 */
function getCookieNames() {
    if (typeof document === 'undefined') return [];
    let raw = '';
    try {
        raw = document.cookie || '';
    } catch (e) {
        return [];
    }
    if (!raw) return [];
    return raw.split(';').map(part => {
        const eq = part.indexOf('=');
        const name = (eq < 0 ? part : part.slice(0, eq)).replace(/^\s+/, '').trim();
        return _cookieDecode(name);
    }).filter(Boolean);
}

/**
 * 设置一个 Cookie。
 * @param {string} name - Cookie 的名称。
 * @param {string|number|boolean} value - Cookie 的值。
 * @param {number|string} [days] - 有效天数；<=0 删除，省略则为会话 Cookie。
 * @returns {boolean} 是否写入成功。
 */
function setCookie(name, value, days) {
    if (!name || typeof document === 'undefined') return false;

    const cookieName = encodeURIComponent(String(name));
    const cookieValue = encodeURIComponent(value !== null && value !== undefined ? String(value) : '');
    let cookie = `${cookieName}=${cookieValue}; Path=/; SameSite=Lax${_cookieSecureSuffix()}`;

    if (days !== undefined && days !== null && days !== '') {
        const numericDays = Number(days);
        if (Number.isFinite(numericDays)) {
            if (numericDays <= 0) {
                cookie += '; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
            } else {
                cookie += `; Max-Age=${Math.floor(numericDays * 24 * 60 * 60)}; Expires=${new Date(Date.now() + numericDays * 24 * 60 * 60 * 1000).toUTCString()}`;
            }
        }
    }

    try {
        document.cookie = cookie;
        return true;
    } catch (e) {
        console.warn('[cookie] 写入失败', name, e);
        return false;
    }
}

/**
 * 获取指定名称的 Cookie 值。
 * @param {string} name - 要获取的 Cookie 的名称。
 * @returns {string|null} 如果找到则返回 Cookie 的值，否则返回 null。
 */
function getCookie(name) {
    if (!name || typeof document === 'undefined') return null;

    let rawCookie = '';
    try {
        rawCookie = document.cookie || '';
    } catch (e) {
        return null;
    }
    if (!rawCookie) return null;

    const targetName = String(name);
    const targetEncoded = encodeURIComponent(targetName);
    const parts = rawCookie.split(';');

    for (const part of parts) {
        const eq = part.indexOf('=');
        if (eq < 0) continue;
        const rawName = part.slice(0, eq).replace(/^\s+/, '');
        if (rawName !== targetEncoded && rawName !== targetName) continue;
        return _cookieDecode(part.slice(eq + 1));
    }
    return null;
}

/**
 * 删除 Cookie（兼容旧 setCookie(name, '', -1) 的语义）。
 * @param {string} name
 * @returns {boolean}
 */
function deleteCookie(name) {
    return setCookie(name, '', -1);
}

/**
 * 读取 JSON Cookie；解析失败返回 fallback，避免一个坏 Cookie 让整页抛异常。
 * @template T
 * @param {string} name
 * @param {T} [fallback=null]
 * @returns {T|any}
 */
function getCookieJSON(name, fallback = null) {
    const raw = getCookie(name);
    if (raw === null || raw === '') return fallback;
    try {
        return JSON.parse(raw);
    } catch (e) {
        console.warn('[cookie] JSON 解析失败', name, e);
        return fallback;
    }
}

/**
 * 写入 JSON Cookie。
 * @param {string} name
 * @param {*} value
 * @param {number|string} [days]
 * @returns {boolean}
 */
function setCookieJSON(name, value, days) {
    try {
        return setCookie(name, JSON.stringify(value), days);
    } catch (e) {
        console.warn('[cookie] JSON 序列化失败', name, e);
        return false;
    }
}

/**
 * 复制文本到剪贴板的后备方法 (用于不支持新API的浏览器)。
 * @param {string} text - 要复制的文本。
 * @returns {boolean} 是否复制成功。
 */
function fallbackCopyTextToClipboard(text) {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.position = "fixed";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
        const successful = document.execCommand('copy');
        document.body.removeChild(textArea);
        return successful;
    } catch (err) {
        document.body.removeChild(textArea);
        return false;
    }
}

/**
 * 将文本复制到剪贴板 (优先使用现代API)。
 * @param {string} text - 要复制的文本。
 * @returns {Promise<void>} 一个在复制成功时解析的 Promise。
 */
function copyTextToClipboard(text) {
    return new Promise((resolve, reject) => {
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(resolve).catch(() => {
                if (fallbackCopyTextToClipboard(text)) resolve();
                else reject(new Error('Fallback copy command failed.'));
            });
        } else {
            if (fallbackCopyTextToClipboard(text)) resolve();
            else reject(new Error('Clipboard API not available and fallback failed.'));
        }
    });
}

/**
 * 获取用于显示的名称（如家族、来源），如果关闭了“显示活动名称”，则只显示核心名称。
 * @param {string} value - 原始值。
 * @param {string} type - 类型 ('family' 或 'source')。
 * @returns {string} 格式化后的显示名称。
 */
function getDisplayName(value, type) {
    const showEventNameCheckbox = document.getElementById('show-event-name-checkbox');
    // 来源（source）：选项值是规范 ID ⇒ 直接过字典拿到当前语言全名
    if (type === 'source' && typeof Lang !== 'undefined') {
        const full = Lang.t('source', String(value)) || String(value);
        if (!showEventNameCheckbox || showEventNameCheckbox.checked) return full;
        const parts = full.split(' - ');
        return parts.length > 1 ? parts.slice(1).join(' - ').trim() : full;
    }
    // 如果复选框不存在或已选中，直接返回翻译后的值
    if (!showEventNameCheckbox || showEventNameCheckbox.checked) {
        return state.family_values[String(value).toLowerCase()] || value;
    }

    // 如果未选中，则尝试去除前缀
    let translatedValue = state.family_values[String(value).toLowerCase()] || value;
    if (type === 'family' || type === 'source') {
        const parts = translatedValue.split(' - ');
        if (parts.length > 1) {
            return parts.slice(1).join(' - ').trim(); // 返回 " - " 之后的所有部分
        }
    }
    return translatedValue;
}

/**
 * 取某个英雄的**技能标签**（已按固定优先级 + 自定义顺序排好）。
 *
 * 数据源唯一：`data/heroes_skill_types.json`。
 * @param {object} hero - 英雄对象。
 * @returns {string[]} - 排序后的技能标签数组。
 */
function getSkillTagsForHero(hero) {
    if (!hero) return [];

    // 缓存：列表每渲染一次就要对全部英雄各算一遍（1973 次），代价明显。
    // ⚠ 结果里最后一步 `localeCompare` 只区分 cn / 非 cn ⇒ 按这两个"语言族"分键缓存即可。
    const ck = '_skillTagsCache_' + (state.currentLang === 'cn' ? 'cn' : 'other');
    if (hero[ck]) return hero[ck];

    // 排序规则：先按分类优先级（基础技能 → 特殊效果 → 增益效果 → 负面效果），
    // 同分类内按 sort_order.json 里的自定义顺序，最后按当前语言字典序。
    const sortSkillTags = (tags) => {
        const priorityCategories = ["基础技能", "特殊效果", "增益效果", "负面效果"];
        const orderArrays = {
        "基础技能": Lang.sortOrder('skillTag_base'),
        "特殊效果": Lang.sortOrder('skillTag_special'),
        "增益效果": Lang.sortOrder('skillTag_buff'),
        "负面效果": Lang.sortOrder('skillTag_debuff')
        };

        tags.sort((a, b) => {
            const categoryA = state.skillTagToCategoryMap[a];
            const categoryB = state.skillTagToCategoryMap[b];
            const priorityIndexA = categoryA ? priorityCategories.indexOf(categoryA) : -1;
            const priorityIndexB = categoryB ? priorityCategories.indexOf(categoryB) : -1;

            if (priorityIndexA !== priorityIndexB) {
                if (priorityIndexA !== -1 && priorityIndexB !== -1) return priorityIndexA - priorityIndexB;
                if (priorityIndexA !== -1) return -1;
                if (priorityIndexB !== -1) return 1;
            }
            if (priorityIndexA !== -1) {
                const sortOrder = orderArrays[categoryA];
                if (sortOrder) {
                    const chineseKeyA = a;   // 标签本来就是 CN 键
                    const chineseKeyB = b;
                    const indexA = sortOrder.indexOf(chineseKeyA);
                    const indexB = sortOrder.indexOf(chineseKeyB);
                    if (indexA !== -1 && indexB !== -1) return indexA - indexB;
                    if (indexA !== -1) return -1;
                    if (indexB !== -1) return 1;
                }
            }
            return a.localeCompare(b, state.currentLang === 'cn' ? 'zh-CN' : 'zh-TW');
        });
        return tags;
    };

    const out = sortSkillTags([...heroSkillTags(hero)]).filter(Boolean);
    hero[ck] = out;
    return out;
}


// 名字 / fancy 名 / 技能名的翻译统一由 `Lang.loadAll()` + `_tPrefix()` 负责
// （见 `loadData` / `reloadLanguageData`）。

/**
 * 从「平衡数据」档取出某英雄的**平衡版**技能三件套。
 *
 * 档格式与常规 `heroes_skills_<码>.json` 完全相同（`{hid:[{familyBonus,passiveSkills,skills}]}`），
 * 但它是**差异档**：只包含第二表有定义、且**与常规不同**的节（逐节比对后过滤）。
 * ⇒ **键存在与否就是"该节要不要显示切换按钮"的判据**：
 *   · 有 `skills`        ⇒ 「✨ 技能效果:」旁加按钮
 *   · 有 `passiveSkills` ⇒ 「🧿 被动技能:」旁加按钮
 *   · 三节都与常规相同   ⇒ 该英雄整个不在档里 ⇒ 不加按钮
 * @param {object|null} balSkills 平衡档（缺失传 null）
 * @param {string} hid 规范英雄 ID
 * @returns {{effects?:Array,passiveSkills?:Array,familyBonus?:Array}|null} 无平衡数据返回 null
 */
function balancedFieldsFrom(balSkills, hid) {
    // 官方未启用，或该英雄不在当前激活集 ⇒ 不生成任何平衡字段：
    // 详情页不会出现按钮，列表也不会列出这个英雄。
    if (typeof state !== 'undefined') {
        if (!state.balanceEnabled) return null;
        if (state.balanceActiveIds && !state.balanceActiveIds.has(hid)) return null;
    }
    const b = balSkills && balSkills[hid] && balSkills[hid][0];
    if (!b) return null;
    const out = {};
    // ⚠ 只放**档里真正存在**的节（用 in 判断，空数组也算"有差异"）
    if ('skills' in b) out.effects = (b.skills && b.skills[0] && b.skills[0].lines) || [];
    if ('passiveSkills' in b) out.passiveSkills = b.passiveSkills || [];
    if ('familyBonus' in b) out.familyBonus = b.familyBonus || [];
    // 属性（三围等）：第二表可能**只改属性**而技能文本完全相同（如 vegetable_cauliver），
    //   这类英雄在档里只有 `stats` 一节 ⇒ 是"要不要在属性区显示按钮"的判据。
    if ('stats' in b) out.stats = b.stats;
    return Object.keys(out).length ? out : null;
}

/**
 * 官方启用平衡数据时，详情页默认按平衡版显示：
 * 把该英雄 `_balanced` 里存在的节全部置开；已有关闭状态（用户手动点过）保持不变。
 */
function defaultBalancedSections(hero) {
    const b = hero && hero._balanced;
    if (!b) return;
    const on = hero._balancedOn || (hero._balancedOn = {});
    Object.keys(b).forEach(k => { if (on[k] === undefined) on[k] = true; });
}

/**
 * **无缝切换语言**：重新载入「按语言分片」的数据，并重建英雄对象上所有语言相关字段。
 *
 * ⚠ 为什么需要它：`loadData()` 在启动时把两类内容**按语言固化**了 ——
 *   ① 词表（`Lang.loadAll` 的 13 张表 + i18n）；
 *   ② 技能文本 `data/heroes_skills_<lang>.json`（`effects`/`passives`/`passiveSkills`/
 *      `passivesSearchPool`/`familyBonus`）；
 *   ③ hero 对象上用 `Lang.t()` 写死的显示字段（name/fancy_name/skill/element/class/
 *      speed/source/AetherPower）与 `state.family_values`。
 *   无缝切换必须在这里等价重刷 loadData 固化的内容，否则列表/详情仍是旧语言。
 *
 * 只改**显示字段**，不动任何 ID（`heroId`/`elementId`/`classId`/`speedId`/`sourceId`/`aetherPowerId`），
 * 与 `loadData` 的口径完全一致（含最长前缀回退 `_tPrefix`）。
 * @param {string} lang 目标语言码
 */
/**
 * **切语言 · 第一段：英雄名与属性**（对应首访「先出列表」的那一步）。
 * 只等 `Lang.loadCore`（heroes_name / element / class / speed / source / aether_power / family /
 * skill_types / costume_type / sort_order），把英雄对象上的名字与属性字段换成新语言；
 * 技能正文（`effects`/`passives`/`passivesSearchPool`/`familyBonus`/`_balanced`）**不动**，
 * 那是第三段 `reloadLanguageSkills()` 的事。
 *
 * ⚠ 必须先作废上一语言的技术正文缓存与世代：否则旧的 `_skillsPromise` 会被当成"已水合"。
 * @param {string} lang 目标语言码
 */
async function reloadLanguageNames(lang) {
    _skillsLang = lang;
    _skillsGen++;
    _skillsPromise = null;
    _balSkillsPromise = null;
    _skillsEnsure = null;
    _skillsHydrated = false;
    await Lang.loadCore(lang);
    const familyValues = {};
    (state.allHeroes || []).forEach(hero => {
        const hid = hero.heroId;
        // ── 显示字段（与 loadData 同口径；fancy_name / skill 依赖延后词表 ⇒ 留给第三段）──
        hero.name = _tPrefix('heroes_name', hid);
        hero.element = Lang.t('element', hero.elementId);
        hero.class = Lang.t('class', hero.classId);
        hero.speed = Lang.t('speed', hero.speedId);
        hero.source = Lang.t('source', hero.sourceId);
        hero.AetherPower = Lang.t('aether_power', hero.aetherPowerId);
        if (hero.family != null && !(hero.family in familyValues)) {
            familyValues[hero.family] = Lang.t('family', hero.family);
        }
    });
    state.family_values = familyValues;
}

/**
 * **切语言 · 第二段：技能正文**（对应首访「表格先上屏、技能正文再补齐」）。
 * 依次等：延后词表（skill_name / heroes_name_fancy / family_title / lottery_title / highlight）
 * ⇒ 就地重写 `fancy_name` / `skill` ⇒ `ensureSkillsLoaded()` 拿 `heroes_skills_<码>.json`（3.6MB 解码）
 * ⇒ `hydrateSkills` 写回 effects / passives / familyBonus / _balanced。
 * 失败不抛：技能正文缺了只是详情文本空，不该把整次切语言判死。
 * @param {string} lang 目标语言码
 */
async function reloadLanguageSkills(lang) {
    try {
        await Lang.ensureDeferred();
    } catch (e) { /* 延后词表失败 ⇒ skill/fancy 落 ID 回退，不阻塞 */ }
    (state.allHeroes || []).forEach(hero => {
        hero.fancy_name = _tPrefix('heroes_name_fancy', hero.heroId);
        hero.skill = Lang.t('skill_name', hero.specialId || '');
    });
    try {
        await ensureSkillsLoaded();
    } catch (e) {
        console.error('[lang] 技能正文补齐失败：', e);
    }
}

/** 既有两段都跑一遍（保留旧调用点的语义）。 */
async function reloadLanguageData(lang) {
    await reloadLanguageNames(lang);
    await reloadLanguageSkills(lang);
}

/**
 * **旧版实现**（保留作参考，勿再调用）：一次性 await 全部内容。
 * @param {string} lang 目标语言码
 */
async function _reloadLanguageDataAllAtOnce(lang) {
    // 作废旧语言的延后补齐：在途下载按世代丢弃；若本函数中途失败，
    // ensureSkillsLoaded() 还能按新语言重新发起（_skillsHydrated 尚未置位）。
    _skillsLang = lang;
    _skillsGen++;
    _skillsPromise = null;
    _balSkillsPromise = null;
    _skillsEnsure = null;
    await Lang.loadAll(lang);
    // 切语言是用户主动操作 ⇒ 延后词表也等齐（下面重写 skill/fancy_name 要用），
    // 与旧版 loadAll 全表 await 的行为一致；已加载过的语言命中缓存，纯内存。
    await Lang.ensureDeferred();
    const res = await fetch(av('data/heroes_skills_' + lang + '.json'));
    if (!res.ok) throw new Error('heroes_skills HTTP ' + res.status);
    const skills = await res.json();
    // 平衡数据档：与常规档**同步重载**（否则切语言后按钮切换的还是旧语言的平衡文本）。
    // ⚠ 该档可能不存在 ⇒ 缺失时降级为 null，不算失败；官方未启用时也不请求。
    const balRes = state.balanceEnabled
        ? await fetch(av('data/heroes_skills_balanced_' + lang + '.json')).catch(() => null)
        : null;
    const balSkills = (balRes && balRes.ok) ? await balRes.json() : null;

    const familyValues = {};
    (state.allHeroes || []).forEach(hero => {
        const hid = hero.heroId;
        const st = (skills[hid] && skills[hid][0]) || {};
        // ── 显示字段（与 loadData 同口径）──
        hero.name = _tPrefix('heroes_name', hid);
        hero.fancy_name = _tPrefix('heroes_name_fancy', hid);
        hero.skill = Lang.t('skill_name', hero.specialId || '');
        hero.element = Lang.t('element', hero.elementId);
        hero.class = Lang.t('class', hero.classId);
        hero.speed = Lang.t('speed', hero.speedId);
        hero.source = Lang.t('source', hero.sourceId);
        hero.AetherPower = Lang.t('aether_power', hero.aetherPowerId);
        // ── 技能文本（按语言分片）──
        hero.effects = (st.skills && st.skills[0] && st.skills[0].lines) || [];
        hero.passiveSkills = st.passiveSkills || [];
        hero.passives = (st.passiveSkills || []).map(x => x.text).filter(Boolean);
        hero.passivesSearchPool = (st.passiveSkills || []).reduce((a, x) => {
            if (x && x.text) a.push(x.text);
            if (x && x.title) a.push(x.title);
            return a;
        }, []);
        hero.familyBonus = st.familyBonus || [];
        // 平衡数据（差异档）：键存在与否 = 该节要不要显示「切换平衡数据」按钮
        hero._balanced = balancedFieldsFrom(balSkills, hid);
        mergeCostumeBonusPassiveIds(hero);
        // ⚠ 常规基线**随语言重建**（旧基线是上一语言的文本，必须作废）；
        //   若该英雄此前切到了平衡版，这里按原开关重新套用到新语言的平衡文本上。
        hero._normalSnapshot = {
            effects: hero.effects, passiveSkills: hero.passiveSkills, familyBonus: hero.familyBonus,
            attack: hero.attack, defense: hero.defense, health: hero.health,
            power: hero.power, lb1: hero.lb1, lb2: hero.lb2
        };
        defaultBalancedSections(hero);
        if (typeof applyBalancedSections === 'function') applyBalancedSections(hero);
        if (hero.family != null && !(hero.family in familyValues)) {
            familyValues[hero.family] = Lang.t('family', hero.family);
        }
    });
    state.family_values = familyValues;
    // 切语言时技能正文已在本函数内**同步**补齐 ⇒ 标记已水合，
    // 防止 `ensureSkillsLoaded()` 之后拿**旧语言**的 `_skillsPromise` 覆盖回来。
    _skillsHydrated = true;
}

/**
 * 从服务器加载核心数据 (英雄、家族等)。
 * @param {string} lang - 要加载的语言版本 ('cn', 'tc', 'en')。
 * @returns {Promise<boolean>} 数据是否加载成功。
 */
/**
 * 稀有度成长参数：
 *   perLevelMil      每升一级的千分比
 *   trueLevel        满突破阶、无破限时的满级"真级数"
 *   lbPerLevelMil    各破限档追加的千分比（1/2 星无破限 ⇒ 空表）
 */
const RARITY_PARAMS = {
    5: { perLevelMil: 4, trueLevel: 265, lbPerLevelMil: [16, 36] },
    4: { perLevelMil: 5, trueLevel: 225, lbPerLevelMil: [18, 41] },
    3: { perLevelMil: 6, trueLevel: 123, lbPerLevelMil: [23, 52] },
    2: { perLevelMil: 7, trueLevel: 93, lbPerLevelMil: [] },
    1: { perLevelMil: 8, trueLevel: 31, lbPerLevelMil: [] }
};
/** 每提升一档破限增加的真级数（等级上限 +5，再算上每档的升级级数）。 */
const LB_TRUE_LEVEL_STEP = 8;
const STAR_BASE_POWER = { 1: 0, 2: 10, 3: 30, 4: 50, 5: 90 };

/**
 * 单个属性：满级 → LB1 → LB2。
 * 等级与破限先合成**同一个**千分比，整条阶梯只做**一次**整除截断。
 */
function _statLadder(base, rarity) {
    const p = RARITY_PARAMS[rarity] || { perLevelMil: 0, trueLevel: 0, lbPerLevelMil: [] };
    let perMil = 1000 + p.trueLevel * p.perLevelMil;
    const out = [Math.trunc(base * perMil / 1000)];
    for (const add of p.lbPerLevelMil) {
        perMil += LB_TRUE_LEVEL_STEP * (p.perLevelMil + add);
        out.push(Math.trunc(base * perMil / 1000));
    }
    while (out.length < 3) out.push(out[out.length - 1]);
    return out;
}

/**
 * 英雄三档属性（80 级 / LB1 / LB2）+ 战力：
 *   power = starBase[star] + int(atk*0.35 + def*0.28 + hp*0.14) + (8-1)*5
 */
function computeHeroStats(c) {
    const r = c.rarity;
    const [a0, a1, a2] = _statLadder(c.baseAttack || 0, r);
    const [d0, d1, d2] = _statLadder(c.baseDefense || 0, r);
    const [h0, h1, h2] = _statLadder(c.baseHealth || 0, r);
    const pw = (a, d, h) => STAR_BASE_POWER[r] !== undefined
        ? STAR_BASE_POWER[r] + Math.floor(a * 0.35 + d * 0.28 + h * 0.14) + 35
        : Math.floor(a * 0.35 + d * 0.28 + h * 0.14) + 35;
    return {
        attack: a0, defense: d0, health: h0, power: pw(a0, d0, h0),
        lb1: { attack: a1, defense: d1, health: h1, power: pw(a1, d1, h1) },
        lb2: { attack: a2, defense: d2, health: h2, power: pw(a2, d2, h2) }
    };
}

/**
 * 服装奖励条目：取「`sets` 套、满阶」那一档。
 * 表按「每套 `stages` 阶连续」排布 ⇒ `idx = sets×stages - 1`（越界钳到末档）。
 * `sets <= 0` / 该英雄没有服装奖励表 ⇒ `null`（= 不施加服装奖励）。
 */
function costumeBonusEntry(hero, sets) {
    if (!hero || !hero.costumeBonusLevels || !sets || sets <= 0) return null;
    const bl = hero.costumeBonusLevels, st = hero.costumeStages || 4;
    const idx = Math.min(sets * st - 1, bl.length - 1);
    return (idx >= 0) ? bl[idx] : null;
}

/** 官方 `apply_stat_per_mil`：`stat × (1000+‰) / 1000`，**整除截断**（不是浮点乘完再 round）。 */
function applyStatPerMil(v, perMil) {
    return perMil ? Math.floor((v || 0) * (1000 + perMil) / 1000) : (v || 0);
}

/**
 * 技能类型（统一成新格式 `{分类: [标签…]}`）。
 * 新数据 `hero.skill_types` 就是这个形状（`data/heroes_skill_types.json`）；
 * 旧数据 `hero.cn_skill_info` 是 `[{分类:[标签]}, …]` ⇒ 这里统一，调用方不必再判格式。
 */
function heroSkillTypes(hero) {
    if (!hero) return {};
    const st = hero.skill_types;
    if (st && !Array.isArray(st)) return st;
    const src = st || hero.cn_skill_info;
    const out = {};
    if (Array.isArray(src)) {
        src.forEach(cat => { for (const k in cat) out[k] = (out[k] || []).concat(cat[k] || []); });
    }
    return out;
}

/** 技能类型标签的扁平数组 */
function heroSkillTags(hero) {
    return Object.values(heroSkillTypes(hero)).flat().filter(Boolean);
}

/**
 * 取词（**最长前缀匹配**）：服装英雄没有自己的名字条目 ⇒ 回退到其本体条目
 * （例 `nordic_chained_werewolf_costume_raccoon` → `nordic_chained_werewolf`）。
 *
 * ⚠ 实现必须 **按 id 自身的长度递减查字典**（O(id 长度) 次属性查找），
 *   不要遍历整张词表（`for (const k in m)`）——每只英雄×2 张表×2000+ 只，
 *   在 4x CPU 降速的移动端实测占掉启动长任务的 ~1.2s（2026-11-22 修复）。
 * 结果按「词表对象 + id」缓存：切语言时 Lang.get 会换成新对象 ⇒ WeakMap 自然失效。
 */
const _tPrefixCache = new WeakMap();
function _tPrefix(table, id) {
    if (!id) return '';
    const m = Lang.get(table);
    if (!m) return id;
    let cache = _tPrefixCache.get(m);
    if (!cache) { cache = new Map(); _tPrefixCache.set(m, cache); }
    const hit = cache.get(id);
    if (hit !== undefined) return hit;
    let val = m[id];
    if (val === undefined) {
        val = id;                       // 全无命中 ⇒ 原样返回 id
        for (let i = id.length - 1; i > 0; i--) {
            const v = m[id.slice(0, i)];
            if (v !== undefined) { val = v; break; }   // 从长到短 ⇒ 第一个命中就是最长前缀
        }
    }
    cache.set(id, val);
    return val;
}

/**
 * 英雄的**规范身份键**（收藏 / 分享 / 队伍存储等一切持久化标识）。
 * ⚠ **不要**用 `${english_name}-${costume_id}` 当身份键：`english_name` 会回退到
 *   **父英雄名**（见 `_tPrefix`），而元素变体英雄（如 `mimic_aether_blue/green/…`）
 *   英文名相同且 `costume_id` 均为 0 ⇒ 键完全相同 ⇒ 收藏 1 个会命中一整组。
 */
function heroIdentity(hero) {
    if (!hero) return '';
    if (hero.heroId) return hero.heroId;
    return `${hero.english_name}-${hero.costume_id}`;
}

/** 英雄详情在地址里的参数名。⚠ 旧链接用的是 `?view=<身份>`，解析端（`main.js`）继续认。 */
const HERO_URL_PARAM = 'hero';

/**
 * 生成"带英雄身份键"的地址，两种用途形状不同：
 *   · `keepOtherParams = true`（**地址栏**）：只加/换 `hero`，其余参数原样留着
 *     （`lang`、`view=lottery` 这类主视图、`bfavs` 这类分享态都保得住 ⇒ 地址与屏上一致，
 *      复制地址栏就等于分享这只英雄 + 当前所在视图）。返回**相对**地址，供 pushState 用。
 *   · `keepOtherParams = false`（**分享链接**）：只带 `hero` 一个参数，且固定落在**站点根**。
 *     ⚠ 故意不带语言（既不带 `lang`，也不带当前 `/<码>/` 路径）：英雄数据存的是语言无关的身份键，
 *       带上等于把分享者的语言强加给对方（路径/`?lang=` 的优先级还高于 cookie）。
 *       也不带视图/筛选，接收方落到干净的列表 + 这只英雄，按自己的 cookie / 浏览器语言渲染。
 * @param {string} identity - `heroIdentity(hero)`
 * @param {boolean} keepOtherParams
 * @returns {string}
 */
function heroUrl(identity, keepOtherParams) {
    const enc = encodeURIComponent(identity || '');
    if (!keepOtherParams) {
        return window.location.origin + '/?' + HERO_URL_PARAM + '=' + enc;
    }
    const u = new URL(window.location.href);
    u.searchParams.set(HERO_URL_PARAM, identity || '');
    // 旧写法的深链接（`?view=<身份>`）打开后，`view` 与 `hero` 会是同一个值 ⇒ 归一成一个，
    // 免得复制出去的地址里挂着两个同义参数。（解析端仍继续认 `?view=<身份>`，老链接不受影响。）
    if (u.searchParams.get('view') === identity) u.searchParams.delete('view');
    return u.pathname + u.search + u.hash;
}

/**
 * 由身份键解析回英雄对象：**优先精确匹配 `heroId`**，
 * 再兼容旧格式 `english_name-costume_id`（同名组多命中 ⇒ 取第一个）。
 */
function resolveHeroByIdentity(identity) {
    if (!identity) return null;
    const byId = state.allHeroes.find(h => h.heroId === identity);
    if (byId) return byId;
    return state.allHeroes.find(h => `${h.english_name}-${h.costume_id}` === identity) || null;
}

/** 服装槽位（图标/皮肤标识用）：toon=3 glass=4 stylish=5，其余按同父英雄的发布顺序 1/2 */
function _costumeSlot(heroId, ord) {
    // 槽位 = **同父英雄下按发布日期编的序号**（1/2/3…）。
    // ⚠ 不要再按 id 里的 `toon`/`glass`/`stylish` 关键字覆写：`getCostumeIconName`
    //   还会对「classic 3★」再做一次 `+1` 映射，两处叠加会把 `stylish` 顶到 6
    //   ⇒ 查不到 → 回退成 `C1`（`dwarven_smasher_costume_stylish`）。
    return ord;
}

/**
 * 英雄 id 命中这些关键字（如 `_temp1`）⇒ **不进列表**。
 * 与"默认隐藏"**分开**：那是 `isHiddenHero()` 运行时判定的可切换隐藏，
 * 这里是**硬排除**（`hero.excluded`），任何情况下都不展示（含抽奖奖池）。
 * 消费点：`filters.js::listHeroes()` / `applyFiltersAndRender()`。
 * 想加/减关键字就改这里。
 * ⚠ 别写成 `_temp`：那会把 `oriental_female_templar*`、`ninja_cobalt_costume_tempest`
 *   这些正常英雄一起排掉（`_templar` / `_tempest` 里都含 `_temp`）。
 */
const EXCLUDED_ID_KEYWORDS = ['_temp1'];

/**
 * 该英雄是否被"id 关键字"排除。
 */
function isExcludedById(heroId) {
    const s = String(heroId || '');
    return EXCLUDED_ID_KEYWORDS.some(k => k && s.indexOf(k) >= 0);
}

/**
 * 「默认隐藏」判据（运行时动态判定，不落盘）。
 * 命中 ⇒ `hero.hidden = true` ⇒ 默认不进列表（`state.showHiddenHeroes` 可切回来）。
 *
 * 规则就这一处，改关键字改这里即可。
 *
 * 判据（两条取并集）：
 *   ① id 含 `trainer` / `guestip` / `temp1`
 *   ② 发布日期（`canBeReceivedDate`）是 **2200 年** —— 官方"未发布"哨兵
 * ⚠ 隐藏必须是**标记**而不是从数组删除：`mahayoddha_sangeeta` 这类 2200 英雄**落在固定段内**，
 *   真删会让其后下标全部前移 ⇒ 收藏位图错位。
 * ⚠ 与 `isExcludedById`（`_temp1`，硬排除，任何情况都不展示含抽奖奖池）**是两套机制**。
 */
const HIDDEN_ID_KEYWORDS = ['trainer', 'guestip', 'temp1', 's6_'];
const HIDDEN_YEAR_PREFIX = '2200';

function isHiddenHero(hero) {
    if (!hero) return false;
    const id = String(hero.id || '').toLowerCase();
    if (HIDDEN_ID_KEYWORDS.some(k => id.indexOf(k) >= 0)) return true;
    return String(hero.canBeReceivedDate || '').slice(0, 4) === HIDDEN_YEAR_PREFIX;
}

/**
 * 字符串比较：一律按**码点**序，不用 `localeCompare`
 * （后者受语言环境影响，排序结果会随界面语言漂移 ⇒ 序号不稳定 ⇒ 收藏错位）。
 */
function _cmpStr(a, b) {
    const x = String(a || ''), y = String(b || '');
    return x > y ? 1 : (x < y ? -1 : 0);
}

/**
 * 自动段（固定段以外的英雄）排序键：【发布日期 → 战力(低→高) → 英雄ID】。
 */
function _cmpAutoOrder(ha, hb) {
    if (!ha || !hb) return 0;
    return _cmpStr(ha.canBeReceivedDate, hb.canBeReceivedDate)
        || (computeHeroStats(ha).power - computeHeroStats(hb).power)
        || _cmpStr(ha.id, hb.id);
}

/**
 * 从服务器加载核心数据。
 *
 * 数据源（官方配置 + 导出词条）：
 *   data/hero_order.json         英雄序号表**只存固定段 1953**（收藏位图按此下标）；
 *                                其余序号由本函数运行时按【日期→战力→id】追加，hidden 动态判定
 *   data/characters.json         官方英雄配置（id/rarity/基础三维/element/family/manaSpeedId/classType/aetherGift…）
 *   data/heroes_skills_<码>.json 我们导出的词条（familyBonus / passiveSkills / skills[].lines）
 *   data/heroes_skill_types.json 技能类型标签（简体中文键）
 *   data/source_info.json        source → 家族 关系
 *   langs_json/*_<码>.json       各语言词表 + i18n + sort_order
 * 语言：整页重载 ⇒ 启动时 await 一次即可。
 * @param {string} lang - 当前语言码（cn/tc/en/…）。
 */
// ── 技能正文「延后加载」状态（性能优化）──────────────────────────────────
// `data/heroes_skills_<码>.json` 达 **2.6~4MB/语言**，而首屏表格并不需要它
// （表格只用 `heroes_skill_types.json` 的标签 + `characters.json` 的三围），
// 只有**详情弹窗**和**高级筛选（技能/被动文本）**才用得上。
// 启动时**不发起请求**：首屏渲染后由 main.js 在 idle 时低优先级发起；
// 详情/深链接先调 ensureSkillsLoaded() 则立即发起（用户正在等，不降优先级）。
let _skillsPromise = null;
let _balSkillsPromise = null;
let _skillsHydrated = false;
// 待取正文所属语言 + 世代号：换语言/重载时递增世代并清空 promise，
// 在途的旧语言水合因世代不符被丢弃，不会覆盖新语言字段。
let _skillsLang = null;
let _skillsGen = 0;
// "正在补齐"的 memo（与 `_skillsHydrated` = "已补齐"分工），让并发调用者等同一份工作。
// ⚠ 生命周期必须跟 `_skillsPromise` 一致：换语言重新发起请求时要一起清掉，
//   否则新的正文还没到、旧的 resolved promise 就被当成"已完成"返回，等于把 bug 搬回语言切换路径。
let _skillsEnsure = null;

/**
 * 动态伤害的官方重算参数表：`{英雄ID: {展示值: [分子, 分母, 回合]}}`，来自 `data/heroes_dynamic.json`。
 * 详情页换 LB / 服装后要按官方口径重算 `[#Dynamic]` 数值需要它；档缺失或该值有歧义 ⇒ 调用方退回比例式。
 */
let HERO_DYNAMIC_PARAMS = null;
/**
 * 平衡档（官方第二表）的同款参数表：`data/heroes_dynamic_balanced.json`。
 * 两档的英雄 id 同名、数值却不同 ⇒ **必须分表**，按"这一节正文来自哪张表"（`hero._balancedOn`）选。
 */
let HERO_DYNAMIC_PARAMS_BALANCED = null;

/**
 * 被动技能 id → 图标 sprite 名，来自 `data/PassiveSkillIconCollection.json`
 * （`7.提取被动图标映射表.bat` 从 `data.unity3d` 里那个同名 MonoBehaviour 直接提出来写进站点数据目录）。
 * 按语言无关的数据档随其它档一起取，未加载/取失败时是空对象，调用方按"没有图标定义"处理。
 */
let PassiveSkillIconCollection = {};

/**
 * 被动图标底层标记，来自 `data/PassiveSkillIconFlags.json`
 * （`7.提取被动图标映射表.bat` 从 `battleConfig.passiveSkills[]` 的
 *  `displayAsTrait` / `passiveSkillType` 提取）：
 *   · trait  = `displayAsTrait=true` ⇒ 官方用圆形 `passive_trait_backround`；
 *   · resist = `passiveSkillType="Resist"` 且 id 不含 `"all"` ⇒ 官方用 `resist_shield`。
 * 两者互斥，trait 优先。`resist` 为 null 表示档未到，调用方退回旧的前缀判断。
 */
let TraitPassiveSkillIds = new Set([
    'resist_all_attack_effects',
    'resist_all_defense_effects'
]);
let ResistPassiveSkillIds = null;

/**
 * 官方动态伤害重算：`floor(攻击 × 分子 / (1000 × 分母)) × 回合`。
 * 用整数取模而不是浮点除法：整点值（`攻击×分子` 正好被 `1000×分母` 整除）在浮点下可能算成
 * `x.9999999996`，`Math.floor` 会少 1。攻击链里 `分母` 来自递增伤害的 `Σw`，普通千分比是 1。
 */
function applyDynSpec(attack, num, den, turns) {
    const a = (attack || 0) * (num || 0);
    const b = 1000 * (den || 1);
    return Math.trunc((a - (a % b)) / b) * (turns || 1);
}

/**
 * 复合动态伤害：`terms` = `[[分子, 分母, 回合, 缩放分子, 缩放分母, 重复次数], …]`。
 * 每项 = `floor(floor(攻击×分子/(1000×分母))×缩放分子/缩放分母)×回合×重复次数`，再求和。
 * 用于单系数表达不了的官方口径：共振/荒野的二次缩放、上限=基础+每段×段数、复合 DoT 上限
 * （两次取整合并成一次必然在某些攻击值上差 1）。全程整数取模，避免浮点临界差 1。
 */
function applyDynTerms(attack, terms) {
    let total = 0;
    (terms || []).forEach(t => {
        const n = t[0] || 0, d = t[1] || 1, tu = t[2] || 1, sn = t[3] || 1, sd = t[4] || 1, k = t[5] || 1;
        if (!n) return;
        const a = (attack || 0) * n, b = 1000 * d;
        let per = Math.trunc((a - (a % b)) / b);
        if (sn !== 1 || sd !== 1) {
            const x = per * sn, y = sd;
            per = Math.trunc((x - (x % y)) / y);
        }
        total += per * tu * k;
    });
    return total;
}

async function loadData(lang) {
    // ⚠ 名字与技能名一律按**当前界面语言**。
    try {
        // ① 语言表（i18n + 各词表 + 排序表）与 ② 数据档互不依赖 ⇒ **并行发起**。
        //    串行时两段网络各付一轮 RTT+带宽（移动端实测多花一整段）；
        //    组装要用 Lang.t()，故处理仍等语言表就绪，只是下载提前重叠。
        const langReady = Lang.loadAll(lang);
        const dataReady = Promise.all([
            fetch(av('data/hero_order.json')),
            fetch(av('data/characters.json')),
            fetch(av('data/heroes_skill_types.json')),
            fetch(av('data/source_info.json')),
            fetch(av('langs_json/heroes_name_en.json')).catch(() => null),
            fetch(av('data/costume_bonuses.json')).catch(() => null),
            // 动态伤害的 (分子,分母,回合) 参数表（语言无关）；允许缺失 ⇒ 退回比例式
            fetch(av('data/heroes_dynamic.json')).catch(() => null),
            // 平衡正文那批数值的同款参数表；允许缺失
            fetch(av('data/heroes_dynamic_balanced.json')).catch(() => null),
            // 被动图标映射（语言无关，随数据档一起取）
            fetch(av('data/PassiveSkillIconCollection.json')).catch(() => null),
            // 被动图标底层标记（语言无关；缺失时 trait 用内置兜底、resist 退回前缀判断）
            fetch(av('data/PassiveSkillIconFlags.json')).catch(() => null)
        ]);
        // 语言表先失败时数据档的 reject 没人接 ⇒ 挂个空 catch 防 unhandledrejection（await 处仍会正常抛）
        dataReady.catch(() => {});
        await langReady;
        // i18n 就绪 ⇒ 立刻套静态文案，不等数据档：头部 H1 是 LCP 元素，
        // 等 characters.json 落地再改写会把 LCP 拖到数据加载之后。
        if (typeof applyLanguage === 'function') applyLanguage(lang);

        // ② 技能正文档：**启动时不发起**（2.6~4MB/语言，不进关键路径、不抢首屏带宽），
        //    首屏渲染后 main.js 在 idle 时低优先级发起；详情/深链接提前调用则立即发起。
        _skillsLang = lang;
        _skillsGen++;
        _skillsPromise = null;
        _balSkillsPromise = null;
        _skillsHydrated = false;
        _skillsEnsure = null;           // memo 与新档同生命周期（见上面的声明处注释）

        const [orderRes, charsRes, typesRes, srcRes, enNameRes, costumeRes, dynRes, dynBalRes, iconMapRes, flagsRes] = await dataReady;
        const orderDoc = await orderRes.json();
        const charsDoc = await charsRes.json();
        const typesDoc = await typesRes.json();
        // 官方平衡更新总开关：角色属性档（启动时必读）里的 `__balanceUpdate` 即权威状态。
        // 未启用时**完全不请求** characters_balanced.json，省掉这次额外读取。
        const _balUpdate = (charsDoc && charsDoc.__balanceUpdate) || {};
        state.balanceEnabled = _balUpdate.enabled === true && _balUpdate.activeEntryFound === true;
        state.balanceActiveIds = Array.isArray(_balUpdate.activeBalancedHeroIds)
            ? new Set(_balUpdate.activeBalancedHeroIds.filter(x => typeof x === 'string'))
            : null;
        if (!state.balanceEnabled) state.temporaryBalancedHeroes = false;
        // 平衡版角色定义（第二表完整定义，`heroes` 按 id 键）：只有启用时才值得读。
        let charBal = null;
        if (state.balanceEnabled) {
            const charBalRes = await fetch(av('data/characters_balanced.json')).catch(() => null);
            charBal = (charBalRes && charBalRes.ok) ? await charBalRes.json() : null;
        }
        const srcDoc = await srcRes.json();
        const skills = {};              // 正文延后由 hydrateSkills 补齐
        const enNames = enNameRes ? await enNameRes.json() : {};   // 供 `hero.english_name` 用
        const costumeBonuses = costumeRes ? await costumeRes.json() : {};
        // ⚠ 404 不会 reject（fetch 只在网络错误时 reject）⇒ 必须看 `.ok`，否则会把错误页当 JSON 解析而抛错
        const balSkills = null;         // 平衡正文同样延后补齐
        HERO_DYNAMIC_PARAMS = (dynRes && dynRes.ok) ? await dynRes.json() : null;
        HERO_DYNAMIC_PARAMS_BALANCED = (dynBalRes && dynBalRes.ok) ? await dynBalRes.json() : null;
        if (iconMapRes && iconMapRes.ok) {
            PassiveSkillIconCollection = await iconMapRes.json();
        } else {
            // 取失败只会让被动图标全部不渲染（不是报错），必须留一行日志，别静默当成"这些被动本来就没图标"
            console.warn('[utils] data/PassiveSkillIconCollection.json 未取到，被动图标将全部缺省',
                iconMapRes ? iconMapRes.status : 'fetch 失败');
            PassiveSkillIconCollection = {};
        }
        if (flagsRes && flagsRes.ok) {
            const _flags = await flagsRes.json();
            const _ids = (v) => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : []);
            TraitPassiveSkillIds = new Set(_ids(_flags && _flags.trait));
            ResistPassiveSkillIds = new Set(_ids(_flags && _flags.resist));
        } else {
            // 旧缓存没有这份档：trait 用内置兜底，resist 交给 render.js 的前缀兜底
            console.warn('[utils] data/PassiveSkillIconFlags.json 未取到，resist 底层退回前缀判断',
                flagsRes ? flagsRes.status : 'fetch 失败');
        }

        // ③ family → source
        const fam2src = {};
        for (const sid in srcDoc) {
            for (const f of (srcDoc[sid] || [])) if (!(f in fam2src)) fam2src[f] = sid;
        }
        fam2src['classic'] = 'season1';

        // ④ 组装（严格按 hero_order 的下标顺序；表外的新英雄追加到末尾）
        const order = orderDoc.order || [];
        const heroes = charsDoc.charactersConfig.heroes || [];
        const byId = {};
        heroes.forEach(h => { byId[h.id] = h; });
        const seen = new Set(order);
        // 固定段以外的英雄：**运行时**按【日期 → 战力(低→高) → 英雄ID】升序追加
        // （配置里只保留固定段 1953，后续序号运行时自动算）
        const restIds = heroes.map(h => h.id).filter(x => !seen.has(x));
        restIds.sort((a, b) => _cmpAutoOrder(byId[a], byId[b]));
        const ids = order.filter(x => byId[x]).concat(restIds);

        // 服装槽位：同父英雄下按发布日期顺序编 1/2…
        const costumeOrd = {};
        heroes.filter(h => h.parentHeroId).sort((a, b) =>
            String(a.canBeReceivedDate || '').localeCompare(String(b.canBeReceivedDate || '')) ||
            a.id.localeCompare(b.id)
        ).forEach(h => {
            const p = h.parentHeroId;
            costumeOrd[p] = (costumeOrd[p] || 0) + 1;
            costumeOrd[h.id] = costumeOrd[p];
        });

        const list = [];
        const familyValues = {};
        // 有服装的本体英雄 id 集合（本体也要显示「服装奖励」选择器）
        const _parentIds = new Set();
        heroes.forEach(h => { if (h.parentHeroId) _parentIds.add(h.parentHeroId); });
        ids.forEach((hid, idx) => {
            const c = byId[hid];
            if (!c) return;
            const st = (skills[hid] && skills[hid][0]) || {};
            const s = computeHeroStats(c);
            const elementId = String(c.element || '').toLowerCase();
            const classId = String(c.classType || '').toLowerCase();
            const speedId = c.manaSpeedId || '';
            const aetherId = c.aetherGift || '';
            // 家族 id 归一化：`zodiac_dragon` / `zodiac_rat` … **一律并入 `zodiac`**
            //（它们本来就是同一个"农历生肖"家族下的生肖变体）
            const famId = (c.family || '').startsWith('zodiac') ? 'zodiac' : (c.family || '');
            const srcId = fam2src[famId] || '';
            const isCostume = !!c.parentHeroId;
            // ── 服装奖励（`data/costume_bonuses.json`）──
            // 只有**服装英雄**（有 parentHeroId）才有；规则取**父英雄**的 `costumeBonusesId`
            // 表按「每套 stages 阶连续」排布 ⇒ 套数 = len//stages，stages = 3(≤3★) / 4(≥4★)。
            // `costumeListSets` = **该英雄自身的服装顺序**（同父英雄下按发布日期编 1/2/…）——
            //   列表属性用它才能复现"英雄发布当时"的属性；
            //   详情页则用"服装奖励"下拉选的值（默认最多套）。
            const _cbRarity = c.rarity || 5;
            const _cbStages = (_cbRarity >= 4) ? 4 : 3;
            let _cbLevels = null, _cbMax = 0;
            // 取表用的 id：**服装英雄看父英雄**；**本体英雄看自己** —— 
            //   "只要本体存在服装，本体英雄也显示切换服装加成的图标"（`_parentIds` 见上面）。
            if (isCostume || _parentIds.has(hid)) {
                const _owner = isCostume ? (byId[c.parentHeroId] || {}) : c;
                const _rule = costumeBonuses[_owner.costumeBonusesId];
                const _sb = (_rule && Array.isArray(_rule.statBonuses)) ? _rule.statBonuses : null;
                const _bl = (_sb && _cbRarity <= _sb.length) ? ((_sb[_cbRarity - 1] || {}).bonusLevels) : null;
                if (Array.isArray(_bl) && _bl.length) {
                    _cbLevels = _bl;
                    _cbMax = Math.max(1, Math.floor(_bl.length / _cbStages));
                }
            }
            // ⚠ **列表口径只有服装英雄吃服装奖励**（本体不吃）—— 与旧数据一致；
            //   本体英雄的 `_cbLevels` 只给详情页的「服装奖励」选择器用。
            const _cbListSets = (isCostume && _cbLevels) ? Math.min(costumeOrd[hid] || 1, _cbMax) : 0;
            // 服装奖励被动的 id 集合（展示时要把它们留在普通被动**下面**）：
            //   ① 本行配置的 `costumeBonusPassiveSkillIds`；
            //   ② **从第一套服装继承**的那类 —— 本行没有该字段，但生成档 `heroes_skills_<码>.json` 的
            //     `passiveSkills` 比本行配置多出来的那几条就是它（追加在尾部）。
            //   ② 与"`extra_` 前缀"口径等价（`extra_` 从不出现在非服装英雄身上）。
            // ⚠ ②要靠生成档 ⇒ 这里**算不了**（正文是首屏之后才补齐的，见 `hydrateSkills`）：
            //   此刻只写①，②由 `hydrateSkills` / `reloadLanguageData` 拿到生成档后补上。
            const _pidOf = x => (x && typeof x === 'object' ? (x.id || '') : String(x || ''));
            const _cfgPids = (c.passiveSkills || []).map(_pidOf).filter(Boolean);
            const _bonusIds = Array.from(new Set((c.costumeBonusPassiveSkillIds || []).map(_pidOf).filter(Boolean)));
            const hero = {
                heroId: hid,
                specialId: c.specialId || '',
                // 服装英雄自带的 specialId 基本没有图标
                // ⇒ 技能图标回退到**本体英雄**的 specialId（服装英雄的技能图标用父英雄的）。
                parent_specialId: isCostume ? ((byId[c.parentHeroId] || {}).specialId || '') : '',
                rarity: c.rarity,
                family: famId,
                parentHeroId: c.parentHeroId || null,
                costume_id: isCostume ? _costumeSlot(hid, costumeOrd[hid] || 1) : 0,
                costumeBonusLevels: _cbLevels,
                // ⚠ 这条必须往下传：`data/heroes_skills_<码>.json` 里的 `passiveSkills` 是
                //   "普通被动 + 服装奖励被动"**合并后**的数组 ⇒ 展示要按组逆序就得知道哪些 id 属于服装奖励
                //   （含"从第一套服装继承"那种本行没字段的，由 `hydrateSkills` 用 `_cfgPassiveIds` 做差集补上）。
                costumeBonusPassiveSkillIds: _bonusIds,
                _cfgPassiveIds: _cfgPids,
                // 名字搜索的「技能 ID」池：本行特殊技能 + 被动技能 + 服装奖励被动。
                // ⚠ 服装英雄也有**自己的** `specialId`（与本体不同）⇒ 只用本行的，不回退 `parent_specialId`，
                //   否则搜本体的技能 ID 会把它的服装一起搜出来。ID 与语言无关 ⇒ 首屏即可用；
                //   正文补齐后由 `mergeCostumeBonusPassiveIds()` 把「从第一套服装继承」的被动 id 补进来。
                skillIdPool: [c.specialId || '']
                    .concat(_cfgPids, _bonusIds).filter(Boolean).join(' ').toLowerCase(),
                costumeStages: _cbStages,
                costumeMaxSets: _cbMax,
                costumeListSets: _cbListSets,
                sourceId: srcId,
                // 官方 `origin`（CovenantSummon / Goblin / Season1 …）。奖池补充配置的
                // `includedOrigins`/`excludedOrigins` 抄的是官方值；`sourceId` 是站点归并后的
                // 粗分类（construct→covenant、goblin→goblinvillage），按它匹配会整桶落空。
                originId: c.origin || '',
                source: Lang.t('source', srcId),
                elementId: elementId, element: Lang.t('element', elementId),
                classId: classId, class: Lang.t('class', classId),
                speedId: speedId, speed: Lang.t('speed', speedId),
                aetherPowerId: aetherId, AetherPower: Lang.t('aether_power', aetherId),
                name: _tPrefix('heroes_name', hid),
                fancy_name: _tPrefix('heroes_name_fancy', hid),
                skill: Lang.t('skill_name', c.specialId || ''),
                'Release date': (c.canBeReceivedDate || '').slice(0, 10),
                releaseDate: c.canBeReceivedDate || '',
                effects: (st.skills && st.skills[0] && st.skills[0].lines) || [],
                passives: (st.passiveSkills || []).map(x => x.text).filter(Boolean),
                passiveSkills: st.passiveSkills || [],
                // 被动筛选的文本池 = **正文 + 标题**（被动搜索也要能搜到标题；
                // 详情页点被动名"一键快速搜索"用的就是这个池子）
                passivesSearchPool: (st.passiveSkills || []).reduce((a, x) => {
                    if (x && x.text) a.push(x.text);
                    if (x && x.title) a.push(x.title);
                    return a;
                }, []),
                familyBonus: st.familyBonus || [],
                // 平衡数据（官方第二表）——**差异档**：只含与常规不同的节；无平衡数据为 null
                _balanced: balancedFieldsFrom(balSkills, hid),
                // 第二表完整定义（若有）：切"平衡属性"时按它算三围/战力，比"差异字段拼基底"更稳
                _balancedDef: (charBal && charBal.heroes && charBal.heroes[hid]) || undefined,
                // 三围基底：切换"平衡属性"时与 `_balanced.stats` 合并后重算（computeHeroStats 只用这 4 个字段）
                _baseStats: {
                    rarity: c.rarity, baseAttack: c.baseAttack,
                    baseDefense: c.baseDefense, baseHealth: c.baseHealth
                },
                skill_types: typesDoc[hid] || {},
                originalIndex: idx,
                // `hidden` = **运行时动态判定**（`isHiddenHero`：2200 年 / trainer|guestip|temp1），
                //   `showHiddenHeroes` 可切回来；`excluded` = **id 关键字硬排除**——任何情况下都不展示。
                hidden: isHiddenHero(c),
                excluded: isExcludedById(hid),
                attack: s.attack, defense: s.defense, health: s.health, power: s.power,
                lb1: s.lb1, lb2: s.lb2
            };
            // 英文名（收藏/分享/图标等沿用；最长前缀匹配）
            // ⚠ 同样按 id 自身长度递减查，别 Object.keys().filter(startsWith) —— 那是
            //   每只英雄扫一遍整张表（2000+×N，启动长任务的另一半）。
            let en = '';
            for (let k = hid.length; k > 0; k--) {
                const cand = enNames[hid.slice(0, k)];
                if (cand !== undefined) { en = cand; break; }
            }
            hero.english_name = en || hid;
            // 平衡数据：开关初始全关 + 记下"常规版"基线（切换时按节取 `_balanced` / 这里的值）
            hero._balancedOn = {};
            hero._normalSnapshot = {
                effects: hero.effects, passiveSkills: hero.passiveSkills, familyBonus: hero.familyBonus,
                attack: hero.attack, defense: hero.defense, health: hero.health,
                power: hero.power, lb1: hero.lb1, lb2: hero.lb2
            };
            // 官方启用平衡数据时，详情页默认展示平衡版；关闭状态由用户点击切换。
            defaultBalancedSections(hero);
            if (hero._balanced && typeof applyBalancedSections === 'function') applyBalancedSections(hero);
            list.push(hero);
            if (!(hero.family in familyValues)) familyValues[hero.family] = Lang.t('family', hero.family);
        });

        state.allHeroes = list;
        // 官方角色定义（heroes 数组 + balancedHeroes）：抽奖引擎直接消费这份。
        state.charactersConfig = charsDoc.charactersConfig;
        // 抽奖等按需视图可能比英雄数据先打开：广播数据就绪，让它们重算奖池子集并刷新列表。
        window.dispatchEvent(new Event('heroes-data-ready'));
        state.families_bonus = [];            // 家族加成改由每个英雄的 familyBonus 提供
        state.family_values = familyValues;   // getDisplayName(family/source) 用
        return true;
    } catch (error) {
        console.error("加载或解析数据文件失败:", error);
        const resultsWrapper = document.getElementById('results-wrapper');
        if (resultsWrapper) {
            resultsWrapper.innerHTML = `<p style='color: var(--md-sys-color-error); font-weight: bold;'>错误：加载数据失败。请检查控制台获取详细信息。</p>`;
        }
        const pageLoader = document.getElementById('page-loader-overlay');
        if (pageLoader) pageLoader.classList.add('hidden');
        return false;
    }
}

/**
 * 把「生成档比本行配置多出来的被动」并进 `hero.costumeBonusPassiveSkillIds`。
 * 这些多出来的就是**从第一套服装继承**的服装奖励 —— 本行配置没有 `costumeBonusPassiveSkillIds`
 * 字段，但生成档的 `passiveSkills` 把它们追加在尾部。
 * ⚠ 生成档是首屏之后才补齐的 ⇒ 只能在两条补齐路径里调（`hydrateSkills` / `reloadLanguageData`）。
 * Set 并集 ⇒ 重复调用幂等。
 */
function mergeCostumeBonusPassiveIds(hero) {
    const _id = x => (x && typeof x === 'object' ? (x.id || '') : String(x || ''));
    const gen = (hero.passiveSkills || []).map(_id).filter(Boolean);
    const cfg = hero._cfgPassiveIds || [];
    hero.costumeBonusPassiveSkillIds = Array.from(new Set(
        (hero.costumeBonusPassiveSkillIds || []).concat(gen.filter(id => cfg.indexOf(id) < 0))));
    // 技能 ID 池同步补齐（名字搜索用）：生成档里「继承来的」被动只有到这里才知道。
    // 仍保留配置里的 `_cfgPassiveIds`：生成档可能缺某些没有正文的被动。
    // ⚠ 特殊技能只取本行的 `specialId` —— 服装有自己的技能 ID，回退本体会让搜索串味。
    const pool = [hero.specialId || ''].concat(hero._cfgPassiveIds || []);
    (hero.passiveSkills || []).forEach(x => { const id = _id(x); if (id) pool.push(id); });
    (hero.costumeBonusPassiveSkillIds || []).forEach(x => { if (x) pool.push(x); });
    hero.skillIdPool = Array.from(new Set(pool.filter(Boolean))).join(' ').toLowerCase();
}

/**
 * 把「技能正文 + 平衡数据」补进英雄对象（延后加载的第二阶段）。
 *
 * 这两档合计 2.6~4MB/语言，只有**详情弹窗**与**高级筛选（技能/被动文本）**需要；
 * 首屏表格不需要 ⇒ 启动时不发起，首屏渲染完 idle 时（或详情/深链接提前调用时）
 * 才由 `startSkillsFetch()` 发请求、`ensureSkillsLoaded()` 补齐。
 * @param {object} skills - `heroes_skills_<码>.json` 解析结果
 * @param {object|null} balSkills - `heroes_skills_balanced_<码>.json` 解析结果（可为 null）
 */
function hydrateSkills(skills, balSkills) {
    (state.allHeroes || []).forEach(hero => {
        const hid = hero.heroId;
        const st = (skills && skills[hid] && skills[hid][0]) || {};
        hero.effects = (st.skills && st.skills[0] && st.skills[0].lines) || [];
        hero.passiveSkills = st.passiveSkills || [];
        hero.passives = (st.passiveSkills || []).map(x => x.text).filter(Boolean);
        // 被动筛选文本池 = 正文 + 标题（与 loadData / reloadLanguageData 同口径）
        hero.passivesSearchPool = (st.passiveSkills || []).reduce((a, x) => {
            if (x && x.text) a.push(x.text);
            if (x && x.title) a.push(x.title);
            return a;
        }, []);
        hero.familyBonus = st.familyBonus || [];
        hero._balanced = balancedFieldsFrom(balSkills, hid);
        mergeCostumeBonusPassiveIds(hero);
        // 基线快照必须按**补齐后**的值重建 —— 否则「切换平衡数据」会把技能正文回退成空
        hero._normalSnapshot = {
            effects: hero.effects, passiveSkills: hero.passiveSkills, familyBonus: hero.familyBonus,
            attack: hero.attack, defense: hero.defense, health: hero.health,
            power: hero.power, lb1: hero.lb1, lb2: hero.lb2
        };
        // 正文补齐后若该英雄有官方平衡数据，默认切成平衡版（详情页默认展示平衡数据）。
        defaultBalancedSections(hero);
        if (hero._balanced && typeof applyBalancedSections === 'function') applyBalancedSections(hero);
        // DoT 缓存依赖 `hero.effects`（技能正文）：正文补齐/换语言后旧缓存作废。
        // 不在此批量重算 —— 点开该英雄时 renderDetailsInModal 按需算（含正打开的弹窗重渲染）。
        if (hero.dynamicDoTEffects) hero.dynamicDoTEffects = undefined;
    });
}

/**
 * 发起技能正文档请求（幂等）：idle 背景补齐传 'low'，用户正在等的路径不传（默认优先级）。
 * 已水合（含切语言时 reloadLanguageData 同步补齐）或未知语言时不发。
 */
function startSkillsFetch(priority) {
    if (_skillsPromise || _skillsHydrated || !_skillsLang) return;
    const opt = priority ? { priority } : undefined;
    _skillsPromise = fetch(av('data/heroes_skills_' + _skillsLang + '.json'), opt);
    // 官方未启用平衡更新时，不拉平衡正文档：既省带宽，也确保 `_balanced` 为空，
    // 详情页不会出现可切换的“平衡数据”按钮。
    _balSkillsPromise = state.balanceEnabled
        ? fetch(av('data/heroes_skills_balanced_' + _skillsLang + '.json'), opt).catch(() => null)
        : Promise.resolve(null);
}

/**
 * 首屏渲染后调用：把延后加载的技能正文补齐。
 * ⚠ **并发调用必须等到同一份工作完成**，不能"第二个调用者立刻返回"：
 *   不能把"已补齐"和"正在补齐"混成一个标志（进函数就把 `_skillsHydrated` 置 true），
 *   否则 `openDetailsModal()` 的 `await ensureSkillsLoaded()` 变成**空枪**，立刻拿到 false 就去渲染
 *   ⇒ 详情的特殊/被动技能与家族加成全空（`?view=` 分享链接与所有点击进详情的路径）。
 * @param {string} [priority] - 传给 fetch 的优先级；背景补齐用 'low'，用户等待的路径省略。
 * @returns {Promise<boolean>} 是否**由本次调用完成补齐**（已补齐或已放弃时返回 false；
 *          失败会留下控制台日志，详情缺文本但不影响首屏）
 */
function ensureSkillsLoaded(priority) {
    if (_skillsHydrated) return Promise.resolve(false);
    startSkillsFetch(priority);
    if (!_skillsPromise) return Promise.resolve(false);
    if (!_skillsEnsure) {
        const gen = _skillsGen;
        _skillsEnsure = (async () => {
            try {
                const [sRes, bRes] = await Promise.all([_skillsPromise, _balSkillsPromise]);
                // 下载期间换了语言/重载 ⇒ 旧语言正文作废（新世代有自己的补齐路径）
                if (gen !== _skillsGen) return false;
                // ⚠ 404 不会 reject ⇒ 必须看 `.ok`；主档不判的话 404 会抛"JSON 解析错"，
                //   日志看不出是文件缺失，详情静默空壳
                if (!sRes.ok) throw new Error(`技能正文档 HTTP ${sRes.status}：${sRes.url}`);
                const skills = await sRes.json();
                const balSkills = (bRes && bRes.ok) ? await bRes.json() : null;
                hydrateSkills(skills, balSkills);
                _skillsHydrated = true;             // 只有真补齐了才置位
                return true;
            } catch (e) {
                console.error('技能正文延后加载失败：', e);
                return false;
            }
        })();
    }
    return _skillsEnsure;
}

/**
 * 补齐延后词表（skill_name/heroes_name_fancy/family_title/lottery_title/highlight）。
 * hero.skill/fancy_name 在组装时表未到 ⇒ 落的是 ID 回退值，表落地后就地重写；
 * family_title/highlight/lottery_title 是渲染时查 Lang.get ⇒ 无需重写。
 * @param {string} [priority] - 背景补齐传 'low'，用户等待的路径省略。
 */
function ensureDeferredTables(priority) {
    if (typeof Lang === 'undefined' || !Lang.ensureDeferred) return Promise.resolve(false);
    return Lang.ensureDeferred(priority).then(function (ok) {
        if (!ok) return false;
        (state.allHeroes || []).forEach(function (hero) {
            hero.fancy_name = _tPrefix('heroes_name_fancy', hero.heroId);
            hero.skill = Lang.t('skill_name', hero.specialId || '');
        });
        return true;
    });
}

/**
 * 根据颜色名称获取对应的辉光边框CSS类名。
 * @param {string} colorName - 颜色名称 (如 '红', 'blue')。
 * @returns {string} CSS类名 (如 'red-glow-border')。
 */
// 入参就是**颜色规范 ID**（red/blue/green/yellow/purple）
const getColorGlowClass = (elementId) => {
    return elementId ? `${elementId}-glow-border` : '';
};

/**
 * 根据颜色名称获取对应的十六进制颜色代码。
 * @param {string} colorName - 颜色名称。
 * @returns {string} 十六进制颜色代码。
 */
const getColorHex = (colorName) => {
    const colorMap = {
        'red': '#ff7a4c',
        'blue': '#41d8fe',
        'green': '#70e92f',
        'yellow': '#f2e33a',
        'purple': '#e290ff',
    };
    const key = String(colorName || '').toLowerCase();
    return colorMap[key] ? colorMap[key] : 'inherit';
};

/**
 * 根据英雄颜色返回对应的亮色到标准色的CSS线性渐变背景。
 * @param {string} colorName - 英雄的颜色名称。
 * @returns {string} CSS background 字符串。
 */
function getHeroColorLightGradient(colorName) {
    const colorMap = {
        'red': { light: '#ef8b38', standard: '#660610' },
        'blue': { light: '#83e2f6', standard: '#113159' },
        'green': { light: '#b4e48b', standard: '#175b07' },
        'yellow': { light: '#e6e402', standard: '#725404' },
        'purple': { light: '#c177c3', standard: '#491b4c' }
    };
    const key = String(colorName || '').toLowerCase();
    const colors = colorMap[key];
    return colors ? `linear-gradient(to bottom, ${colors.standard} 0%, ${colors.light} 100%)` : 'none';
}

/**
 * 根据英雄星级、突破和天赋等级生成段位图标的完整HTML。
 * @param {object} hero - 英雄对象。
 * @param {string} lbSetting - 当前的突破设置 ('none', 'lb1', 'lb2')。
 * @param {string} talentSetting - 当前的天赋设置 ('none', 'talent20', 'talent25')。
 * @param {number} nodeCount - 当前已激活的天赋节点数量。
 * @returns {string} 包含所有段位元素的HTML字符串。
 */
function generateRankHtml(hero, lbSetting, talentSetting, nodeCount = 0) {
    if (!hero || !hero.rarity) return '';

    let ascensionLevels = 0;
    if (hero.rarity === 1) ascensionLevels = 2;
    else if (hero.rarity === 2 || hero.rarity === 3) ascensionLevels = 3;
    else if (hero.rarity >= 4) ascensionLevels = 4;

    if (ascensionLevels === 0) return '';

    let lbCount = 0;
    if (lbSetting === 'lb1') lbCount = 1;
    else if (lbSetting === 'lb2') lbCount = 2;

    let barsHtml = '';
    for (let i = 0; i < ascensionLevels; i++) {
        const isLimitBreakBar = i < lbCount;
        const barImage = isLimitBreakBar ? 'ascension_bar_limitbreak.webp' : 'ascension_bar.webp';
        barsHtml += `<img loading="lazy" src="imgs/other/${barImage}" decoding="async" class="ascension-bar" alt="ascension bar">`;
    }

    let talentNodeHtml = '';
    // 使用传入的实际节点数量 nodeCount
    const talentCount = nodeCount;

    if (talentCount > 0) {
        // 判断使用哪个图标，并显示实际的天赋点数
        const nodeImage = talentCount >= 21 ? 'node_master.webp' : 'node.webp';
        talentNodeHtml = `
            <div class="talent-node-container">
                <img loading="lazy" src="imgs/talents/${nodeImage}" decoding="async" class="talent-node-image" alt="talent node">
                <span class="talent-node-text">${talentCount}</span>
            </div>
        `;
    }

    return `<div class="hero-avatar-rank-container">${barsHtml}${talentNodeHtml}</div>`;
}


// 用于保存原始 console 方法的全局对象
const _originalConsole = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug,
};

// 空函数，用于“静音”console
const _emptyFunc = () => { };

/**
 * 全局切换所有 console 日志记录的开关
 * @param {boolean} enable - true为开启日志, false为关闭日志
 */
function toggleConsoleLogging(enable) {
    if (enable) {
        // 开启日志: 恢复所有原始的 console 方法
        console.log = _originalConsole.log;
        console.warn = _originalConsole.warn;
        console.error = _originalConsole.error;
        console.info = _originalConsole.info;
        console.debug = _originalConsole.debug;
        //console.log("日志记录功能已开启。");
    } else {
        // 关闭日志: 将所有 console 方法替换为空函数
        //console.log("日志记录功能已关闭。");
        console.log = _emptyFunc;
        console.warn = _emptyFunc;
        console.error = _emptyFunc;
        console.info = _emptyFunc;
        console.debug = _emptyFunc;
    }
}

/**
 * 预加载一组指定的静态资源（图片、音频），让浏览器提前缓存它们
 * @param {string[]} assetUrls - 要预加载的资源URL数组
 */
function preloadAssets(assetUrls) {
    if (!Array.isArray(assetUrls)) {
        console.error("preloadAssets: 提供的参数不是一个数组。");
        return;
    }

    assetUrls.forEach(url => {
        try {
            const fileExtension = url.split('.').pop().toLowerCase();

            // 根据文件扩展名判断是图片还是音频
            if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(fileExtension)) {
                const img = new Image();
                img.src = url;
            } else if (['mp3', 'wav', 'ogg'].includes(fileExtension)) {
                const audio = new Audio();
                audio.preload = 'auto'; // 设置为自动预加载
                audio.src = url;
            }
        } catch (e) {
            console.warn(`预加载资源失败: ${url}`, e);
        }
    });
}

/**
 * 站点语言 → BCP 47 区域码（只有简繁中文要映射，其余语言码本身就是 BCP 47）。
 * 末尾统一加 `-u-nu-latn`：日期**一律用 0-9 阿拉伯数字**，
 * 免得 `ar` 等区域默认吐阿拉伯-印度数字（游戏数据站统一西文数字更好读）。
 */
const DATE_LOCALE_BY_LANG = { cn: 'zh-CN', tc: 'zh-TW' };
function siteDateLocale() {
    const lang = (typeof state !== 'undefined' && state && state.currentLang)
        ? String(state.currentLang) : '';
    const base = DATE_LOCALE_BY_LANG[lang] || lang;
    return base ? (base + '-u-nu-latn') : undefined;
}

/**
 * 将 "YYYY-MM-DD" 格式的日期字符串格式化为**站点当前语言**的日期写法。
 * 例：cn `2026/12/01`、da/de/ru `01.12.2026`、en `12/01/2026`、sv `2026-12-01`。
 * @param {string} dateString - "YYYY-MM-DD" 格式的日期字符串。
 * @returns {string} 本地化格式的日期字符串，或原始字符串（如果格式无效）。
 */
function formatLocalDate(dateString) {
    // 检查输入是否为有效的 "YYYY-MM-DD" 格式
    if (!dateString || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
        return dateString; // 如果格式不符或为空，直接返回原始值
    }

    try {
        // 拆分字符串以避免因时区问题导致的日期偏差
        const parts = dateString.split('-');
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1; // 月份在JavaScript中是从0开始的
        const day = parseInt(parts[2], 10);
        const date = new Date(year, month, day);

        return date.toLocaleDateString(siteDateLocale(), {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        });
    } catch (e) {
        console.error("日期格式化失败:", dateString, e);
        return dateString; // 如果发生错误，返回原始字符串
    }
}

/**
 * 把所有"按语言格式化"的日期重画一遍 —— 语言切换后调用。
 * 覆盖：高级筛选页四个活动日期 + 已打开详情页里的发布日期（`[data-release-date]`）。
 */
function refreshLocalizedDates() {
    const setText = (id, iso) => {
        const el = document.getElementById(id);
        if (el && iso) el.textContent = formatLocalDate(iso);
    };
    // 高级筛选页：英雄学院（今天）/ 一键满级 / 购买服装 / 灵魂交换
    setText('hero-academy-date-display', new Date().toISOString().split('T')[0]);
    if (typeof oneClickMaxDate !== 'undefined') setText('one-click-max-date-display', oneClickMaxDate);
    if (typeof purchaseCostumeDate !== 'undefined') setText('purchase-costume-date-display', purchaseCostumeDate);
    if (typeof soulExchange !== 'undefined' && soulExchange && soulExchange.Date) {
        setText('soul-exchange-date-display', soulExchange.Date);
    }
    // 详情页：发布日期那份（头像下 / 名字下各一份，同一个 data 属性）
    // ⚠ 日期两侧可能有「本体 / 服装」切换箭头 ⇒ 只改文字节点，别用 textContent 把按钮冲掉
    document.querySelectorAll('[data-release-date]').forEach(function (n) {
        const iso = n.getAttribute('data-release-date');
        if (!iso) return;
        const text = '📅 ' + formatLocalDate(iso);
        const textEl = n.querySelector('.modal-release-date-text');
        if (textEl) textEl.textContent = text;
        else n.textContent = text;
    });
}
