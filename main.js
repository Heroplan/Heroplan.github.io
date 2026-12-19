// main.js: 应用程序的主入口和事件协调中心。

// ⚠ 语言菜单的早期拦截（点击发生在 `addEventListeners()` 绑定之前时不吃成整页跳转）
//   挂在 index.html 的 head 内联脚本里（`__pendingLang`）——那里比 main.js 更早，见该脚本注释。
//   本文件只负责「应用就绪后把加载期记下的语言意图交给 changeLanguage()」。

/**
 * 页面加载完成后执行的主函数。
 */
document.addEventListener('DOMContentLoaded', async function () {
    // 图片长缓存（sw.js）：非安全上下文（如局域网 IP 预览）注册会失败，静默降级走 HTTP 缓存。
    // updateViaCache:'none'：sw.js 本身也有 10 分钟 HTTP 缓存，绕开它，发版后用户下一次导航就能拿到新版本。
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () { });
    }
    await initializeApp();
    window.__appReady = true;
    // 加载期点过语言 ⇒ 此刻应用已就绪：走无缝切换（界面文案先换、表格随后），
    // 而不是让那次点击变成整页跳转。
    var pendingLang = window.__pendingLang;
    if (pendingLang) {
        window.__pendingLang = null;
        window.__earlyLangOverride = null;
        if (typeof changeLanguage === 'function' && pendingLang !== state.currentLang) {
            changeLanguage(pendingLang);
        } else {
            // 初始化已经是按目标语言跑的（`__earlyLangOverride`）⇒ 只需把地址收敛成 `/<码>/`
            if (typeof syncLanguageUrl === 'function') {
                try { syncLanguageUrl(pendingLang); } catch (e) { }
            }
            document.body.classList.remove('lang-switching');
            var pendingLoader = document.getElementById('page-loader-overlay');
            if (pendingLoader) pendingLoader.classList.add('hidden');
        }
    }
});

/**
 * 从词条里的 `[#Dynamic]…[#]` 标记找出所有「攻击力参与计算」的伤害数值，并算好系数。
 *
 * 只认词条里的 `[#Dynamic]` 标记 ——
 * 标记出现在哪条词条里，哪条就是动态伤害；标记里的数值就是导出时那个攻击力下的展示值。
 * 重算优先用 `data/heroes_dynamic.json` 里的 `(分子, 分母, 回合)` 走官方式，缺参数才退回
 * `系数 = 标记值 / refAttack` 的比例式（详见 render.js::updateDynamicDoTDisplay）。
 * 渲染侧 `_renderOneCore` 会把标记换成 `<span class="dynamic-value">`（见 render.js），
 * 这里只负责"找 + 挂参数"，两边按**出现顺序**一一对应（`index` = 词条下标，`subIndex` = 条内第几个）。
 * @param {object} hero - 要处理的英雄对象。
 */
