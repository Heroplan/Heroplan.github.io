/* langs.js —— 语言/数据访问层。
 *
 * 设计口径：
 *   ① 数据里一律存 **ID**（element/rarity/class/speed/aetherGift/family/source/specialId…），
 *      显示时才查 `langs_json/<表>_<码>.json` 翻译；
 *   ② **先排序后翻译** —— 排序用语言无关的 `data/sort_order.json`（ID 顺序）；
 *   ③ i18n 拆到 `langs_json/i18n_<码>.json`；切语言时 `loadAll()` 再调一次即可（**无需整页重载**，
 *      见 `ui.js::changeLanguage`；表按文件缓存 ⇒ 切回已加载过的语言是纯内存操作）。
 *
 * 用法：
 *   await Lang.loadAll(state.currentLang);   // 启动时一次
 *   Lang.t('element', 'red')                   // → "烈火"
 *   Lang.t('skill_name', hero.specialId)
 *   Lang.orderIndex('speed', hero.speedId)   // 排序键（语言无关）
 */
(function (global) {
    'use strict';

    // 预初始化：别处在 `loadAll()` 之前就会写 `i18n[state.currentLang]`
    global.i18n = global.i18n || {};

    var LANGS = ['cn', 'tc', 'en', 'ja', 'ko', 'ru', 'ar', 'da', 'nl', 'fi', 'fr', 'de',
                 'id', 'it', 'no', 'pl', 'pt', 'es', 'sv', 'tr'];

    // 单语言表（文件名前缀）
    var TABLES = ['heroes_name', 'heroes_name_fancy', 'skill_name', 'class', 'element', 'speed',
                  'aether_power', 'family_title', 'source', 'family', 'skill_types', 'costume_type',
                  'lottery_title', 'highlight'];

    // 首屏表格用不到的表：详情弹窗（skill_name/heroes_name_fancy/family_title/highlight）
    // 与抽奖视图（lottery_title）才消费 ⇒ 移出 loadAll 的 await，
    // 由 ensureDeferred() 在首屏后 idle（低优先级）或开详情/抽奖时按需取。
    var DEFERRED_TABLES = ['skill_name', 'heroes_name_fancy', 'family_title', 'lottery_title', 'highlight'];

    // ── 外部语言标签 → 站点语言码 ────────────────────────────────────────
    // 用途：`?hl=<标签>` 别名（`hl` 是 Google 的"界面语言"参数，属于事实标准；
    // 见 main.js 的 URL 参数解析）。也用于浏览器 `navigator.language` 之外的通用标签。
    // ⚠ **站点不支持的语言一律返回 `null`**（例如 `he` 希伯来语、`iw` 旧码）——
    //   调用方据此回落到 cookie / 浏览器语言，**不要**臆造一个不存在的语言码。
    var ALIAS = {
        // 中文：按**书写系统**优先（与 index.html 的 hreflang 用 zh-Hans / zh-Hant 一致）
        'zh-hans': 'cn', 'zh-cn': 'cn', 'zh-sg': 'cn', 'zh-my': 'cn',
        'zh-hant': 'tc', 'zh-tw': 'tc', 'zh-hk': 'tc', 'zh-mo': 'tc',
        'in': 'id',                 // 印尼语的旧代码（Google 仍可能发这个）
        'nb': 'no', 'nn': 'no',     // 挪威语的两种书面形式 → 站点统一用 no
        'pt-br': 'pt', 'pt-pt': 'pt',
        'he': null, 'iw': null      // 希伯来语：站点无此语言 ⇒ 明确返回 null
    };

    /**
     * 把外部语言标签归一化成站点语言码；不支持则返回 `null`。
     * `'zh-Hant'` → `'tc'`；`'ja-JP'` → `'ja'`；`'he'` → `null`。
     */
    function normalizeCode(tag) {
        if (!tag) return null;
        var t = String(tag).trim().toLowerCase();
        if (!t) return null;
        if (LANGS.indexOf(t) >= 0) return t;                                  // 直接命中站点码
        if (Object.prototype.hasOwnProperty.call(ALIAS, t)) return ALIAS[t];  // 显式别名（含 null）
        var base = t.split('-')[0];                                           // 只取主语言子标签
        return (base && LANGS.indexOf(base) >= 0) ? base : null;
    }

    /**
     * 从 URL 路径解析语言码：`/cn/`、`/cn`、`/cn/index.html` → `'cn'`；其余 → `null`。
     * 20 个语言版各有独立静态入口 `<码>/index.html`，
     * 路径里的语言是**最高优先级**的显式意图（压过 `?lang=`/cookie/浏览器）。
     * ⚠ 只认站点 20 码本身（路径目录只为这 20 码生成）；别名走 `?hl=`/normalizeCode，不在路径里认。
     */
    function langFromPath(pathname) {
        var m = /^\/([a-z]{2})(?:\/|\/index\.html)?$/.exec(String(pathname || ''));
        return (m && LANGS.indexOf(m[1]) >= 0) ? m[1] : null;
    }

    var _cache = {};        // 文件名 -> object（fetch 缓存，键含 .json）
    var _tables = {};       // 表名 -> object（**当前语言**的表，键不含 .json）
    var _i18n = null;       // 当前语言 UI 文案
    var _sortOrder = null;  // 语言无关排序表
    var _lang = null;       // 当前语言码（延后表落地时校验，防旧语言覆盖）
    var _deferredEnsure = null;  // 延后表"正在补齐"memo（与 loadAll 同生命周期）

    // 版本串来自 asset_ver.js 的 window.AV（每个文件的内容哈希，拼法见 utils.js::av）
    // ⇒ 未改动的表命中缓存、改动过的立刻失效；没有登记时 av() 自动退回 Date.now()。
    function getJSON(p, priority) {
        if (_cache[p]) return Promise.resolve(_cache[p]);
        // ⚠ URL 已按内容哈希变化，`cache: 'no-cache'` 强制复验只会白白多打一次请求
        return fetch(av(p), priority ? { priority: priority } : undefined)
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + p); return r.json(); })
            .then(function (j) { _cache[p] = j; return j; });
    }

    /** 语言页构建期把 i18n 字典整份内联进 HTML（`#i18n-inline`）⇒ 首屏不必再拉
     *  `langs_json/i18n_<码>.json`。只有 data-lang 与当前语言一致时才采用（切语言仍走 fetch）。 */
    function inlineDict(lang) {
        var el = (typeof document !== 'undefined') && document.getElementById('i18n-inline');
        if (!el || (el.getAttribute('data-lang') || '') !== lang) return null;
        try {
            var dict = JSON.parse(el.textContent || '{}');
            return (dict && typeof dict === 'object' && Object.keys(dict).length) ? dict : null;
        } catch (e) { return null; }
    }

    /** 只载 UI 字典（几十 KB / 语言页内联）并把 `i18n[lang]` 就位 —— 切语言时先做这一步，
     *  用户点完就能立刻换界面文案，不必等 heroes_name/skill_name/sort_order 那一堆表。
     *  随后 `loadAll()` 会重写 `global.i18n`（同语言同内容），不冲突。 */
    function loadI18n(lang) {
        var inl = inlineDict(lang);
        var p = inl ? Promise.resolve(inl)
                    : getJSON('langs_json/i18n_' + lang + '.json').catch(function () { return {}; });
        return p.then(function (dict) {
            var d = dict || {};
            var fns = (global.I18N_FUNCS || {})[lang];
            if (fns) for (var k in fns) d[k] = fns[k];
            global.i18n = global.i18n || {};
            global.i18n[lang] = d;
            return d;
        });
    }

    /** 只载「名词/属性」这类**首屏必需**表 + 排序表（不含 i18n、不含延后表）。
     *  切语言的分段加载用：界面文案（loadI18n）→ 英雄名/属性（本函数）→ 技能正文档（ensureSkillsLoaded）。 */
    function loadCore(lang) {
        _lang = lang;
        _deferredEnsure = null;
        var critical = TABLES.filter(function (t) { return DEFERRED_TABLES.indexOf(t) < 0; });
        var jobs = critical.map(function (t) { return getJSON('langs_json/' + t + '_' + lang + '.json').catch(function () { return {}; }); });
        jobs.push(getJSON('data/sort_order.json').catch(function () { return {}; }));
        return Promise.all(jobs).then(function (res) {
            _tables = {};
            critical.forEach(function (tb, i) { _tables[tb] = res[i] || {}; });
            DEFERRED_TABLES.forEach(function (tb) {
                var c = _cache['langs_json/' + tb + '_' + lang + '.json'];
                if (c) _tables[tb] = c;
            });
            _sortOrder = res[critical.length] || {};
            return true;
        });
    }

    /** 载入某语言的首屏必需表 + i18n + 排序表（启动时调一次；切换语言时再调一次即可无缝切换）。
     *  延后表（DEFERRED_TABLES）命中缓存则直接就位，否则留给 ensureDeferred() 补齐。 */
    function loadAll(lang) {
        _lang = lang;
        _deferredEnsure = null;
        var critical = TABLES.filter(function (t) { return DEFERRED_TABLES.indexOf(t) < 0; });
        var jobs = critical.map(function (t) { return getJSON('langs_json/' + t + '_' + lang + '.json').catch(function () { return {}; }); });
        // i18n 优先用构建期内联的字典（语言页自带），省掉一次 20~29KB 的请求；
        // 没有内联（根页/切到别的语言）时照旧 fetch。
        var inl = inlineDict(lang);
        jobs.push(inl ? Promise.resolve(inl) : getJSON('langs_json/i18n_' + lang + '.json').catch(function () { return {}; }));
        jobs.push(getJSON('data/sort_order.json').catch(function () { return {}; }));
        return Promise.all(jobs).then(function (res) {
            // ⚠ 必须在这里把表按「表名」存下来：`getJSON` 的缓存键是文件名（含 .json），
            //   而 t()/idOf()/get() 用的是表名（不含 .json）—— 直接查 _cache 会永远落空。
            _tables = {};
            critical.forEach(function (tb, i) { _tables[tb] = res[i] || {}; });
            DEFERRED_TABLES.forEach(function (tb) {
                var c = _cache['langs_json/' + tb + '_' + lang + '.json'];
                if (c) _tables[tb] = c;
            });
            _i18n = res[critical.length] || {};
            // 函数型 i18n 条目（JSON 存不下）由 i18n_funcs.js 提供，合并进来
            var fns = (global.I18N_FUNCS || {})[lang];
            if (fns) for (var k in fns) _i18n[k] = fns[k];
            _sortOrder = res[critical.length + 1] || {};
            // 兼容既有调用点：别处都写 `i18n[state.currentLang]`
            global.i18n = {};
            global.i18n[lang] = _i18n;
            return true;
        });
    }

    /** 补齐延后表（幂等）：idle 背景传 'low'，开详情/抽奖等用户等待的路径省略。
     *  全部就位返回 false（无事可做）；本次补齐返回 true。失败按空表处理（与 loadAll 同口径）。 */
    function ensureDeferred(priority) {
        var lang = _lang;
        if (!lang) return Promise.resolve(false);
        var missing = DEFERRED_TABLES.filter(function (tb) { return !_tables[tb]; });
        if (!missing.length) return Promise.resolve(false);
        if (_deferredEnsure) return _deferredEnsure;
        _deferredEnsure = Promise.all(missing.map(function (tb) {
            return getJSON('langs_json/' + tb + '_' + lang + '.json', priority).catch(function () { return {}; });
        })).then(function (res) {
            // 下载期间换了语言 ⇒ 旧语言表不填当前 _tables（缓存仍按文件名保留）；
            //   memo 也只清自己这一代的，别动新语言的在途补齐。
            if (_lang !== lang) return false;
            _deferredEnsure = null;
            missing.forEach(function (tb, i) { _tables[tb] = res[i] || {}; });
            return true;
        });
        return _deferredEnsure;
    }

    /** 取词：t('element','red') → 当前语言的显示文本；查不到回退到 ID 本身。
     *  Aether Power 等表的值是 `{name, description}`，这里统一取 name；
     *  需要描述时用 Lang.entry(table, id).description。 */
    function t(table, id) {
        if (id === null || id === undefined || id === '') return '';
        var m = _tables[table];
        if (m && m[id] !== undefined) {
            var v = m[id];
            if (v && typeof v === 'object') {
                if (v.name !== undefined) return v.name;
                return String(id);
            }
            return v;
        }
        return String(id);
    }

    /** 取整条记录（Aether Power 为 {name, description}；普通表为字符串/undefined） */
    function entry(table, id) {
        if (id === null || id === undefined || id === '') return undefined;
        var m = _tables[table];
        return m ? m[id] : undefined;
    }

    /** 反查：本地化文本 → ID（用于筛选器里"当前语言文本"的场景） */
    function idOf(table, text) {
        var m = _tables[table];
        if (!m) return text;
        for (var k in m) {
            var v = m[k];
            if (v === text || (v && typeof v === 'object' && v.name === text)) return k;
        }
        return text;
    }

    /** 语言无关排序表：sort_order.<表>（完整数组；找不到给空数组） */
    function sortOrder(table) {
        return (_sortOrder && _sortOrder[table]) || [];
    }

    /** 语言无关排序键：sort_order.<表> 里的下标（找不到给 9999） */
    function orderIndex(table, id) {
        var i = sortOrder(table).indexOf(id);
        return i === -1 ? 9999 : i;
    }

    global.Lang = {
        LANGS: LANGS, TABLES: TABLES, DEFERRED_TABLES: DEFERRED_TABLES,
        loadAll: loadAll, loadI18n: loadI18n, loadCore: loadCore, ensureDeferred: ensureDeferred,
        t: t, entry: entry, idOf: idOf, orderIndex: orderIndex,
        normalizeCode: normalizeCode, langFromPath: langFromPath, sortOrder: sortOrder,
        get: function (table) { return _tables[table] || {}; }
    };
})(window);