function parseAndStoreDoTInfo(hero) {
    hero.dynamicDoTEffects = [];
    // 只要求有攻击力基准：技能正文未到（首帧延后加载）时被动/家族段仍可能已带标记
    if (!hero.attack) return;

    // ⚠ 系数基准必须是**这些数值导出时用的那个攻击力**：
    //   "攻击缩放型伤害"用的是 **L80 × 服装奖励（最多套满阶）** 的攻击力。
    //   用裸 `hero.attack` 会让系数偏大 ⇒ 一开服装奖励数值就整体飘高。
    const _refCb = (typeof costumeBonusEntry === 'function')
        ? costumeBonusEntry(hero, hero.costumeMaxSets || 0) : null;
    const _anchor = (atk) => (_refCb && typeof applyStatPerMil === 'function')
        ? applyStatPerMil(atk, _refCb.attackBonusPerMil) : atk;
    const refAttackNormal = _anchor(hero.attack);
    if (!refAttackNormal) return;
    // 平衡正文的数值是按**平衡档的满级攻击力**算出来的 ⇒ 退回比例式时锚点也得换成那一档
    const _balDef = hero._balancedDef
        || (hero._balanced && hero._balanced.stats && hero._baseStats
            ? Object.assign({}, hero._baseStats, hero._balanced.stats) : null);
    const refAttackBalanced = (_balDef && typeof computeHeroStats === 'function')
        ? _anchor(computeHeroStats(_balDef).attack) : refAttackNormal;

    // 标记内容 = 纯数值。
    // 三段一起扫，顺序必须与各段 DOM 的文档顺序一致：技能段 = `hero.effects`；
    // 被动段 = `orderedPassiveItems(hero)`（本体组逆序 + 服装奖励组逆序）；家族段 = `hero.familyBonus`。
    const DYNAMIC_RE = /\[#Dynamic\]\s*([^\[\]]*?)\s*\[#\]/g;
    // 官方重算参数表（条目 = [分子, 分母, 回合]，普通千分比分母 1）按**节**选：
    // 同一英雄的常规正文与平衡正文可能给出不同数值 ⇒ 两档各一张表（合一张会互相顶掉）。
    const BAL_KEY = { skill: 'effects', passive: 'passiveSkills', family: 'familyBonus' };
    const scan = (section, texts) => {
        const onBal = !!(hero._balancedOn && hero._balancedOn[BAL_KEY[section]]);
        const tbl = onBal ? HERO_DYNAMIC_PARAMS_BALANCED : HERO_DYNAMIC_PARAMS;
        const _specs = (typeof tbl !== 'undefined' && tbl) ? (tbl[hero.heroId] || null) : null;
        const refAttack = onBal ? refAttackBalanced : refAttackNormal;
        (texts || []).forEach((text, index) => {
            if (typeof text !== 'string' || text.indexOf('[#Dynamic]') < 0) return;
            DYNAMIC_RE.lastIndex = 0;
            let m, sub = 0;
            while ((m = DYNAMIC_RE.exec(text)) !== null) {
                const subIndex = sub++;
                const value = parseFloat(String(m[1]).split('|')[0]);
                if (!isFinite(value)) continue;
                const spec = _specs ? _specs[String(value)] : null;
                hero.dynamicDoTEffects.push({
                    section: section,
                    index: index,
                    subIndex: subIndex,
                    originalDamage: value,
                    refAttack: refAttack,          // 导出这些数值时用的攻击力（该档的 L80 × 服装奖励最多套）
                    coefficient: value / refAttack,
                    // 官方重算参数：值 = floor(攻击×分子/(1000×分母))×回合（缺档 ⇒ null ⇒ 退回比例式）
                    // 复合口径（共振/荒野二次缩放、上限=基础+每段×段数）是 `{"t": [[分子,分母,回合,缩放分子,缩放分母,次数], …]}`
                    num: (spec && !Array.isArray(spec)) ? null : (spec ? spec[0] : null),
                    den: (spec && !Array.isArray(spec)) ? null : (spec ? spec[1] : null),
                    turns: (spec && !Array.isArray(spec)) ? null : (spec ? spec[2] : null),
                    terms: (spec && !Array.isArray(spec) && Array.isArray(spec.t)) ? spec.t : null
                });
            }
        });
    };
    scan('skill', hero.effects);
    scan('passive', orderedPassiveItems(hero).map(p => p.text));
    scan('family', hero.familyBonus);
}

/**
 * 加载筛选器模态框内各区块的折叠状态。
 * 此函数在页面初始化时调用。
 */
function loadFilterCollapseStates() {
    const filterHeaders = document.querySelectorAll('#filters-modal .filter-header');
    filterHeaders.forEach(header => {
        const toggleButton = header.querySelector('.toggle-button');
        if (toggleButton) {
            const targetId = toggleButton.dataset.target;
            // cookie key 必须与保存逻辑一致：addEventListeners 中用 targetId + '_state'
            const cookieName = targetId + '_state';
            const savedState = getCookie(cookieName);
            const contentElement = document.getElementById(targetId);

            if (contentElement) {
                // 默认是展开的，只有当 cookie 明确记录为 'collapsed' 时才折叠
                const shouldCollapse = (savedState === 'collapsed');
                contentElement.classList.toggle('collapsed', shouldCollapse);
                toggleButton.classList.toggle('expanded', !shouldCollapse);
            }
        }
    });
}

/**
 * 官方平衡更新入口显隐：只在 `state.balanceEnabled` 时显示高级筛选页的「平衡数据英雄」。
 * 表格页头按钮由 ui.js::updateResultsHeader 直接按同一状态决定是否创建。
 */
function syncBalanceFeatureVisibility() {
    const enabled = !!(state && state.balanceEnabled);
    const filterBtn = document.getElementById('filter-balance-heroes-btn');
    if (filterBtn) {
        const row = filterBtn.closest('.filter-item');
        if (row) row.style.display = enabled ? '' : 'none';
    }
    const viewBtn = document.getElementById('view-balance-heroes-btn');
    if (viewBtn && !enabled) viewBtn.remove();
}

/**
 * 初始化应用程序的核心函数。
 */
async function initializeApp() {
    // ▼▼▼ 根据HTML中的全局开关，统一设置日志功能 ▼▼▼
    // 检查在 index.html 中定义的全局开关是否存在并且为 false
    if (window.ENABLE_DEBUG_LOGGING === false) {
        // 如果开关存在且被设为false，则关闭所有日志
        toggleConsoleLogging(false);
    } else {
        // 否则（开关为true，或未定义），则保持日志功能开启
        toggleConsoleLogging(true);
        // console.log("调试日志已开启。如需关闭，请修改 index.html 中的全局开关。");
    }

    // 首屏先把平衡入口按“未启用”隐藏；loadData 拿到官方状态后再按实际值放开。
    syncBalanceFeatureVisibility();

    // --- 防止因模态框导致页面滚动条消失而引起的布局跳动 ---
    const observer = new MutationObserver((mutationsList) => {
        for (const mutation of mutationsList) {
            if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
                const body = mutation.target;
                const hasModalOpen = body.classList.contains('modal-open');
                const wasModalOpen = mutation.oldValue ? mutation.oldValue.includes('modal-open') : false;

                if (hasModalOpen && !wasModalOpen) {
                    // 'modal-open' 类刚刚被添加
                    // console.log("检测到 modal-open 添加，准备添加 padding-right...");
                    if (window.innerWidth > document.documentElement.clientWidth) {
                        const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
                        // console.log(`计算出滚动条宽度为: ${scrollbarWidth}px`);
                        body.style.paddingRight = `${scrollbarWidth}px`;
                    }
                } else if (!hasModalOpen && wasModalOpen) {
                    // 'modal-open' 类刚刚被移除
                    // console.log("检测到 modal-open 移除，准备移除 padding-right...");
                    body.style.paddingRight = '';
                }
            }
        }
    });

    observer.observe(document.body, {
        attributes: true,
        attributeOldValue: true
    });
    // 1. 处理URL参数和Cookie，确定语言
    const urlParams = new URLSearchParams(window.location.search);
    const viewParamFromUrl = urlParams.get('view');
    // 奖池定位参数：值 = 真正池 ID（如 lottery_league_default）；旧标题键后缀链接仍兼容（见 lottery-ui.js::selectSummonPoolByUrlParam）
    const poolParamFromUrl = urlParams.get('pool');
    // `?view=` 命中 `VIEW_NAME_BY_URL_KEYWORD`（见 special-views.js）就是"主视图"深链接；
    // 只写了 `?pool=` 也当作进抽奖视图（分享某个池子时不必再带上 view）。
    const viewFromUrl = ((typeof viewNameFromUrlParam === 'function') ? viewNameFromUrlParam(viewParamFromUrl) : null)
        || (!viewParamFromUrl && poolParamFromUrl ? 'lotterySimulator' : null);
    // 英雄身份键：`?hero=<身份>` 是现在的地址形态；**旧写法 `?view=<身份>` 继续认**（已经分享出去的链接不能失效）。
    //   两者同时出现时以 `hero` 为准（`view` 那时多半是视图名）。
    const heroFromUrl = urlParams.get('hero') || (viewFromUrl ? null : viewParamFromUrl);
    const langFromUrl = urlParams.get('lang');
    // `hl` = Google 的"界面语言"参数（事实标准，外部链接/工具常用）。
    // 本站**自己的**参数是 `lang`；这里把 `hl` 当别名兜底（见下面的优先级链）。
    const hlFromUrl = urlParams.get('hl');
    const zfavsFromUrl = urlParams.get('zfavs');
    const favsFromUrl = urlParams.get('favs');
    const sharedTeamsFromUrl = urlParams.get('sharedTeams');
    const bclistFromUrl = urlParams.get('bclist');

    // 强制使用一次自动获取显示语言
    const languageUpdated = getCookie('languageUpdated');
    if (languageUpdated != '1') {
        // 用删除代替“写空值会话 Cookie”：首次访问不需要在浏览器里留下空的 language 项。
        deleteCookie('language');
        setCookie('languageUpdated', '1', '365');
    }

    const language = getCookie('language');

    const languageCookie = getCookie('language');

    let langToUse = 'en';

    // ⚠ 这里**不能**用 `i18n[码]` 判存在：`i18n` 要等 `loadAll()`（在 `loadData` 里）才填，
    //    此刻还是 `langs.js` 预初始化出来的空对象 ⇒ Cookie / URL 的语言**永远被判为无效**。
    //    改用 `Lang.LANGS` 白名单。
    const _knownLang = (c) => !!c && (typeof Lang !== 'undefined') && Lang.LANGS.indexOf(c) >= 0;
    // 外部语言标签归一化：`zh-Hant` → `tc`、`ja-JP` → `ja`；
    // **站点不支持的语言返回 null**（如 `hl=he` 希伯来语）⇒ 自然回落到下一级。
    const _normLang = (c) => (typeof Lang !== 'undefined' && Lang.normalizeCode)
        ? Lang.normalizeCode(c) : (_knownLang(c) ? c : null);

    // URL 参数：`lang`（本站口径）优先，`hl`（Google 界面语言参数）兜底。
    const urlLang = _normLang(langFromUrl) || _normLang(hlFromUrl);
    // 路径式语言入口 `/<码>/`（独立静态页）是**最高优先级**：
    // 它比 `?lang=` 更接近"可抓取实体"，爬虫/刷新都落在它上面。
    const pathLang = (typeof Lang !== 'undefined' && Lang.langFromPath) ? Lang.langFromPath(window.location.pathname) : null;

    // 1. 优先使用 URL 里**显式写的语言**（路径 `/<码>/` > 参数 `?lang=`/`?hl=`）。
    //    ⚠ 顺序勿改成"Cookie 优先"，对 SEO 有实际危害：爬虫渲染 `?lang=da` 时若带着上次访问留下的
    //      `language` cookie，页面会被渲染成另一种语言、canonical 也跟着指到别的语言版
    //      ⇒ GSC 判成"备用网页（有适当的规范标记）"、这条 URL 不被单独收录。
    //      显式写在地址里的意图必须说了算；回访用户的 cookie 仍在第 2 级生效（地址不带语言时照旧）。
    if (pathLang || urlLang) {
        langToUse = pathLang || urlLang;
    }

    // 2. 其次使用 Cookie
    else if (_knownLang(languageCookie)) {
        langToUse = languageCookie;
    }

    // 3. 最后根据浏览器语言自动判断
    else {
        const browserLang = navigator.language.toLowerCase();

        // 中文
        if (browserLang.startsWith('zh')) {
            if (
                browserLang.includes('tw') ||
                browserLang.includes('hk') ||
                browserLang.includes('mo') ||
                browserLang.includes('hant')
            ) {
                langToUse = 'tc';
            } else {
                langToUse = 'cn';
            }
        }

        // 英文
        else if (browserLang.startsWith('en')) {
            langToUse = 'en';
        }

        // 日语
        else if (browserLang.startsWith('ja')) {
            langToUse = 'ja';
        }

        // 韩语
        else if (browserLang.startsWith('ko')) {
            langToUse = 'ko';
        }

        // 法语
        else if (browserLang.startsWith('fr')) {
            langToUse = 'fr';
        }

        // 德语
        else if (browserLang.startsWith('de')) {
            langToUse = 'de';
        }

        // 西班牙语
        else if (browserLang.startsWith('es')) {
            langToUse = 'es';
        }

        // 葡萄牙语
        else if (browserLang.startsWith('pt')) {
            langToUse = 'pt';
        }

        // 意大利语
        else if (browserLang.startsWith('it')) {
            langToUse = 'it';
        }

        // 俄语
        else if (browserLang.startsWith('ru')) {
            langToUse = 'ru';
        }

        // 阿拉伯语
        else if (browserLang.startsWith('ar')) {
            langToUse = 'ar';
        }

        // 土耳其语
        else if (browserLang.startsWith('tr')) {
            langToUse = 'tr';
        }

        // 波兰语
        else if (browserLang.startsWith('pl')) {
            langToUse = 'pl';
        }

        // 荷兰语
        else if (browserLang.startsWith('nl')) {
            langToUse = 'nl';
        }

        // 瑞典语
        else if (browserLang.startsWith('sv')) {
            langToUse = 'sv';
        }

        // 丹麦语
        else if (browserLang.startsWith('da')) {
            langToUse = 'da';
        }

        // 挪威语
        else if (browserLang.startsWith('no')) {
            langToUse = 'no';
        }

        // 芬兰语
        else if (browserLang.startsWith('fi')) {
            langToUse = 'fi';
        }

        // 印尼语
        else if (browserLang.startsWith('id')) {
            langToUse = 'id';
        }
    }

    // 路径式语言入口归一：把地址收敛成 canonical 形态 `/<码>/`（**不重载**，先于 applyLanguage，
    //   这样首屏 canonical 立刻自指静态入口）。覆盖两类：
    //   · 旧 `?lang=`/`?hl=` 链接（含已被 Google 收录的那批）⇒ 换成路径版，规范信号集中到独立入口；
    //   · `/cn`、`/cn/index.html` 这类变体 ⇒ 收敛成 `/cn/`。
    //   业务参数（view/pool/hero/bfavs…）与 hash 原样保留；首屏此刻 history.state 多为 null。
    {
        const _pu = new URL(window.location.href);
        const _pLang = (typeof Lang !== 'undefined' && Lang.langFromPath) ? Lang.langFromPath(_pu.pathname) : null;
        const _want = _pLang || urlLang;
        if (_want) {
            const _target = '/' + _want + '/';
            const _hadQueryLang = _pu.searchParams.has('lang') || _pu.searchParams.has('hl');
            _pu.searchParams.delete('lang');
            _pu.searchParams.delete('hl');
            if (_pu.pathname !== _target || _hadQueryLang) {
                history.replaceState(history.state, '', _target + _pu.search + _pu.hash);
            }
        }
    }

    // 加载期点过语言（index.html head 的早期拦截记下了 `__earlyLangOverride`）⇒
    // 首屏初始化**直接按新语言**走：文案、名字表、表格首帧就是目标语言，用户不必等表格出来才看到语言变化。
    if (window.__earlyLangOverride && _knownLang(window.__earlyLangOverride)) {
        langToUse = window.__earlyLangOverride;
    }

    // 应用语言
    applyLanguage(langToUse);

    // 2. 加载核心数据
    const dataLoaded = await loadData(state.currentLang);
    if (!dataLoaded) {
        uiElements.pageLoader.classList.add('hidden');
        document.body.classList.remove('js-loading');
        const animationBlocker = document.getElementById('animation-blocker-overlay');
        if (animationBlocker) {
            animationBlocker.classList.add('hidden');
        }
        return;
    }
    // 官方 `characterBalanceUpdateEvents` 状态已由 loadData 写入；
    // 此时再同步一次，决定高级筛选页的平衡入口是否出现。
    syncBalanceFeatureVisibility();


    // 2.5 i18n 已随 loadData 载入 ⇒ 再套一次文案（首次调用只设了 state.currentLang）
    applyLanguage(state.currentLang);

    // 3. 数据后处理（只留首屏必需的两项：行号 + 精选标记；
    //    DoT 系数只有详情弹窗用，点开该英雄时按需算，见 render.js::renderDetailsInModal）
    populateOriginToFamiliesMap();
    state.allHeroes.forEach((hero, index) => {
        hero.originalIndex = index;
        // ▼▼▼ 如果英雄没有发布日期，则添加特殊标记 ▼▼▼
        if (!hero['Release date'] && !hero.specialId) {
            hero.isFeaturedOnly = true;
        }
    });

    // 4. 初始化UI和筛选器
    populateFilters();
    Object.assign(uiElements.filterInputs, {
        name: document.getElementById('name-input'),
        types: document.getElementById('type-input'),
        effects: document.getElementById('effects-input'),
        passives: document.getElementById('passives-input'),
        power: document.getElementById('power-input'),
        powerMax: document.getElementById('power-max-input'),
        attack: document.getElementById('attack-input'),
        attackMax: document.getElementById('attack-max-input'),
        defense: document.getElementById('defense-input'),
        defenseMax: document.getElementById('defense-max-input'),
        health: document.getElementById('health-input'),
        healthMax: document.getElementById('health-max-input'),
        defaultLimitBreakSelect: document.getElementById('default-limit-break-select'),
        defaultTalentSelect: document.getElementById('default-talent-select'),
        defaultTalentStrategySelect: document.getElementById('default-talent-strategy-select'),
        defaultManaPriorityCheckbox: document.getElementById('default-mana-priority-checkbox'),
        showLbTalentDetailsCheckbox: document.getElementById('show-lb-talent-details-checkbox'),
        enableSkillQuickSearchCheckbox: document.getElementById('enable-skill-quick-search-checkbox'),
        filterHeroAcademyBtn: document.getElementById('filter-hero-academy-btn'),
        filterBalanceHeroesBtn: document.getElementById('filter-balance-heroes-btn'),
        filterHero730Btn: document.getElementById('filter-hero-730-btn'),
        filterCostume548Btn: document.getElementById('filter-costume-548-btn'),
    });

    // 从Cookie恢复用户之前的设置
    uiElements.filterInputs.defaultLimitBreakSelect.value = getCookie('defaultLB') || 'none';
    uiElements.filterInputs.defaultTalentSelect.value = getCookie('defaultTalent') || 'none';
    uiElements.filterInputs.defaultTalentStrategySelect.value = getCookie('defaultTalentStrategy') || 'atk-def-hp';
    uiElements.filterInputs.defaultManaPriorityCheckbox.checked = getCookie('defaultManaPriority') === 'true';
    uiElements.filterInputs.showLbTalentDetailsCheckbox.checked = getCookie('showLbTalentDetails') !== 'false';
    if (uiElements.filterInputs.enableSkillQuickSearchCheckbox) {
        uiElements.filterInputs.enableSkillQuickSearchCheckbox.checked = getCookie('enableSkillQuickSearch') !== 'false';
        document.documentElement.classList.toggle('skill-quick-search-off', !uiElements.filterInputs.enableSkillQuickSearchCheckbox.checked);
    }
    const initialTalentDisabled = uiElements.filterInputs.defaultTalentSelect.value === 'none';
    uiElements.filterInputs.defaultTalentStrategySelect.disabled = initialTalentDisabled;
    uiElements.filterInputs.defaultManaPriorityCheckbox.disabled = initialTalentDisabled;
    // 原生 select 的 .value 是程序化赋值，不会触发 change；自定义 MD3 下拉的可见文字
    // 只会在 change / 选项变化时 sync。慢网下这段 Cookie 恢复晚于下拉初始化，会让触发器
    // 停留在第一项“无”。恢复后显式通知一次，保证首次打开就显示 Cookie 中的值。
    [
        uiElements.filterInputs.defaultLimitBreakSelect,
        uiElements.filterInputs.defaultTalentSelect,
        uiElements.filterInputs.defaultTalentStrategySelect
    ].forEach(select => {
        if (select) select.dispatchEvent(new Event('md3-select-refresh'));
    });
    // 加载静态元素的折叠状态
    loadStaticCollapseStates();
    loadFilterCollapseStates();

    // 5. 绑定所有事件监听器
    addEventListeners();

    // 6. 根据URL参数执行特殊操作
    // ⚠ 深链接进来时（`?view=lottery` / `?hero=<身份>`）这条必须**带着视图名**：否则首屏之后任何一次
    //   `setMainViewHistory` 都会因"当前不在主视图里"而走 push ⇒ 历史栈多出一条指向同一地址的记录。
    // ⚠ 同时要**把 `hero` 从这一条摘掉**：英雄详情由 `openDetailsModal` 自己那条 pushState 表示，
    //   底层条目若也挂着 `hero`，关掉弹窗后退回到这里 ⇒ 地址仍带 `hero`，用户刷新会再弹一次详情。
    {
        const _seed = viewFromUrl || 'list';
        if (heroFromUrl) {
            const _u = new URL(window.location.href);
            _u.searchParams.delete('hero');
            // 旧写法 `?view=<身份>` 也一并摘掉（它与 hero 同义，见 utils.js::heroUrl 的归一）
            if (_u.searchParams.get('view') === heroFromUrl) _u.searchParams.delete('view');
            history.replaceState({ view: _seed }, '', _u.pathname + _u.search + _u.hash);
        } else {
            history.replaceState({ view: _seed }, '');
        }
    }
    // 活动日期：统一走 `utils.js::refreshLocalizedDates()`（按站点语言格式化，切语言后可整体重画）
    refreshLocalizedDates();
    // 初始化灵魂交换行
    const showSoulExchangeBtn = document.getElementById('show-soul-exchange-btn');
    if (showSoulExchangeBtn) showSoulExchangeBtn.disabled = !soulExchange.show;

    const bfavsFromUrl = urlParams.get('bfavs');

    if (bfavsFromUrl) {
        // 新二进制分享格式
        try {
            const favArray = decodeFavoritesFromBinary(bfavsFromUrl);
            if (favArray && favArray.length > 0) {
                state.temporaryFavorites = favArray;
                state.multiSelectFilters.filterScope = ['favorites'];
                updateFilterButtonUI('filterScope');
            }
        } catch (e) {
            console.error("从URL处理二进制收藏夹失败", e);
        }
    } else if (zfavsFromUrl || favsFromUrl) {
        // 旧格式兼容
        try {
            const compressed = zfavsFromUrl || favsFromUrl;
            const favString = (zfavsFromUrl)
                ? LZString.decompressFromEncodedURIComponent(compressed)
                : decodeURIComponent(compressed);
            if (favString) {
                state.temporaryFavorites = favString.split(',');
                state.multiSelectFilters.filterScope = ['favorites'];
                updateFilterButtonUI('filterScope');
            }
        } catch (e) {
            console.error("从URL处理收藏夹失败", e);
        }
    }
    const bsharedTeamsFromUrl = urlParams.get('bsharedTeams');
    const filtersFromUrl = urlParams.get('filters') === '1';
    if (bsharedTeamsFromUrl) {
        // 新二进制格式
        try {
            // 解码函数也在懒加载的队伍脚本里 ⇒ 先注入再解码（分享队伍深链接：队伍视图就是首屏）
            await ensureViewScripts('team');
            const sharedData = decodeTeamsFromBinary(bsharedTeamsFromUrl);
            if (Array.isArray(sharedData) && sharedData.length > 0) {
                state.sharedTeamsDataFromUrl = sharedData.map(team => ({
                    name: team.name,
                    heroes: team.heroes
                }));
                state.isViewingSharedTeams = true;
                if (uiElements.sharedTeamsTabBtn) uiElements.sharedTeamsTabBtn.style.display = 'inline-flex';
                uiElements.sharedTeamsTabBtn.classList.add('active');
                if (uiElements.myTeamsTabBtn) {
                    uiElements.myTeamsTabBtn.classList.remove('active');
                }
            }
            toggleTeamSimulator();
        } catch (e) {
            console.error("从URL处理二进制分享的队伍失败", e);
            state.isViewingSharedTeams = false;
        }
    } else if (sharedTeamsFromUrl) {
        // 旧格式兼容
        try {
            const decompressedJSON = LZString.decompressFromEncodedURIComponent(sharedTeamsFromUrl);
            const sharedData = JSON.parse(decompressedJSON);
            if (Array.isArray(sharedData)) {
                state.sharedTeamsDataFromUrl = sharedData.map(team => ({
                    name: team.n,
                    heroes: team.h
                }));
                state.isViewingSharedTeams = true;
                if (uiElements.sharedTeamsTabBtn) uiElements.sharedTeamsTabBtn.style.display = 'inline-flex';
                uiElements.sharedTeamsTabBtn.classList.add('active');
                if (uiElements.myTeamsTabBtn) {
                    uiElements.myTeamsTabBtn.classList.remove('active');
                }
            }
            await ensureViewScripts('team');   // 分享队伍深链接：队伍视图就是首屏，脚本按需注入后再开
            toggleTeamSimulator();
        } catch (e) {
            console.error("从URL处理分享的队伍失败", e);
            state.isViewingSharedTeams = false;
        }
    }


    // 7. 最终渲染与收尾
    if (!state.isViewingSharedTeams) {
        applyFiltersAndRender();
    }

    // 首屏已渲染 ⇒ 立刻撤遮罩（LCP 元素被全屏遮罩挡住不算候选，撤得越早 LCP 越早）。
    // 后面的深链接视图切换在同一同步段内执行，中间不会插入绘制，不会闪一下表格。
    uiElements.pageLoader.classList.add('hidden');
    document.body.classList.remove('js-loading');
    const animationBlocker = document.getElementById('animation-blocker-overlay');
    if (animationBlocker) {
        animationBlocker.classList.add('hidden');
    }

    // DoT 系数不做批量预算：只有详情弹窗消费，点开哪只就地算哪只
    // （render.js::renderDetailsInModal 的按需兜底），首屏与后台都不付这份 CPU。

    // 7.5 技能正文（2.6~4MB/语言）与延后词表（skill_name/fancy/family_title/lottery_title/highlight，
    //     ~256KB）延后补齐：启动时**不发请求**，首屏渲染完后等 idle 再低优先级发起
    //     （2s 兜底上限，避免繁忙页面一直排不上；Safari 无 requestIdleCallback ⇒ setTimeout 回退）。
    //     用户抢先开详情/抽奖时，各自入口的 ensure 会立即按默认优先级发起，不受这里限制。
    //     仅在相关筛选已有输入时才重渲染，避免无谓的长任务。
    //     ⚠ 把这个 promise 留在 `skillsReady` 里给下面 `?hero=` 深链接用（等补齐再开弹窗）。
    //
    //     ⚠ **慢网/省流量不后台预取**（2026-12-03）：英雄最多的语言（ru/ar/ja）技能档 3.5~4.3MB，
    //     1.6Mbps 下要下十几秒；落地时 `JSON.parse` + `hydrateSkills` 是 **1s 级**长任务
    //     （探针在 /ru/ 实测：点英雄→骨架首帧 1178ms；不预取时 44ms）⇒ 正好压在用户第一次点英雄的那一刻，
    //     就是 CrUX 里 INP > 500ms 的来源。慢网下这段下载/解析本来也追不上用户操作，
    //     不如等真打开详情时由 `openDetailsModal` 按默认优先级发起（骨架先行，不白屏）。
    //     `?hero=` 深链接例外：用户明确在等这只英雄，照旧预取。
    let skillsReady = Promise.resolve();
    if (typeof ensureSkillsLoaded === 'function') {
        skillsReady = new Promise(resolve => {
            const runDeferredTables = () => (typeof ensureDeferredTables === 'function')
                ? ensureDeferredTables('low')
                : Promise.resolve(false);
            const finish = ok => {
                if (ok) {
                    const fi = uiElements.filterInputs || {};
                    const needRerender =
                        (fi.effects && fi.effects.value && fi.effects.value.trim()) ||
                        (fi.passives && fi.passives.value && fi.passives.value.trim());
                    if (needRerender) applyFiltersAndRender();
                }
                resolve();
            };
            const run = () => Promise.all([ensureSkillsLoaded('low'), runDeferredTables()])
                .then(([ok]) => finish(ok));
            const netConn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
            const netDownlink = netConn && typeof netConn.downlink === 'number' ? netConn.downlink : null;
            // downlink 是估算值（1.6Mbps 限速下 Chrome 报 1.55 / 有效类型仍是 4g）⇒ 以数值为准。
            const slowNet = !!netConn && (netConn.saveData || (netDownlink !== null && netDownlink > 0 && netDownlink < 4));
            if (slowNet && !heroFromUrl) {
                // 大技能档不预取（那是 1s 级长任务的来源）；但延后**小词表**仍要补，
                // 否则表格「特殊技能」列会一直显示 ID 回退值（skill_name 未到）。
                const runDeferredOnly = () => runDeferredTables().then(() => finish(false));
                if (window.requestIdleCallback) requestIdleCallback(runDeferredOnly, { timeout: 2000 });
                else setTimeout(runDeferredOnly, 300);
            } else if (window.requestIdleCallback) {
                requestIdleCallback(run, { timeout: 2000 });
            } else {
                setTimeout(run, 300);
            }
        });
    }

    // ▼▼▼ 加载抽奖配置文件（官方无损数据 + 站点展示元数据） ▼▼▼
    // 抽奖不是首屏视图 ⇒ 这段网络移到首屏渲染+撤遮罩**之后**才 await，
    // 不再把 LCP 拖到抽奖配置落地之后；深链接/测试仍等 initializeApp 整体完成，语义不变。
    // 抽奖脚本同样懒加载：启动链不含它们，这里注入执行后再 initialize（allSummonPools 语义保住）。
    // 落地前用户点「抽奖」⇒ special-views.js 的 openViewWithLoading 会先转圈等它（配置没到不开空视图）。
    window.__lotteryConfigReady = (async () => {
        try {
            await ensureViewScripts('lottery');
            const [officialResponse, displayResponse] = await Promise.all([
                fetch(av('lottery_official.json')),   // 官方 lottery 字段无损导出
                fetch(av('lottery_display.json'))     // 站点自有展示段（banner/lotterybg/limitedPool）
            ]);
            const officialData = await officialResponse.json();
            const displayMeta = await displayResponse.json();

            LotterySimulator.initialize(officialData, displayMeta);

        } catch (error) {
            console.error("加载抽奖配置文件失败:", error);
            // 即使抽奖文件加载失败，也让网站继续运行
        }
    })();
    await window.__lotteryConfigReady;

    // `?bclist=<二进制自定义列表>`（自定义英雄列表分享链接）：解码后直接打开列表弹窗。
    if (bclistFromUrl) {
        try {
            const groups = decodeCustomListFromBinary(bclistFromUrl);
            if (Array.isArray(groups) && groups.some(g => Array.isArray(g) && g.length > 0)) {
                showSoulExchangeModal(groups);
            }
        } catch (e) {
            console.error('从URL处理自定义英雄列表失败', e);
        }
    }

    if (heroFromUrl && !zfavsFromUrl && !favsFromUrl) {
        // `?hero=<身份>`（或旧写法 `?view=<身份>`，英雄详情分享链接）：**等技能正文补齐再开弹窗**，
        // 否则特殊/被动技能与家族加成全是空的，用户看到的就是一张"没加载完"的详情。
        skillsReady.then(() => {
            // 等的时候用户可能已经自己点开了某只英雄 ⇒ 不抢他的操作。
            if (state.modalStack && state.modalStack.length) return;
            // 1. 新格式：按 heroId 查找
            let targetHero = state.allHeroes.find(h => h.heroId === heroFromUrl);

            // 2. 向后兼容：旧的 english_name-costume_id 格式
            if (!targetHero) {
                targetHero = state.allHeroes.find(
                    h => h.english_name && `${h.english_name}-${h.costume_id}` === heroFromUrl
                );
            }

            if (targetHero) openDetailsModal(targetHero);
        });
    }

    // `?view=lottery|team|chat|wanted|farming`（主视图深链接）：直接跳到对应功能。
    //   放在首屏渲染之后 —— 这些视图各自要建表格/卡池列表，数据（含已 await 的 `state.allSummonPools`）此刻才齐。
    //   地址与 `history.state` 已由上面那条 replaceState 对齐，视图函数内部的 `setMainViewHistory` 只会 replace，不会多压一条记录。
    if (viewFromUrl) applyMainView(viewFromUrl);

    // `?filters=1`：筛选页深链接。先把地址退回不带 filters 的底层条目，再走正常打开流程，
    // 这样浏览器后退能直接关闭筛选页；地址栏仍停在带 `?filters=1` 的筛选页上。
    if (filtersFromUrl && !heroFromUrl) {
        const _u = new URL(window.location.href);
        _u.searchParams.delete('filters');
        history.replaceState(history.state, '', _u.pathname + _u.search + _u.hash);
        openFiltersModal();
    }

    setTimeout(adjustStickyHeaders, 100);

    // --- 队伍模拟器：加载“已存队伍”列表的折叠状态 ---
    const savedTeamsCollapsed = getCookie('savedTeamsCollapsed');

    // 仅在Cookie为'true'且为移动端视图时执行
    if (savedTeamsCollapsed === 'true' && window.innerWidth <= 900) {
        const listContainer = document.getElementById('saved-teams-list-container');
        if (listContainer) {
            listContainer.classList.add('collapsed');

            // 使用 previousElementSibling 精准查找相邻的header
            const header = listContainer.previousElementSibling;

            if (header && header.classList.contains('saved-teams-header')) {
                const arrow = header.querySelector('.collapse-arrow');
                if (arrow) {
                    arrow.classList.remove('expanded');
                }
            }
        }
    }
    // --- 加载聊天模拟器面板的折叠状态 ---
    // 这个功能同样只在移动端视图下生效
    if (window.innerWidth <= 900) {
        const colorPanel = document.querySelector('.chat-panel-colors');
        const emojiPanel = document.querySelector('.chat-panel-emojis');

        // 检查颜色面板的Cookie
        if (colorPanel && getCookie('chatPanelColorsCollapsed') === 'true') {
            colorPanel.classList.add('collapsed');
            const toggleBtn = colorPanel.querySelector('.panel-toggle-btn');
            if (toggleBtn) toggleBtn.classList.remove('expanded');
        }

        // 检查表情面板的Cookie
        if (emojiPanel && getCookie('chatPanelEmojisCollapsed') === 'true') {
            emojiPanel.classList.add('collapsed');
            const toggleBtn = emojiPanel.querySelector('.panel-toggle-btn');
            if (toggleBtn) toggleBtn.classList.remove('expanded');
        }
    }

    // 渲染捐赠者列表
    const sortedDonationList = sortDonationListByLanguage(donationList);
    const shouldScroll = renderDonationList(sortedDonationList);
    // 启动捐赠列表滚动动画。不要在隐藏状态下直接加 is-scrolling：动画会在视图隐藏期间
    // 先跑掉一段，回到主页时从中间相位开始，表现为跑马灯跳位/错位。
    if (shouldScroll) syncDonationMarquee();
    // 检查赞助显示状态并相应处理
    // 如果cookie不存在（默认显示赞助）或者cookie存在且值为false，则加载赞助脚本
    if (!isDonateHidden()) {
        loadDonateScript();
    }

    // 更新赞助按钮文本
    updateDonateButton();

    // 设置高亮技能词条的初始值
    const highlightSkillTermsCheckbox = document.getElementById('highlight-skill-terms-checkbox');
    if (highlightSkillTermsCheckbox) {
        highlightSkillTermsCheckbox.checked = getCookie('highlightSkillTerms') !== 'false';
        highlightSkillTermsCheckbox.addEventListener('change', () => {
            setCookie('highlightSkillTerms', highlightSkillTermsCheckbox.checked, 365);
            applyFiltersAndRender(); // 重新渲染以应用更改
        });
    }

    // 初始化技能类别显示设置
    const showSkillTypesInDetailsCheckbox = document.getElementById('show-skill-types-in-details-checkbox');
    const showSkillTypesInTeamCheckbox = document.getElementById('show-skill-types-in-team-checkbox');

    if (showSkillTypesInDetailsCheckbox) {
        showSkillTypesInDetailsCheckbox.checked = getCookie('showSkillTypesInDetails') !== 'false';
        showSkillTypesInDetailsCheckbox.addEventListener('change', function () {
            setCookie('showSkillTypesInDetails', showSkillTypesInDetailsCheckbox.checked, 365);
            // 如果当前正在显示详情页，则需要重新渲染
            if (!uiElements.modal.classList.contains('hidden')) {
                const currentHero = state.modalContext.hero;
                if (currentHero) {
                    // 与「切换平衡数据」同一条约束：原地重渲染会按筛选面板默认值重建档位与天赋树
                    //   ⇒ 先把详情页当前档位（含手点的天赋节点）带进 context，否则用户设置被抹掉
                    state.modalContext.tier = readModalTierSettings(currentHero);
                    renderDetailsInModal(currentHero, state.modalContext);
                }
            }
        });
    }

    if (showSkillTypesInTeamCheckbox) {
        showSkillTypesInTeamCheckbox.checked = getCookie('showSkillTypesInTeam') !== 'false';
        showSkillTypesInTeamCheckbox.addEventListener('change', function () {
            setCookie('showSkillTypesInTeam', showSkillTypesInTeamCheckbox.checked, 365);
            // 重新渲染队伍模拟器
            if (state.teamSimulatorActive) {
                renderTeamDisplay();
            }
        });
    }

    // 设置立绘中光效的初始值
    const showCircleRayCheckbox = document.getElementById('show-circle-ray-checkbox');
    if (showCircleRayCheckbox) {
        showCircleRayCheckbox.checked = getCookie('showCircleRay') !== 'false';
        showCircleRayCheckbox.addEventListener('change', () => {
            setCookie('showCircleRay', showCircleRayCheckbox.checked, 365);
        });
    }

    // 「显示活动名称」：右栏的静态控件（utils.js 按 id 读取）
    const showEventNameCheckbox = document.getElementById('show-event-name-checkbox');
    if (showEventNameCheckbox) {
        const eventNameCookie = getCookie('showEventNameState');
        showEventNameCheckbox.checked = (eventNameCookie === null) ? true : (eventNameCookie !== 'false');
        showEventNameCheckbox.addEventListener('change', () => {
            setCookie('showEventNameState', showEventNameCheckbox.checked.toString(), 365);
            applyFiltersAndRender();
        });
    }
}

/**
 * 加载页面静态元素的折叠状态。
 * 此函数在页面初始化时调用。
 */
function loadStaticCollapseStates() {
    document.querySelectorAll('.toggle-button[data-cookie]').forEach(button => {
        const cookieName = button.dataset.cookie;
        const savedState = getCookie(cookieName);
        const targetId = button.dataset.target;
        const contentElement = document.getElementById(targetId);

        if (contentElement && savedState) {
            const shouldCollapse = (savedState === 'collapsed');
            contentElement.classList.toggle('collapsed', shouldCollapse);
            button.classList.toggle('expanded', !shouldCollapse);
        }
    });

    const teamDisplayWrapper = document.getElementById('team-simulator-wrapper');
    const teamDisplayCookie = getCookie('teamDisplayCollapsed');
    if (teamDisplayWrapper && teamDisplayCookie === 'true' && window.innerWidth <= 900) {
        teamDisplayWrapper.classList.add('collapsed');
    }

    const teamTagsSection = document.getElementById('team-tags-summary-section');
    const teamTagsHeader = document.getElementById('team-tags-summary-header');
    if (teamTagsSection && teamTagsHeader) {
        const isCollapsed = getCookie('teamTagsCollapsed') === 'true';
        teamTagsSection.classList.toggle('collapsed', isCollapsed);
        teamTagsHeader.classList.toggle('expanded', !isCollapsed);
        teamTagsHeader.setAttribute('aria-expanded', String(!isCollapsed));
    }
}

/**
 * 动画关闭 dialog：先加 .closing 在**仍保持 showModal** 的状态下淡出（外部依旧 inert，
 * 淡出期间点不到下层表格），淡出结束才真正 close()+hidden。
 * 直接 close() 会立即解除模态：CSS 退场的 0.25s 里外部可点；且 .hidden 的 visibility:hidden
 * 会被 .overlays-visible{visibility:visible} 覆盖 ⇒ 框和底色已消失而星星/被动图标残留。
 *
 * @param {number} [delay=280] 淡出时长；堆叠弹窗需要立刻恢复下层时传 0。
 */
function closeModalAnimated(dialog, after, delay = 280) {
    if (dialog._closeTimer) return;
    if (!dialog.open || dialog.classList.contains('hidden')) {
        if (dialog.open) dialog.close();
        dialog.classList.add('hidden');
        if (after) after();
        return;
    }
    dialog.classList.add('closing');
    dialog._closeTimer = setTimeout(() => {
        dialog._closeTimer = null;
        if (!dialog.classList.contains('closing')) return;
        dialog.classList.remove('closing');
        dialog.close();
        dialog.classList.add('hidden');
        if (after) after();
    }, delay);
}

function cancelModalClose(dialog) {
    if (!dialog) return;
    if (dialog._closeTimer) { clearTimeout(dialog._closeTimer); dialog._closeTimer = null; }
    dialog.classList.remove('closing');
}

/**
 * 原生 <dialog> 的统一关闭入口。
 * Esc 与 closedby="any" 的轻 dismiss 都触发 cancel：preventDefault 后走 history.back()，
 * 与现有 pushState/popstate 模态栈保持同一契约（pending 防 Esc 连发导致多次后退）。
 * elemental-modal 是必选流程，禁止 dismiss；Safari 无 closedby 时用指针双外侧判定回退。
 */
function setupModalDialogs() {
    const supportsClosedBy = 'closedBy' in HTMLDialogElement.prototype;
    document.querySelectorAll('dialog.modal-dialog').forEach(dialog => {
        let pending = false;
        const dismiss = () => {
            if (pending || dialog.id === 'elemental-modal' || dialog.classList.contains('hidden') || dialog.classList.contains('closing')) return;
            pending = true;
            history.back();
        };
        dialog.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
        dialog.addEventListener('close', () => { pending = false; });
        dialog.addEventListener('show', () => { pending = false; });
        if (!supportsClosedBy) {
            let downOutside = false;
            const outside = e => {
                const r = dialog.getBoundingClientRect();
                return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
            };
            dialog.addEventListener('pointerdown', e => { downOutside = outside(e); });
            dialog.addEventListener('pointerup', e => { if (downOutside && outside(e)) dismiss(); });
        }
    });
}

/**
 * 绑定页面上所有主要的事件监听器。
 */
function addEventListeners() {
    setupModalDialogs();
    const {
        themeToggleButton, langSelectBtn, langOptions, openFiltersBtn, closeFiltersModalBtn,
        showWantedMissionBtn, showFarmingGuideBtn, showTeamSimulatorBtn,
        heroTable, teamDisplayGrid, myTeamsTabBtn, sharedTeamsTabBtn,
        openFavoritesBtn, shareFavoritesBtn, resetFiltersBtn,
        advancedFilterHelpBtn,
        lbTalentHelpBtn,
        exportSettingsBtn, importSettingsBtn, showRedeemCodesBtn
    } = uiElements;

    // --- 主界面UI事件 ---
    // 主题按钮由 ui.js::setupThemePicker() 直接绑定（弹层 + 日/夜 + 5 套配色）。
    langSelectBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        // stopPropagation 会挡住 ui.js 里「点空白关配色弹层」的 document 监听，
        // 所以这里手动收起配色弹层：主题按钮 → 语言按钮切换时不能两个菜单同时开着
        if (typeof window.closeThemePicker === 'function') window.closeThemePicker();
        langOptions.classList.toggle('hidden');
    });
    // 语言下拉同理：点外部只关闭，不让这次点击继续触发下面的按钮/链接。
    document.addEventListener('click', (e) => {
        if (!langOptions || langOptions.classList.contains('hidden')) return;
        const target = e.target instanceof Element ? e.target : null;
        if (target && (langOptions.contains(target) || target.closest('.lang-selector-container'))) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        langOptions.classList.add('hidden');
    }, true);
    langOptions.addEventListener('click', (e) => {
        const target = e.target.closest('.lang-option');
        if (!target) return;
        // 菜单项现在是真实 `href="/<码>/"`（可抓取）：普通左键走无缝切换；
        // Ctrl/⌘/Shift/中键等修饰点击放行给浏览器原生"新标签打开"，不拦截。
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        const newLang = target.getAttribute('data-lang');
        // 无缝切换 ⇒ 下拉框不会因重载消失，这里**显式收起**
        if (langOptions) langOptions.classList.add('hidden');
        if (newLang && newLang !== state.currentLang) changeLanguage(newLang);
    });
    // --- 语言资源预取（提速 SPA 无缝切换）---
    // 左键切语言是文档内 fetch、不加载新文档 ⇒ 不用 speculation rules（指南明确 SPA 禁用），
    // 改为悬停/聚焦语言项时低优先级预取该语言实际要 fetch 的 JSON，切换时命中 HTTP 缓存。
    const _prefetchedLangs = new Set();
    const _canPrefetch = () => {
        const c = navigator.connection;
        return !(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')));
    };
    function prefetchLangResources(lang) {
        if (!lang || lang === state.currentLang || _prefetchedLangs.has(lang) || !_canPrefetch()) return;
        _prefetchedLangs.add(lang);
        const urls = Lang.TABLES.map(t => 'langs_json/' + t + '_' + lang + '.json');
        urls.push('langs_json/i18n_' + lang + '.json',
            'data/heroes_skills_' + lang + '.json');
        if (state.balanceEnabled) {
            urls.push('data/heroes_skills_balanced_' + lang + '.json');
        }
        urls.forEach(u => { fetch(av(u), { priority: 'low' }).catch(() => { }); });
    }
    let _prefetchTimer = null;
    langOptions.addEventListener('pointerover', (e) => {
        const opt = e.target.closest('.lang-option');
        if (!opt) return;
        clearTimeout(_prefetchTimer);
        _prefetchTimer = setTimeout(() => prefetchLangResources(opt.getAttribute('data-lang')), 200);
    });
    langOptions.addEventListener('pointerout', () => clearTimeout(_prefetchTimer));
    langOptions.addEventListener('focusin', (e) => {
        const opt = e.target.closest('.lang-option');
        if (opt) prefetchLangResources(opt.getAttribute('data-lang'));
    });
    // “查看最新”按钮
    uiElements.resultsHeader.addEventListener('click', (event) => {
        if (event.target.id === 'view-latest-btn') {
            // 设置全局排序状态为按发布日期降序
            state.currentSort = { key: 'Release date', direction: 'desc' };
            // 应用筛选并重新渲染表格
            applyFiltersAndRender();
        }
        // 「查看平衡数据英雄」页头按钮：**直接点筛选页面那颗按钮**（同一套状态 + 渲染，不另起一份逻辑）。
        // 按钮只在未激活时渲染（见 ui.js::updateResultsHeader），取消由页头的「重置」tag 负责。
        // ⚠ 用 closest：按钮里有 `<img>`，`event.target` 可能是图片。
        if (event.target.closest('#view-balance-heroes-btn')) {
            uiElements.filterInputs.filterBalanceHeroesBtn.click();
        }
    });

    // --- 特殊视图切换事件（开关语义：已在本视图时再点一次 = 回列表） ---
    showWantedMissionBtn.addEventListener('click', () => {
        if (currentMainViewName() === 'wanted') exitMainViewToList();
        else openViewWithLoading('wanted', () => runViewTransition(() => initAndShowWantedMissionView()));
    });
    showFarmingGuideBtn.addEventListener('click', () => {
        if (currentMainViewName() === 'farming') exitMainViewToList();
        else openViewWithLoading('farming', () => runViewTransition(() => initAndShowFarmingGuideView()));
    });
    // 聊天脚本懒加载：按钮绑定留在启动侧（视图脚本落地前按钮也要能点），
    // 首次点击注入脚本后再交给真处理函数（开关语义与一次性控件初始化都在它里面）。
    document.getElementById('show-chat-simulator-btn').addEventListener('click', () => {
        if (typeof handleChatSimulatorButtonClick === 'function') { handleChatSimulatorButtonClick(); return; }
        // 骨架期聊天容器已按打开态可见 ⇒ 不能走 toggle 语义（currentMainViewName() 会判成"已在本视图"→直接关掉）
        openViewWithLoading('chat', () => {
            if (typeof openChatSimulatorView === 'function') openChatSimulatorView();
            else handleChatSimulatorButtonClick();
        });
    });
    showRedeemCodesBtn.addEventListener('click', openRedeemCodesModal);

    // --- 模态框事件 ---
    openFiltersBtn.addEventListener('click', openFiltersModal);
    closeFiltersModalBtn.addEventListener('click', closeFiltersModal);
    advancedFilterHelpBtn.addEventListener('click', openHelpModal);
    lbTalentHelpBtn.addEventListener('click', openLbTalentHelpModal);
    document.getElementById('close-redeem-codes-modal-btn').addEventListener('click', closeRedeemCodesModal);
    document.getElementById('redeem-codes-footer-close-btn').addEventListener('click', closeRedeemCodesModal);
    // 更新兑换码数量
    updateRedeemCodeCount();

    // --- 导入/导出事件 ---
    exportSettingsBtn.addEventListener('click', openExportModal);
    importSettingsBtn.addEventListener('click', openImportModal);
    initializeExportModalListeners();
    initializeImportModalListeners();
    initializeOpenGameHeroes();

    // --- 英雄列表表格交互事件 ---
    heroTable.querySelector('tbody').addEventListener('click', handleTableBodyClick);
    heroTable.querySelector('thead').addEventListener('click', handleTableHeaderClick);
    if (uiElements.heroCardView) {
        uiElements.heroCardView.addEventListener('click', handleTableBodyClick);
    }
    initializeHeroViewSwitch();

    // --- 队伍模拟器事件 ---
    showTeamSimulatorBtn.addEventListener('click', () => {
        // 已加载（含已激活）⇒ 同步开关，与旧行为逐拍一致；未加载 ⇒ 先转圈等脚本落地再开
        if (typeof toggleTeamSimulator === 'function' && isViewReady('team')) {
            runViewTransition(toggleTeamSimulator); return;
        }
        openViewWithLoading('team', () => runViewTransition(toggleTeamSimulator));
    });
    teamDisplayGrid.addEventListener('click', handleTeamGridClick);
    document.addEventListener('click', handleGlobalClickForSwapCancel);
    myTeamsTabBtn.addEventListener('click', () => switchTeamTab(false));
    sharedTeamsTabBtn.addEventListener('click', () => switchTeamTab(true));
    document.getElementById('clear-team-btn').addEventListener('click', () => {
        if (state.teamSlots.some(s => s !== null) && window.confirm(i18n[state.currentLang].confirmClearTeam)) {
            clearTeamDisplay();
        } else if (!state.teamSlots.some(s => s !== null)) {
            clearTeamDisplay();
        }
    });

    document.getElementById('save-team-btn').addEventListener('click', () => {
        const langDict = i18n[state.currentLang];
        if (!state.teamSlots.some(s => s !== null)) { alert(langDict.noHeroesInTeam); return; }
        const teamName = prompt(langDict.promptTeamName);
        if (!teamName || !teamName.trim()) { if (teamName !== null) alert(langDict.teamNameRequired); return; }
        const newTeam = { name: teamName.trim(), heroes: state.teamSlots.map(s => s ? heroIdentity(s.hero) : null) };
        const teams = getSavedTeams();
        teams.push(newTeam);
        saveTeams(teams);
        renderActiveTabList();
    });
    document.getElementById('share-team-list-btn').addEventListener('click', () => {
        const teams = getSavedTeams();
        const langDict = i18n[state.currentLang];
        if (teams.length === 0) { alert(langDict.noTeamsToShare); return; }

        const binaryStr = encodeTeamsToBinary(teams);
        // 分享链接语言中立：固定根路径 + 只带业务参数，不带 `lang`/语言路径（接收方按自己的语言渲染）。
        const url = `${window.location.origin}/?bsharedTeams=${binaryStr}`;

        copyTextToClipboard(url).then(() => {
            const btn = document.getElementById('share-team-list-btn');
            const originalText = btn.innerText;
            btn.innerText = langDict.shareTeamListCopied;
            btn.disabled = true;
            setTimeout(() => { btn.innerText = originalText; btn.disabled = false; }, 2000);
        }).catch(err => {
            console.error('复制分享链接失败:', err);
            alert(langDict.copyLinkFailed);
        });
    });

    // --- 筛选器面板按钮事件 ---
    openFavoritesBtn.addEventListener('click', () => {
        state.temporaryFavorites = null;
        state.multiSelectFilters.filterScope = ['favorites'];
        updateFilterButtonUI('filterScope');
        applyFiltersAndRender();
    });
    shareFavoritesBtn.addEventListener('click', () => {
        const favorites = getFavorites();
        if (favorites.length === 0) {
            alert(i18n[state.currentLang].noFavoritesToShare);
            return;
        }

        const binaryStr = encodeFavoritesToBinary(favorites);
        // 分享链接语言中立：固定根路径 + 只带业务参数，不带 `lang`/语言路径。
        const url = `${window.location.origin}/?bfavs=${binaryStr}`;

        copyTextToClipboard(url).then(() => {
            const originalText = shareFavoritesBtn.innerText;
            shareFavoritesBtn.innerText = i18n[state.currentLang].shareFavoritesCopied;
            shareFavoritesBtn.disabled = true;
            setTimeout(() => {
                shareFavoritesBtn.innerText = originalText;
                shareFavoritesBtn.disabled = false;
            }, 2000);
        }).catch(err => {
            console.error('复制链接失败：', err);
            alert(i18n[state.currentLang].copyLinkFailed);
        });
    });
    resetFiltersBtn.addEventListener('click', () => { resetAllFilters(); applyFiltersAndRender(); });

    // --- 所有筛选器输入框的事件 ---
    const debouncedRender = debounce(applyFiltersAndRender, 300);
    const { filterInputs } = uiElements;

    // 1. 为需要延迟触发的文本/数字输入框绑定事件
    ['name', 'types', 'effects', 'passives', 'power', 'powerMax', 'attack', 'attackMax', 'defense', 'defenseMax', 'health', 'healthMax'].forEach(key => {
        if (filterInputs[key]) {
            filterInputs[key].addEventListener('input', debouncedRender);
        }
    });

    // --- 列表上方便捷栏：名字输入复用筛选页面 #name-input 的同一套逻辑（含上面的 300ms 防抖搜索） ---
    const quickNameInputs = [...document.querySelectorAll('.quick-search-input')];
    const nameFilterInput = filterInputs.name;

    // 清空按钮只在有内容时出现（与筛选页面一样叠在输入框内，但不常驻）
    const updateQuickClearButtons = () => {
        quickNameInputs.forEach(input => {
            const button = input.parentElement.querySelector('.quick-search-clear');
            if (button) button.classList.toggle('hidden', input.value === '');
        });
    };
    window.updateQuickClearButtons = updateQuickClearButtons;

    // ⚠ 值相同就不回写：给正在输入的框重新赋值会重置光标位置、打断输入法合成
    const setQuickNameValue = value => {
        quickNameInputs.forEach(input => { if (input.value !== value) input.value = value; });
        updateQuickClearButtons();
    };
    // 供其它模块在“代码直接改 #name-input”后调用（如详情页点英雄名、清空、选候选词），
    // 否则快捷栏没有收到 input 事件，会保留旧值。
    window.syncQuickNameFromFilter = () => {
        if (nameFilterInput) setQuickNameValue(nameFilterInput.value);
    };
    // 把名字写回筛选页面的输入框并派发 input ⇒ 走原有监听链（防抖搜索 + 其它同步逻辑）
    const pushNameToFilter = value => {
        if (!nameFilterInput) return;
        nameFilterInput.value = value;
        nameFilterInput.dispatchEvent(new Event('input', { bubbles: true }));
    };

    if (nameFilterInput) {
        // 筛选页面里改动时，同步显示到列表上方
        nameFilterInput.addEventListener('input', () => setQuickNameValue(nameFilterInput.value));
        quickNameInputs.forEach(input => {
            input.addEventListener('input', () => {
                pushNameToFilter(input.value);
                updateQuickClearButtons();
            });
        });
    }

    document.querySelectorAll('.quick-search-clear').forEach(button => {
        button.addEventListener('click', () => {
            const nameControl = button.closest('.quick-search-name-control');
            const input = nameControl ? nameControl.querySelector('.quick-search-input') : null;
            setQuickNameValue('');
            pushNameToFilter('');
            if (input) input.focus(); // 与筛选页面 #clear-input 一致：清完把光标留在输入框
        });
    });
    updateQuickClearButtons();

    // 快捷纯按钮直接触发筛选页面对应按钮 click，复用其模态框/标题/行为
    document.querySelectorAll('.quick-filter-button[data-filter]').forEach(button => {
        button.addEventListener('click', () => {
            const standardButton = document.getElementById(`btn-filter-${button.dataset.filter}`);
            if (standardButton) standardButton.click();
        });
    });

    // 3. 为“默认突破/天赋设置”的整个组绑定统一的处理器
    const defaultSettingsControls = [
        filterInputs.defaultLimitBreakSelect,
        filterInputs.defaultTalentSelect,
        filterInputs.defaultTalentStrategySelect,
        filterInputs.defaultManaPriorityCheckbox
    ];

    const handleDefaultSettingsChange = () => {
        // 保存所有相关的Cookie
        initialTalentDisabled = uiElements.filterInputs.defaultTalentSelect.value === 'none';
        uiElements.filterInputs.defaultTalentStrategySelect.disabled = initialTalentDisabled;
        uiElements.filterInputs.defaultManaPriorityCheckbox.disabled = initialTalentDisabled;
        setCookie('defaultLB', filterInputs.defaultLimitBreakSelect.value, 365);
        setCookie('defaultTalent', filterInputs.defaultTalentSelect.value, 365);
        setCookie('defaultTalentStrategy', filterInputs.defaultTalentStrategySelect.value, 365);
        setCookie('defaultManaPriority', filterInputs.defaultManaPriorityCheckbox.checked.toString(), 365);

        // 触发列表刷新
        applyFiltersAndRender();
    };

    defaultSettingsControls.forEach(control => {
        if (control) {
            control.addEventListener('change', handleDefaultSettingsChange);
        }
    });

    // 4. 为其他独立的、需要保存Cookie的复选框添加处理逻辑
    if (filterInputs.enableSkillQuickSearchCheckbox) {
        filterInputs.enableSkillQuickSearchCheckbox.addEventListener('change', () => {
            const enabled = filterInputs.enableSkillQuickSearchCheckbox.checked;
            setCookie('enableSkillQuickSearch', enabled.toString(), 365);
            // 详情页已经打开时也要立刻生效：用 html 上的状态类让效果/家族词条退回纯文本外观。
            document.documentElement.classList.toggle('skill-quick-search-off', !enabled);
        });
    }
    if (filterInputs.showLbTalentDetailsCheckbox) {
        filterInputs.showLbTalentDetailsCheckbox.addEventListener('change', () => {
            setCookie('showLbTalentDetails', filterInputs.showLbTalentDetailsCheckbox.checked.toString(), 365);
        });
    }
    // 「查看平衡数据英雄」：只列存在平衡数据（第二表有差异）的英雄
    if (filterInputs.filterBalanceHeroesBtn) {
        filterInputs.filterBalanceHeroesBtn.addEventListener('click', () => {
            resetAllFilters();
            state.temporaryBalancedHeroes = true;
            applyFiltersAndRender();
        });
    }

    // 为一键日期筛选按钮专门添加点击事件监听器
    if (filterInputs.filterHeroAcademyBtn) {
        filterInputs.filterHeroAcademyBtn.addEventListener('click', () => {
            resetAllFilters(); // 重置所有筛选条件
            state.temporaryAcademyFilter = true; // 激活英雄学院筛选模式
            applyFiltersAndRender(); // 应用筛选并重新渲染
        });
    }

    // --- 英雄学院图标长按：切换「显示隐藏英雄」 ---
    const heroAcademyIcon = document.getElementById('hero-academy-icon');
    if (heroAcademyIcon) {
        let academyLongPressTimer = null;
        const ACADEMY_LONG_PRESS = 800; // 长按阈值（毫秒）
        const startAcademyPress = () => {
            if (academyLongPressTimer) clearTimeout(academyLongPressTimer);
            academyLongPressTimer = setTimeout(() => {
                academyLongPressTimer = null;
                state.showHiddenHeroes = !state.showHiddenHeroes;
                applyFiltersAndRender();
                const langDict = i18n[state.currentLang] || {};
                const message = state.showHiddenHeroes ? langDict.hiddenHeroesShown : langDict.hiddenHeroesHidden;
                if (typeof showCopyToast === 'function' && message) showCopyToast(message);
            }, ACADEMY_LONG_PRESS);
        };
        const endAcademyPress = () => {
            if (academyLongPressTimer) {
                clearTimeout(academyLongPressTimer);
                academyLongPressTimer = null;
            }
        };
        heroAcademyIcon.addEventListener('mousedown', startAcademyPress);
        heroAcademyIcon.addEventListener('mouseup', endAcademyPress);
        heroAcademyIcon.addEventListener('mouseleave', endAcademyPress);
        heroAcademyIcon.addEventListener('touchstart', startAcademyPress, { passive: true });
        heroAcademyIcon.addEventListener('touchend', endAcademyPress);
        heroAcademyIcon.addEventListener('touchcancel', endAcademyPress);
        heroAcademyIcon.addEventListener('contextmenu', (e) => e.preventDefault());
        heroAcademyIcon.draggable = false;
        heroAcademyIcon.style.userSelect = 'none';
        heroAcademyIcon.style.webkitUserSelect = 'none';
        heroAcademyIcon.style.webkitTouchCallout = 'none';
    }

    if (filterInputs.filterHero730Btn) {
        filterInputs.filterHero730Btn.addEventListener('click', () => {
            resetAllFilters();
            state.multiSelectFilters.filterScope = ['hero'];
            updateFilterButtonUI('filterScope');
            state.temporaryDateFilter = { base: oneClickMaxDate, days: 730 };
            applyFiltersAndRender();
        });
    }

    if (filterInputs.filterCostume548Btn) {
        filterInputs.filterCostume548Btn.addEventListener('click', () => {
            resetAllFilters();
            state.multiSelectFilters.filterScope = ['skin'];
            updateFilterButtonUI('filterScope');
            state.temporaryDateFilter = { base: purchaseCostumeDate, days: 548 };
            applyFiltersAndRender();
        });
    }


    // 为灵魂交换的“展示列表”按钮添加点击事件
    const showSoulExchangeBtn = document.getElementById('show-soul-exchange-btn');
    if (showSoulExchangeBtn) {
        showSoulExchangeBtn.addEventListener('click', () => {
            // 检查按钮是否被禁用
            if (!showSoulExchangeBtn.disabled) {
                // ▼▼▼ 在显示列表前，先关闭筛选框 ▼▼▼
                closeFiltersModal();
                // ▼▼▼ 用 setTimeout 解决执行时机问题 ▼▼▼
                setTimeout(() => {
                    showSoulExchangeModal();
                }, 100);
            }
        });
    }

    // 灵魂交换/自定义列表弹窗右上角「复制链接」：与分享收藏同一套二进制算法，链接直达弹窗
    const soulExchangeShareBtn = document.getElementById('soul-exchange-share-btn');
    if (soulExchangeShareBtn) {
        soulExchangeShareBtn.addEventListener('click', () => {
            const langDict = i18n[state.currentLang] || {};
            const groups = state.soulExchangeSharedGroups || [];
            const binaryStr = encodeCustomListToBinary(groups);
            if (!binaryStr) {
                alert(langDict.copyLinkFailed || '复制链接失败，请尝试手动复制。');
                return;
            }
            // 分享链接语言中立：固定根路径 + 只带业务参数，不带 `lang`/语言路径。
            const url = `${window.location.origin}/?bclist=${binaryStr}`;
            copyTextToClipboard(url).then(() => {
                soulExchangeShareBtn.classList.add('is-copied');
                soulExchangeShareBtn.disabled = true;
                setTimeout(() => {
                    soulExchangeShareBtn.classList.remove('is-copied');
                    soulExchangeShareBtn.disabled = false;
                }, 2000);
            }).catch(err => {
                console.error('复制链接失败:', err);
                alert(langDict.copyLinkFailed || '复制链接失败，请尝试手动复制。');
            });
        });
    }

    // --- 灵魂交换图标长按：输入自定义英雄ID列表并展示列表 ---
    const soulExchangeIcon = document.querySelector('img.event-icon[alt="Soul Exchange"]');
    if (soulExchangeIcon) {
        let soulExchangeLongPressTimer = null;
        const SOUL_EXCHANGE_LONG_PRESS = 800; // 长按阈值（毫秒）

        const startSoulExchangePress = () => {
            if (soulExchangeLongPressTimer) clearTimeout(soulExchangeLongPressTimer);
            soulExchangeLongPressTimer = setTimeout(() => {
                soulExchangeLongPressTimer = null;

                const defaultJSON = JSON.stringify(
                    { five: [], fifteen: [], thirty: [] },
                    null, 2
                );

                const input = window.prompt(
                    '输入自定义英雄列表（JSON）：\n' +
                    '结构对应灵魂交换的三个分组：\n' +
                    '{ "five": [英雄ID...], "fifteen": [...], "thirty": [...] }\n' +
                    '也可直接输入一个数组 [...]，将全部归入第一组。\n' +
                    '也支持含英雄ID的任意配置 JSON（如 rewards[].id），会自动提取识别英雄ID；\n' +
                    '如果没有 five / fifteen / thirty 三个分组关键字，只显示单分组（无分隔线）。',
                    defaultJSON
                );
                if (input === null) return; // 用户取消

                // 解析输入：三分组对象 / 数组 / 任意含英雄ID的 JSON（自动提取）
                let parsedResult;
                try {
                    parsedResult = parseCustomHeroListInput(input);
                } catch (err) {
                    alert(err && err.message ? err.message : 'JSON 解析失败');
                    return;
                }
                const customGroups = parsedResult.groups;
                const total = customGroups.reduce((n, g) => n + (Array.isArray(g) ? g.length : 0), 0);
                if (total === 0) {
                    alert('列表为空或没有有效的英雄ID。');
                    return;
                }

                // 直接调用模态框函数（传分组数据，不改动全局 soulExchange）
                showSoulExchangeModal(customGroups);

            }, SOUL_EXCHANGE_LONG_PRESS);
        };

        const endSoulExchangePress = () => {
            if (soulExchangeLongPressTimer) {
                clearTimeout(soulExchangeLongPressTimer);
                soulExchangeLongPressTimer = null;
            }
        };

        // 鼠标事件
        soulExchangeIcon.addEventListener('mousedown', startSoulExchangePress);
        soulExchangeIcon.addEventListener('mouseup', endSoulExchangePress);
        soulExchangeIcon.addEventListener('mouseleave', endSoulExchangePress);
        // 触摸事件
        soulExchangeIcon.addEventListener('touchstart', startSoulExchangePress, { passive: true });
        soulExchangeIcon.addEventListener('touchend', endSoulExchangePress);
        soulExchangeIcon.addEventListener('touchcancel', endSoulExchangePress);
        // 阻止长按时的右键菜单（桌面 Firefox / 移动端 Safari）
        soulExchangeIcon.addEventListener('contextmenu', (e) => e.preventDefault());
        // 防止图片拖拽干扰长按
        soulExchangeIcon.draggable = false;
        soulExchangeIcon.style.userSelect = 'none';
        soulExchangeIcon.style.webkitUserSelect = 'none';
        soulExchangeIcon.style.webkitTouchCallout = 'none';
    }

    // --- 静态折叠功能事件 ---
    document.querySelectorAll('#filters-modal .filter-header').forEach(header => {
        header.addEventListener('click', function (event) {
            if (event.target.closest('.help-btn')) return;
            const toggleButton = this.querySelector('.toggle-button');
            if (toggleButton) {
                const targetId = toggleButton.dataset.target;
                const contentElement = document.getElementById(targetId);
                if (contentElement) {
                    const isCollapsing = !contentElement.classList.contains('collapsed');
                    contentElement.classList.toggle('collapsed', isCollapsing);
                    toggleButton.classList.toggle('expanded', !isCollapsing);

                    const cookieName = targetId + '_state';
                    const currentState = isCollapsing ? 'collapsed' : 'expanded';
                    setCookie(cookieName, currentState, 365);
                }
            }
        });
    });

    const teamDisplayHeader = document.getElementById('team-display-header');
    if (teamDisplayHeader) {
        teamDisplayHeader.addEventListener('click', () => {
            const wrapper = document.getElementById('team-simulator-wrapper');
            if (wrapper) {
                const isCollapsed = wrapper.classList.toggle('collapsed');
                setCookie('teamDisplayCollapsed', isCollapsed, 365);
                // 折叠期间 addHeroToTeam 会跳过高度计算；展开后必须重新量一次，
                // 否则绝对定位的技能信息会盖到下方的保存/分享按钮上。
                if (!isCollapsed) {
                    requestAnimationFrame(() => {
                        if (typeof adjustTeamDisplayHeight === 'function') adjustTeamDisplayHeight();
                    });
                }
            }
        });
    }

    const teamTagsHeader = document.getElementById('team-tags-summary-header');
    if (teamTagsHeader) {
        const toggleTeamTags = () => {
            const section = document.getElementById('team-tags-summary-section');
            if (!section) return;
            const isCollapsed = section.classList.toggle('collapsed');
            teamTagsHeader.classList.toggle('expanded', !isCollapsed);
            teamTagsHeader.setAttribute('aria-expanded', String(!isCollapsed));
            setCookie('teamTagsCollapsed', isCollapsed, 365);
            requestAnimationFrame(() => {
                if (typeof adjustTeamDisplayHeight === 'function') adjustTeamDisplayHeight();
            });
        };
        teamTagsHeader.addEventListener('click', toggleTeamTags);
        teamTagsHeader.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleTeamTags();
            }
        });
    }

    // --- 队伍模拟器：处理“已存队伍”列表的折叠事件 ---
    const savedTeamsHeader = document.querySelector('.saved-teams-header');
    if (savedTeamsHeader) {
        savedTeamsHeader.addEventListener('click', (e) => {
            // 仅在移动端视图且未点击tab时生效
            if (window.innerWidth > 900 || e.target.closest('.tab-button')) {
                return;
            }

            const listContainer = document.getElementById('saved-teams-list-container');
            const arrow = savedTeamsHeader.querySelector('.collapse-arrow');

            if (listContainer && arrow) {
                // classList.toggle 的返回值正是我们需要的状态：true代表已折叠, false代表已展开
                const isCollapsed = listContainer.classList.toggle('collapsed');
                arrow.classList.toggle('expanded', !isCollapsed);

                // 使用原始的Cookie名称和值进行保存
                setCookie('savedTeamsCollapsed', isCollapsed, 365);
            }
        });
    }
    // --- 抽奖模拟器事件 ---

    const showLotterySimulatorBtn = document.getElementById('show-lottery-simulator-btn');
    if (showLotterySimulatorBtn) {
        showLotterySimulatorBtn.addEventListener('click', () => {
            // 已加载且配置到位（含已激活）⇒ 同步开关；否则先转圈等脚本/奖池配置落地再开
            if (typeof LotterySimulator !== 'undefined' && isViewReady('lottery')) {
                runViewTransition(LotterySimulator.toggle); return;
            }
            openViewWithLoading('lottery', () => runViewTransition(LotterySimulator.toggle));
        });
    }

    // --- 聊天模拟器面板折叠事件 (移动端) ---
    document.querySelectorAll('.chat-simulator-panel > h3').forEach(header => {
        header.addEventListener('click', () => {
            // 仅在移动端生效
            if (window.innerWidth > 900) return;

            const panel = header.closest('.chat-simulator-panel');
            if (panel && (panel.classList.contains('chat-panel-colors') || panel.classList.contains('chat-panel-emojis'))) {
                const isCollapsing = !panel.classList.contains('collapsed');
                panel.classList.toggle('collapsed', isCollapsing);

                const toggleBtn = header.querySelector('.panel-toggle-btn');
                if (toggleBtn) toggleBtn.classList.toggle('expanded', !isCollapsing);

                // 根据面板类型，写入对应的Cookie
                const cookieName = panel.classList.contains('chat-panel-colors')
                    ? 'chatPanelColorsCollapsed'
                    : 'chatPanelEmojisCollapsed';

                setCookie(cookieName, isCollapsing, 365); // isCollapsing 是一个布尔值，会被转为 "true" 或 "false"
            }
        });
    });
    // 添加赞助按钮事件监听
    const toggleDonateBtn = document.getElementById('toggle-donate-btn');
    if (toggleDonateBtn) {
        toggleDonateBtn.addEventListener('click', toggleDonate);
    }



    // --- 浏览器历史与窗口事件 ---
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('resize', adjustStickyHeaders);
    window.addEventListener('resize', debounce(() => {
        if (state.listViewMode === 'cards') refreshHeroCardLayout();
    }, 150));
}

/**
 * 处理主英雄列表 tbody 区域的点击事件（事件委托）。
 */
function handleTableBodyClick(event) {
    const target = event.target;
    // 处理收藏/添加图标的点击
    if (target.classList.contains('favorite-toggle-icon')) {
        event.stopPropagation();

        // 检查图标是否被禁用（模拟器不可加 / 未推出的未来英雄）
        if (target.classList.contains('disabled') || target.classList.contains('favorite-upcoming')) {
            return; // 如果被禁用，则不执行任何后续操作
        }

        const heroId = parseInt(target.dataset.heroId, 10);
        const hero = state.allHeroes.find(h => h.originalIndex === heroId);
        if (hero) {
            // 该格是 ⬆️ 才走"加精选/加队伍"；★/☆ 一律是收藏开关。
            const isFeaturedCell = target.dataset.favKind === 'featured';
            if (state.teamSimulatorActive) {
                addHeroToTeam(hero);
            } else if (isFeaturedCell && state.lotterySimulatorActive) {
                // addHeroToFeaturedSlot 内部还会再判一次奖池是否支持自选（固定精选池直接返回）
                LotterySimulator.addHeroToFeaturedSlot(hero);
            } else {
                toggleFavorite(hero);
                // 卡片用内联 SVG 图标（不能改 textContent），表格仍是 ★/☆ 字符
                if (!target.querySelector('svg')) target.textContent = isFavorite(hero) ? '★' : '☆';
                target.classList.toggle('favorited', isFavorite(hero));
                if (state.multiSelectFilters.filterScope[0] === 'favorites') {
                    applyFiltersAndRender();
                }
            }
        }
    } else {
        // 处理行/卡片的点击
        const row = target.closest('.table-row, .hero-card');
        if (row) {
            const heroId = parseInt(row.dataset.heroId, 10);
            const selectedHero = state.allHeroes.find(h => h.originalIndex === heroId);
            if (selectedHero) openDetailsModal(selectedHero);
        }
    }
}

/**
 * 初始化表格/卡片视图切换。
 * 只切换呈现层，仍复用 applyFiltersAndRender，保证筛选、排序、收藏页面同步。
 */
function initializeHeroViewSwitch() {
    const switcher = uiElements.heroViewSwitch;
    if (!switcher) return;
    switcher.addEventListener('click', event => {
        const btn = event.target.closest('.hero-view-switch-btn');
        if (!btn || !btn.dataset.viewMode) return;
        const mode = btn.dataset.viewMode === 'cards' ? 'cards' : 'table';
        if (mode === state.listViewMode) return;
        state.listViewMode = mode;
        setCookie('listViewMode', mode, 365);
        if (typeof syncHeroViewSwitch === 'function') syncHeroViewSwitch();
        applyFiltersAndRender();
    });

    const range = uiElements.heroCardZoomRange;
    if (!range) return;
    let zoomRaf = 0;
    const applyZoom = persist => {
        const value = Math.min(140, Math.max(80, parseInt(range.value, 10) || 100));
        state.heroCardZoom = value;
        if (uiElements.heroCardZoomValue) uiElements.heroCardZoomValue.textContent = `${value}%`;
        range.setAttribute('aria-valuetext', `${value}%`);
        if (persist) setCookie('heroCardZoom', String(value), 365);
        if (state.listViewMode !== 'cards' || typeof refreshHeroCardLayout !== 'function') return;
        if (zoomRaf) cancelAnimationFrame(zoomRaf);
        zoomRaf = requestAnimationFrame(() => {
            zoomRaf = 0;
            refreshHeroCardLayout();
        });
    };
    range.addEventListener('input', () => applyZoom(false));
    range.addEventListener('change', () => applyZoom(true));
    syncHeroViewSwitch();
}

/**
 * 处理主英雄列表 thead 区域的点击事件（用于排序和一键收藏）。
 */
function handleTableHeaderClick(event) {
    const header = event.target.closest('th');
    if (!header) return;
    if (header.classList.contains('sortable')) {
        const sortKey = header.dataset.sortKey;
        if (state.currentSort.key === sortKey) {
            state.currentSort.direction = state.currentSort.direction === 'asc' ? 'desc' : 'asc';
        } else {
            state.currentSort.key = sortKey;
            state.currentSort.direction = ['power', 'attack', 'defense', 'health', 'rarity'].includes(sortKey) ? 'desc' : 'asc';
        }
        applyFiltersAndRender();
    }
    else if (header.classList.contains('favorite-all-header')) {
        if (state.filteredHeroes.length === 0) return;
        const langDict = i18n[state.currentLang];
        const heroesToProcess = state.filteredHeroes.filter(h => h.english_name);
        if (heroesToProcess.length === 0) return;
        const shouldFavoriteAll = heroesToProcess.filter(isFavorite).length < heroesToProcess.length;
        const message = shouldFavoriteAll ? langDict.confirmFavoriteAll : langDict.confirmUnfavoriteAll;
        if (window.confirm(message)) {
            let currentFavoritesSet = new Set(getFavorites());
            if (shouldFavoriteAll) {
                heroesToProcess.forEach(hero => currentFavoritesSet.add(heroIdentity(hero)));
            } else {
                heroesToProcess.forEach(hero => currentFavoritesSet.delete(heroIdentity(hero)));
            }
            saveFavorites(Array.from(currentFavoritesSet));
            applyFiltersAndRender();
        }
    }
}

/**
 * 处理队伍模拟器网格区域的点击事件。
 */
function handleTeamGridClick(event) {
    event.stopPropagation();
    const targetIcon = event.target.closest('.hero-action-icon');
    const targetSlotElement = event.target.closest('.team-hero-slot[data-instance-id]');
    const targetInfoCard = event.target.closest('.team-info-slot[data-instance-id]');

    if (state.swapModeActive) {
        if (targetIcon) {
            const action = targetIcon.dataset.action;
            const targetIndex = parseInt(targetIcon.dataset.index, 10);

            if (action === 'remove') {
                // 移除英雄
                state.teamSlots[targetIndex] = null;
            } else if (action === 'swap') {
                // 交换英雄
                [state.teamSlots[state.selectedForSwapIndex], state.teamSlots[targetIndex]] = [state.teamSlots[targetIndex], state.teamSlots[state.selectedForSwapIndex]];
            } else if (action === 'move') {
                // 移动英雄到空位
                state.teamSlots[targetIndex] = state.teamSlots[state.selectedForSwapIndex];
                state.teamSlots[state.selectedForSwapIndex] = null;
            }
            // 无论执行何种操作，都退出换位模式
            exitSwapMode();
        }
        return; // 在换位模式下，点击后立即返回，不执行后续逻辑
    }

    if (targetInfoCard) {
        const instanceId = parseInt(targetInfoCard.dataset.instanceId, 10);
        const slotIndex = state.teamSlots.findIndex(slot => slot && slot.instanceId === instanceId);
        if (slotIndex > -1) {
            const slot = state.teamSlots[slotIndex];
            openDetailsModal(slot.hero, { teamSlotIndex: slotIndex });
        }
    } else if (targetSlotElement && !targetIcon) {
        const instanceId = parseInt(targetSlotElement.dataset.instanceId, 10);
        const slotIndex = state.teamSlots.findIndex(slot => slot && slot.instanceId === instanceId);
        if (slotIndex > -1) enterSwapMode(slotIndex);
    }
}

/**
 * 处理全局点击事件，用于在点击队伍模拟器外部时取消交换模式。
 */
function handleGlobalClickForSwapCancel(event) {
    if (state.swapModeActive && !event.target.closest('#team-display-grid')) {
        exitSwapMode();
    }
}

/**
 * 处理队伍模拟器中“我的队伍”和“分享的队伍”标签页的切换。
 */
function switchTeamTab(toShared) {
    const { myTeamsTabBtn, sharedTeamsTabBtn } = uiElements;
    if ((toShared && sharedTeamsTabBtn.classList.contains('active')) || (!toShared && myTeamsTabBtn.classList.contains('active'))) {
        return;
    }
    sharedTeamsTabBtn.classList.toggle('active', toShared);
    myTeamsTabBtn.classList.toggle('active', !toShared);
    renderActiveTabList();
}

/**
 * 处理浏览器后退/前进按钮的事件。
 * 该函数现在能够区分“关闭模态框”和“从主视图返回”两种情况。
 */
function handlePopState(event) {
    // 前进回筛选页：历史条目本身就标着 `modal:'filters'`，栈已在上次后退时弹空，需重新打开。
    // 不 pushState（地址已经由浏览器恢复），只补 UI 与栈。
    if (event.state && event.state.modal === 'filters' && !state.modalStack.includes('filters')) {
        if (typeof openFiltersModal === 'function') openFiltersModal({ fromHistory: true });
        return;
    }

    // 优先检查模态框堆栈。如果堆栈不为空，则后退操作旨在关闭模态框。
    if (state.modalStack.length > 0) {
        const modalType = state.modalStack.pop(); // 从堆栈中弹出模态框类型

        // --- 特殊情况：处理堆叠式模态框（例如，在抽奖结果上打开英雄详情）---
        if (modalType === 'details' && state.modalContext && typeof state.modalContext.onClose === 'function') {
            const onClose = state.modalContext.onClose;
            // 魂魄交易列表 → 详情 → 关闭：下层列表要立即回来。
            // 这里等 280ms 淡出再恢复，会先露出一段背景页，主观上就是“卡了一下”。
            const restoreDelay = state.modalContext.restoreLowerImmediately ? 0 : 280;
            closeModalAnimated(uiElements.modal, onClose, restoreDelay); // 淡出结束再恢复下层模态框
            return; // `onClose` 已处理状态，直接返回
        }

        // --- 标准模态框关闭逻辑 ---
        let modal;
        switch (modalType) {
            case 'details': modal = uiElements.modal; break;
            case 'filters': modal = uiElements.filtersModal; break;
            case 'help': modal = uiElements.helpModal; break;
            case 'lbTalentHelp': modal = uiElements.lbTalentHelpModal; break;
            case 'multiSelect': modal = uiElements.multiSelectModal; break;
            case 'importSettings': modal = uiElements.importSettingsModal; break;
            case 'exportSettings': modal = uiElements.exportSettingsModal; break;
            case 'summonSummary': modal = uiElements.summonSummaryModal; break;
            case 'redeemCodes': modal = uiElements.redeemCodesModal; break;
            case 'heroPortrait':
                modal = document.getElementById('image-modal');
                // 不要在开始淡出时就 dispose：那会先把 canvas 立绘抽掉，
                // 背景卡和光环还在 280ms 退场里 → 看起来像逐层关闭。
                // 等淡出结束再拆播放器并复位类名，三层一起消失。
                break;
        }

        if (modal) {
            if (modalType === 'heroPortrait') {
                closeModalAnimated(modal, () => {
                    modal.classList.remove('show-hero-portrait');
                    if (typeof disposeActiveAnimationPlayer === 'function') disposeActiveAnimationPlayer();
                });
            } else {
                closeModalAnimated(modal);
            }
        }

        // 仅当最后一个模态框关闭时，才恢复页面滚动
        if (state.modalStack.length === 0) {
            document.body.classList.remove('modal-open');
        }
        return; // 已处理模态框关闭，结束函数
    }

    // --- 如果模态框堆栈为空，则后退/前进操作旨在切换主视图 ---
    // ⚠ 不能再靠"哪个激活标志为真"去猜（旧写法是 team 开着就关 team、lottery 开着就关 lottery）：
    //   那样在**前进**时方向是反的（历史目的地是 lottery，当前显示 team ⇒ 会被关成列表）。
    //   现在按历史条目给的目的地派发：`history.state.view` 为准，地址上的 `?view=` 兜底
    //   （兜底覆盖"手输网址后从弹窗后退"这类没有 state 的路径）。
    let wantView = (event.state && event.state.view) || '';
    if (!wantView) {
        const vFromUrl = viewNameFromUrlParam(new URLSearchParams(window.location.search).get('view'));
        wantView = vFromUrl || 'list';
    }
    if (typeof applyMainView === 'function') { applyMainView(wantView); return; }
    // 回退到旧派发（理论上到不了这里：special-views.js 先于 main.js 加载）
    if (state.teamSimulatorActive) {
        toggleTeamSimulator();
    } else if (state.lotterySimulatorActive) {
        LotterySimulator.toggle();
    } else {
        showHeroListViewUI();
    }
}

/**
 * 创建一个防抖函数，防止函数被高频触发。
 * @param {Function} func - 要防抖的函数。
 * @param {number} delay - 延迟毫秒数。
 * @returns {Function} 防抖后的函数。
 */
function debounce(func, delay) {
    let timeout;
    return function (...args) {
        const context = this;
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(context, args), delay);
    };
}

/**
 * 遍历所有英雄，生成一个从“起源”到其下所有“家族”的映射表。
 * 这个函数在应用启动时调用一次。
 */
function populateOriginToFamiliesMap() {
    //console.log("[日志-映射生成] 开始生成 起源->家族 映射表...");
    const tempMap = {};

    state.allHeroes.forEach(hero => {
        if (hero.source && hero.family) {
            if (hero.sourceId) {
                const originKey = String(hero.sourceId).toLowerCase();
                const familyKey = String(hero.family).toLowerCase();

                if (!tempMap[originKey]) {
                    tempMap[originKey] = new Set(); // 使用 Set 自动去重
                }
                tempMap[originKey].add(familyKey);
            }
        }
    });

    // 将 Set 转换为数组，并赋值给在 data.js 中声明的全局变量
    for (const origin in tempMap) {
        originToFamiliesMap[origin] = Array.from(tempMap[origin]);
    }
    //console.log("[日志-映射生成] 映射表生成完毕:", originToFamiliesMap);
}

/**
 * 根据用户语言优先排序捐赠名单
 * @param {Array} originalList - 原始捐赠名单
 * @param {string} userLang - 用户语言偏好
 * @returns {Array} 排序后的捐赠名单
 */
function sortDonationListByLanguage(originalList) {
    // 一律用当前界面语言
    const userLang = state.currentLang;

    // 如果用户语言无效或不在映射中，返回原始顺序
    if (!userLang || !langDonorsMap[userLang]) {
        return [...originalList]; // 返回副本避免修改原数组
    }

    // 获取当前语言的捐赠者
    const langSpecificDonors = langDonorsMap[userLang];

    // 分离捐赠者：当前语言的捐赠者和其他捐赠者
    const currentLangDonors = [];
    const otherDonors = [];

    originalList.forEach(donor => {
        if (langSpecificDonors.includes(donor)) {
            currentLangDonors.push(donor);
        } else {
            otherDonors.push(donor);
        }
    });

    // 按语言映射中的顺序排序当前语言捐赠者
    const sortedCurrentLangDonors = langSpecificDonors.filter(donor =>
        currentLangDonors.includes(donor)
    );

    // 合并数组：当前语言捐赠者在前，其他捐赠者保持原顺序在后
    return [...sortedCurrentLangDonors, ...otherDonors];
}

/**
 * 动态渲染捐赠者列表。
 * 该函数根据列表内容长度智能调整滚动速度和名单总长度，以实现无缝、自然的滚动效果。
 */
let _donationListLayoutStale = false;
const DONATION_ITEM_COLORS = [
    'hsl(0, 100%, 50%)',
    'hsl(30, 100%, 50%)',
    'hsl(120, 100%, 50%)',
    'hsl(210, 100%, 50%)',
    'hsl(270, 100%, 50%)',
    'hsl(300, 100%, 50%)'
];
function renderDonationList(sortedDonationList) {
    const wrapper = document.querySelector('.donation-list-wrapper');
    const container = document.getElementById('donation-list-box');

    if (!wrapper || !container) {
        console.error('找不到捐赠者列表的容器元素。');
        return false; // 返回 false 表示未成功渲染，以便外部逻辑判断
    }

    // 在校验/测量时记录"当时页头是收起的"：回到主页后需要按真实宽度重排并从头启动动画。
    if (wrapper.offsetWidth === 0) _donationListLayoutStale = true;

    // 清空旧内容，先渲染一次原始名单以测量长度
    container.innerHTML = '';
    // 遍历字符串数组并创建元素
    sortedDonationList.forEach(donorName => {
        const donationItem = document.createElement('span');
        donationItem.classList.add('donation-item');
        donationItem.textContent = donorName;
        container.appendChild(donationItem);
    });

    const originalListWidth = container.scrollWidth;
    // 页头被聊天/刷图/通缉视图临时隐藏时 offsetWidth 为 0，用一个保守目标宽度，
    // 保证回到列表后名单仍够铺满一屏、动画不会出现空白。
    const wrapperWidth = wrapper.offsetWidth ||
        Math.min(1200, Math.max(320, Math.round(window.innerWidth * 0.8)));

    // 始终滚动：名单不够长时先重复到至少一屏宽，再复制一倍做 -50% 无缝循环。
    // 这样无论 20 种语言的名单长短、桌面还是手机，跑马灯都不会停住。
    if (!sortedDonationList.length || !wrapperWidth) {
        container.style.setProperty('animation-duration', '0s', 'important');
        return false;
    }

    const repeatTimes = Math.max(1, Math.ceil(wrapperWidth / Math.max(originalListWidth, 1)));
    const halfItems = [];
    for (let i = 0; i < repeatTimes; i++) halfItems.push(...sortedDonationList);
    // 颜色按 DOM 顺序每 6 项循环一次。让半份长度成为 6 的整数倍，
    // 滚到 -50% 接回第二份开头时颜色相位正好回到红色，接缝不会跳色；
    // 同一个名字在重复的不同位置也可以拿到不同颜色。
    while (halfItems.length % DONATION_ITEM_COLORS.length !== 0) {
        halfItems.push(...sortedDonationList);
    }
    const donorsToRender = [...halfItems, ...halfItems];

    container.innerHTML = '';
    donorsToRender.forEach((donorName, index) => {
        const donationItem = document.createElement('span');
        donationItem.classList.add('donation-item');
        donationItem.textContent = donorName;
        donationItem.style.color = DONATION_ITEM_COLORS[index % DONATION_ITEM_COLORS.length];
        container.appendChild(donationItem);
    });

    const totalWidth = container.scrollWidth;
    const halfWidth = totalWidth / 2;
    const duration = Math.max(6, halfWidth / 50); // 最低 6s，避免短名单转得过快
    // 用 inline !important 压过「减少动态效果」里 `animation-duration:.01ms !important`，
    // 让跑马灯在移动端开启减弱动画时仍按正常速度滚动；悬停暂停由 CSS 单独控制。
    container.style.setProperty('animation-duration', `${duration}s`, 'important');
    container.style.setProperty('animation-iteration-count', 'infinite', 'important');

    return true; // 始终返回 true，由调用方加 is-scrolling
}

/**
 * 按当前真实可见宽度同步捐赠跑马灯：
 * - 页头收起（聊天/通缉/刷图/抽奖/队伍）时不启动动画，避免隐藏期间空转；
 * - 回到列表后按真实宽度重排，并从头启动，避免从隐藏期间的中途相位继续。
 */
function syncDonationMarquee() {
    const wrapper = document.querySelector('.donation-list-wrapper');
    const container = document.getElementById('donation-list-box');
    if (!wrapper || !container) return;

    if (wrapper.offsetWidth === 0) {
        container.classList.remove('is-scrolling');
        _donationListLayoutStale = true;
        return;
    }

    if (_donationListLayoutStale) {
        _donationListLayoutStale = false;
        if (typeof donationList !== 'undefined'
            && typeof sortDonationListByLanguage === 'function') {
            renderDonationList(sortDonationListByLanguage(donationList));
        }
    }

    if (!container.children.length) {
        container.classList.remove('is-scrolling');
        return;
    }

    // 移除后强制 reflow 再挂上：确保从头开始，而不是接着隐藏期间已走过的动画相位。
    container.classList.remove('is-scrolling');
    void container.offsetWidth;
    container.classList.add('is-scrolling');
}
// 供 special-views / 队伍 / 抽奖等懒加载视图在恢复页头后调用。
window.syncDonationMarquee = syncDonationMarquee;
window.addEventListener('donation-marquee-sync', syncDonationMarquee);

/**
 * 检查赞助是否被隐藏
 */
function isDonateHidden() {
    const cookieValue = getCookie('hideDonate');
    // 如果cookie不存在，默认显示赞助（不隐藏）
    return cookieValue === 'true';
}

/**
 * 切换赞助显示状态
 */
function toggleDonate() {
    const currentlyHidden = isDonateHidden();
    const newState = !currentlyHidden;
    setCookie('hideDonate', newState.toString(), 365);

    // 更新按钮文本
    updateDonateButton();

    // 控制赞助脚本的加载/移除
    if (newState) {
        removeDonateScript();
    } else {
        loadDonateScript();
    }
}

/**
 * 抽奖/队伍视图（含"等待骨架"）打开期间：页头赞助块与捐赠榜由视图自己收起
 * （`lottery-mode-active` / `team-mode-active`，骨架期也会打上）。
 * 异步数据回调要据此让位，不能把这两块翻出来。
 */
function isHeaderCollapsedByView() {
    if (document.body.classList.contains('lottery-mode-active')
        || document.body.classList.contains('team-mode-active')) {
        return true;
    }
    // 聊天/通缉/刷图等 inline 特殊视图也会收起页头。异步回调（如捐赠名单渲染完成后）
    // 调 updateDonateButton() 时若只判断 lottery/team，会把已隐藏的捐赠榜重新翻出来。
    return ['wanted-mission-view', 'farming-guide-view', 'chat-simulator-view'].some(id => {
        const el = document.getElementById(id);
        return !!el && !el.classList.contains('hidden');
    });
}

/**
 * 更新赞助按钮的显示文本
 */
function updateDonateButton() {
    const button = document.getElementById('toggle-donate-btn');
    const langDict = i18n[state.currentLang];
    const isHidden = isDonateHidden();
    if (button) {
        button.textContent = isHidden ? langDict.showDonate : langDict.hideDonate;
    }
    // 跑马灯属自动播放动效（WCAG 2.2.2）：此按钮就是它的可见"隐藏"控制
    const container = document.querySelector('.donation-list-container-wrapper');
    // 抽奖/队伍（含等待骨架）打开态下这块由视图自己收着：捐赠者数据异步到达时若这里把它翻出来，
    // 会看到「捐赠榜闪一下又消失」（骨架期尤其明显）。
    if (container) container.classList.toggle('hidden', isHidden || isHeaderCollapsedByView());
    if (typeof syncDonationMarquee === 'function') syncDonationMarquee();
}

/**
 * 加载赞助脚本
 */
function loadDonateScript() {
    return;
    // 检查是否已存在赞助脚本
    if (document.querySelector('script[src*="overlay-widget.js"]')) {
        return;
    }

    // 创建并加载脚本
    const script = document.createElement('script');
    script.src = 'https://storage.ko-fi.com/cdn/scripts/overlay-widget.js';
    script.onload = function () {
        if (typeof kofiWidgetOverlay !== 'undefined') {
            kofiWidgetOverlay.draw('heroplan', {
                'type': 'floating-chat',
                'floating-chat.donateButton.text': '',
                'floating-chat.donateButton.background-color': '#794bc4',
                'floating-chat.donateButton.text-color': '#fff'
            });
        }
    };
    document.head.appendChild(script);
}

/**
 * 移除赞助脚本和相关的DOM元素
 */
function removeDonateScript() {
    // 移除脚本
    const scripts = document.querySelectorAll('script[src*="overlay-widget.js"]');
    scripts.forEach(script => script.remove());

    // 移除Ko-fi创建的浮动聊天元素
    const kofiElements = document.querySelectorAll('[id*="kofi"], .kofi-overlay, .floatingchat-container-wrap, .floatingchat-container-wrap-mobi');
    kofiElements.forEach(element => element.remove());

    // 清理全局变量（如果存在）
    if (typeof kofiWidgetOverlay !== 'undefined') {
        delete window.kofiWidgetOverlay;
    }
}

// ==================== 二进制收藏编码/解码 ====================

function crc32(data) {
    let crc = -1;
    for (let i = 0; i < data.length; i++) {
        crc ^= data[i];
        for (let j = 0; j < 8; j++) {
            crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
        }
    }
    return (crc ^ -1) >>> 0;
}

function base64UrlEncode(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    const binary = atob(str);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

/**
 * 将收藏数组（如 ['hero1-0', 'hero2-1']）编码为二进制 Base64 URL 字符串
 */
function encodeFavoritesToBinary(favoritesArray) {
    if (!favoritesArray || favoritesArray.length === 0) return '';

    const selectedIndices = [];
    favoritesArray.forEach(fav => {
        const hero = resolveHeroByIdentity(fav);
        if (hero) selectedIndices.push(hero.originalIndex);
    });

    if (selectedIndices.length === 0) return '';

    const maxIndex = Math.max(...selectedIndices);
    const bitLen = maxIndex + 1;
    const bitmap = new Uint8Array(Math.ceil(bitLen / 8));

    selectedIndices.forEach(i => {
        bitmap[Math.floor(i / 8)] |= (1 << (7 - (i % 8)));
    });

    const version = 1;
    const header = new Uint8Array(5);
    header[0] = version;
    new DataView(header.buffer).setUint32(1, bitLen, false); // 大端

    const payload = new Uint8Array(header.length + bitmap.length);
    payload.set(header);
    payload.set(bitmap, header.length);

    const crc = crc32(payload);
    const finalBuffer = new Uint8Array(payload.length + 4);
    finalBuffer.set(payload);
    new DataView(finalBuffer.buffer).setUint32(payload.length, crc, false);

    return base64UrlEncode(finalBuffer);
}

/**
 * 从二进制 Base64 URL 字符串解码为收藏数组
 */
function decodeFavoritesFromBinary(binaryStr) {
    if (!binaryStr) return [];

    try {
        const buffer = base64UrlDecode(binaryStr);
        const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

        if (buffer.length < 9) return [];

        const version = view.getUint8(0);
        const bitLen = view.getUint32(1, false);
        const bitmapLength = Math.ceil(bitLen / 8);
        const expectedLength = 1 + 4 + bitmapLength + 4;

        if (buffer.length !== expectedLength) {
            console.warn('二进制收藏数据长度不匹配');
            return [];
        }

        const payloadLength = 1 + 4 + bitmapLength;
        const payload = new Uint8Array(buffer.buffer, buffer.byteOffset, payloadLength);
        const storedCrc = view.getUint32(payloadLength, false);
        const calculatedCrc = crc32(payload);

        if (storedCrc !== calculatedCrc) {
            console.warn('二进制收藏数据 CRC 校验失败');
            return [];
        }

        const bitmap = new Uint8Array(buffer.buffer, buffer.byteOffset + 5, bitmapLength);
        const selectedIndices = [];

        for (let i = 0; i < bitLen; i++) {
            if (bitmap[Math.floor(i / 8)] & (1 << (7 - (i % 8)))) {
                selectedIndices.push(i);
            }
        }

        const favorites = [];
        selectedIndices.forEach(idx => {
            const hero = state.allHeroes.find(h => h.originalIndex === idx);
            if (hero) favorites.push(heroIdentity(hero));
        });

        return favorites;
    } catch (e) {
        console.error('解码二进制收藏失败', e);
        return [];
    }
}
/* ============================================================
 * 自定义英雄列表（灵魂交换/自定义显示列表）
 *   · 输入解析：支持数组、三分组对象 { five, fifteen, thirty }，
 *     以及任意含英雄ID的配置 JSON（如 rewards[].id）自动提取已知英雄ID
 *   · 分享链接：沿用「分享收藏」的二进制位图 + CRC32 + Base64URL 算法，
 *     参数 `?bclist=`，按分组存 groupCount 张位图；打开网址即自动弹窗
 * ============================================================ */
function _customListKnownHeroIds() {
    const known = new Set();
    (state.allHeroes || []).forEach(h => { if (h && h.heroId) known.add(h.heroId); });
    return known;
}

/** 从任意 JSON 值里递归提取已知英雄ID（保持出现顺序、去重）。 */
function extractCustomListHeroIds(value, knownIds) {
    const out = [];
    const seen = new Set();
    const add = v => {
        if (typeof v === 'string' && knownIds.has(v) && !seen.has(v)) {
            seen.add(v);
            out.push(v);
        }
    };
    const walk = node => {
        if (typeof node === 'string') { add(node); return; }
        if (Array.isArray(node)) { node.forEach(walk); return; }
        if (node && typeof node === 'object') {
            const idKeys = ['id', 'heroId', 'hero_id', 'heroID'];
            idKeys.forEach(k => { if (typeof node[k] === 'string') add(node[k]); });
            Object.keys(node).forEach(k => {
                if (idKeys.indexOf(k) >= 0) return;
                const v = node[k];
                if (v && typeof v === 'object') walk(v);
                else if (typeof v === 'string') add(v);
            });
        }
    };
    walk(value);
    return out;
}

/**
 * 解析自定义列表输入。
 * 返回 { groups: [ids, ...], grouped: boolean }：
 *   · 含 five / fifteen / thirty 任一关键字 ⇒ 按三分组（缺失/为空的组为空数组）
 *   · 否则（数组 / 任意配置 JSON）⇒ 自动提取英雄ID，归入单分组
 */
function parseCustomHeroListInput(raw) {
    const text = String(raw == null ? '' : raw).trim();
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (err) {
        throw new Error('JSON 解析失败：' + err.message);
    }
    const known = _customListKnownHeroIds();
    if (Array.isArray(parsed)) {
        return { groups: [extractCustomListHeroIds(parsed, known)], grouped: false };
    }
    if (parsed && typeof parsed === 'object') {
        const groupKeys = ['five', 'fifteen', 'thirty'];
        const found = {};
        Object.keys(parsed).forEach(k => {
            const lk = String(k).toLowerCase();
            if (groupKeys.indexOf(lk) >= 0) found[lk] = parsed[k];
        });
        if (Object.keys(found).length > 0) {
            return {
                groups: groupKeys.map(k => {
                    const v = found[k];
                    if (v === undefined) return [];
                    return extractCustomListHeroIds(Array.isArray(v) ? v : [v], known);
                }),
                grouped: true
            };
        }
        // 没有三分组关键字：任意配置 JSON（如 rewards: [{type:'Hero', id:'...'}]）自动提取
        return { groups: [extractCustomListHeroIds(parsed, known)], grouped: false };
    }
    if (typeof parsed === 'string') {
        return { groups: [extractCustomListHeroIds([parsed], known)], grouped: false };
    }
    throw new Error('格式错误：请提供 JSON 数组，或包含 five/fifteen/thirty 的对象。');
}

/**
 * 将自定义列表（分组数组）编码为二进制 Base64 URL 字符串。
 * 格式：version(1B)=1 | groupCount(1B) | bitLen(4B BE) | groupCount × 位图 | crc32(4B BE)
 */
function encodeCustomListToBinary(groups) {
    const srcGroups = Array.isArray(groups) ? groups.slice(0, 3) : [];
    if (srcGroups.length === 0) return '';
    const indexGroups = srcGroups.map(g => {
        const arr = [];
        (Array.isArray(g) ? g : []).forEach(id => {
            const hero = resolveHeroByIdentity(id);
            if (hero && typeof hero.originalIndex === 'number') arr.push(hero.originalIndex);
        });
        return Array.from(new Set(arr));
    });
    const all = indexGroups.reduce((a, b) => a.concat(b), []);
    if (all.length === 0) return '';

    const maxIndex = Math.max(...all);
    const bitLen = maxIndex + 1;
    const byteLen = Math.ceil(bitLen / 8);
    const groupCount = indexGroups.length;

    const header = new Uint8Array(6);
    header[0] = 1; // 版本
    header[1] = groupCount;
    new DataView(header.buffer).setUint32(2, bitLen, false); // 大端

    const payload = new Uint8Array(header.length + groupCount * byteLen);
    payload.set(header);
    indexGroups.forEach((indices, gi) => {
        const off = header.length + gi * byteLen;
        indices.forEach(i => {
            payload[off + Math.floor(i / 8)] |= (1 << (7 - (i % 8)));
        });
    });

    const crc = crc32(payload);
    const finalBuffer = new Uint8Array(payload.length + 4);
    finalBuffer.set(payload);
    new DataView(finalBuffer.buffer).setUint32(payload.length, crc, false);
    return base64UrlEncode(finalBuffer);
}

/** 将 `?bclist=` 的二进制 Base64 URL 字符串解码为分组数组（每项为英雄身份键/heroId）。 */
function decodeCustomListFromBinary(binaryStr) {
    if (!binaryStr) return [];
    try {
        const buffer = base64UrlDecode(binaryStr);
        if (buffer.length < 10) return [];
        const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
        const version = view.getUint8(0);
        if (version !== 1) return [];
        const groupCount = view.getUint8(1);
        if (groupCount < 1 || groupCount > 3) return [];
        const bitLen = view.getUint32(2, false);
        if (!bitLen || bitLen > 100000) return [];
        const byteLen = Math.ceil(bitLen / 8);
        const expectedLength = 6 + groupCount * byteLen + 4;
        if (buffer.length !== expectedLength) {
            console.warn('二进制自定义列表数据长度不匹配');
            return [];
        }
        const payloadLength = 6 + groupCount * byteLen;
        const payload = new Uint8Array(buffer.buffer, buffer.byteOffset, payloadLength);
        const storedCrc = view.getUint32(payloadLength, false);
        if (storedCrc !== crc32(payload)) {
            console.warn('二进制自定义列表数据 CRC 校验失败');
            return [];
        }
        const groups = [];
        for (let gi = 0; gi < groupCount; gi++) {
            const off = 6 + gi * byteLen;
            const ids = [];
            for (let i = 0; i < bitLen; i++) {
                if (buffer[off + Math.floor(i / 8)] & (1 << (7 - (i % 8)))) {
                    const hero = state.allHeroes.find(h => h.originalIndex === i);
                    if (hero) ids.push(heroIdentity(hero));
                }
            }
            groups.push(ids);
        }
        return groups;
    } catch (e) {
        console.error('解码自定义英雄列表失败', e);
        return [];
    }
}

/* ==== 突破 / 天赋 / 天赋优先级：站内居中下拉菜单 ==== */
/* 原生 <select> 的展开列表由系统绘制，CSS 无法把 option 调居中；这里保留原生 select 的
   值、disabled 与 change 事件，只额外生成一层居中的 MD3 触发器和选项菜单。 */
(function () {
  'use strict';
  var TARGET_IDS = ['default-limit-break-select', 'default-talent-select', 'default-talent-strategy-select', 'modal-limit-break-select', 'modal-talent-select', 'modal-talent-strategy-select'];
  var activeClose = null;

  function enhance(select) {
    if (!select || select.dataset.md3SelectReady === '1') return;
    select.dataset.md3SelectReady = '1';

    var wrap = document.createElement('div');
    wrap.className = 'md3-select';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.classList.add('md3-select-native');
    select.setAttribute('tabindex', '-1');

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'md3-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    var labelEl = select.id ? document.querySelector('label[for="' + select.id + '"]') : null;
    if (labelEl) {
      if (!labelEl.id) labelEl.id = select.id + '-label';
      trigger.setAttribute('aria-labelledby', labelEl.id);
    }
    wrap.appendChild(trigger);

    var menu = document.createElement('div');
    menu.className = 'md3-select-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;
    var host = select.closest('dialog') || document.body;
    if (host.tagName === 'DIALOG') menu.classList.add('in-dialog');
    host.appendChild(menu);

    var isOpen = false;

    function currentText() {
      var opt = select.options[select.selectedIndex];
      return opt ? opt.textContent.trim() : '';
    }

    function sync() {
      trigger.textContent = currentText();
      trigger.disabled = !!select.disabled;
      wrap.classList.toggle('disabled', !!select.disabled);
    }

    function rebuild() {
      menu.innerHTML = '';
      Array.prototype.forEach.call(select.options, function (opt) {
        var item = document.createElement('button');
        item.type = 'button';
        item.className = 'md3-select-option';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
        item.textContent = opt.textContent.trim();
        item.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          select.value = opt.value;
          sync();
          select.dispatchEvent(new Event('change', { bubbles: true }));
          rebuild();
          close();
          trigger.focus({ preventScroll: true });
        });
        menu.appendChild(item);
      });
    }

    function place() {
      var rect = trigger.getBoundingClientRect();
      var host = menu.parentElement;
      var inDialog = host && host.tagName === 'DIALOG';
      var hostRect = host.getBoundingClientRect();
      var originX = hostRect.left + (host.clientLeft || 0);
      var originY = hostRect.top + (host.clientTop || 0);
      menu.style.width = Math.round(rect.width) + 'px';
      menu.style.left = Math.round(rect.left - originX + (inDialog ? host.scrollLeft : 0)) + 'px';
      menu.style.maxHeight = '260px';
      menu.hidden = false;
      var natural = menu.scrollHeight;
      var limitBottom = inDialog ? hostRect.bottom : window.innerHeight;
      var limitTop = inDialog ? hostRect.top : 0;
      var below = limitBottom - rect.bottom - 8;
      var above = rect.top - limitTop - 8;
      var openUp = below < Math.min(natural, 180) && above > below;
      var maxH = Math.max(80, Math.min(260, openUp ? above : below));
      menu.style.maxHeight = maxH + 'px';
      var height = Math.min(natural, maxH);
      menu.style.top = Math.round((openUp ? rect.top - originY - height - 4 : rect.bottom - originY + 4) + (inDialog ? host.scrollTop : 0)) + 'px';
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      wrap.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      menu.hidden = true;
      if (activeClose === close) activeClose = null;
    }

    function open() {
      if (select.disabled) return;
      if (activeClose) activeClose();
      isOpen = true;
      activeClose = close;
      wrap.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      rebuild();
      place();
      requestAnimationFrame(function () {
        var cur = menu.querySelector('.md3-select-option[aria-selected="true"]') || menu.firstElementChild;
        if (cur) cur.focus({ preventScroll: true });
      });
    }

    trigger.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (isOpen) close(); else open();
    });
    trigger.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isOpen) open();
      } else if (e.key === 'Escape') {
        close();
      }
    });
    menu.addEventListener('keydown', function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll('.md3-select-option'));
      var idx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var next = e.key === 'ArrowDown' ? Math.min(idx + 1, items.length - 1) : Math.max(idx - 1, 0);
        if (items[next]) items[next].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
        trigger.focus({ preventScroll: true });
      } else if (e.key === 'Tab') {
        close();
      }
    });

    document.addEventListener('pointerdown', function (e) {
      if (isOpen && !wrap.contains(e.target) && !menu.contains(e.target)) close();
    }, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', function (e) {
      if (isOpen && !menu.contains(e.target)) close();
    }, true);

    if (host.tagName === 'DIALOG') {
      host.addEventListener('close', close);
      host.addEventListener('cancel', close);
    }
    select.addEventListener('focus', open);
    select.addEventListener('change', function () {
      sync();
      if (isOpen) { rebuild(); place(); }
    });
    // 程序化赋值（如首次从 Cookie 恢复默认设置）不会触发 change；
    // 由调用方派发此事件，让可见触发器立即跟上原生 select 的当前值。
    select.addEventListener('md3-select-refresh', sync);

    if (typeof MutationObserver === 'function') {
      new MutationObserver(function () {
        sync();
        if (isOpen) { rebuild(); place(); }
      }).observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled'] });
    }

    sync();
    setTimeout(sync, 120);
  }

  function init() {
    TARGET_IDS.forEach(function (id) { enhance(document.getElementById(id)); });
  }

  var scanTimer = null;
  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () { scanTimer = null; init(); }, 0);
  }
  if (typeof MutationObserver === 'function' && document.body) {
    new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }

})();
