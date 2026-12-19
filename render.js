// render.js: 负责将数据渲染到页面上，主要是英雄列表和详情模态框。

/**
 * 官方 `PassiveSkillIcon.Configure` 的两层底：
 *   · `displayAsTrait=true` ⇒ 圆形 `passive_trait_backround`（trait 优先）；
 *   · `passiveSkillType="Resist"` 且 id 不含 `"all"` ⇒ `resist_shield`；
 *   · 其余 ⇒ 原图标直接当底层。
 * 数据来自 `data/PassiveSkillIconFlags.json`；档缺失时 trait 用内置两个 id 兜底，
 * resist 退回旧的前缀判断（仅作兼容，不再作为主口径）。
 */
function isTraitPassiveSkill(key) {
    if (!key) return false;
    return (typeof TraitPassiveSkillIds !== 'undefined')
        && TraitPassiveSkillIds
        && typeof TraitPassiveSkillIds.has === 'function'
        && TraitPassiveSkillIds.has(key);
}

function isResistPassiveSkill(key) {
    if (!key || isTraitPassiveSkill(key)) return false;
    if (typeof ResistPassiveSkillIds !== 'undefined'
        && ResistPassiveSkillIds
        && typeof ResistPassiveSkillIds.has === 'function') {
        return ResistPassiveSkillIds.has(key);
    }
    return String(key).startsWith('resist_');
}

/** 结果区真正的滚动容器：标题栏下方的 body；旧结构没有 body 时回退到外层。 */
function getResultsScrollElement() {
    return uiElements.resultsScrollBody || uiElements.resultsWrapper;
}



/**
 * 根据皮肤标识符获取对应的图标文件名。
 * @param {string} skinIdentifier - 皮肤标识符 (e.g., 'C1', 'Toon')。
 * @returns {string|null} 图标文件名或null。
 */
function getCostumeIconName(hero) {
    if (!hero || hero.costume_id === 0) return '';
    let costumeId = hero.costume_id;
    if (hero.family === 'classic') {
        if (hero.rarity === 3 && costumeId > 1) {
            costumeId = costumeId + 1;
        }
    }

    if (hero.family != 'classic') {
        if (costumeId === 2) {
            costumeId = 3;
        }
    }
    state.currentLang
    const classicMap = {
        1: 'c1',
        2: 'c2',
        3: 'toon',
        4: 'glass',
        5: 'stylish'
    };
    return classicMap[costumeId] || 'c1';
}

/**
 * 获取带服装图标的、格式化后的英雄名称HTML。
 * @param {object} hero - 英雄对象。
 * @returns {string} HTML字符串。
 */
function getFormattedHeroNameHTML(hero) {
    if (!hero) return '';
    let content = hero.name || '';
    const iconName = getCostumeIconName(hero);
    if (iconName) {
        // 服装类型标签走 `costume_type_<码>.json` 字典（全 20 语言齐全）。
        const skinLabel = (typeof Lang !== 'undefined') ? Lang.t('costume_type', iconName) : iconName;
        content = content + `<img loading="lazy" src="imgs/costume/${iconName}.webp" decoding="async" class="costume-icon" alt="${iconName} costume" title="${skinLabel}"/>`;
    }
    return content;
}

/**
 * 「平衡数据」切换（官方第二表）——**按节独立切换**。
 *
 * 数据口径：`hero._balanced` 是**差异档**解析来的（见 `utils.js::balancedFieldsFrom`），
 *   **键存在 = 该节与常规不同 = 该节要显示按钮**；`hero._normalSnapshot` 存常规版用于切回。
 * ⚠ `passiveSkills` 是对象数组、`effects` 是字符串数组，两者**分别**切换、互不牵连。
 */
// 属性节的字段（切换三围时要整体换掉，战力 power 与 lb1/lb2 一并重算）
const BALANCED_STAT_KEYS = ['attack', 'defense', 'health', 'power', 'lb1', 'lb2'];

/** 记录"常规版"基线（必须在字段还是常规值时调用）。 */
function ensureBalancedSnapshot(hero) {
    if (!hero) return;
    const snap = { effects: hero.effects, passiveSkills: hero.passiveSkills, familyBonus: hero.familyBonus };
    BALANCED_STAT_KEYS.forEach(k => { snap[k] = hero[k]; });
    hero._normalSnapshot = snap;
}

/**
 * 按平衡三围重算属性。优先用 `hero._balancedDef`（`characters_balanced.json` 的第二表**完整定义**）；
 * 没有该档时退回"常规基底 + 差异字段合并"（`computeHeroStats` 只用 rarity/baseAttack/baseDefense/baseHealth）。
 */
function applyBalancedStats(hero) {
    if (typeof computeHeroStats !== 'function') return;
    const def = hero._balancedDef
        || (hero._balanced && hero._balanced.stats && hero._baseStats
            ? Object.assign({}, hero._baseStats, hero._balanced.stats) : null);
    if (!def) return;
    const s = computeHeroStats(def);
    hero.attack = s.attack; hero.defense = s.defense; hero.health = s.health; hero.power = s.power;
    hero.lb1 = s.lb1; hero.lb2 = s.lb2;
}

/** 恢复常规属性（从基线快照）。 */
function restoreNormalStats(hero) {
    const snap = hero._normalSnapshot;
    if (!snap) return;
    BALANCED_STAT_KEYS.forEach(k => { if (snap[k] !== undefined) hero[k] = snap[k]; });
}

/**
 * 重算列表/详情页展示用的 `displayStats`（改了三围后必须重算，否则显示的还是旧值）。
 * ⚠ `filters.js::applyFiltersAndRender` 里的 `defaultSettings` 是**函数内局部变量**取不到；
 *   这里的口径是**逐字段等价**：从筛选面板的"默认"选择器现场读同样的值。
 */
function refreshBalancedDisplayStats(hero) {
    const fi = uiElements && uiElements.filterInputs;
    if (typeof calculateHeroStats !== 'function' || !fi || !fi.defaultLimitBreakSelect) return;
    hero.displayStats = calculateHeroStats(hero, {
        lb: fi.defaultLimitBreakSelect.value,
        talent: fi.defaultTalentSelect.value,
        strategy: fi.defaultTalentStrategySelect.value,
        manaPriority: fi.defaultManaPriorityCheckbox.checked
    });
}

/** 按各节开关把 hero 字段指向平衡版 / 常规版。 */
function applyBalancedSections(hero) {
    const b = hero && hero._balanced;
    if (!b) return;
    const on = hero._balancedOn || (hero._balancedOn = {});
    const snap = hero._normalSnapshot;
    if (!snap) return;
    ['effects', 'passiveSkills', 'familyBonus'].forEach(k => {
        hero[k] = (on[k] && (k in b)) ? b[k] : snap[k];
    });
    if ('stats' in b && on.stats) applyBalancedStats(hero);
    else restoreNormalStats(hero);
    refreshBalancedDisplayStats(hero);
    // ⚠ 动态数值(`[#Dynamic]`→`<span class="dynamic-value">`)是按**当前正文**解析的 ⇒
    //   换文本后旧解析表作废（否则 span 会错位、参数也选错一张表）。
    //   只置空不重算：消费方只有详情弹窗，随后的 renderDetailsInModal 会按需重解析；
    //   切语言对全量英雄调本函数，就地重算等于批量付 2173 次属性重算+正则扫描。
    hero.dynamicDoTEffects = undefined;
}

/** 服装奖励选择器当前档位；控件不存在（该英雄无服装奖励表）⇒ 按该英雄的最多套。 */
function modalCostumeSets(hero) {
    const el = document.getElementById('modal-costume-picker');
    if (el) {
        const sel = el.querySelector('.costume-opt.selected');
        return sel ? (parseInt(sel.dataset.value, 10) || 0) : 0;
    }
    return (hero && hero.costumeMaxSets) || 0;
}

/**
 * 详情页当前的档位选择（突破/天赋/策略/法力优先/服装）+ 手点过的天赋树节点——这些都只存在于 DOM /
 * `TalentTree` 闭包里，而 `renderDetailsInModal` 重建整块内容时会按**筛选面板的全局默认值**重置它们。
 * ⇒ 原地重渲染（切换平衡数据）前必须先读出来，再作为 `context.tier` 传回去。
 * `nodes` 只在**当前树 ≠ 预设自动路径**（= 用户手点过，或档位与树不一致）时才带；
 *   完全一致就别钉住，否则换破限档/服装时自动路径不按新档位重算。
 *   「无天赋」的自动路径是**空集** ⇒ 树里哪怕只有一个节点也属于手动状态，同样要钉住。
 * @returns {{lb:string,talent:string,strategy:string,manaPriority:boolean,costume:number,nodes:string[]|null}|null}
 *          「突破与天赋详情」面板没开 ⇒ 没有这些控件 ⇒ null
 */
function readModalTierSettings(hero) {
    const lb = document.getElementById('modal-limit-break-select');
    const talent = document.getElementById('modal-talent-select');
    if (!lb || !talent) return null;
    const strategy = document.getElementById('modal-talent-strategy-select');
    const mana = document.getElementById('modal-mana-priority-checkbox');
    const tier = {
        lb: lb.value,
        talent: talent.value,
        strategy: strategy ? strategy.value : 'atk-hp-def',
        manaPriority: !!(mana && mana.checked),
        costume: modalCostumeSets(hero),
        nodes: null
    };
    if (typeof TalentTree !== 'undefined' && TalentTree.getPath
        && TalentTree.getAutoPath && typeof heroTierStats === 'function') {
        const cur = TalentTree.getPath().slice().sort().join(',');
        const auto = TalentTree.getAutoPath(tier.strategy, tier.manaPriority, tier.talent,
            heroTierStats(hero, { lb: tier.lb, costume: tier.costume })).slice().sort().join(',');
        if (cur && cur !== auto) tier.nodes = TalentTree.getPath();
    }
    return tier;
}

/**
 * 切换**某一节**的平衡数据（再点恢复）。只影响该节，其它节不动。
 * @param {object} hero
 * @param {'effects'|'passiveSkills'|'familyBonus'} section
 */
function toggleBalancedData(hero, section) {
    const b = hero && hero._balanced;
    if (!b || !(section in b)) return;
    if (!hero._normalSnapshot) ensureBalancedSnapshot(hero);
    hero._balancedOn = hero._balancedOn || {};
    hero._balancedOn[section] = !hero._balancedOn[section];
    // 重渲染前留住用户在详情页手选的档位（否则整块内容按筛选面板默认值重建 ⇒ 档位被抹掉）
    const tier = readModalTierSettings(hero);
    applyBalancedSections(hero);        // 内部作废 DoT 解析缓存，下面重渲染时按需重解析
    if (typeof renderDetailsInModal === 'function') renderDetailsInModal(hero, { tier: tier });
}

/**
 * 平衡档的 `stats` 里是否含**三围**字段（baseAttack/baseDefense/baseHealth）。
 * ⚠ 只改魔力速度/元素/稀有度等的英雄，三围算出来是一样的 ⇒ 属性区不给按钮（点了没可见变化）。
 */
function hasBalancedBaseStats(hero) {
    // 官方平衡更新未启用时，属性区也不提供平衡切换。
    if (typeof state === 'undefined' || !state.balanceEnabled) return false;
    // ① 差异档里直接带三围字段
    const b = hero && hero._balanced && hero._balanced.stats;
    if (b && ('baseAttack' in b || 'baseDefense' in b || 'baseHealth' in b)) return true;
    // ② 有第二表完整定义时，逐字段比对（覆盖"只改三围、技能文本没变"的英雄）
    const d = hero && hero._balancedDef, n = hero && hero._baseStats;
    if (d && n) {
        return d.baseAttack !== n.baseAttack || d.baseDefense !== n.baseDefense
            || d.baseHealth !== n.baseHealth;
    }
    return false;
}

/** 某节标题旁的「切换平衡数据」按钮 HTML；该节无平衡数据则返回空串。 */
function balancedToggleHTML(hero, section) {
    // 官方平衡更新未启用时，详情页也不出现任何平衡切换按钮。
    if (typeof state === 'undefined' || !state.balanceEnabled) return '';
    const b = hero && hero._balanced;
    if (!b || !(section in b)) return '';
    if (section === 'stats' && !hasBalancedBaseStats(hero)) return '';
    const on = !!(hero._balancedOn && hero._balancedOn[section]);
    const d = (typeof i18n !== 'undefined') ? (i18n[state.currentLang] || {}) : {};
    // 官方启用时默认展示平衡版：on=true ⇒「显示默认数据」；点回默认后 ⇒「恢复平衡数据」
    const label = on ? (d.balancedShowDefault || 'Show Default Data')
        : (d.balancedRestoreBalanced || 'Restore Balanced Data');
    return ' <span class="balanced-toggle reset-tag" id="toggle-balanced-btn-' + section
        + '" data-section="' + section + '" title="' + label + '">' + label + '</span>';
}

// ── 分块渲染（改善 INP / LCP）──────────────────────────────────────────
// 一次性 `innerHTML` 塞进 2000+ 行会形成超长任务：既推迟首屏内容绘制（LCP），
// 又让主线程长时间无法响应交互（INP）。改为：先同步画出首屏若干行，
// 其余行在浏览器空闲时续渲 —— 每批都很短，主线程能及时让出。
var _tableRenderGen = 0;        // 渲染代号：防止上一次未完成的续渲继续往新结果里追加
const TABLE_ROW_CHUNK = 60;     // 每批渲染的行数（约一屏多一点）
var _lastRenderedHeroesRef = null; // 上次完整渲染的筛选结果数组引用：退出特殊视图时据此跳过冗余整表重渲
const VT_THRESHOLD = 120;       // 行数超过此值启用虚拟滚动：DOM 只留可见窗口，初始/重渲/退出/滚动均 O(可见行数)
const VT_OVERSCAN = 8;          // 可见区上下各多渲染的缓冲行数
var _vtRowH = 57;               // 行高（uniform；首次渲染后按实际校正）
var _vtHeroes = null;           // 虚拟滚动当前完整结果数组（null=未启用，走全量分块渲染）
var _vtBuildRow = null;         // 当前 buildRow 闭包（供滚动重绘复用）
var _vtColspan = 0;
var _vtRange = null;            // 当前窗口 [start,end)
var _vtScrollBound = false;
var _vtRafPending = false;

// 卡片视图：按“行窗口”虚拟化，避免 2000+ 张头像卡一次性建 DOM。
var _cardHeroes = null;
var _cardLayout = { cols: 5, cardW: 0, cardH: 150, gap: 6, padX: 6, width: 0 };
var _cardRange = null;
var _cardNodes = new Map();      // index → 已建卡片节点；滚动只增删边界，不重建整个窗口
var _cardScrollBound = false;
var _cardRafPending = false;
const CARD_OVERSCAN_ROWS = 4;
const CARD_BASE_PAD = 8;

function yieldToMain() {
    if (typeof scheduler !== 'undefined' && typeof scheduler.yield === 'function') return scheduler.yield();
    return new Promise(resolve => setTimeout(resolve, 0));
}

/**
 * 当前抽奖池是否支持玩家自选精选英雄（官方 playerSelectedFeaturedEntityConfig：
 * amountOfSelectableFeaturedSlots>0 或 entitiesToChooseFrom 非空）。
 * 不支持时，精选位完全由官方配置决定 ⇒ 禁用模拟器的"添加/移除精选英雄"功能，
 * 列表收藏位恢复成普通收藏星号（★/☆ 可点切换收藏）。
 */
function lotteryFeaturedSelfSelectEnabled() {
    const pool = state.currentSummonData;
    if (!pool) return false;
    return (pool.amountOfSelectableFeaturedSlots || 0) > 0
        || ((pool.entitiesToChooseFrom || []).length > 0);
}

/**
 * 渲染主列表的英雄表格。
 * @param {object[]} heroes - 要渲染的英雄对象数组。
 */
async function renderTable(heroes) {
    const heroTable = uiElements.heroTable;
    if (!heroTable) return;

    updateResultsHeader(); // 首先更新结果头部信息
    syncHeroViewSwitch();

    // 卡片视图只换列表内部的呈现方式；筛选/排序结果、特殊视图容器和详情打开路径都复用原逻辑。
    if (state.listViewMode === 'cards' && uiElements.heroCardView) {
        heroTable.classList.add('hidden');
        uiElements.heroCardView.classList.remove('hidden');
        _vtHeroes = null;
        _vtRange = null;
        renderCards(heroes);
        _lastRenderedHeroesRef = heroes;
        return;
    }

    if (uiElements.heroCardView) {
        uiElements.heroCardView.classList.add('hidden');
        resetHeroCardNodes();
        _cardHeroes = null;
    }
    heroTable.classList.remove('hidden');

    const langDict = i18n[state.currentLang];
    const heroesToProcess = heroes.filter(h => h.english_name);
    const favoritedCount = heroesToProcess.filter(isFavorite).length;
    const shouldPredictFavoriteAll = heroesToProcess.length > 0 && favoritedCount < heroesToProcess.length;

    let favHeaderIcon = (state.teamSimulatorActive || state.lotterySimulatorActive) ? '⬆️' : (shouldPredictFavoriteAll ? '★' : '☆');

    // 定义表头
    // ⚠ 尾冒号只能**按需**去：`filter.charactersearch.*` 那 5 个标签（族系/元素/家族/法力速度/稀有度）
    //   用的是官方检索词条，**本身不带冒号** ⇒ 无条件 `.slice(0,-1)` 会把最后一个真字符砍掉
    //   （「稀有度」变「稀有」）。`filters.js` / `ui.js` 那两处早就是按需去的。
    const noColon = s => String(s == null ? '' : s).replace(/:\s*$/, '');
    const headers = {
        fav: favHeaderIcon, image: langDict.avatarLabel, name: noColon(langDict.nameLabel),
        element: noColon(langDict.elementLabelShort || langDict.elementLabel), rarity: noColon(langDict.rarityLabel),
        class: noColon(langDict.classLabel), speed: noColon(langDict.speedLabel),
        power: langDict.minPower, attack: langDict.minAttack,
        defense: langDict.minDefense, health: langDict.minHealth,
        types: noColon(langDict.skillTypeLabel)
    };
    const colKeys = Object.keys(headers);
    const sortableKeys = ['name', 'element', 'rarity', 'class', 'speed', 'power', 'attack', 'defense', 'health'];

    // 渲染表头
    let thead = heroTable.querySelector('thead');
    if (!thead) thead = heroTable.appendChild(document.createElement('thead'));

    thead.innerHTML = '<tr aria-rowindex="1">' + colKeys.map(key => {
        const isSortable = sortableKeys.includes(key);
        let sortIndicator = '';
        if (isSortable && state.currentSort.key === key) {
            sortIndicator = state.currentSort.direction === 'asc' ? '▲' : '▼';
        }
        let headerText = headers[key];

        if (key === 'fav') {
            if (state.teamSimulatorActive || state.lotterySimulatorActive) return `<th class="col-fav"></th>`; // 模拟器模式下为空
            const favHeaderClass = shouldPredictFavoriteAll ? 'favorited' : '';
            headerText = '⭐';
            return `<th class="col-fav favorite-all-header ${favHeaderClass}" title="${langDict.favHeaderTitle}">${headerText}</th>`;
        }
        // 移动端稀有度列窄、列名又长 ⇒ 用 star.webp 代替文字（CSS 断点切换，桌面仍是文字）
        const headerInner = key === 'rarity'
            ? `<span class="th-label">${headerText}</span><img loading="lazy" src="imgs/other/star.webp" decoding="async" class="th-star-icon" alt="${headerText}">`
            : headerText;
        return `<th class="col-${key} ${isSortable ? 'sortable' : ''}" data-sort-key="${key}">${headerInner}<span class="sort-indicator">${sortIndicator}</span></th>`;
    }).join('') + '</tr>';

    // 渲染表格内容
    let tbody = heroTable.querySelector('tbody');
    if (!tbody) tbody = heroTable.appendChild(document.createElement('tbody'));

    if (heroes.length === 0) {
        _vtHeroes = null; _vtRange = null;
        tbody.innerHTML = `<tr><td colspan="${colKeys.length}" class="empty-results-message">${langDict.noResults}</td></tr>`;
        return;
    }

    const buildRow = (hero, rowIdx, avatarPriority) => {
        const isHeroFavorite = isFavorite(hero);
        const cellsHTML = colKeys.map(key => {
            let content = '';
            const displayStats = hero.displayStats || {};

            // 根据列键名格式化内容
            if (['power', 'attack', 'defense', 'health'].includes(key)) {
                const icons = { power: '💪', attack: '⚔️', defense: '🛡️', health: '❤️' };
                content = `${icons[key]} ${displayStats[key] || 0}`;
            } else if (key === 'rarity') {
                content = `${hero[key] || ''}<img loading="lazy" src="imgs/other/star.webp" decoding="async" class="rarity-star-icon" alt="⭐">`;
            } else if (key === 'types') {
                // 技能标签列：渲染成图标
                const skillTags = getSkillTagsForHero(hero);

                // 处理不同类型的返回值
                let tagsArray = [];
                if (Array.isArray(skillTags)) {
                    tagsArray = skillTags;
                } else if (typeof skillTags === 'string') {
                    tagsArray = skillTags.split(',').map(tag => tag.trim());
                } else if (hero[key]) {
                    // 直接从 hero[key] 获取数据
                    const typesData = hero[key];
                    if (Array.isArray(typesData)) {
                        tagsArray = typesData;
                    } else if (typeof typesData === 'string') {
                        tagsArray = typesData.split(',').map(tag => tag.trim());
                    }
                }

                // 过滤空值
                tagsArray = tagsArray.filter(tag => tag);

                if (tagsArray.length === 0) {
                    return `<td class="col-types"></td>`;
                }

                let iconsHtml = '';
                tagsArray.forEach(tag => {
                    const chineseKey = tag;   // 标签本来就是 CN 键

                    // 2. 移除文件名中的斜杠等特殊字符
                    const sanitizedFilename = chineseKey.replace(/\//g, '');

                    // 3. 悬浮提示用当前语言文本（`skill_types_<码>.json`）
                    const tagLabel = (typeof Lang !== 'undefined') ? Lang.t('skill_types', chineseKey) : tag;

                    // 4. 构建单个图标HTML
                    iconsHtml += `<img loading="lazy" src="imgs/skill/${sanitizedFilename}.webp" decoding="async" 
                      class="skill-icon" 
                      alt="${tagLabel}" 
                      title="${tagLabel}" />`;
                });

                // 4. 返回包含多个图标的单元格
                return `<td class="col-types">${iconsHtml}</td>`;
            } else if (key === 'name') {
                // 名字直接用字典值：名字全部来自 `langs_json/heroes_name_<码>.json`，
                // **本身就不带「元素后缀 / 服装后缀」**，无需清洗。
                const displayName = hero.name || '';

                // 非英文界面时，**仅列表**在名字后附英文名，便于跨语言识别；
                // 详情页不加（见 renderDetailsInModal 的 nameBlockHTML）。英文界面下两者相同 ⇒ 自动不重复。
                // ⚠ 判据就是「英文名 ≠ 显示名」，**不要**改成「界面语言 ≠ en 就一律附」：fi/de/pl 的官方名
                //   大量本来就是英文，那些行按本判据不附括号是**预期行为**
                //   （改成按语言会让 fi 出现 `Niki (Niki)`）。
                //   Mimic 的名字在每种语言都已译 ⇒ 看起来"只有 Mimic 带括号"。
                const _enSuffix = (hero.english_name && hero.english_name !== displayName)
                    ? `<span class="hero-en-name">(${hero.english_name})</span>` : '';
                content = `${displayName}${_enSuffix}`;
            } else if (key === 'class' && hero[key]) {
                const classIcon = String(hero.classId || hero[key]).toLowerCase();
                content = `<img loading="lazy" src="imgs/classes/${classIcon}.webp" decoding="async" class="class-icon" alt="${hero[key]}"/>${hero[key]}`;
            } else if (key === 'element' && hero[key]) {
                const colorIcon = String(hero.elementId || hero[key]).toLowerCase();
                return `<td class="col-element"><img loading="lazy" src="imgs/element/${colorIcon}.webp" decoding="async" class="color-icon" alt="${hero[key]}" title="${hero[key]}"/></td>`;
            } else if (key === 'fav') {
                let icon;
                let cssClass = '';
                let favTitle = '';
                // 该格语义：'featured' = ⬆️ 加入精选/队伍；'favorite' = ★/☆ 收藏。
                // 详情弹窗的收藏按钮只同步 'favorite' 格，不会把 ⬆️ 覆盖成星号。
                let favKind = 'favorite';

                const simPool = state.currentSummonData;
                const chooseList = (simPool && Array.isArray(simPool.entitiesToChooseFrom)) ? simPool.entitiesToChooseFrom : [];
                // 自选精选池里，只有真正能进精选槽的英雄（5★ 且在 entitiesToChooseFrom 名单内）才显示 ⬆️；
                // 其余英雄仍显示列表原本的收藏星号，收藏状态照常可点。
                const canAddToFeatured = state.lotterySimulatorActive
                    && lotteryFeaturedSelfSelectEnabled()
                    && hero.rarity === 5
                    && (chooseList.length === 0 || chooseList.includes(hero.heroId));

                if (state.teamSimulatorActive) {
                    icon = '⬆️';
                    favKind = 'featured';
                } else if (canAddToFeatured) {
                    favKind = 'featured';
                    icon = '⬆️';
                    // 已在精选槽里的英雄置灰，不可重复添加
                    const inFeatured = (state.customFeaturedHeroes || [])
                        .some(fh => fh && fh.heroId === hero.heroId);
                    if (inFeatured) cssClass = 'disabled';
                } else {
                    const isHeroFavorite = isFavorite(hero);
                    if (isFavoritable(hero)) {
                        icon = isHeroFavorite ? '★' : '☆';
                        cssClass = isHeroFavorite ? 'favorited' : '';
                    } else {
                        // 未推出的未来英雄：收藏位用锁标志，不可点（main.js 委托跳过 favorite-upcoming）
                        icon = '🔒';
                        cssClass = 'favorite-upcoming';
                        favTitle = (langDict.favoriteLockedTitle || '尚未发布，暂不可收藏')
                            + (hero.releaseDate ? ` (${String(hero.releaseDate).slice(0, 10)})` : '');
                    }
                }
                return `<td class="col-fav"><span class="favorite-toggle-icon ${cssClass}" data-hero-id="${hero.originalIndex}" data-fav-kind="${favKind}"${favTitle ? ` title="${favTitle}"` : ''}>${icon}</span></td>`;
            } else if (key === 'image') {
                const gradientBg = getHeroColorLightGradient(hero.elementId);
                let imageSrc; // 先声明变量

                // ▼▼▼ 为训练师英雄设置特殊头像路径 ▼▼▼
                if (String(hero.family).toLowerCase() === 'trainer') {
                    // 如果是训练师，则强制使用 hero.image 属性中我们预设的路径
                    imageSrc = hero.image;
                } else {
                    // 对于所有其他英雄，保留原始逻辑
                    imageSrc = hero.heroId ? `imgs/hero_icon/${hero.heroId}.webp` : getLocalImagePath(hero.image);
                }
                const heroColorClass = getColorGlowClass(hero.elementId);

                // --- 检查英雄是否有皮肤并生成图标HTML ---
                let costumeIconHtml = '';
                const iconName = getCostumeIconName(hero);
                if (iconName) {
                    // 使用一个新的、专门用于头像的CSS类
                    costumeIconHtml = `<img loading="lazy" src="imgs/costume/${iconName}.webp" decoding="async" class="table-avatar-costume-icon" alt="${iconName} costume" title=""/>`;
                }

                return `<td class="col-image">
                            <div class="hero-avatar-container ${heroColorClass}">
                                <div class="hero-avatar-background" style="background: ${gradientBg};"></div>
                                <img src="${imageSrc}" class="hero-avatar-image" alt="${hero.name}" loading="${rowIdx < TABLE_ROW_CHUNK ? 'eager' : 'lazy'}" decoding="async"${avatarPriority ? ` fetchpriority="${avatarPriority}"` : (rowIdx < 2 ? ' fetchpriority="high"' : '')} onerror="this.src='imgs/not_found.webp'">
                                ${costumeIconHtml}
                            </div>
                        </td>`;
            } else {
                content = hero[key] || '';
            }

            if (key === 'family' && content) content = getDisplayName(content, 'family');
            if (Array.isArray(content) && key !== 'types') content = content.join(', ');

            return `<td class="col-${key}">${content}</td>`;
        }).join('');
        return `<tr class="table-row" data-hero-id="${hero.originalIndex}" aria-rowindex="${rowIdx + 2}">${cellsHTML}</tr>`;
    };

    heroTable.setAttribute('aria-rowcount', String(heroes.length + 1));

    // 大列表虚拟滚动：DOM 只留可见窗口 + 上下 spacer 维持滚动高度，根治 2000+ 行的布局/重建成本
    if (heroes.length > VT_THRESHOLD) {
        renderVirtualized(heroes, buildRow, colKeys.length);
        _lastRenderedHeroesRef = heroes;
        return;
    }
    _vtHeroes = null; _vtRange = null;   // 小列表全量渲染，关闭虚拟滚动

    // ── 分块构建 + 续渲：首屏一批同步画出（LCP），其余每批让出主线程（INP）──
    const gen = ++_tableRenderGen;
    const total = heroes.length;
    let i = 0;
    const firstEnd = Math.min(TABLE_ROW_CHUNK, total);
    const firstBatch = [];
    for (; i < firstEnd; i++) firstBatch.push(buildRow(heroes[i], i));
    tbody.innerHTML = firstBatch.join('');
    adjustStickyHeaders();
    scrollToTableTop();

    while (i < total) {
        await yieldToMain();
        if (gen !== _tableRenderGen) return;   // 已有更新的渲染 ⇒ 放弃本次续渲
        const end = Math.min(i + TABLE_ROW_CHUNK, total);
        const batch = [];
        for (; i < end; i++) batch.push(buildRow(heroes[i], i));
        tbody.insertAdjacentHTML('beforeend', batch.join(''));
    }
    if (total > TABLE_ROW_CHUNK) adjustStickyHeaders();
    _lastRenderedHeroesRef = heroes;   // 本批结果已完整落 DOM（中途被 gen 守卫放弃则不标记 ⇒ 下次仍重渲）
}

/**
 * 列表 DOM 是否已最新、可跳过整表重渲：当前筛选结果与上次完整渲染是同一数组引用、
 * 行数与 DOM 吻合、且不在模拟器模式。特殊视图进出只切 .hidden 不改筛选 ⇒ 引用不变 ⇒
 * 退出时跳过重建 2000+ 行（否则阻塞主线程数百毫秒，表现为退出后点击延迟/丢失）。
 * 筛选/排序/语言/设置变化都会产生新引用或直接重渲 ⇒ 判据自动失效，不会漏更新。
 */
function isListRenderFresh() {
    const heroes = state.filteredHeroes;
    if (!heroes || heroes.length === 0 || heroes !== _lastRenderedHeroesRef) return false;
    if (state.teamSimulatorActive || state.lotterySimulatorActive) return false;
    if (state.listViewMode === 'cards') {
        return !!uiElements.heroCardView
            && !uiElements.heroCardView.classList.contains('hidden')
            && _cardHeroes === heroes;
    }
    const tbody = uiElements.heroTable && uiElements.heroTable.querySelector('tbody');
    if (!tbody) return false;
    if (_vtHeroes === heroes) return true;                        // 虚拟滚动：窗口已按当前数组渲染
    return tbody.querySelectorAll('tr').length === heroes.length;  // 全量渲染：行数吻合
}

/** 同步表格/卡片切换按钮的选中态。 */
function syncHeroViewSwitch() {
    const switcher = uiElements.heroViewSwitch;
    if (!switcher) return;
    const mode = state.listViewMode === 'cards' ? 'cards' : 'table';
    switcher.querySelectorAll('.hero-view-switch-btn').forEach(btn => {
        const active = btn.dataset.viewMode === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (uiElements.heroCardZoom) {
        uiElements.heroCardZoom.hidden = mode !== 'cards';
        if (uiElements.heroCardZoomRange) {
            uiElements.heroCardZoomRange.value = String(state.heroCardZoom || 100);
        }
        if (uiElements.heroCardZoomValue) {
            uiElements.heroCardZoomValue.textContent = `${state.heroCardZoom || 100}%`;
        }
    }
}

/** 卡片网格响应式列数；缩放条会同时改变目标卡片宽度、列数与 166:225 的卡片高度。 */
function computeHeroCardLayout() {
    const view = uiElements.heroCardView;
    const wrapper = uiElements.resultsWrapper;
    const width = Math.max(280, (view && view.clientWidth) || (wrapper && wrapper.clientWidth) || 360);
    const narrow = width <= 560;
    const medium = !narrow && width <= 900;
    const baseMaxCols = narrow ? 5 : (medium ? 6 : 9);
    const baseMinCardW = narrow ? 64 : (medium ? 92 : 125);
    const gap = narrow ? 6 : (medium ? 8 : 12);
    const padX = narrow ? 6 : 10;
    const zoom = Math.min(140, Math.max(80, Number(state.heroCardZoom) || 100)) / 100;
    const maxCols = Math.max(2, Math.round(baseMaxCols / zoom));
    const minCardW = baseMinCardW * zoom;
    const contentW = Math.max(1, width - padX * 2);
    const cols = Math.min(maxCols, Math.max(2, Math.floor((contentW + gap) / (minCardW + gap))));
    const cardW = Math.max(1, (contentW - gap * (cols - 1)) / cols);
    // 卡片使用 166:225 的头像原图比例，文字底框叠在头像下半部，不再额外占高度。
    const cardH = Math.max(1, (cardW - 4) * 225 / 166 + 4);
    // width 一并带出：卡片区宽度变化时（根滚动条出现/消失）据此判断是否要重排。
    return { cols, cardW, cardH, gap, padX, zoom, width };
}

function applyHeroCardLayout(layout) {
    const view = uiElements.heroCardView;
    if (!view) return;
    view.style.setProperty('--hero-card-columns', String(layout.cols));
    view.style.setProperty('--hero-card-gap', layout.gap + 'px');
    view.style.setProperty('--hero-card-height', layout.cardH + 'px');
    view.style.setProperty('--hero-card-pad-x', layout.padX + 'px');
    view.style.setProperty('--hero-card-width', layout.cardW + 'px');
}

function getHeroCardImageSrc(hero) {
    if (String(hero.family).toLowerCase() === 'trainer') return hero.image;
    return hero.heroId ? `imgs/hero_icon/${hero.heroId}.webp` : getLocalImagePath(hero.image);
}

/** 卡片头像沿用详情页的矩形原图、渐变底与角标，但不加被动/突破/天赋/立绘图标。 */
function buildHeroCard(hero, index, priority) {
    const langDict = i18n[state.currentLang] || {};
    const displayName = String(hero.name || '');
    const power = (hero.displayStats && hero.displayStats.power) || hero.power || 0;
    const glowClass = getColorGlowClass(hero.elementId);
    const gradientBg = getHeroColorLightGradient(hero.elementId);
    const imageSrc = getHeroCardImageSrc(hero);
    const classIcon = hero.class
        ? `<img loading="lazy" src="imgs/classes/${String(hero.classId || hero.class).toLowerCase()}.webp" decoding="async" class="hero-card-class-icon" alt="${escapeHtml(hero.class)}" title="${escapeHtml(hero.class)}">`
        : '';
    const familyIcon = hero.family
        ? `<img loading="lazy" src="imgs/family/${String(hero.family).toLowerCase()}.webp" decoding="async" class="hero-card-family-icon" alt="${escapeHtml(hero.family)}" onerror="this.style.display='none'">`
        : '';
    const costumeName = (typeof getCostumeIconName === 'function') ? getCostumeIconName(hero) : '';
    const costumeIcon = costumeName
        ? `<img loading="lazy" src="imgs/costume/${escapeHtml(costumeName)}.webp" decoding="async" class="hero-card-costume-icon" alt="costume" title="${escapeHtml(langDict.modalSkin || 'costume')}" onerror="this.style.display='none'">`
        : '';
    const elementId = String(hero.elementId || '').trim().toLowerCase();
    const elementIcon = elementId
        ? `<img loading="lazy" src="imgs/element/${elementId}.webp" decoding="async" class="hero-card-element-icon" alt="${escapeHtml(elementId)}" title="${escapeHtml(elementId)}" onerror="this.style.display='none'">`
        : '';
    const favoritable = typeof isFavoritable === 'function' ? isFavoritable(hero) : true;
    const favorited = typeof isFavorite === 'function' ? isFavorite(hero) : false;
    // 卡片与表格同口径：模拟器里能"加精选 / 加队伍"的英雄显示 ⬆️；
    // 其余（含固定精选池、低星、名单外英雄）仍是收藏星号 / 未发布锁标。
    const cardPool = state.currentSummonData;
    const cardChooseList = (cardPool && Array.isArray(cardPool.entitiesToChooseFrom)) ? cardPool.entitiesToChooseFrom : [];
    const cardAddToFeatured = state.lotterySimulatorActive
        && lotteryFeaturedSelfSelectEnabled()
        && hero.rarity === 5
        && (cardChooseList.length === 0 || cardChooseList.includes(hero.heroId));
    // 卡片收藏位改用内联 SVG：★/☆ 的字符基线、🔒 的彩色 emoji 在圆形底框里居中都不准，
    // 且 emoji 不受主题色控制；SVG 用 currentColor，flex 居中即可精确对心
    const cardStarSvg = '<svg class="icon-star" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.4l2.66 5.4 5.94.86-4.3 4.2 1.02 5.92L12 17.0l-5.32 2.78 1.02-5.92-4.3-4.2 5.94-.86z"/></svg>';
    // 锁标恢复成原来的 🔒 emoji（比线性 SVG 更醒目），居中交给 CSS 微调
    let favoriteIcon = '';
    if (state.teamSimulatorActive) {
        favoriteIcon = `<span class="favorite-toggle-icon hero-card-favorite" data-hero-id="${hero.originalIndex}" data-fav-kind="featured">⬆️</span>`;
    } else if (cardAddToFeatured) {
        const inFeatured = (state.customFeaturedHeroes || []).some(fh => fh && fh.heroId === hero.heroId);
        favoriteIcon = `<span class="favorite-toggle-icon hero-card-favorite${inFeatured ? ' disabled' : ''}" data-hero-id="${hero.originalIndex}" data-fav-kind="featured">⬆️</span>`;
    } else if (favoritable) {
        const title = escapeHtml(langDict.favoriteButtonTitle || '');
        favoriteIcon = `<span class="favorite-toggle-icon hero-card-favorite${favorited ? ' favorited' : ''}" data-hero-id="${hero.originalIndex}" data-fav-kind="favorite" title="${title}">${cardStarSvg}</span>`;
    } else {
        const title = escapeHtml((langDict.favoriteLockedTitle || '') + (hero.releaseDate ? ` (${String(hero.releaseDate).slice(0, 10)})` : ''));
        favoriteIcon = `<span class="favorite-toggle-icon hero-card-favorite favorite-upcoming" data-hero-id="${hero.originalIndex}" data-fav-kind="favorite" title="${title}">🔒</span>`;
    }
    let stars = '';
    if (hero.rarity && hero.rarity > 0) {
        stars = '<span class="hero-card-stars" aria-hidden="true">';
        for (let i = 0; i < hero.rarity; i++) {
            stars += '<img loading="lazy" src="imgs/other/star.webp" decoding="async" class="hero-card-star" alt="">';
        }
        stars += '</span>';
    }
    const loading = priority === 'high' ? 'eager' : 'lazy';
    const fetchPriority = priority === 'high' ? ' fetchpriority="high"' : '';
    return `<button type="button" class="hero-card ${glowClass}" data-hero-id="${hero.originalIndex}" data-card-index="${index}" aria-label="${escapeHtml(displayName)} ${escapeHtml(String(power))}">
        <span class="hero-avatar-container-modal hero-card-avatar">
            <span class="hero-avatar-background-modal" style="background: ${gradientBg};"></span>
            <img src="${imageSrc}" class="hero-avatar-image-modal" alt="${escapeHtml(displayName)}" loading="${loading}" decoding="async"${fetchPriority} onerror="this.src='imgs/not_found.webp'">
            <span class="hero-card-avatar-overlays">
                <span class="hero-card-top-row">
                    ${classIcon}
                    ${stars}
                </span>
                ${familyIcon}
                ${elementIcon}
                ${costumeIcon}
                ${favoriteIcon}
            </span>
            <span class="hero-card-info">
                <span class="hero-card-name" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>
                <span class="hero-card-power">
                    <span class="hero-card-power-label">${escapeHtml(langDict.minPower || '')}</span>
                    <span class="hero-card-power-value">${escapeHtml(String(power))}</span>
                </span>
            </span>
        </span>
    </button>`;
}

function heroCardViewportHeight() {
    const wrapper = getResultsScrollElement();
    const actual = wrapper ? wrapper.clientHeight : 0;
    // 结果区 CSS 上限是 75vh；清空卡片节点的瞬间 wrapper 会临时塌缩，
    // 因此虚拟窗口不能只信此刻的 clientHeight。
    const capacity = Math.round((window.innerHeight || 844) * 0.75);
    return Math.max(280, actual || 0, capacity || 600);
}

function heroCardComputeRange(viewHOverride) {
    const view = uiElements.heroCardView;
    const wrapper = getResultsScrollElement();
    const total = _cardHeroes ? _cardHeroes.length : 0;
    if (!view || !wrapper || !total) {
        return { start: 0, end: 0, startRow: 0, endRow: 0, totalRows: 0, pitch: 0, visibleStart: 0, visibleEnd: 0 };
    }
    const { cols, cardH, gap } = _cardLayout;
    const pitch = cardH + gap;
    const totalRows = Math.ceil(total / cols);
    const wrapperRect = wrapper.getBoundingClientRect();
    const viewRect = view.getBoundingClientRect();
    // 扣掉结果头/切换条占用的顶部：viewTop 固定为 view 在内容坐标里的起点。
    const viewTop = Math.max(0, viewRect.top - wrapperRect.top + wrapper.scrollTop);
    const localScroll = Math.max(0, wrapper.scrollTop - viewTop);
    const viewH = (viewHOverride > 0) ? viewHOverride : (wrapper.clientHeight || 600);
    const visibleStart = Math.max(0, Math.floor(localScroll / pitch));
    const visibleEnd = Math.min(totalRows, Math.ceil((localScroll + viewH) / pitch));
    const startRow = Math.max(0, visibleStart - CARD_OVERSCAN_ROWS);
    const endRow = Math.min(totalRows, visibleEnd + CARD_OVERSCAN_ROWS);
    return {
        start: startRow * cols,
        end: Math.min(total, endRow * cols),
        startRow,
        endRow,
        totalRows,
        pitch,
        visibleStart,
        visibleEnd
    };
}

function resetHeroCardNodes(resetSize = true) {
    const view = uiElements.heroCardView;
    if (view) {
        view.querySelectorAll('.hero-card img').forEach(im => {
            if (!im.complete) im.removeAttribute('src');
        });
        view.innerHTML = '';
        if (resetSize) {
            view.style.height = '';
            view.style.padding = '';
        }
    }
    _cardNodes.clear();
    _cardRange = null;
}

/** 卡片全局绝对定位：坐标只由它在完整结果中的索引决定，滚动换窗口时已有卡片绝不移动。 */
function placeHeroCardNode(node, index, cols, rtl, viewWidth) {
    const { cardW, cardH, gap, padX } = _cardLayout;
    const row = Math.floor(index / cols);
    const col = index % cols;
    node.style.position = 'absolute';
    node.style.top = `${CARD_BASE_PAD + row * (cardH + gap)}px`;
    node.style.width = `${cardW}px`;
    node.style.height = `${cardH}px`;
    node.style.right = 'auto';
    node.style.left = rtl
        ? `${viewWidth - padX - cardW - col * (cardW + gap)}px`
        : `${padX + col * (cardW + gap)}px`;
}

function heroCardPaint(forceRebuild) {
    const view = uiElements.heroCardView;
    if (!view) return;
    const langDict = i18n[state.currentLang] || {};
    const total = _cardHeroes ? _cardHeroes.length : 0;

    if (total === 0) {
        resetHeroCardNodes();
        view.innerHTML = `<div class="hero-card-empty empty-results-message">${escapeHtml(langDict.noResults || '')}</div>`;
        return;
    }

    // 先按稳定视口高度算窗口；旧节点全部保留着，wrapper 不会在清空瞬间塌缩。
    const range = heroCardComputeRange(heroCardViewportHeight());
    if (forceRebuild) resetHeroCardNodes(false);
    _cardRange = [range.start, range.end];
    const cols = _cardLayout.cols;
    const { cardH, gap } = _cardLayout;
    // 可视窗口只决定 DOM 里放哪些卡；内容总高度仅由完整结果行数决定，滚动中保持不变。
    view.style.position = 'relative';
    view.style.padding = '0';
    view.style.height = `${Math.max(0, range.totalRows * range.pitch - gap) + CARD_BASE_PAD * 2}px`;
    const viewWidth = view.clientWidth;
    const rtl = getComputedStyle(view).direction === 'rtl';

    // 1) 移除窗口外的卡片；先撤掉未完成图片的 src，避免快速滚动时旧请求占用连接池。
    for (const [idx, node] of Array.from(_cardNodes)) {
        if (idx >= range.start && idx < range.end) continue;
        node.querySelectorAll('img').forEach(im => { if (!im.complete) im.removeAttribute('src'); });
        node.remove();
        _cardNodes.delete(idx);
    }

    // 2) 只补新增的边界卡片；绝对坐标来自完整索引，保留的卡片及其图片原样不动。
    const missing = [];
    for (let i = range.start; i < range.end; i++) {
        if (!_cardNodes.has(i)) missing.push(i);
    }
    if (missing.length) {
        const cards = missing.map(i => {
            const inViewport = i >= range.visibleStart * cols && i < range.visibleEnd * cols;
            return buildHeroCard(_cardHeroes[i], i, inViewport ? 'high' : 'low');
        }).join('');
        const temp = document.createElement('div');
        temp.innerHTML = cards;
        const sorted = Array.from(_cardNodes.keys()).sort((a, b) => a - b);
        let cursor = 0;
        for (const node of Array.from(temp.children)) {
            const idx = Number(node.dataset.cardIndex);
            while (cursor < sorted.length && sorted[cursor] < idx) cursor++;
            const refNode = cursor < sorted.length ? _cardNodes.get(sorted[cursor]) : null;
            placeHeroCardNode(node, idx, cols, rtl, viewWidth);
            view.insertBefore(node, refNode || null);
            _cardNodes.set(idx, node);
        }
    }
}

function heroCardOnScroll() {
    if (!_cardHeroes || _cardRafPending) return;
    if (uiElements.heroTableView && uiElements.heroTableView.classList.contains('hidden')) return;
    _cardRafPending = true;
    requestAnimationFrame(() => {
        _cardRafPending = false;
        if (!_cardHeroes) return;
        if (uiElements.heroTableView && uiElements.heroTableView.classList.contains('hidden')) return;
        const range = heroCardComputeRange(heroCardViewportHeight());
        if (_cardRange && range.start === _cardRange[0] && range.end === _cardRange[1]) return;
        heroCardPaint();
    });
}

function renderCards(heroes) {
    const view = uiElements.heroCardView;
    const wrapper = getResultsScrollElement();
    if (!view) return;
    _cardHeroes = heroes;
    _cardLayout = computeHeroCardLayout();
    applyHeroCardLayout(_cardLayout);
    ensureHeroCardResizeObserver();
    if (wrapper) wrapper.scrollTop = 0;
    heroCardPaint(true);
    if (!_cardScrollBound && wrapper) {
        _cardScrollBound = true;
        wrapper.addEventListener('scroll', heroCardOnScroll, { passive: true });
    }
}

/** 窗口宽度变化后重算列数；保留当前滚动位置，重新计算可见窗口。 */
function heroCardLayoutEqual(a, b) {
    if (!a || !b) return false;
    return a.cols === b.cols &&
        Math.abs((a.width || 0) - (b.width || 0)) < 0.01 &&
        Math.abs(a.cardW - b.cardW) < 0.01 &&
        Math.abs(a.cardH - b.cardH) < 0.01 &&
        a.gap === b.gap &&
        a.padX === b.padX &&
        a.zoom === b.zoom;
}

function refreshHeroCardLayout() {
    if (state.listViewMode !== 'cards' || !_cardHeroes) return;
    const prev = _cardLayout;
    const next = computeHeroCardLayout();
    const same = heroCardLayoutEqual(prev, next);
    _cardLayout = next;
    if (!same) applyHeroCardLayout(next);
    // 手机浏览器工具栏收起时只改变视口高度，卡片宽度、列数和总滚动高度都不变；
    // 这时只增量补边界卡，绝不能整窗清空重建，否则会闪一下再跳。
    heroCardPaint(!same);
}

/**
 * 盯住卡片区自身宽度，宽度真的变了才重算布局。
 * window 的 resize 只在“滚动条消失”时触发（例如打开详情弹窗给 body 加 overflow:hidden
 * 后根滚动条让出的 15~17px），"滚动条回来"那一下不触发；只靠 resize 会让卡片保持按
 * 更宽的宽度排版，关闭弹窗后被结果区自己的竖向滚动条压住最右一列。这里两个方向都能回退。
 */
var _cardResizeObserver = null;
function ensureHeroCardResizeObserver() {
    if (_cardResizeObserver || typeof ResizeObserver !== 'function') return;
    const view = uiElements.heroCardView;
    if (!view) return;
    _cardResizeObserver = new ResizeObserver(() => {
        if (state.listViewMode !== 'cards' || !_cardHeroes) return;
        const width = view.clientWidth;
        if (width < 1) return;                                   // 视图隐藏（display:none）时不重算
        if (Math.abs(width - (_cardLayout.width || 0)) < 0.5) return;
        refreshHeroCardLayout();
    });
    _cardResizeObserver.observe(view);
}

// ── 虚拟滚动：只渲染可见窗口，上下用 spacer 行撑起总滚动高度（行高 uniform）──
function vtComputeRange() {
    const wrapper = getResultsScrollElement();
    const total = _vtHeroes.length;
    const scrollTop = wrapper ? wrapper.scrollTop : 0;
    const viewH = wrapper ? wrapper.clientHeight : 600;
    const visible = Math.ceil(viewH / _vtRowH);
    const start = Math.max(0, Math.floor(scrollTop / _vtRowH) - VT_OVERSCAN);
    const end = Math.min(total, start + visible + VT_OVERSCAN * 2);
    return [start, end];
}

function vtPaint() {
    const tbody = uiElements.heroTable && uiElements.heroTable.querySelector('tbody');
    if (!tbody || !_vtHeroes || !_vtBuildRow) return;
    const [start, end] = vtComputeRange();
    // 移除节点不会中止在途图片请求：快速拖动滚动条时中间窗口的请求会占满同域连接池，
    // 停在深处的当前窗口只能排队。撤换前主动取消被丢弃行的未完成请求；重叠行保留，
    // 重建后同 src 的 img 会复用仍在途/已缓存的资源。
    if (_vtRange) {
        tbody.querySelectorAll('tr.table-row').forEach(tr => {
            const idx = (+tr.getAttribute('aria-rowindex') || 0) - 2;
            if (idx >= start && idx < end) return;
            tr.querySelectorAll('img').forEach(im => { if (!im.complete) im.removeAttribute('src'); });
        });
    }
    _vtRange = [start, end];
    const total = _vtHeroes.length;
    const topH = start * _vtRowH;
    const botH = (total - end) * _vtRowH;
    const wrapper = getResultsScrollElement();
    const scrollTop = wrapper ? wrapper.scrollTop : 0;
    const viewH = wrapper ? wrapper.clientHeight : 600;
    const visStart = Math.floor(scrollTop / _vtRowH);
    const visEnd = Math.ceil((scrollTop + viewH) / _vtRowH);
    const parts = [];
    if (topH > 0) parts.push(`<tr class="vt-spacer" aria-hidden="true"><td colspan="${_vtColspan}" style="height:${topH}px"></td></tr>`);
    for (let i = start; i < end; i++) parts.push(_vtBuildRow(_vtHeroes[i], i, (i >= visStart && i < visEnd) ? 'high' : 'low'));
    if (botH > 0) parts.push(`<tr class="vt-spacer" aria-hidden="true"><td colspan="${_vtColspan}" style="height:${botH}px"></td></tr>`);
    tbody.innerHTML = parts.join('');
}

function vtOnScroll() {
    if (!_vtHeroes || _vtRafPending) return;
    // 列表被特殊视图隐藏(display:none)时 scrollTop 会归零并触发 scroll：此时重绘会把窗口
    // 重置到顶部，退出恢复滚动时再整窗重建 ⇒ 图标 img 节点被重建出现 alt 占位闪现。隐藏期间保持窗口不动。
    if (uiElements.heroTableView && uiElements.heroTableView.classList.contains('hidden')) return;
    _vtRafPending = true;
    requestAnimationFrame(() => {
        _vtRafPending = false;
        if (!_vtHeroes) return;
        if (uiElements.heroTableView && uiElements.heroTableView.classList.contains('hidden')) return;
        const [s, e] = vtComputeRange();
        if (_vtRange && s === _vtRange[0] && e === _vtRange[1]) return;   // 窗口未变 ⇒ 不重绘
        vtPaint();
    });
}

function renderVirtualized(heroes, buildRow, colspan) {
    _vtHeroes = heroes;
    _vtBuildRow = buildRow;
    _vtColspan = colspan;
    const wrapper = getResultsScrollElement();
    if (wrapper) wrapper.scrollTop = 0;   // 新结果回到顶部
    vtPaint();
    const firstRow = uiElements.heroTable.querySelector('tbody tr.table-row');
    if (firstRow) {
        const h = firstRow.offsetHeight;
        if (h > 0 && h !== _vtRowH) { _vtRowH = h; vtPaint(); }   // 按实际行高校正（跨语言微差）
    }
    adjustStickyHeaders();
    if (!_vtScrollBound && wrapper) {
        _vtScrollBound = true;
        wrapper.addEventListener('scroll', vtOnScroll, { passive: true });
    }
}

/**
 * 从技能描述中生成一个通用搜索词条。
 * 规则：移除所有符号和数值，用单个空格代替，并清理多余的空格。
 * @param {string} text - 原始技能描述文本。
 * @returns {string} - 处理后的通用搜索词条。
 */
function generateGeneralSearchTerm(text) {
    if (!text) return '';
    // 使用 \p{L} 和 u 标志来正确处理所有非字母字符。
    // \p{L} -> 匹配任何语言的字母 (包括汉字)。
    // [^\p{L}] -> 匹配任何【非】字母的字符 (因此包括数字、所有中英文标点、所有符号)。
    // + -> 匹配一个或多个连续的非字母字符。
    // g -> 全局匹配。
    // u -> 必须添加，用来开启对 \p{L} 这种Unicode属性的支持。
    const withSpaces = text.replace(/[^\p{L}]+/gu, ' ');

    // 去除字符串首尾可能产生的多余空格。
    return withSpaces.trim();
}

/**
 * 被动段在 DOM 里的**实际顺序** = 本体被动组逆序 + 服装奖励被动组逆序（本体组在前）。
 * `hero.passiveSkills` 是正序且服装奖励被动追加在尾部 ⇒ 直接按下标对齐 span 会错位。
 * 渲染（`renderDetailsInModal`）与动态数值解析/重算必须共用这一个函数。
 * @param {object} hero - 英雄对象。
 * @returns {Array<{id:string,title:string,text:string}>} 与 DOM 文档顺序一致的被动脉条。
 */
function orderedPassiveItems(hero) {
    const raw = (hero.passiveSkills && hero.passiveSkills.length)
        ? hero.passiveSkills.filter(p => p && (p.text || p.id))
        : (hero.passives || []).map(t => ({ id: '', title: '', text: t }));
    const bonusIds = (hero.costumeBonusPassiveSkillIds || [])
        .map(x => (x && typeof x === 'object') ? (x.id || '') : String(x || ''));
    const base = raw.filter(p => bonusIds.indexOf(p.id) < 0);
    const bonus = raw.filter(p => bonusIds.indexOf(p.id) >= 0);
    return [...base].reverse().concat([...bonus].reverse());
}

/**
 * 根据英雄当前的攻击力，更新模态框中所有动态伤害的数值。
 *
 * 只认渲染侧打的 `<span class="dynamic-value">`（由 `[#Dynamic]` 标记转换而来，见 `_renderOneCore`）。
 * 对齐方式 = **每段各自按文档顺序**：技能段扫 `hero.effects`、被动段扫 `orderedPassiveItems(hero)`、
 * 家族段扫 `hero.familyBonus` ⇒ 第 k 个 span ↔ 该段第 k 个标记
 * （⚠ 不能用"词条下标 = `<li>` 下标"：以 `[*]` 开头的词条行会并进上一条 `<li>`，下标会错位）。
 * @param {object} hero - 英雄对象。
 * @param {number} currentAttack - 英雄当前计算后的攻击力。
 */
function updateDynamicDoTDisplay(hero, currentAttack) {
    if (!hero.dynamicDoTEffects || hero.dynamicDoTEffects.length === 0 || !currentAttack) return;

    // 记下本次用的攻击力：翻译工具栏等**重渲染 effects 列表**的地方要用它再刷一遍
    hero._lastDynamicAttack = currentAttack;

    // 三段**各自**取自己的列表（被动/家族奖励段也有 `.skill-list` ⇒ 不能整页宽松取，
    // 也不能只取技能段——被动里的 `{DAMAGE}` 同样是攻击力参与计算的动态值）。
    const DYN_SECTIONS = {
        skill: '#modal-skill-effects-section',
        passive: '#modal-passives-section',
        family: '#modal-family-bonus-section'
    };
    Object.keys(DYN_SECTIONS).forEach(sec => {
        const entries = hero.dynamicDoTEffects.filter(x => (x.section || 'skill') === sec);
        if (!entries.length) return;
        const spans = document.querySelectorAll(DYN_SECTIONS[sec] + ' .dynamic-value');
        entries.forEach((dotInfo, k) => {
            const span = spans[k];
            if (!span) return;
            // 数值高亮会再套一层 <span style="color:…"> ⇒ 改写**最内层**，免得把颜色 span 一起抹掉
            const target = span.querySelector('span') || span;
            // 有 `(分子, 分母, 回合)` ⇒ 官方口径 `floor(当前攻击×分子/(1000×分母))×回合`（每回合先截断，回合数最后才乘），
            // 与导出时用的那个攻击力无关：LB/服装/天赋只要体现在 `currentAttack` 上就自动跟着走。
            // 缺参数 ⇒ 退回 `floor(攻击 × v0 / A0)`：截断压在总量上，误差 0~(回合−1)，且依赖 `refAttack` 锚点。
            const v0 = dotInfo.originalDamage, A0 = dotInfo.refAttack;
            const num = dotInfo.num, den = dotInfo.den, t = dotInfo.turns;
            const terms = dotInfo.terms;
            target.textContent = terms
                ? applyDynTerms(currentAttack, terms)
                : (num && den && t)
                    ? applyDynSpec(currentAttack, num, den, t)
                    : (A0 && v0)
                        ? Math.floor(currentAttack * v0 / A0)
                        : Math.round(dotInfo.coefficient * currentAttack);
        });
    });
}

// --- 关键词高亮逻辑 ---

/**
 * 关键字词表来自 `langs_json/highlight_<码>.json`，组名 → 渲染标记。
 * ⚠ 站点自己的高亮一律用 `[##ui_*]` 命名空间（不是官方的 `[##element*]`）：
 *   渲染器把它当作"自定义高亮"，**优先级高于官方颜色** —— 官方区间嵌在自定义区间里时让位。
 */
const HIGHLIGHT_GROUP_MARKUP = {
    elementblue: '[##ui_elementblue]',
    elementgreen: '[##ui_elementgreen]',
    elementpurple: '[##ui_elementpurple]',
    elementred: '[##ui_elementred]',
    elementyellow: '[##ui_elementyellow]',
    elementorange: '[##ui_elementorange]',
    special: '[##ui_special]',
};

// 无词间空格、按子串匹配的文字系统（汉字/假名）；韩文靠词尾助词成词，多字词同样按子串匹配，
// 单字韩文（불/물/독）仍按整词匹配，否则会在 불가능 这类词里误命中。
const HIGHLIGHT_CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HIGHLIGHT_HANGUL_RE = /\p{Script=Hangul}/u;

let _highlightTools = { data: null, regex: null, markup: null, pairs: null };

/** 词条查表键：`İ`.toLowerCase() 会留下组合点 U+0307，正则 `i` 不能折叠它 ⇒ 统一剥掉。 */
function highlightKey(str) {
    // NBSP（U+00A0）在官方文案里出现得很频繁（es 尤其多），归一成普通空格才能命中词表
    return str.toLowerCase().replace(/\u0307/g, '').replace(/\u00a0/g, ' ');
}

/**
 * 转义字符串中的正则表达式特殊字符。
 * @param {string} str 要转义的字符串。
 * @returns {string} 转义后的字符串。
 */
function escapeRegExp(str) {
    // $& 表示整个匹配到的字符串
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ============================================================
// 官方富文本标记 → HTML
// ============================================================
//
// 官方字典里带颜色的区间有三种（`lang_markup.py` 的取证口径）：
//   `[#RRGGBB]…[#]`       字面色值 —— 按官方原色渲染；
//   `[##elementblue]…[#]` 命名 token —— 映射到主题的 `--term-*`（日间是深色版、夜间是官方亮色）；
//   `[#!]…[#]`            默认标记（没有显式颜色）—— 走语义蓝 `--term-special`。
// 闭标记统一是 `[#]`，官方也允许写 `[/#]`。
//
// 站点自己的高亮规则（关键词组 / 被动标题 / 括号注释）统一用 `[##ui_*]`：
//   渲染器把它当成"自定义高亮"，**优先级最高** —— 官方色区间嵌在自定义区间里面时不再上色
//   （用户 2026-12-14 口径：自定义高亮规则始终最高优先级）。
// 关键词命中本身就是最内层 span（先插标记、后解析），天然赢过外层官方色。
const MARKUP_TOKEN_RE = /\[[^\[\]\n]{0,40}\]/g;

const MARKUP_NAMED_COLORS = {
    // 元素色回到站点语义色板（用户口径：恢复之前的配色，官方 5 色换成站点元素色）。
    // 烈火 → 红、冰雪 → 蓝、自然 → 绿、神圣 → 黄、暗黑 → 紫；日夜跟随主题。
    elementred: 'var(--term-red)',
    elementgreen: 'var(--term-green)',
    elementblue: 'var(--term-blue)',
    elementyellow: 'var(--term-yellow)',
    elementpurple: 'var(--term-purple)',
    elementorange: 'var(--term-orange)',
    // 稀有度档位名
    raritylegendary: 'var(--term-yellow)',
    rarityepic: 'var(--term-purple)',
    rarityrare: 'var(--term-blue)',
    rarityuncommon: 'var(--term-green)',
    raritycommon: 'inherit',
    // 少量界面色 token（活动/卡面文案里出现，技能文本极少）
    herocardred: 'var(--term-red)',
    herocardgreen: 'var(--term-green)',
    herocardblue: 'var(--term-blue)',
    herocardpurple: 'var(--term-purple)',
    specialpowerorange: 'var(--term-orange)',
    teameditblue: 'var(--term-blue)',
    fadedgrey: '#9AA0A6',
    default: 'inherit',
};

// 站点自定义高亮（非官方）的颜色。
// 注意：element* 关键词组里除了 5 个元素名，还混着「沉默/暴击/恶魔」这类红色词，
// 所以这里仍走主题红，**不能**统一改成官方元素色；元素名落在同族官方色区间时由
// renderSkillMarkup 改为继承父色（见其注释），从而和「烈火系」保持同色。
const MARKUP_CUSTOM_COLORS = {
    ui_elementred: 'var(--term-red)',
    ui_elementgreen: 'var(--term-green)',
    ui_elementblue: 'var(--term-blue)',
    ui_elementyellow: 'var(--term-yellow)',
    ui_elementpurple: 'var(--term-purple)',
    ui_elementorange: 'var(--term-orange)',
    ui_special: 'var(--term-special)',
};

// 官方词条里直接写死色值的区间。
// 5 种官方元素色不再保留官方字面值，统一换成站点元素色变量（烈火=主题红，其余蓝/绿/黄/紫）；
// 拟态兽档位浅色仍走主题变量（白底可读）。
const MARKUP_HEX_COLORS = {
    ff9f81: 'var(--term-red)',      // 烈火系
    '41d8fe': 'var(--term-blue)',   // 冰雪系
    '70e92f': 'var(--term-green)',  // 自然系
    f2e33a: 'var(--term-yellow)',   // 神圣系
    e290ff: 'var(--term-purple)',   // 暗黑系
    ffc3ff: 'var(--term-purple)',   // 传奇
    fff081: 'var(--term-yellow)',   // 史诗
    b7d3e8: 'var(--term-blue)',     // 罕见
    cccccc: '#9AA0A6',              // 普通
};

// `[#!]` 默认标记走语义蓝 `--term-special`（固定蓝色，不跟随主题色）。
const MARKUP_SPECIAL_COLOR = 'var(--term-special)';

/** 标记整串 → 类别；不是排版符返回 null（正文里的 `[1]` / `[a]` 不当标记）。 */
function markupKind(tok) {
    if (tok === '[!!underline!!]') return 'underline-open';
    if (tok === '[!!]') return 'underline-close';
    if (tok === '[#]' || tok === '[/#]') return 'close';
    if (tok === '[#Dynamic]') return 'dynamic';
    if (/^\[#[0-9A-Fa-f]{3,8}\]$/.test(tok)) return 'hex';
    if (tok === '[#!]') return 'emph';
    if (/^\[##[^\[\]]{1,24}\]$/.test(tok)) return 'named';
    if (/^\[%?\]$|^\[%\d{1,4}\]$/.test(tok)) return 'layout';
    if (/^\[[-<>]\]$/.test(tok)) return 'layout';
    return null;
}

/** 颜色区间 → { color, custom }；`color` 为 null 表示"只去标记、不上色"。 */
function markupColor(tok, kind) {
    if (kind === 'hex') {
        const hex = tok.slice(2, -1).toLowerCase();   // 去掉 `[#` 与 `]` ⇒ `41d8fe`
        // 官方 UI 里的纯白是"高亮正文"（游戏底板是深色）。站点日间主题白底白字会消失
        // ⇒ 纯白改成继承正文色。
        if (hex === 'fff' || hex === 'ffffff' || hex === 'ffffffff') {
            return { color: 'inherit', custom: false };
        }
        // 5 种元素色 → 站点元素色变量（数据侧已归一成 element* 标记，这里只作兜底）
        if (MARKUP_HEX_COLORS[hex]) return { color: MARKUP_HEX_COLORS[hex], custom: false };
        return { color: tok.slice(1, -1), custom: false };
    }
    if (kind === 'emph') return { color: MARKUP_SPECIAL_COLOR, custom: false, bold: true };
    if (kind === 'named') {
        const name = tok.slice(3, -1);
        if (MARKUP_CUSTOM_COLORS[name]) return { color: MARKUP_CUSTOM_COLORS[name], custom: true };
        if (MARKUP_NAMED_COLORS[name]) return { color: MARKUP_NAMED_COLORS[name], custom: false };
        return { color: null, custom: false };   // 未收录的命名 token ⇒ 只去掉标记
    }
    return { color: null, custom: false };
}

/**
 * 官方富文本 → HTML（成对解析，支持任意嵌套）。
 *
 * 栈条目：`'custom'`(自定义高亮) / `'span'`(官方色或下划线) / `'none'`(被压制的官方区间)
 *          / `'dynamic'`(动态数值注记)。
 * 自定义区间的**内部不放官方颜色**（等于把官方色压平），保证自定义高亮始终最高优先级；
 * 反过来官方区间里的自定义色仍然正常渲染（最内层 span 赢）。
 * 未闭合的区间在串尾自动收口，孤立的闭标记直接丢弃（跨 `\n` 拆行时会遇到）。
 */
function renderSkillMarkup(text) {
    if (!text) return text;
    let out = '';
    let pos = 0;
    let customDepth = 0;
    const stack = [];                 // 见上方注释
    MARKUP_TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = MARKUP_TOKEN_RE.exec(text))) {
        const tok = m[0];
        const kind = markupKind(tok);
        if (!kind) continue;          // 正文里的 [1] / [a] 之类 ⇒ 留在文本里
        out += escapeHtml(text.slice(pos, m.index));
        pos = m.index + tok.length;
        if (kind === 'hex' || kind === 'emph' || kind === 'named') {
            const info = markupColor(tok, kind);
            if (info.custom) {
                out += `<span class="skill-term-highlight" style="color:${info.color}">`;
                stack.push('custom');
                customDepth++;
            } else if (info.color && customDepth === 0) {
                // `[#!]` 默认标记额外加一点粗（600），普通官方色区间不加
                const weight = info.bold ? ';font-weight:600' : '';
                out += `<span style="color:${info.color}${weight}">`;
                stack.push('span');
            } else if (info.bold && info.color) {
                // 自定义高亮压掉了官方颜色，但 `[#!]` 的加粗要保留（只出字重，不抢颜色）
                out += '<span style="font-weight:600">';
                stack.push('span');
            } else {
                stack.push('none');   // 自定义区间内 / 未收录 token ⇒ 只去标记
            }
        } else if (kind === 'dynamic') {
            // `[#Dynamic] 值 [#]`：值前后空格留在 span 外（改写 textContent 时不能把空格吃掉），
            // 值里若带 `值|…` 旧写法只取第一段。
            const closeIdx = text.indexOf('[#]', pos);
            if (closeIdx >= 0) {
                const inner = text.slice(pos, closeIdx);
                const lead = (inner.match(/^\s*/) || [''])[0];
                const trail = (inner.match(/\s*$/) || [''])[0];
                const value = inner.trim().split('|')[0].trim();
                out += `${lead}<span class="dynamic-value">${escapeHtml(value)}</span>${trail}`;
                pos = closeIdx + 3;
                MARKUP_TOKEN_RE.lastIndex = pos;
            } else {
                out += '<span class="dynamic-value">';
                stack.push('dynamic');
            }
        } else if (kind === 'underline-open') {
            out += `<br><span class="skill-mark-underline" style="text-decoration: underline dashed ${MARKUP_NAMED_COLORS.elementorange};">`;
            stack.push('underline');
        } else if (kind === 'close') {
            const t = stack.pop();
            if (t === 'custom') customDepth--;
            if (t && t !== 'none') out += '</span>';
        } else if (kind === 'underline-close') {
            // 从栈顶向下找最近的下划线块：中间未闭合的 span 一起收口（容错）
            const idx = stack.lastIndexOf('underline');
            if (idx >= 0) {
                while (stack.length > idx) {
                    const t = stack.pop();
                    if (t === 'custom') customDepth--;
                    if (t !== 'none') out += '</span>';
                }
            }
        }
        // layout / bullet ⇒ 丢弃（`[*]` 由行首逻辑处理，这里只在正文里出现）
    }
    out += escapeHtml(text.slice(pos));
    // 串尾兜底收口
    while (stack.length) {
        const t = stack.pop();
        if (t === 'custom') customDepth--;
        if (t !== 'none') out += '</span>';
    }
    return out;
}

/**
 * 数值高亮：只给**没有颜色上下文**的文本着色。
 * 官方色区间（以及关键词/动态值）里的数字保持官方配色 —— 否则官方配色会被蓝字盖掉。
 * 传入的是 `renderSkillMarkup` 产出的 HTML，按 `<span>` 栈判断当前是否处在着色区间里。
 */
function highlightNumbersInHtml(html, specialColor) {
    if (!html) return html;
    const TAG_RE = /<[^>]+>/g;
    const COLOR_SPAN_OPEN = /<span[^>]*(?:style="[^"]*color:|class="dynamic-value")/i;
    const stack = [];                 // true = 该 span 自带颜色
    let out = '';
    let pos = 0;
    let prevVisible = '';             // 上一段可见字符（负数范围判定要用）
    let m;
    const colorize = (seg) => {
        if (!seg) return '';
        if (!/[\d]/.test(seg)) { prevVisible = seg.slice(-1); return seg; }
        if (stack.some(Boolean)) { prevVisible = seg.slice(-1); return seg; }
        const numberRegex = /([+-]?\d+[%]?)/g;
        let res = '';
        let last = 0;
        let nm;
        while ((nm = numberRegex.exec(seg))) {
            const match = nm[0];
            res += seg.slice(last, nm.index);
            last = nm.index + match.length;
            let color;
            if (match.startsWith('-')) {
                // 判断「300 -700」这种范围：跳过空格看前一个字符是不是数字
                let k = nm.index - 1;
                let prev = '';
                while (k >= 0 && seg[k] === ' ') k--;
                prev = k >= 0 ? seg[k] : prevVisible;
                color = (prev >= '0' && prev <= '9') ? specialColor : '#ef3838ff';
            } else {
                color = specialColor;
            }
            res += `<span style="color: ${color};font-weight:600;">${match}</span>`;
        }
        res += seg.slice(last);
        prevVisible = seg.slice(-1);
        return res;
    };
    while ((m = TAG_RE.exec(html))) {
        const seg = html.slice(pos, m.index);
        out += colorize(seg);
        const tag = m[0];
        out += tag;
        if (/^<span/i.test(tag)) {
            // 动态值：颜色在 CSS 里（.dynamic-value），算"有着色" — 否则数字会被再套一层蓝
            stack.push(COLOR_SPAN_OPEN.test(tag));
        } else if (/^<\/span/i.test(tag)) {
            stack.pop();
        }
        pos = m.index + tag.length;
    }
    out += colorize(html.slice(pos));
    return out;
}

/** 过滤值 / 悬浮提示用的纯文本：把所有排版符剥掉（含 `[#Dynamic]` 的值保留）。 */
function stripMarkupForPlainText(s) {
    if (!s) return s;
    return String(s)
        .replace(/\[#Dynamic\]([^\[\]]*)\[#\]/g, (m, v) => v)
        .replace(/\[#Dynamic\]/g, '')
        .replace(/\[!!underline!!\]|\[!!\]/g, '')
        .replace(/\[\/?#\]|\[#!\]|\[#[0-9A-Fa-f]{3,8}\]|\[##[^\[\]]{1,24}\]/g, '')
        .replace(/\[%?\]|\[%\d{1,4}\]|\[[-<>]\]/g, '')
        .replace(/\[\*+\]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * 把一组关键词编译成「长词优先」的正则源码。
 * 拉丁/西里尔/阿拉伯等**按词精确匹配**（`Ice` 不命中 `device`、`Лед` 不命中 `следующий`）；
 * CJK 与多字韩文按子串匹配（词尾助词、无空格分词），单字韩文按整词匹配。
 */
function buildHighlightPattern(words) {
    return words
        .sort((a, b) => b.length - a.length)
        .map(kw => {
            // 词条里的普通空格放宽为任意空白：官方文案常用 NBSP（U+00A0），否则西语等短语永远命中不了
            const esc = escapeRegExp(kw).replace(/ /g, '\\s');
            const bySubstring = HIGHLIGHT_CJK_RE.test(kw)
                || (HIGHLIGHT_HANGUL_RE.test(kw) && [...kw].length > 1);
            return bySubstring
                ? esc
                // 数字也算词边界，否则 `auf 1` 会命中 `auf 150%`、`إلى 1` 会命中 `إلى 1800`
                : `(?<![\\p{L}\\p{N}])(?:${esc})(?![\\p{L}\\p{N}])`;
        })
        .join('|');
}

/**
 * 取当前语言的词表并预编译正则（按词条长度降序，长词优先）。
 * `pairs` 是句子级共现对：同一句里所有 slot 都出现时，才高亮这些 slot 的词形。
 * @returns {{regex: RegExp|null, markup: Map<string,string>|null, pairs: Array|null}}
 */
function getHighlightingTools() {
    const data = (typeof Lang !== 'undefined' && typeof Lang.get === 'function')
        ? Lang.get('highlight')
        : null;
    if (!data || typeof data !== 'object') return { regex: null, markup: null, pairs: null };
    if (_highlightTools.data === data) return _highlightTools;

    const markup = new Map();
    const variants = new Set();
    for (const group of Object.keys(HIGHLIGHT_GROUP_MARKUP)) {
        const words = Array.isArray(data[group]) ? data[group] : [];
        for (const word of words) {
            if (typeof word !== 'string') continue;
            const kw = word.trim();
            if (!kw) continue;
            const key = highlightKey(kw);
            if (!markup.has(key)) markup.set(key, HIGHLIGHT_GROUP_MARKUP[group]);
            variants.add(kw);
        }
    }

    const pairs = [];
    if (Array.isArray(data.pairs)) {
        for (const pair of data.pairs) {
            const open = pair && HIGHLIGHT_GROUP_MARKUP[pair.group];
            if (!open || !Array.isArray(pair.slots) || pair.slots.length === 0) continue;
            const slots = [];
            for (const slotWords of pair.slots) {
                const words = (Array.isArray(slotWords) ? slotWords : [slotWords])
                    .filter(w => typeof w === 'string' && w.trim())
                    .map(w => w.trim());
                if (words.length === 0) { slots.length = 0; break; }
                slots.push({
                    regex: new RegExp(buildHighlightPattern(words), 'giu'),
                    markup: new Map(words.map(w => [highlightKey(w), open])),
                });
            }
            if (slots.length === pair.slots.length) pairs.push({ slots });
        }
    }

    if (markup.size === 0 && pairs.length === 0) {
        _highlightTools = { data, regex: null, markup: null, pairs: null };
        return _highlightTools;
    }

    _highlightTools = {
        data,
        regex: variants.size > 0 ? new RegExp(buildHighlightPattern([...variants]), 'giu') : null,
        markup,
        pairs,
    };
    return _highlightTools;
}

/**
 * 句子级共现高亮：只有同一句里所有 slot 都命中时，才给这些 slot 着色。
 * 句界取中文句末标点/分号/换行（技能描述按行分条，换行必须算句界）。
 */
function applyPairHighlighting(text, pairs) {
    if (!pairs || pairs.length === 0) return text;
    const parts = text.split(/([。！？!?；;\n])/);
    for (let i = 0; i < parts.length; i += 2) {
        const sentence = parts[i];
        if (!sentence) continue;
        for (const pair of pairs) {
            let allHit = true;
            for (const slot of pair.slots) {
                slot.regex.lastIndex = 0;
                if (!slot.regex.test(sentence)) { allHit = false; break; }
            }
            if (!allHit) continue;
            let out = sentence;
            for (const slot of pair.slots) {
                slot.regex.lastIndex = 0;
                out = out.replace(slot.regex, (match) => {
                    const open = slot.markup.get(highlightKey(match));
                    return open ? `${open}${match}[#]` : match;
                });
            }
            parts[i] = out;
        }
    }
    return parts.join('');
}

/**
 * 对文本字符串应用关键词高亮
 * @param {string} text - 原始文本 (例如，技能描述)。
 * @param {string} lang - 当前语言 ('en', 'zh-CN', 'zh-TW' 等)。
 * @param {string} filterType - 'effects', 'passives', 'familyBonus', 或 null。
 * @returns {string} - 添加了高亮标签的文本。
 */
function applyKeywordHighlighting(text, lang, filterType, noParen) {
    if (!text || typeof text !== 'string') return text;

    let textToProcess = text;
    let highlightedPrefix = '';

    // --- 如果 filterType 是 'effects' 或 'passives'，则进行特殊预处理 ---
    if ((filterType === 'effects' || filterType === 'passives' || filterType === 'familyBonus')) {

        const lengthLimit = (lang && lang.startsWith('en')) ? 75 : 30;
        // 长度按**去掉排版符的正文**算：保留官方颜色后 `[#!]…[#]` 会把字数撑爆，标题行会识别不出来
        const plainLength = stripMarkupForPlainText(text).length;
        const hasColon = (text.endsWith(':') || text.endsWith('：')) && plainLength < lengthLimit;

        // --- 组合规则：同时满足 hasColon 且是 passives 或 familyBonus 的特殊情况 ---
        if (hasColon && (filterType === 'passives' || filterType === 'familyBonus')) {

            // 1. 找到第一个冒号，分离出标题
            const colonIndex = text.indexOf(':');
            const wideColonIndex = text.indexOf('：');
            let finalColonIndex = -1;

            if (colonIndex > -1 && wideColonIndex > -1) {
                finalColonIndex = Math.min(colonIndex, wideColonIndex);
            } else {
                finalColonIndex = colonIndex > -1 ? colonIndex : wideColonIndex;
            }

            if (finalColonIndex > -1) {
                const partToHighlight = text.substring(0, finalColonIndex + 1);
                const restOfText = text.substring(finalColonIndex + 1);

                // 2. [内层高亮] 先对标题应用 orange 高亮
                const passiveHighlightedTitle = `[##ui_elementorange]${partToHighlight}[#]`;

                // 3. [外层高亮] 再将拼接后的完整文本用 [##ui_special]（自定义高亮，优先级最高）包裹
                highlightedPrefix = `[##ui_special]${passiveHighlightedTitle}${restOfText}[#]`;

                // 4. 停止后续所有处理
                textToProcess = '';
            } else {
                // 这是一个理论上的边缘情况，如果找不到冒号，则按普通 hasColon 处理
                highlightedPrefix = `[##ui_special]${text}[#]`;
                textToProcess = '';
            }
        }
        // --- 单独规则：只满足 hasColon (通常是 effects) ---
        else if (hasColon) {
            highlightedPrefix = `[##ui_elementorange]${text}[#]`;
            textToProcess = '';
        }
        // ★★★ 专属规则：只针对 effects，处理注释用的括号内容 ★★★
        //   `noParen=true`：调用方（`renderListAsHTML`）已经在**整条**范围内处理了最外层括号
        //   ⇒ 这里绝不能再按"单行"去认括号，否则内层括号会被误当成注释。
        else if (filterType === 'effects' && !noParen) {
            let textToModify = text.trim();
            // 如果以).或）。结尾，先移除最后的句点
            if (textToModify.endsWith(').') || textToModify.endsWith('）。')) {
                textToModify = textToModify.slice(0, -1); // 移除最后的句点
            }
            let modified = false;

            // 1. 条件检查：只处理以括号（或括号+句号）结尾的字符串
            if (textToModify.match(/[）)](?:\.|。)?$/)) {
                let parenLevel = 0;
                let matchStartIndex = -1;

                // 2. 从后向前遍历字符串，寻找配对的开括号
                for (let i = textToModify.length - 1; i >= 0; i--) {
                    const char = textToModify[i];
                    if (char === ')' || char === '）') parenLevel++;
                    else if (char === '(' || char === '（') parenLevel--;

                    if (parenLevel === 0) {
                        matchStartIndex = i;
                        break;
                    }
                }

                // 3. 如果成功找到了配对的括号
                if (matchStartIndex > -1) {
                    const precedingText = text.substring(0, matchStartIndex);
                    const openParen = text[matchStartIndex];
                    const remainingBlock = text.substring(matchStartIndex + 1);

                    const lastChar = remainingBlock.slice(-1);
                    let closeParen = '';
                    let content = '';
                    let trailingPeriod = '';

                    if (lastChar === '.' || lastChar === '。') {
                        trailingPeriod = lastChar;
                        closeParen = remainingBlock.slice(-2, -1);
                        content = remainingBlock.slice(0, -2);
                    } else {
                        closeParen = lastChar;
                        content = remainingBlock.slice(0, -1);
                    }

                    // 4. 构造最终的替换字符串，使用我们发明的 [!!underline!!] 自定义标记
                    textToProcess = precedingText.replace(/\s*$/, '') +
                        `[!!underline!!]` + // 自定义下划线块的开始标记
                        `[##ui_elementorange]*${openParen}[#]` +
                        content +
                        `[##ui_elementorange]${closeParen}[#]` +
                        trailingPeriod +
                        `[!!]`; // 自定义下划线块的结束标记

                    modified = true;
                }
            }

            if (!modified) {
                textToProcess = text;
            }
        }
        // --- 单独规则：只满足是 passives (通常是长文本) ---
        else if ((filterType === 'passives')) {
            if (!text.startsWith('-')){
                const colonIndex = text.indexOf(':');
                const wideColonIndex = text.indexOf('：');
                let finalColonIndex = -1;

                if (colonIndex > -1 && wideColonIndex > -1) {
                    finalColonIndex = Math.min(colonIndex, wideColonIndex);
                } else {
                    finalColonIndex = colonIndex > -1 ? colonIndex : wideColonIndex;
                }

                if (finalColonIndex > -1) {
                    const partToHighlight = text.substring(0, finalColonIndex + 1);
                    const restOfText = text.substring(finalColonIndex + 1);
                    textToProcess = `[##ui_elementorange]${partToHighlight}[#]${restOfText}`;
                    }
            }

            // ========= 括号注释处理（与 effects 逻辑一致；`noParen` 时由调用方整条处理） =========
            if (textToProcess && !noParen) {
                let textToModify = textToProcess.trim();

                // 如果以).或）。结尾，先移除最后的句点
                if (textToModify.endsWith(').') || textToModify.endsWith('）。')) {
                    textToModify = textToModify.slice(0, -1);
                }

                let modified = false;

                // 条件检查：只处理以括号（或括号+句号）结尾的字符串
                if (textToModify.match(/[）)](?:\.|。)?$/)) {
                    let parenLevel = 0;
                    let matchStartIndex = -1;

                    for (let i = textToModify.length - 1; i >= 0; i--) {
                        const char = textToModify[i];
                        if (char === ')' || char === '）') parenLevel++;
                        else if (char === '(' || char === '（') parenLevel--;

                        if (parenLevel === 0) {
                            matchStartIndex = i;
                            break;
                        }
                    }

                    if (matchStartIndex > -1) {
                        const precedingText = textToProcess.substring(0, matchStartIndex);
                        const openParen = textToProcess[matchStartIndex];
                        const remainingBlock = textToProcess.substring(matchStartIndex + 1);

                        const lastChar = remainingBlock.slice(-1);
                        let closeParen = '';
                        let content = '';
                        let trailingPeriod = '';

                        if (lastChar === '.' || lastChar === '。') {
                            trailingPeriod = lastChar;
                            closeParen = remainingBlock.slice(-2, -1);
                            content = remainingBlock.slice(0, -2);
                        } else {
                            closeParen = lastChar;
                            content = remainingBlock.slice(0, -1);
                        }

                        textToProcess = precedingText.replace(/\s*$/, '') +
                            `[!!underline!!]` +
                            `[##ui_elementorange]*${openParen}[#]` +
                            content +
                            `[##ui_elementorange]${closeParen}[#]` +
                            trailingPeriod +
                            `[!!]`;

                        modified = true;
                    }
                }

                if (!modified) {
                    textToProcess = textToProcess;
                }
            }
        }
    }

    // 如果经过上面的处理后，没有剩余文本需要高亮，则直接返回前缀
    if (!textToProcess) {
        return highlightedPrefix;
    }

    // 用当前语言的词表给关键字套上分组标记
    const { regex, markup, pairs } = getHighlightingTools();
    const highlighted = regex ? textToProcess.replace(regex, (match) => {
        const open = markup.get(highlightKey(match));
        return open ? `${open}${match}[#]` : match;
    }) : textToProcess;
    return applyPairHighlighting(highlighted, pairs);
}

// ============================================================
// 动态立绘（Sprite-based 精灵动画）模块
// 移植自 WebView.html，立绘资源目录改为 imgs/animation/
// ============================================================

const HERO_ANIM_BASE = 'imgs/animation/';
const HERO_ANIM_PAD = 20;

let _heroAnimationIndexCache = null;   // index.json 缓存
let _activeAnimationPlayer = null;     // 当前激活的播放器实例
let _portraitClickLock = false;        // 防止网络延迟期间重复点击打开多个立绘

/**
 * 加载 imgs/animation/index.json。
 * 结构约定：{ heroes: ["heroId1", "heroId2", ...] }
 * 结果会被缓存，只请求一次。
 */
async function loadHeroAnimationIndex() {
    if (_heroAnimationIndexCache !== null) return _heroAnimationIndexCache;
    try {
        const res = await fetch(HERO_ANIM_BASE + 'index.json', { cache: 'no-cache' });
        if (!res.ok) {
            console.warn('[立绘动画] index.json 不可用，使用静态立绘。');
            _heroAnimationIndexCache = { heroes: [] };
            return _heroAnimationIndexCache;
        }
        const data = await res.json();
        _heroAnimationIndexCache = (data && Array.isArray(data.heroes)) ? data : { heroes: [] };
        return _heroAnimationIndexCache;
    } catch (e) {
        console.warn('[立绘动画] index.json 加载失败，使用静态立绘：', e);
        _heroAnimationIndexCache = { heroes: [] };
        return _heroAnimationIndexCache;
    }
}

/**
 * 判断某个 heroId 是否在动态立绘索引中。
 * 兼容字符串数组与对象数组两种写法。
 */
function heroHasAnimation(index, heroId) {
    if (!index || !Array.isArray(index.heroes) || !heroId) return false;
    return index.heroes.some(h => {
        if (typeof h === 'string') return h === heroId;
        if (h && typeof h === 'object') return h.id === heroId || h.heroId === heroId;
        return false;
    });
}

/**
 * 释放当前激活的动画播放器。
 */
function disposeActiveAnimationPlayer() {
    if (_activeAnimationPlayer) {
        try {
            _activeAnimationPlayer.pause();
            _activeAnimationPlayer.dispose();
        } catch (e) { /* noop */ }
        _activeAnimationPlayer = null;
    }
}

// heroId -> Promise<{manifest, images}>
// 详情页打开时就开始预加载，点击打开立绘时直接复用，避免二次请求
const _heroAnimationPreloadCache = new Map();

/**
 * 预加载某个英雄的动态立绘资源（manifest + 所有 sprite）。
 * 结果会被缓存；同一英雄重复调用只会加载一次。
 * 加载失败时自动从缓存移除，方便下次重试。
 * @param {string} heroId
 * @returns {Promise<{manifest: object, images: Record<string, HTMLImageElement>}>}
 */
async function preloadHeroAnimation(heroId) {
    if (_heroAnimationPreloadCache.has(heroId)) {
        return _heroAnimationPreloadCache.get(heroId);
    }

    const promise = (async () => {
        const base = HERO_ANIM_BASE + heroId + '/';

        const getJSON = async (rel) => {
            const r = await fetch(base + rel, { cache: 'no-cache' });
            if (!r.ok) throw new Error(`HTTP ${r.status} → ${base + rel}`);
            return r.json();
        };
        const loadImage = (url) => new Promise((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = () => reject(new Error('图片加载失败: ' + url));
            im.src = url;
        });

        const manifest = await getJSON('manifest.json');
        const images = {};
        await Promise.all(Object.entries(manifest.sprites).map(async ([key, rel]) => {
            images[key] = await loadImage(base + rel);
        }));

        return { manifest, images };
    })();

    _heroAnimationPreloadCache.set(heroId, promise);
    // 失败时清掉缓存，下次可以重试
    promise.catch(() => _heroAnimationPreloadCache.delete(heroId));

    return promise;
}

/**
 * 创建并挂载动画播放器。
 * @param {HTMLElement} container - 承载 canvas 的容器（通常就是 portraitContainer）
 * @param {string} heroId - 英雄的 heroId
 * @returns {Promise<{canvas: HTMLCanvasElement, pause: Function, dispose: Function}>}
 */
async function createHeroAnimationPlayer(container, heroId, options = {}) {
    const { onCanvasResize } = options;

    // ▼▼▼ 从预加载缓存取（没有则会触发加载）▼▼▼
    const { manifest: mf, images } = await preloadHeroAnimation(heroId);

    // ▼▼▼ canvas 挂到立绘位（外层容器内、z-index=2、和 heroImage 同款样式）▼▼▼
    const cv = document.createElement('canvas');
    cv.className = 'hero-portrait-image hero-animation-canvas';
    Object.assign(cv.style, {
        position: 'relative',
        zIndex: '2',
        display: 'block',
        transform: 'translateY(8%)',
        maxWidth: '85vw',
        maxHeight: '85vh',
        width: 'auto',
        height: 'auto',
        opacity: '0',
    });
    container.appendChild(cv);
    const ctx = cv.getContext('2d');

    const S = {
        manifest: mf, images,
        spriteMeta: mf.sprite_meta,
        staticBounds: null,
        anims: Array.isArray(mf.anim) ? mf.anim : (mf.anim ? [mf.anim] : []),
        clipBounds: [],
        animIdx: -1, frameIdx: 0,
        playing: false, rafId: 0, lastT: 0, acc: 0,
        disposed: false,
        frameWaiters: [],
    };

    // ---------- 几何 ----------
    function sourceToWorld(L, sm, img) {
        const iw = img.naturalWidth, ih = img.naturalHeight;
        const minx = sm.bounds[0], miny = sm.bounds[1];
        const maxx = sm.bounds[2], maxy = sm.bounds[3];
        const rect = sm.rect;
        const sized = (Array.isArray(L.sized) && L.sized.length === 2) ? L.sized : rect;
        const rw = sized[0], rh = sized[1];
        const sw = rect[0], sh = rect[1];
        const ppu = sm.ppu || 100;

        let fx = rw / sw * ppu;
        let fy = rh / sh * ppu;

        const px = L.pivotX != null ? L.pivotX : 0.5;
        const py = L.pivotY != null ? L.pivotY : 0.5;

        const ma = L.matrix[0], mb = L.matrix[1], mtx = L.matrix[2];
        const md = L.matrix[3], me = L.matrix[4], mty = L.matrix[5];

        const du = (maxx - minx) / iw;
        const dv = -(maxy - miny) / ih;

        const itype = L.image_type | 0;
        if (itype !== 0) {
            const sasp = sw / sh, rasp = rw / rh;
            if (L.preserve_aspect) {
                if (sasp > rasp) fy = fx * sasp / rasp;
                else fx = fy * rasp / sasp;
            }
            if (itype === 3) { const c = Math.max(fx, fy); fx = fy = c; }
        } else if (L.preserve_aspect) {
            const fit = Math.min(fx, fy); fx = fy = fit;
        }

        const renderW = sw * fx / ppu;
        const renderH = sh * fy / ppu;
        let pivotOffX = 0, pivotOffY = 0;
        if (!(L.ignore_pivot_offset || itype !== 0)) {
            pivotOffX = (0.5 - px) * renderW;
            pivotOffY = (0.5 - py) * renderH;
        }

        const cx0 = fx * (minx + du * 0.5) + pivotOffX;
        const cy0 = fy * (maxy + dv * 0.5) + pivotOffY;

        return {
            a: ma * fx * du, b: mb * fy * dv,
            c: mtx + ma * cx0 + mb * cy0,
            d: md * fx * du, e: me * fy * dv,
            f: mty + md * cx0 + me * cy0,
        };
    }

    function layerBounds(layers) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const L of layers) {
            const img = S.images[L.sprite], sm = S.spriteMeta[L.sprite];
            if (!img || !sm) continue;
            const m = sourceToWorld(L, sm, img);
            const iw = img.naturalWidth, ih = img.naturalHeight;
            for (const [x, y] of [[0, 0], [iw, 0], [iw, ih], [0, ih]]) {
                const wx = m.a * x + m.b * y + m.c;
                const wy = m.d * x + m.e * y + m.f;
                if (wx < minX) minX = wx;
                if (wx > maxX) maxX = wx;
                if (wy < minY) minY = wy;
                if (wy > maxY) maxY = wy;
            }
        }
        return { minX, minY, maxX, maxY };
    }

    function unionBounds(a, b) {
        if (!a) return b;
        if (!b) return a;
        return {
            minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
            maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY),
        };
    }

    S.staticBounds = layerBounds(mf.static);
    S.clipBounds = S.anims.map(a => {
        let b = null;
        for (const fr of (a.frames || [])) b = unionBounds(b, layerBounds(fr));
        return b;
    });

    const currentLayers = () => (S.animIdx < 0 ? S.manifest.static : S.anims[S.animIdx]?.frames[S.frameIdx]);
    const currentBounds = () => (S.animIdx < 0 ? S.staticBounds : (S.clipBounds[S.animIdx] || null));
    const currentAnim = () => (S.animIdx < 0 ? null : S.anims[S.animIdx]);

    // ---------- 渲染 ----------
    function drawFrame(layers, bounds) {
        if (!bounds || !isFinite(bounds.minX)) return;
        const W = Math.max(1, Math.ceil(bounds.maxX - bounds.minX) + 2 * HERO_ANIM_PAD);
        const H = Math.max(1, Math.ceil(bounds.maxY - bounds.minY) + 2 * HERO_ANIM_PAD);
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);

        // order 与 Unity UI 兄弟绘制顺序一致
        for (const L of layers.slice().sort((a, b) => a.order - b.order)) {
            const img = S.images[L.sprite], sm = S.spriteMeta[L.sprite];
            if (!img || !sm) continue;

            const m = sourceToWorld(L, sm, img);

            // 源像素 (x,y) -> 输出像素 (X,Y)：
            //   X = m.a*x + m.b*y + (m.c - minX) + PAD
            //   Y = -m.d*x - m.e*y + H - PAD - (m.f - minY)
            // Canvas setTransform(a, b, c, d, e, f) 里的 (a,b,c,d,e,f) 与
            // 上式一一对应：X = a*x + c*y + e ; Y = b*x + d*y + f
            const a = m.a;
            const b = -m.d;
            const c = m.b;
            const d = -m.e;
            const e = m.c - bounds.minX + HERO_ANIM_PAD;
            const f = H - HERO_ANIM_PAD - (m.f - bounds.minY);

            ctx.save();
            ctx.globalAlpha = L.alpha != null ? L.alpha : 1;
            ctx.setTransform(a, b, c, d, e, f);

            // Image.Filled 填充裁剪：mimic_titan 火苗按 fill_amount 从
            // 圆心展开（fill_method=4 Radial360；0/1 为横/竖线性）。
            // 裁剪路径在 setTransform 后的本地（图片）坐标空间。
            if (L.image_type === 3 && L.fill_amount != null && L.fill_amount < 1) {
                const iw2 = img.width, ih2 = img.height;
                const cx2 = iw2 / 2, cy2 = ih2 / 2;
                const method = L.fill_method | 0;
                const origin = L.fill_origin != null ? L.fill_origin : 0;
                const cw = L.fill_clockwise ? true : false;
                ctx.beginPath();
                if (method === 0) {
                    const wFrac = L.fill_amount * iw2;
                    if (origin === 0) ctx.rect(0, 0, wFrac, ih2);
                    else ctx.rect(iw2 - wFrac, 0, wFrac, ih2);
                } else if (method === 1) {
                    const hFrac = L.fill_amount * ih2;
                    if (origin === 0) ctx.rect(0, ih2 - hFrac, iw2, hFrac);
                    else ctx.rect(0, 0, iw2, hFrac);
                } else {
                    // Radial：origin 0底/1右/2顶/3左。Canvas y-down 角度
                    // 0=右、正方向=视觉顺时针，与 Unity y-up 语义换算后：
                    // cw=true 顺时针从 start 扫到 start+sweep。
                    const full = method === 2 ? Math.PI / 2 : method === 3 ? Math.PI : 2 * Math.PI;
                    const start = [Math.PI / 2, 0, -Math.PI / 2, Math.PI][origin];
                    const sweep = L.fill_amount * full;
                    ctx.moveTo(cx2, cy2);
                    if (cw) ctx.arc(cx2, cy2, Math.hypot(cx2, cy2), start, start + sweep, false);
                    else ctx.arc(cx2, cy2, Math.hypot(cx2, cy2), start, start - sweep, true);
                    ctx.closePath();
                }
                ctx.clip();
            }

            // m_Color.r/g/b tint：Canvas 'multiply' 合成保持 alpha、RGB
            // 乘 tint（fables 卡片 0.575~1 变暗）。仅分量 !=1 时开销。
            let drawImg = img;
            if (L.color && (L.color[0] !== 1 || L.color[1] !== 1 || L.color[2] !== 1)) {
                const tc = document.createElement('canvas');
                tc.width = img.width; tc.height = img.height;
                const tctx = tc.getContext('2d');
                tctx.drawImage(img, 0, 0);
                tctx.globalCompositeOperation = 'multiply';
                tctx.fillStyle = 'rgb(' + L.color.map(function (v) {
                    return Math.round(Math.max(0, Math.min(1, v)) * 255);
                }).join(',') + ')';
                tctx.fillRect(0, 0, tc.width, tc.height);
                drawImg = tc;
            }
            // HSVRangeHandler._hue/_saturation/_value：像素级 HSV 调整
            // （hue 绝对替换、sat/val 乘原值，未驱动分量保留原色）。
            if (L.hsv && L.hsv.some(function (v) { return v != null; })) {
                const tc = document.createElement('canvas');
                tc.width = img.width; tc.height = img.height;
                const tctx = tc.getContext('2d');
                tctx.drawImage(drawImg, 0, 0);
                const id = tctx.getImageData(0, 0, tc.width, tc.height);
                const px = id.data;
                const hue = L.hsv[0] != null ? L.hsv[0] * 360 : null;
                const sat = L.hsv[1], val = L.hsv[2];
                for (let p = 0; p < px.length; p += 4) {
                    let r = px[p] / 255, g = px[p + 1] / 255, b = px[p + 2] / 255;
                    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
                    const d = mx - mn;
                    let hh = d === 0 ? 0 : (
                        mx === r ? (((g - b) / d) % 6)
                            : mx === g ? ((b - r) / d + 2)
                                : ((r - g) / d + 4)) * 60;
                    let ss = mx === 0 ? 0 : d / mx;
                    let vv = mx;
                    if (hue != null) hh = hue;
                    if (sat != null) ss *= sat;
                    if (val != null) vv *= val;
                    hh = ((hh % 360) + 360) % 360 / 60;
                    const i = Math.floor(hh) % 6, f = hh - Math.floor(hh);
                    const pp = vv * (1 - ss), q = vv * (1 - f * ss), t = vv * (1 - (1 - f) * ss);
                    const r2 = i === 0 ? vv : i === 1 ? q : i === 2 ? pp : i === 3 ? pp : i === 4 ? t : vv;
                    const g2 = i === 0 ? t : i === 1 ? vv : i === 2 ? vv : i === 3 ? q : i === 4 ? pp : pp;
                    const b2 = i === 0 ? pp : i === 1 ? pp : i === 2 ? t : i === 3 ? vv : i === 4 ? vv : q;
                    px[p] = Math.round(Math.max(0, Math.min(1, r2)) * 255);
                    px[p + 1] = Math.round(Math.max(0, Math.min(1, g2)) * 255);
                    px[p + 2] = Math.round(Math.max(0, Math.min(1, b2)) * 255);
                }
                tctx.putImageData(id, 0, 0);
                drawImg = tc;
            }
            ctx.drawImage(drawImg, 0, 0);
            ctx.restore();
        }
    }

    // ▼▼▼ 和静态 heroImage 完全一致的空间约束：85vw × 85vh ▼▼▼
    function fitCanvasToViewport() {
        if (!cv.width || !cv.height) return;
        const maxW = window.innerWidth * 0.85;
        const maxH = window.innerHeight * 0.85;
        const scale = Math.min(maxW / cv.width, maxH / cv.height, 1);
        const finalW = Math.round(cv.width * scale);
        const finalH = Math.round(cv.height * scale);
        cv.style.width = finalW + 'px';
        cv.style.height = finalH + 'px';
        if (typeof onCanvasResize === 'function') onCanvasResize(finalW, finalH);
    }

    function play() {
        if (S.playing || S.disposed) return;
        const a = currentAnim();
        if (!a) return;
        S.playing = true;
        S.lastT = performance.now();
        S.acc = 0;
        cancelAnimationFrame(S.rafId);
        S.rafId = requestAnimationFrame(tick);
    }
    function pause() {
        S.playing = false;
        cancelAnimationFrame(S.rafId);
    }
    function tick(now) {
        if (!S.playing || S.disposed) return;
        const anim = currentAnim();
        if (!anim) { pause(); return; }
        const frameMs = 1000 / anim.fps;
        S.acc += now - S.lastT;
        S.lastT = now;
        const n = anim.frames.length;
        while (S.acc >= frameMs) {
            S.acc -= frameMs;
            S.frameIdx = (S.frameIdx + 1) % n;
        }
        drawFrame(anim.frames[S.frameIdx], currentBounds());
        if (S.frameWaiters.length) {
            const waiters = S.frameWaiters;
            S.frameWaiters = [];
            waiters.forEach(resolve => resolve());
        }
        S.rafId = requestAnimationFrame(tick);
    }

    function selectClip(idx) {
        idx = parseInt(idx, 10);
        if (isNaN(idx)) idx = -1;
        if (idx >= S.anims.length) idx = S.anims.length ? 0 : -1;
        S.animIdx = idx;
        S.frameIdx = 0;
        const hasAnim = idx >= 0 && S.anims[idx];
        pause();
        drawFrame(currentLayers(), currentBounds());
        fitCanvasToViewport();
        if (hasAnim) play();
    }

    // 初始播放 default_clip
    const defaultClip = (mf.default_clip !== undefined && mf.default_clip >= 0)
        ? mf.default_clip
        : (S.anims.length ? 0 : -1);
    selectClip(defaultClip);

    // 淡入（和静态 heroImage 一致）
    setTimeout(() => {
        if (S.disposed) return;
        cv.style.opacity = '1';
        cv.style.transition = 'opacity 0.3s ease';
    }, 10);

    const onResize = () => fitCanvasToViewport();
    window.addEventListener('resize', onResize);

    return {
        canvas: cv,
        pause,
        // 等到下一次真正画完一帧（用于 showModal 后确认 canvas 已有内容）
        waitForNextFrame() {
            if (S.disposed) return Promise.resolve();
            return new Promise(resolve => S.frameWaiters.push(resolve));
        },
        dispose() {
            S.disposed = true;
            pause();
            window.removeEventListener('resize', onResize);
            if (cv.parentNode) cv.parentNode.removeChild(cv);
        }
    };
}

/**
 * 显示一个轻量的复制提示（toast）。
 */
function showCopyToast(message) {
    let toast = document.getElementById('copy-toast');
    const canPopover = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'copy-toast';
        Object.assign(toast.style, {
            position: 'fixed',
            inset: 'auto',
            left: '50%',
            bottom: '12%',
            margin: '0',
            border: '0',
            width: 'auto',
            height: 'auto',
            transform: 'translateX(-50%) translateY(10px)',
            background: 'rgba(20, 20, 20, 0.88)',
            color: '#fff',
            padding: '10px 20px',
            borderRadius: '999px',
            fontSize: '0.9rem',
            lineHeight: '1.2',
            zIndex: '99999',
            pointerEvents: 'none',
            opacity: '1',
            transition: 'transform 0.25s ease',
            whiteSpace: 'nowrap',
            maxWidth: '90vw',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
        });
        // manual popover ⇒ 进入 top layer，画在 <dialog showModal()> 及其 ::backdrop 之上；
        // 不锁焦点、不挡交互。详情弹窗开着时复制 ID 的提示否则会被 top layer 完全盖住。
        if (canPopover) toast.setAttribute('popover', 'manual');
        document.body.appendChild(toast);
    }

    toast.textContent = message;

    if (canPopover) {
        try { if (!toast.matches(':popover-open')) toast.showPopover(); } catch (e) { /* 旧浏览器回退普通 fixed */ }
    }
    // 显示期 opacity 恒为 1 且不参与过渡（只让 transform 滑入）：可见性是静态值，
    // 不依赖 rAF / 过渡完成，后台标签或渲染节流时计算值也不会停在 0。
    toast.style.transition = 'transform 0.25s ease';
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';

    clearTimeout(toast._hideTimer);
    clearTimeout(toast._popHideTimer);
    toast._hideTimer = setTimeout(() => {
        toast.style.transition = 'transform 0.25s ease, opacity 0.25s ease';
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(-50%) translateY(10px)';
        toast._popHideTimer = setTimeout(() => {
            if (canPopover) { try { toast.hidePopover(); } catch (e) { } }
        }, 300);
    }, 1600);
}

/**
 * 安全地把任意 hero.element 值转成英文小写颜色 key（'red'/'blue'/'green'/'yellow'/'purple'）。
 * 兼容：英文、中文简体、中文繁体、大小写、未知值（兜底 'red'，绝不返回 undefined）。
 */
function getSafeColorKey(colorValue) {
    const FALLBACK = 'red';
    const VALID = ['red', 'blue', 'green', 'yellow', 'purple'];

    if (colorValue === null || colorValue === undefined) return FALLBACK;
    const raw = String(colorValue).trim();
    if (!raw) return FALLBACK;

    // 入参 raw 已是颜色规范 ID
    if (true) {
        const mapped = ['red','blue','green','yellow','purple'].includes(raw.toLowerCase()) ? raw.toLowerCase() : null;
        if (mapped && VALID.includes(String(mapped).toLowerCase())) {
            return String(mapped).toLowerCase();
        }
    }

    // 2) 本身就是英文（'Red' / 'red' / 'RED'）
    const lower = raw.toLowerCase();
    if (VALID.includes(lower)) return lower;

    // 3) 完全无法识别 —— 打印一次方便定位，但不要崩
    console.warn('[getSafeColorKey] 未识别的颜色值:', colorValue);
    return FALLBACK;
}

/**
 * 本体 / 服装快速切换链：把「本体 + 它的全部服装」按**发布时间**排成一条链。
 *
 * 排序口径与 `utils.js::loadData` 里的服装槽位（costumeOrd）完全一致
 * （发布日期 → 英雄 ID），所以箭头顺序 = 游戏内衣柜的前后顺序。
 * 未发布（`2200` 哨兵 / `hidden`）的服装默认不串进链里 —— 免得用箭头把隐藏内容翻出来；
 * 用户在列表里主动打开「显示隐藏英雄」（`state.showHiddenHeroes`）时才一并纳入。
 * 当前这只英雄永远保留在链里。
 *
 * @param {object} hero - 详情页英雄（可以是队伍快照，只要求有 `heroId`）
 * @returns {{chain: object[], index: number}} 没有服装 / 找不到本体时 `chain` 为空
 */
function getHeroVariantChain(hero) {
    const empty = { chain: [], index: -1 };
    if (!hero || !hero.heroId) return empty;
    const all = (typeof state !== 'undefined' && Array.isArray(state.allHeroes)) ? state.allHeroes : [];
    if (!all.length) return empty;
    // 队伍快照之类的对象可能没有 parentHeroId ⇒ 一律回查 `state.allHeroes` 里的原对象
    const self = all.find(h => h && h.heroId === hero.heroId) || hero;
    const baseId = self.parentHeroId || self.heroId;
    if (!baseId) return empty;
    const showHidden = !!(typeof state !== 'undefined' && state.showHiddenHeroes);
    const chain = all.filter(h => {
        if (!h || !h.heroId) return false;
        if (h.heroId !== baseId && h.parentHeroId !== baseId) return false;
        return h.heroId === self.heroId || showHidden || !h.hidden;
    });
    if (chain.length < 2) return empty;
    const cmp = (typeof _cmpStr === 'function')
        ? _cmpStr
        : (a, b) => (String(a || '') > String(b || '') ? 1 : (String(a || '') < String(b || '') ? -1 : 0));
    chain.sort((a, b) => cmp(a.releaseDate, b.releaseDate) || cmp(a.heroId, b.heroId));
    const index = chain.findIndex(h => h.heroId === self.heroId);
    return index < 0 ? empty : { chain, index };
}

/**
 * 在模态框中渲染英雄的详细信息。
 * @param {object} hero - 英雄对象。
 * @param {object} context - 上下文对象，主要用于队伍模拟器。
 */
function renderDetailsInModal(hero, context = {}) {

    const { teamSlotIndex } = context;
    // 原地重渲染（切换平衡数据）时沿用详情页当前档位；null ⇒ 用筛选面板的全局默认值
    const tierPreset = context.tier || null;
    // 兜底：`displayStats` 平时由 `applyFiltersAndRender` 预计算，但从队伍模拟器/分享链接等
    //   入口打开详情时该英雄可能不在 `filteredHeroes` 里 ⇒ 这里懒算一次，避免模板读 undefined 崩溃。
    if (hero && !hero.displayStats) refreshBalancedDisplayStats(hero);
    // DoT 系数不预算：点开哪只就地算哪只（同上 displayStats 兜底）；算过的沿用缓存
    if (hero && !hero.dynamicDoTEffects && typeof parseAndStoreDoTInfo === 'function') parseAndStoreDoTInfo(hero);
    const langDict = i18n[state.currentLang];
    const { modalContent, filterInputs } = uiElements;
    const classIcon = String(hero.classId || hero.class).toLowerCase();
    const avatarGlowClass = getColorGlowClass(hero.elementId);
    // 为详情框头像准备变量
    const modalGradientBg = getHeroColorLightGradient(hero.elementId);
    const modalImageSrc = hero.heroId ? `imgs/hero_icon/${hero.heroId}.webp` : getLocalImagePath(hero.image);

    // 根据星级生成星星的HTML
    let starsHTML = '';
    if (hero.rarity && hero.rarity > 0) {
        starsHTML = '<div class="hero-avatar-stars-container">';
        for (let i = 0; i < hero.rarity; i++) {
            starsHTML += '<img loading="lazy" src="imgs/other/star.webp" decoding="async" class="hero-avatar-star" alt="star">';
        }
        starsHTML += '</div>';
    }

    // 根据 costume_id 生成服装图标HTML
    let costumeIconHTML = '';
    if (hero.costume_id && hero.costume_id !== 0) {
        costumeIconHTML = '<img loading="lazy" src="imgs/costume/c1.webp" decoding="async" class="hero-avatar-costume-icon" alt="costume">';
    }

    // 根据 family 生成家族图标HTML
    let familyIconHTML = '';
    if (hero.family) {
        const familyIconSrc = `imgs/family/${String(hero.family).toLowerCase()}.webp`;
        familyIconHTML = `<img loading="lazy" src="${familyIconSrc}" decoding="async" class="hero-avatar-family-icon" alt="${hero.family}" onerror="this.style.display='none'">`;
    }

    // 根据 class 生成职业图标HTML
    let classIconHTML = '';
    if (hero.class) {
        const classIcon = String(hero.classId || hero.class).toLowerCase();
        classIconHTML = `<img loading="lazy" src="imgs/classes/${classIcon}.webp" decoding="async" class="hero-avatar-class-icon" alt="${hero.class}" title="${hero.class}">`;
    }
    // --- 生成被动技能图标(包含两种来源) ---
    let passiveSkillsHtml = '';

    // `hero.passiveSkills` 在新数据里是 `[{id,title,text}]`（旧数据是纯字符串数组）⇒ 统一取 `id` 当图标 key。
    const _pid = (x) => (x && typeof x === 'object') ? (x.id || '') : String(x || '');
    const basePassives = (hero.passiveSkills || []).map(_pid).filter(Boolean);
    const costumePassives = (hero.costumeBonusPassiveSkillIds || []).map(_pid).filter(Boolean);

    // **展示逆序**：普通被动与服装奖励被动**各自内部**倒序，服装奖励留在下面。
    //   ⚠ `hero.passiveSkills` 里**已经追加了**服装奖励被动（含"从第一套服装继承"那种
    //   本行没有 `costumeBonusPassiveSkillIds` 字段的情况）⇒ 必须按 `costumeBonusPassiveSkillIds`
    //   先拆组再分别翻，整条倒序会把服装奖励顶到第一位。
    //   数据与导出侧仍是官方配置数组原序，只在渲染时翻。
    const _bonusSet = new Set(costumePassives);
    const _orderedPassives = [
        ...basePassives.filter(id => !_bonusSet.has(id)).reverse(),
        ...basePassives.filter(id => _bonusSet.has(id)).reverse()
    ];
    const allPassiveSkills = _orderedPassives;

    // --- 生成头像上的 Aether Power 叠加图标 ---
    let aetherPowerIconHTML = '';
    // 检查英雄是否有 AetherPower 属性
    if (hero.AetherPower) {
        const framePath = 'imgs/Aether Power/frame.webp';

        const iconFileName = String(hero.aetherPowerId || hero.AetherPower).toLowerCase()

        const iconPath = `imgs/Aether Power/${iconFileName}.webp`;

        aetherPowerIconHTML = `
            <div class="hero-aether-power-icon-container" title="${hero.AetherPower}">
                <img loading="lazy" src="${framePath}" decoding="async" class="hero-aether-power-frame" alt="Aether Power Frame">
                <img loading="lazy" src="${iconPath}" decoding="async" class="hero-aether-power-image" alt="${hero.AetherPower}" onerror="this.style.display='none'">
            </div>
        `;
    }

    if (allPassiveSkills.length > 0) {
        const passiveIconsHtml = allPassiveSkills.map(skillKey => {
            const iconName = PassiveSkillIconCollection[skillKey];
            if (iconName) {
                const skillTitle = i18n[state.currentLang][skillKey] || skillKey;

                // 这是“原本”的图标路径 (例如 resist_fire 的火焰图标)
                const originalIconPath = `imgs/passive_icon/${iconName}.webp`;

                let baseIconHtml = '';    // 底层图标 (30x30)
                let overlayIconHtml = ''; // 顶层叠加图标 (18x18)

                if (isTraitPassiveSkill(skillKey)) {
                    // --- Trait 被动（官方 displayAsTrait=true）---
                    // 底层是圆形 trait 底，上层仍是原被动图标（与 Resist 盾同两层结构）
                    const traitPath = 'imgs/passive_icon/passive_trait_backround.webp';

                    baseIconHtml = `<img loading="lazy" src="${traitPath}" decoding="async" class="hero-avatar-passive-icon" alt="${skillKey}" title="${skillTitle}">`;

                    overlayIconHtml = `<img loading="lazy" src="${originalIconPath}" decoding="async" class="hero-avatar-passive-overlay-icon" alt="" title="${skillTitle}" onerror="this.style.display='none'">`;

                } else if (isResistPassiveSkill(skillKey)) {
                    // --- 普通 Resist 被动（官方 passiveSkillType="Resist" 且不含 all）---
                    const shieldPath = 'imgs/passive_icon/resist_shield.webp';

                    // 基础层是盾牌
                    baseIconHtml = `<img loading="lazy" src="${shieldPath}" decoding="async" class="hero-avatar-passive-icon" alt="${skillKey}" title="${skillTitle}">`;

                    // 叠加层是 "原本" 的图标 (缩小)
                    // 注意: alt="" 是故意的，避免屏幕阅读器重复播报，title 保留悬停提示
                    overlayIconHtml = `<img loading="lazy" src="${originalIconPath}" decoding="async" class="hero-avatar-passive-overlay-icon" alt="" title="${skillTitle}" onerror="this.style.display='none'">`;

                } else {
                    // --- 普通技能 ---
                    // 基础层就是 "原本" 的图标
                    baseIconHtml = `<img loading="lazy" src="${originalIconPath}" decoding="async" class="hero-avatar-passive-icon" alt="${skillKey}" title="${skillTitle}" onerror="this.style.display='none'">`;
                }

                // 总是返回一个包裹容器，用于正确定位
                return `
                <div class="hero-avatar-passive-wrapper">
                    ${baseIconHtml}
                    ${overlayIconHtml}
                </div>
            `;
            }
            return '';
        }).join('');

        if (passiveIconsHtml) {
            passiveSkillsHtml = `<div class="hero-avatar-passives-container">${passiveIconsHtml}</div>`;
        }
    }


    // 详情页的“一键搜索技能词条”开关：关掉时技能效果/家族加成词条按纯文本渲染，
    // 不再带 `.skill-type-tag`（与艾瑟尔之力、被动技能的只读词条一致）。
    const isSkillQuickSearchOn = () => {
        const box = (typeof uiElements !== 'undefined' && uiElements && uiElements.filterInputs)
            ? uiElements.filterInputs.enableSkillQuickSearchCheckbox : null;
        if (box) return !!box.checked;
        try {
            return typeof getCookie !== 'function' || getCookie('enableSkillQuickSearch') !== 'false';
        } catch (e) {
            return true;
        }
    };

    // 内部帮助函数，用于将技能/被动数组渲染为HTML列表
    // `opts.clickable === false` ⇒ 词条**不带** `.skill-type-tag`（不可点筛选）。
    //   被动段用它：把被动的点击词条改为点击技能标题 ——
    //   词条只负责展示，点标题才触发一键快速搜索。
    const renderListAsHTML = (itemsArray, filterType = null, opts = null) => {
        const clickable = !(opts && opts.clickable === false);
        if (!itemsArray || !Array.isArray(itemsArray) || itemsArray.length === 0) return `<li>${langDict.none}</li>`;


        // 定义一个正则表达式，用于匹配“纯星号标题行”
        // (从头到尾只包含空格或星号)
        const starHeaderPattern = /^[\s*]+$/;

        // 官方配色一律取 theme.css 的 `--term-*` 变量（日间深色版 / 夜间官方亮色），
        // 切主题时 inline 样式跟着变量走，不需要重渲染。字面色值 `[#RRGGBB]` 用官方原色。
        const specialColor = MARKUP_SPECIAL_COLOR; // [#!] 默认标记与数值高亮共用的语义蓝

        // 检查是否启用了高亮技能词条（关掉 = 不上关键词色、不上数值色；**官方配色照常渲染**）
        const shouldHighlight = getCookie('highlightSkillTerms') !== 'false';

        // 过滤/悬浮提示用的"纯文本"：剥离全部排版符（`[#Dynamic]` 只留展示值，
        //   否则 `[#e290ff]暗黑系[#]` 会漏进 `data-filter-value` / `title`）
        const _plainItem = (s) => stripMarkupForPlainText(s);

        // `[*]` = **子行标记**（缩进 + 保留未着色的 `*`，见下方外层组装）；行首 `*` 才是"括号补充说明"的虚线标记。
        // `opts.noParen=true` ⇒ 括号注释由外层 `_renderEntryInner` 在**整条**范围内统一处理，
        //   这里不按单行认括号（否则内层括号会被误判）。
        const _renderOneCore = (item, opts) => {
            const noParen = !!(opts && opts.noParen);
            // ▼▼▼ 行首 `*`：括号补充说明行（橙色 * + 虚线下划线）▼▼▼
            if (filterType === 'passives') {
                const rawItem = String(item);
                const trimmedItem = rawItem.trim();
                if (trimmedItem.startsWith('*')) {
                    // 提取星号和后面的内容（保留原始空格）
                    const starMatch = rawItem.match(/^(\s*\*)(.*)/);
                    if (starMatch) {
                        const star = starMatch[1];      // 包含前导空格和星号
                        const content = starMatch[2];   // 星号后的内容（包括空格）
                        const orangeColor = 'var(--term-orange)';
                        // 返回带样式的列表项，不进行其他高亮处理（官方配色仍要解析）
                        return `<li style="text-decoration: underline dashed ${orangeColor};"><span style="color: ${orangeColor};">${star}</span>${renderSkillMarkup(content)}</li>`;
                    }
                }
            }

            let cleanItem = String(item).trim();

            // 在执行任何分割操作之前，检查它是否为“纯星号标题行”
            // 这一步必须在添加任何标签 *之前* 完成
            if (cleanItem.includes('*') && starHeaderPattern.test(cleanItem)) {
                const compactStars = cleanItem.replace(/\s/g, '');
                return `<li>${compactStars}</li>`;
            }

            // ▼▼▼ `[#Dynamic]…[#]` 注记由 `renderSkillMarkup` 统一换成 `<span class="dynamic-value">` ▼▼▼

            // --- 文本美化处理 ---
            // 顺序：关键词/标题自定义高亮（插 `[##ui_*]` 标记）→ 官方富文本解析成 HTML
            //       → 数值高亮（只给**没有官方配色**的文本上色）。
            //   官方配色不属于"高亮" ⇒ 高亮开关关掉也照常渲染；关键词/数值仍受开关控制。
            if (shouldHighlight) {
                cleanItem = applyKeywordHighlighting(cleanItem, state.currentLang, filterType, noParen);
            }
            cleanItem = renderSkillMarkup(cleanItem);
            if (shouldHighlight) {
                cleanItem = highlightNumbersInHtml(cleanItem, specialColor);
            }


            // --- HTML结构化逻辑 ---

            // 首先统一处理包含 ' * ' 的情况
            if (cleanItem.includes(' * ')) {
                const parts = cleanItem.split(' * ');

                // 将第一部分作为主标题，后续所有部分都用 <i> 标签包裹，并用 <br> 连接。
                // 这个 .map() 和 .join() 的组合可以确保每个<i>标签都正确闭合。
                const displayHTML = parts[0].trim() +
                    '<br><i>' +
                    parts.slice(1).map(p => p.trim()).join('</i><br><i>') +
                    '</i>';

                if (filterType && clickable) {
                    // 如果有 filterType，使用原始 item 来获取数据属性，然后渲染上面生成好的 displayHTML
                    const mainDesc = _plainItem(String(item).trim().split(' * ')[0].trim());
                    return `<li class="skill-type-tag" data-filter-type="${filterType}" data-filter-value="${mainDesc}" title="${langDict.filterBy} ${mainDesc}">${displayHTML}</li>`;
                } else {
                    // 没有 filterType（或明确要求不可点），直接渲染
                    return `<li>${displayHTML}</li>`;
                }
            } else {
                // 如果 cleanItem 中不包含 ' * '，则按原样处理
                if (filterType && clickable) {
                    const mainDesc = _plainItem(String(item).trim());
                    return `<li class="skill-type-tag" data-filter-type="${filterType}" data-filter-value="${mainDesc}" title="${langDict.filterBy} ${mainDesc}">${cleanItem}</li>`;
                } else {
                    return `<li>${cleanItem}</li>`;
                }
            }
        };

        // 我们导出的词条把「子行」并入同一字符串（`\n` + `[*]`）⇒ 先按行拆开、再逐行渲染：
        //   · `[*]` 行渲染成「橙色 *」的子行（与被动里 `*` 开头行的样式一致）；
        //   · 括号 `(...)` 仍留在同一行内（同词条）；
        //   · 注意「`[##ui_elementorange]…[#]` 内含 `[*]`」会导致高亮正则 `[^\[\]]*` 匹配失败、
        //     颜色标记裸露成 `[##ui_elementorange]…`（construct_bonechill_costume_bedrock）。
        // 我们导出的词条里，子行有两种承载方式：
        //   ① 并入同一字符串（`\n` + `[*]`）—— 如 passiveSkills[].text；
        //   ② 拆成**数组的独立元素**且以 `[*]` 开头 —— 如 familyBonus。
        // 两种都要**留在同一个 <li> 里**：主行照常渲染，子行用 `<br>` 接在后面，
        // 加 `.skill-subline` 缩进，`*` 保留在行首但**不着色**。
        // 子行的正文**必须走完整处理链**（关键字着色 + 数值高亮 + 标记转 HTML），
        // 否则会出现「子行不着色 / 数值不高亮」（titan_hunter_borgholf）。
        // 做法：复用 `_renderOneCore` 拿到 <li>，抽出内层 HTML 再包进 .skill-subline。
        const _splitLi = (li) => {
            const m = String(li).match(/^(<li[^>]*>)([\s\S]*)(<\/li>)\s*$/);
            return m ? { open: m[1], inner: m[2], close: m[3] } : { open: '<li>', inner: String(li), close: '</li>' };
        };
        const _appendSubs = (li, subs) => subs ? li.replace(/<\/li>\s*$/, subs + '</li>') : li;

        // ── 括号注释块（「括号只适用最外层，内层的括号不作为换行注释解析」）──
        //   规则：从左往右找第一个**配对完整**的括号；同时满足两条才算注释块：
        //     ① 闭括号是**本行最后一个字符**（允许后面跟 `.` / `。` / 空白）；
        //     ② 开括号在**行首**——位于串首、前面是空白，或本行在它前面只有 `[*]`/`[**]` 子行标记。
        //   ②的依据：导出词条里注释块一律是"正文 (…)"（开括号前固定一个空格），
        //   而**官方原文自带**的行内括号紧贴前一个词，比如俄语的复数提示
        //   `на 4 ходов(а).`、波兰语 `obrażeń(y)`、简中`（最多： 10 层）`。只按①判会把它们切成虚线子行。
        //   第②条里"只有子行标记"那一半不能省：阿语等有 `[*](…)` 形式的真注释，
        //   只认空白会把它们错杀回正文。
        //   ⇒ `使所有盟友（包括自己）获得增益。` 这种**句中**括号本来就因①不成立而不受影响。
        //   ⚠ 注释块**可以跨行**：按单行找配对会把内层括号误判成注释。
        const _matchParen = (s, start) => {
            let depth = 0;
            for (let i = start; i < s.length; i++) {
                const c = s[i];
                if (c === '(' || c === '（') depth++;
                else if (c === ')' || c === '）') { depth--; if (depth === 0) return i; }
            }
            return -1;
        };
        // 行首/行尾判定用的"官方标记"识别（`[#]` / `[#!]` / `[#e290ff]` / `[##token]` / `[%…]`…）
        const _TOKEN_AT = /^\[[^\[\]\n]{0,40}\]/;
        const _isLineTail = (s, i) => {
            for (let k = i + 1; k < s.length;) {
                const c = s[k];
                if (c === '\n') return true;
                if (c === '.' || c === '。' || c === ' ' || c === '\t' || c === '\r') { k++; continue; }
                // 句尾后可能还跟着官方闭标记（`[#]` 等）⇒ 跳过再判（2026-12-14 保留官方色标记）
                const m = s.slice(k, k + 42).match(_TOKEN_AT);
                if (m) { k += m[0].length; continue; }
                return false;
            }
            return true;
        };
        // 开括号算不算"在行首"：串首 / 前面只有空白 / 本行它前面只有子行标记 `[*]`、`[**]` …
        //   / 以及官方颜色开标记（`[#e290ff]`、`[#!]`、`[##elementblue]`）——标记不算正文。
        const _isLineHead = (s, i) => {
            if (i === 0 || /\s/.test(s[i - 1])) return true;
            const ls = s.lastIndexOf('\n', i - 1) + 1;
            return /^\s*(?:\[\*+\]\s*)?(?:\[[^\[\]\n]{0,40}\]\s*)*$/.test(s.slice(ls, i));
        };
        // 一条词条 → [{kind:'text',text}, {kind:'paren',text,tail}]（保持原顺序）
        const _splitAnnotations = (s) => {
            const parts = [];
            let seg = '', i = 0;
            while (i < s.length) {
                const c = s[i];
                if (c === '(' || c === '（') {
                    const m = _matchParen(s, i);
                    if (m > -1 && _isLineTail(s, m) && _isLineHead(s, i)) {
                        if (seg) { parts.push({ kind: 'text', text: seg }); seg = ''; }
                        let end = m + 1, tail = '';
                        while (end < s.length && (s[end] === '.' || s[end] === '。')) { tail += s[end]; end++; }
                        parts.push({ kind: 'paren', text: s.slice(i + 1, m), tail });
                        i = end;
                        continue;
                    }
                }
                seg += c; i++;
            }
            if (seg) parts.push({ kind: 'text', text: seg });
            return parts;
        };

        // 一条词条 → `{open, inner, lastLvl}`：`open` = 主行的 `<li …>` 开标签（没有主行时为 null）；
        // `lastLvl` = 本段**最后出现的行层级**（主词条 = 0、`[*]` = 1 …）—— 供"并进上一条 `<li>`"
        // 的场景（`forceSub=true`）把上一条的层级续进来，否则括号块的缩进会退回一级。
        // 全部内容留在**同一个 <li>** 里：主行照常，`[*]` 行 = `.skill-subline` 子行，括号注释块 = 虚线块。
        // 三条排版口径：
        //   ① 括号注释块**去掉前后括号**，只留橙色 `*` + 着色虚线下划线；
        //   ② 注释块**比它所说明的那一行多缩进一级**（`.paren-note` 的 padding 由内联给出）；
        //   ③ 词条**开头不产生空行**（整条都是 `[*]` 子行时，第一行不补 `<br>`）。
        const _renderEntryInner = (raw, forceSub, startLvl) => {
            // `forceSub=true` ⇒ 这段内容要**接到已有 `<li>` 后面** ⇒ 第一行也要补 `<br>`（否则会和上文黏在一起）
            let open = null, inner = '', headDone = false, hasContent = !!forceSub;
            // 上一条产出的是不是 `[*]` 子行 —— 括号注释块要**比它再多缩进一级**
            //   （谦逊分组后的词条本来就有缩进，括号块跟它一样深就看不出差别）
            let lastWasSub = !!startLvl;
            // 上一条产出行的**层级**（主词条 = 0、`[*]` = 1、`[**]` = 2 …）。
            // 括号注释块的缩进 = 本层级 + 1 级（每级 1.4em）。
            //   不能把缩进**写死两档**（`.paren-note` 1.4em / `.paren-note-sub` 2.8em）：
            //   宿主是 `[**]` 时括号块会与宿主**平齐**，从属关系看不出来。
            //   `forceSub=true` 时由调用方传入**上一条 `<li>` 的末尾层级**（`startLvl`），
            //   否则"整条只有括号、并入上一条"的元素（如 `[*](…括号说明…)`）会退回一级。
            let lastLvl = startLvl || 0;
            // 层级标记 = `[` + N 个 `*` + `]`（`[*]` 一级 / `[**]` 二级 …）。
            // 这样"子词条 / 说明词条 / 新词条"各有各的深度，不会全挤成 `[*]`。
            const _LVL_RE = /^\[(\*+)\]\s*/;
            const _subCls = (lvl) => 'skill-subline' + (lvl > 1 ? (' skill-subline-l' + lvl) : '');
            const _one = (line) => {
                const m = line.match(_LVL_RE);
                const lvl = m ? m[1].length : 0;
                const isSub = forceSub || lvl > 0;
                const txt = m ? line.slice(m[0].length).trim() : line;
                const sp = _splitLi(_renderOneCore(txt, { noParen: true }));
                return { isSub, lvl, inner: sp.inner, open: sp.open };
            };
            // 子行：**只有前面已有内容时才补 `<br>`**，否则词条会以一条无意义空行开头。
            // 空内容（例如整行只有 `[*]`，后面紧跟括号注释块）⇒ 不产出空子行。
            // `openTag` 只在"整条都是子行"时用来继承首行 `<li …>` 的属性（`data-filter-type` 等）。
            const _pushSub = (h, openTag, lvl) => {
                if (!h) return;
                if (!hasContent && openTag) open = openTag;
                inner += (hasContent ? '<br>' : '') + `<span class="${_subCls(lvl || 1)}">* ${h}</span>`;
                hasContent = true;
                lastWasSub = true;
                lastLvl = lvl || 1;
            };
            _splitAnnotations(String(raw)).forEach(p => {
                if (p.kind === 'text') {
                    p.text.split('\n').map(s => s.trim()).filter(s => s !== '').forEach(l => {
                        const r = _one(l);
                        if (!headDone && !r.isSub) { headDone = true; open = r.open; inner += r.inner; hasContent = true; lastWasSub = false; lastLvl = 0; }
                        else { headDone = true; _pushSub(r.inner, r.open, r.lvl); }
                    });
                    return;
                }
                // 括号注释块：去掉 `(` `)`，整块套虚线 + 左侧多缩进。
                // ⚠ 块内各行**缩进必须一致**：除首行外只加 `<br>` + `* ` 项目符，
                //   **不加缩进类**（套 `.skill-subline` 会让第 2 行起比第 1 行深 +1.4em，看着像两级）；
                //   虚线由 `.paren-note` 直接继承（也省掉 `.paren-note .skill-subline`
                //   那条 inherit 规则的作用）。
                const hadContent = hasContent;
                let body = '', bodyHas = false;
                p.text.split('\n').map(s => s.trim()).filter(s => s !== '').forEach((l, i) => {
                    const r = _one(l);
                    // 行头 = `.paren-mark` 的 `*` + **一个空格**：块内**所有行**统一成 `* 内容`，
                    //   与续行、与 `[*]` 子行的 `* ${h}` 一致。
                    const _head = `<span class="paren-mark">*</span> `;
                    if (i === 0) {                          // 第一行接着 `*` 同行显示
                        if (!headDone && !hadContent) { headDone = true; open = r.open; }
                        body += (r.inner ? _head + r.inner : '');
                    } else {                                // 其余行 = 同一缩进层级的续行
                        headDone = true;
                        body += (bodyHas ? '<br>' : '') + _head + r.inner;
                    }
                    bodyHas = true;
                });
                // 缩进 = **宿主行层级 + 1 级**（1.4em / 级）⇒ 括号块永远比它说明的那一行深一级。
                // 用 `padding-inline-start` 内联（逻辑属性，LTR/RTL 自动镜像；内联优先级高于
                // CSS 里的 `.paren-note{padding-left}` / `html[dir="rtl"]` 镜像规则，故不必再改 CSS）。
                const _pad = ((lastLvl || 0) + 1) * 1.4;
                inner += (hadContent ? '<br>' : '')
                    + `<span class="paren-note${lastWasSub ? ' paren-note-sub' : ''}" style="padding-inline-start:${_pad}em">`
                    + (body ? '' : `<span class="paren-mark">*</span>`) + body + p.tail + '</span>';
                hasContent = true;
            });
            return { open, inner, lastLvl };
        };

        // `[*]` 数组元素要不要并进上一条 `<li>` —— **按列表类型分**：
        //   · `familyBonus`：`[*]` 是「奖励表头」下的子项 ⇒ **并进上一条**；
        //   · `effects`（`skills[].lines`）：**每个数组元素各自成一个 `<li>`**
        //     （如 `谦逊低于 40 时：` / `[*]对目标…` 各成一条扁平行）——
        //     谦逊这种选择性的技能要按词条分组元素，不能被当成 2 个大组别元素。
        //   · `passives` 传进来的是单元素数组（子行在字符串内用 `\n[*]`）⇒ 这里不涉及。
        const _mergeSubItems = (filterType === 'familyBonus');
        // 「整条只有括号注释」的元素（如 `[*](头目、泰坦和神话泰坦不受此状态效果影响。)`）：
        //   它**归属于上一行词条**（数据里就是那行的括注）⇒ 必须并进上一条 `<li>`，
        //   不能单独成一个网页元素。
        const _isPureParen = (s) => {
            const parts = _splitAnnotations(String(s).replace(/^\s*\[\*+\]\s*/, ''));
            return parts.length > 0 && parts.every(p => p.kind === 'paren');
        };

        // ── 官方 `[*]` 是**行内 token**（`…持续 2 回合。 [*]每回合结束时…` / `([*]安全地偷取…`），
        //   而本站只按「**行首** `[*]`」识别子行 ⇒ 渲染前先归一到行首。
        //   数据侧通常已归一，这里是**防御层**：
        //   旧档 / 手工数据 / 其它来源也不会把 `[*]` 裸露给用户
        //   ⚠ 必须放在 `_isPureParen` / `_renderEntryInner` **之前**（两者都按行首判据工作）。
        const _normBullets = (s) => String(s)
            .replace(/[ \t\u00a0]*(\[\*+\])[ \t\u00a0]*/g, '\n$1')
            .replace(/\n{2,}/g, '\n')
            .replace(/^\n+|\n+$/g, '');

        // 上一条 `<li>` 内**最后出现的行层级** —— `forceSub` 追加时续进去，括号块的缩进才跟得住
        let lastLiLvl = 0;
        return itemsArray.reduce((acc, item) => {
            const raw = _normBullets(item);
            if (!raw.replace(/^\s+/, '')) return acc;
            // ② 并进上一条 <li>：familyBonus 的所有 `[*]` 子项；以及**任何**列表里"整条只有括号"的元素
            const _merge = acc.length && ((_mergeSubItems && /^\s*\[\*+\]/.test(raw)) || _isPureParen(raw));
            if (_merge) {
                const _r = _renderEntryInner(raw, true, lastLiLvl);
                acc[acc.length - 1] = _appendSubs(acc[acc.length - 1], _r.inner);
                lastLiLvl = _r.lastLvl;
                return acc;
            }
            // ① 其余情况：整条自成一个 <li>（首行作主行，其余 `[*]` 行作缩进子行；括号注释块可跨行）
            const r = _renderEntryInner(raw, false);
            acc.push(`${r.open || '<li>'}${r.inner}</li>`);
            lastLiLvl = r.lastLvl;
            return acc;
        }, []).join('');
    };

    // --- 解析英雄名称 ---
    const displayName = hero.name;              // 当前语言显示名（= `_tPrefix('heroes_name', heroId)`）
    const identityName = hero.english_name;      // 跨语言稳定身份键

    // 使用所有三个变量来构建最终的HTML
    // ▼ 统一使用主英雄名作为筛选填充值 ▼
    // 名字字典条目本身不带「元素后缀」（dark/holy/ice/nature/fire）⇒ 直接用原名，不做清洗。
    const cleanedFilterValue = displayName;
    const cleanedIdentityName = identityName || '';

    const nameBlockHTML = `
        ${identityName ? `<p class="hero-english-name">${cleanedIdentityName}</p>` : ''}
        <h1 class="hero-main-name skill-type-tag" data-filter-type="name" data-filter-value="${cleanedFilterValue}" title="${langDict.filterBy} '${displayName.trim()}'">${displayName}</h1>
    `;

    // ── 本体 / 服装快速切换：发布日期两侧的箭头（与游戏衣柜同序，见 getHeroVariantChain）──
    // 左右各留一个**固定宽度的槽位**：没有前/后一只时槽位照留、只是不放按钮，
    // 这样本体（只有右箭头）、中间服装（两个箭头）、最后一套（只有左箭头）切换时
    // 日期文字都停在同一个位置，不会左右跳。
    const _variant = getHeroVariantChain(hero);
    const _variantPrev = (_variant.index > 0) ? _variant.chain[_variant.index - 1] : null;
    const _variantNext = (_variant.index >= 0 && _variant.index < _variant.chain.length - 1)
        ? _variant.chain[_variant.index + 1] : null;
    const _variantArrowHTML = (target, dir) => {
        // 没有服装/本体的英雄不渲染槽位，日期保持原样紧凑
        if (_variant.chain.length < 2) return '';
        let btn = '';
        if (target) {
            // 服装英雄的主名与本体相同（`heroes_name` 回退到父英雄）⇒ 带上称号/服装名，悬停才分得清是哪一套
            const label = escapeHtml(
                Array.from(new Set([target.name, target.fancy_name].filter(Boolean))).join(' · ')
                || target.heroId || ''
            );
            const heroIdAttr = escapeHtml(target.heroId || '');
            btn = `<button type="button" class="hero-variant-arrow ${dir}" data-hero-id="${heroIdAttr}" title="${label}" aria-label="${label}"><img loading="lazy" src="imgs/other/ArrowHead.webp" decoding="async" alt=""></button>`;
        }
        return `<span class="hero-variant-arrow-slot ${dir}">${btn}</span>`;
    };
    const variantPrevHTML = _variantArrowHTML(_variantPrev, 'prev');
    const variantNextHTML = _variantArrowHTML(_variantNext, 'next');

    const uniqueSkillTypes = getSkillTagsForHero(hero);
    let heroTypesContent = '';
    // 检查是否显示技能类别
    const showSkillTypesInDetails = getCookie('showSkillTypesInDetails') !== 'false';

    // 在技能类别部分添加条件渲染
    if (showSkillTypesInDetails) {
        if (uniqueSkillTypes.length > 0) {
            // 技能类型标签：显示用**当前语言文本**（`langs_json/skill_types_<码>.json`）；
            // `data-filter-value` 仍是**简体中文键**（筛选与 `getSkillTagsForHero` 的 CN 输出比对）。
            const _stLabel = (cn) => (typeof Lang !== 'undefined') ? Lang.t('skill_types', cn) : cn;
            const tagsHTML = uniqueSkillTypes.map(type => {
                const label = _stLabel(type);
                // 图标文件名按 **CN 键** 取（不能跟着翻译走）；图标查找只依赖 tag 值本身
                const iconSrc = getIconForFilter('skillTag_base', type);
                // 复用 option-icon class（已定义合适尺寸）
                const iconHTML = iconSrc ? `<img loading="lazy" src="${iconSrc}" decoding="async" class="option-icon" alt="" onerror="this.style.display='none'"/>` : '';
                const innerHTML = `${iconHTML}${label}`;

                return `<span class="hero-info-block skill-type-tag" data-filter-type="types" data-filter-value="${type}" title="${langDict.filterBy} ${label}">${innerHTML}</span>`;
            }).join('');
            heroTypesContent = `<div class="skill-types-container">${tagsHTML}</div>`;
        } else {
            heroTypesContent = `<span class="skill-value">${langDict.none}</span>`;
        }
    }

    // 家族奖励：新数据直接挂在英雄上（`data/heroes_skills_<码>.json` 的 familyBonus）；
    // 旧数据走 state.families_bonus（按家族名匹配）—— 保留作兜底。
    const familyBonus = (hero.familyBonus && hero.familyBonus.length)
        ? hero.familyBonus
        : ((state.families_bonus.find(f => String(f.name || '').toLowerCase() === String(hero.family || '').toLowerCase()) || {}).bonus || []);

    // 被动技能 / 家族奖励的**大图标**（图标 40px、名字 `.big-skill-name`）：
    //   图标名走 `PassiveSkillIconCollection`（`data/PassiveSkillIconCollection.json`，由 `utils.js::loadData` 取）；
    //   底层标记走 `data/PassiveSkillIconFlags.json`：trait → 圆底，普通 Resist → 盾底，其余原图。
    //   没有图标定义 / `NULL_SPRITE` 占位 ⇒ 返回 ''（调用方只剩名字，不留破图）。
    const bigPassiveIconHTML = (key) => {
        if (!key) return '';
        const coll = (typeof PassiveSkillIconCollection !== 'undefined') ? PassiveSkillIconCollection : null;
        const iconName = coll ? coll[key] : null;
        if (!iconName || iconName === 'NULL_SPRITE') return '';
        const src = `imgs/passive_icon/${iconName}.webp`;
        if (isTraitPassiveSkill(key)) {
            // 官方 isTrait → 圆形 trait 底 + 原被动图标；优先于下面的 resist_ 盾牌分支
            return `<span class="big-passive-icon-wrap">`
                + `<img loading="lazy" src="imgs/passive_icon/passive_trait_backround.webp" decoding="async" class="big-skill-icon" alt="${key}">`
                + `<img loading="lazy" src="${src}" decoding="async" class="big-passive-overlay-icon" alt="" onerror="this.style.display='none'">`
                + `</span>`;
        }
        if (isResistPassiveSkill(key)) {
            return `<span class="big-passive-icon-wrap">`
                + `<img loading="lazy" src="imgs/passive_icon/resist_shield.webp" decoding="async" class="big-skill-icon" alt="${key}">`
                + `<img loading="lazy" src="${src}" decoding="async" class="big-passive-overlay-icon" alt="" onerror="this.style.display='none'">`
                + `</span>`;
        }
        return `<img loading="lazy" src="${src}" decoding="async" class="big-skill-icon" alt="${key}" onerror="this.style.display='none'">`;
    };

    // ── 艾瑟尔之力段：大图标 + 名称（可点 ⇒ 一键筛选），下一元素是词条 ──
    // 名称/描述来自 `langs_json/aether_power_<码>.json` 的 `{name, description}`；
    // 名称优先用英雄身上的显示名（旧缓存没有 `aetherPowerId` 时用 `Lang.idOf` 反查）。
    // 区块标题文字取官方字典 `shop.offers.subtitle.manualoffer_limitbreak_tier1_description`
    // 里 `[#!]…[#]` 的高亮词（各语言已写进 i18n 的 `modalAetherPowerName`）。
    const _aetherId = hero.aetherPowerId
        || ((typeof Lang !== 'undefined' && hero.AetherPower) ? Lang.idOf('aether_power', hero.AetherPower) : '');
    const _aetherEntry = (typeof Lang !== 'undefined' && _aetherId)
        ? Lang.entry('aether_power', _aetherId) : null;
    const _aetherName = hero.AetherPower
        || ((typeof Lang !== 'undefined' && _aetherId) ? Lang.t('aether_power', _aetherId) : '');
    const _aetherDesc = (_aetherEntry && typeof _aetherEntry === 'object')
        ? (_aetherEntry.description || '') : '';
    const _aetherLabel = langDict.modalAetherPowerName || 'Aether Power';
    const hasAetherPower = !!(_aetherId || _aetherName);
    const aetherPowerSectionHTML = hasAetherPower ? `
        <div id="modal-aether-power-section" class="skill-category-block">
            <p class="uniform-style">⏫ ${_aetherLabel}:</p>
            <div class="skill-header-container">
                <img loading="lazy" src="imgs/Aether Power/${String(_aetherId || _aetherName).toLowerCase()}.webp" decoding="async" class="big-skill-icon" alt="${_aetherName}" onerror="this.style.display='none'">
                <div class="skill-name-speed-block"><p class="uniform-style big-skill-name skill-type-tag" data-filter-type="aetherpower" data-filter-value="${_aetherId || _aetherName}" title="${langDict.filterBy} ${_aetherName}">${_aetherName}</p></div>
            </div>
            ${_aetherDesc ? `<ul class="skill-list">${renderListAsHTML([_aetherDesc], 'effects', { clickable: false })}</ul>` : ''}
        </div>` : '';

    // ── 被动技能段：每个被动 = 大图标 + 被动名（同一行），下一元素是该被动的词条 ──
    // 新数据 `hero.passiveSkills = [{id,title,text}]`；旧形状（纯文本数组）走 `hero.passives` 兜底。
    // **展示逆序**（与头像被动图标同一口径）：本体组与服装奖励组**各自内部**倒序、本体组在前 ——
    //   该顺序由 `orderedPassiveItems()` 唯一决定，动态数值解析/重算与这里必须同一口径。
    const _passiveItems = orderedPassiveItems(hero);
    const passivesSectionHTML = `<div id="modal-passives-section" class="skill-category-block">
        <p class="uniform-style">${langDict.modalPassiveSkill}${balancedToggleHTML(hero, 'passiveSkills')}</p>
        ${_passiveItems.length ? _passiveItems.map(p => {
            const _title = p.title || p.id || '';
            // 被动名可点 ⇒ **一键快速搜索该被动**（复用既有的 `.skill-type-tag` 点击逻辑；
            // 没有标题的旧数据就不挂，免得点出一空筛选）
            const _nameAttrs = p.title
                ? ` class="uniform-style big-skill-name skill-type-tag" data-filter-type="passives" data-filter-value="${p.title}" title="${langDict.filterBy} ${p.title}"`
                : ' class="uniform-style big-skill-name"';
            return `
            <div class="skill-header-container">
                ${bigPassiveIconHTML(p.id)}
                <div class="skill-name-speed-block"><p${_nameAttrs}>${_title}</p></div>
            </div>
            <ul class="skill-list">${renderListAsHTML([p.text], 'passives', { clickable: false })}</ul>`;
        }).join('')
        : `<ul class="skill-list"><li>${langDict.none}</li></ul>`}
    </div>`;

    // ── 家族奖励段：**原标题保持原样**（图标和标题是"额外添加"不是"替代"），
    //    标题下面再加一行「大图标 + 家族名」，下一元素是家族奖励词条 ──
    //    大图标旁的家族名走**官方 `family_title` 表**（`langs_json/family_title_<码>.json`，
    //    如 `asgard → 阿斯加德王国`），不是 `family` 表里的分组短名（`S3 - 阿斯加德`）；
    //    表外家族回退 `getDisplayName`。
    //    ⚠ 两处口径：
    //      ① 「家族奖励」那行的**家族名隐藏**（与下面的大图标行重复，
    //         `langDict.modalFamilyBonus('')` ⇒ 只留标题，模板已支持空家族名）；
    //      ② 大图标那行的**家族名标题可点** ⇒ **一键筛选该家族**
    //         （复用 `.skill-type-tag` 的点击逻辑，见 `modalContent.addEventListener('click')`）。
    const _familyTitleTable = (typeof Lang !== 'undefined') ? Lang.get('family_title') : {};
    const familyTitleName = (hero.family && _familyTitleTable[hero.family])
        || getDisplayName(hero.family, 'family');
    const familyTitleTag = hero.family
        ? ` class="uniform-style big-skill-name skill-type-tag" data-filter-type="family" data-filter-value="${hero.family}" title="${langDict.filterBy} ${familyTitleName}"`
        : ' class="uniform-style big-skill-name"';

    // ── 起源（source）行：插在「家族加成:」标题与家族名之间 ──
    //    用**起源长名**（`神话召唤 - 月英`），与旧顶部信息行同口径；
    //    名字同样是可点筛选按钮（按 sourceId 过滤，与列表页起源筛选同值）。
    const _sourceName = hero.source
        ? ((typeof Lang !== 'undefined' && Lang.t('source', String(hero.sourceId))) || hero.source)
        : '';
    const sourceTitleTag = hero.source
        ? ` class="uniform-style big-skill-name skill-type-tag" data-filter-type="source" data-filter-value="${hero.sourceId}" title="${langDict.filterBy} ${_sourceName}"`
        : ' class="uniform-style big-skill-name"';

    const familyBonusSectionHTML = familyBonus.length > 0 ? `
        <div id="modal-family-bonus-section" class="skill-category-block">
            <p class="uniform-style">${langDict.modalFamilyBonus('')}</p>
            ${hero.source ? `<div class="skill-header-container family-origin-row">
                <img loading="lazy" src="imgs/coins/${sourceIconMap[hero.sourceId]}" decoding="async" class="big-skill-icon" alt="${hero.sourceId}" onerror="this.style.display='none'">
                <div class="skill-name-speed-block"><p${sourceTitleTag}>${_sourceName}</p></div>
            </div>` : ''}
            <div class="skill-header-container">
                <img loading="lazy" src="imgs/family/${String(hero.family).toLowerCase()}.webp" decoding="async" class="big-skill-icon" alt="${hero.family}" onerror="this.style.display='none'">
                <div class="skill-name-speed-block"><p${familyTitleTag}>${familyTitleName}</p></div>
            </div>
            <ul class="skill-list">${renderListAsHTML(familyBonus, 'familyBonus', { clickable: isSkillQuickSearchOn() })}</ul>
        </div>` : '';

    // ── 「服装奖励」下拉──
    // 只有带服装奖励表的英雄才显示；**默认 = 最多套**。
    // 选项 = 「无」+ 每一套对应的**服装图标 + 服装名**（`C1/C2/卡通/玻璃/英姿`，按当前语言）。
    // ⚠ 原生 `<select>` 的 `<option>` 放不了图片 ⇒ 用一排小按钮当选择器。
    // ⚠ 这只影响**详情页**显示；列表属性仍按"该英雄自身的服装顺序"算（见 filters.js::calculateHeroStats）。
    const _costumeSkinOf = (k) => {
        let cid = k;
        if (hero.family === 'classic') { if (hero.rarity === 3 && cid > 1) cid += 1; }
        if (hero.family !== 'classic') { if (cid === 2) cid = 3; }
        // 档位 → 服装类型键（与 `getCostumeIconName` 同一套映射）；
        // 类型名走 `langs_json/costume_type_<码>.json`（20 语言）
        const keys = { 1: 'c1', 2: 'c2', 3: 'toon', 4: 'glass', 5: 'stylish' };
        const icons = { 1: 'c1', 2: 'c2', 3: 'toon', 4: 'glass', 5: 'stylish' };
        const key = keys[cid] || 'c1';
        const name = (typeof Lang !== 'undefined') ? Lang.t('costume_type', key) : key;
        return { name: name, icon: icons[cid] || 'c1' };
    };
    // 服装奖励四项属性（攻击/防御/生命/法力）：表内是千分比，展示时换算成百分比。
    // 与「加成与消耗」共用 `imgs/talents/*.webp` 图标；选项切到「无」时四项归零。
    const costumeBonusStatsHTML = (sets) => {
        if (!hero.costumeBonusLevels) return '';
        const cb = (typeof costumeBonusEntry === 'function') ? costumeBonusEntry(hero, sets) : null;
        const rows = [
            { key: 'attack', label: langDict.attackBonusLabel, icon: 'attack.webp', value: cb ? cb.attackBonusPerMil : 0 },
            { key: 'defense', label: langDict.defenseBonusLabel, icon: 'defense.webp', value: cb ? cb.defenseBonusPerMil : 0 },
            { key: 'health', label: langDict.healthBonusLabel, icon: 'health.webp', value: cb ? cb.healthBonusPerMil : 0 },
            { key: 'mana', label: langDict.manaBonusLabel, icon: 'mana.webp', value: cb ? cb.manaBonusPerMil : 0 }
        ];
        const pct = v => {
            const n = (Number(v) || 0) / 10;
            return (Math.round(n * 10) / 10).toString();
        };
        return rows.map(row => `<div class="bonus-item" data-costume-stat="${row.key}" title="${row.label}" aria-label="${row.label}">`
            + `<img loading="lazy" src="imgs/talents/${row.icon}" decoding="async" class="bonus-icon" alt="${row.label}">`
            + `<span class="costume-stat-value">+${pct(row.value)}%</span></div>`).join('');
    };
    const costumePickerHTML = (() => {
        if (!hero.costumeBonusLevels) return '';
        const N = hero.costumeMaxSets || 1;
        // 默认「最多套」；原地重渲染时保持用户已选的档位
        const sel = tierPreset ? tierPreset.costume : N;
        let out = `<button type="button" class="costume-opt${sel === 0 ? ' selected' : ''}" data-value="0">${langDict.costumeSetsNone}</button>`;
        for (let k = 1; k <= N; k++) {
            const sk = _costumeSkinOf(k);
            out += `<button type="button" class="costume-opt${k === sel ? ' selected' : ''}" data-value="${k}" title="${sk.name}">`
                + `<img loading="lazy" src="imgs/costume/${sk.icon}.webp" decoding="async" alt="" onerror="this.style.display='none'"><span>${sk.name}</span></button>`;
        }
        return `<div class="details-selector-item"><label data-lang-key="costumeBonusSetting">${langDict.costumeBonusSetting}</label>`
            + `<div class="costume-bonus-stats" id="modal-costume-bonus-stats" aria-live="polite">${costumeBonusStatsHTML(sel)}</div>`
            + `<div class="costume-bonus-picker" id="modal-costume-picker">${out}</div></div>`;
    })();

    // 读当前选中的服装档位：选择器不存在（无服装奖励表 / 未开天赋面板）⇒ 默认最多套
    const readCostumeSets = () => modalCostumeSets(hero);
    // 只重绘服装奖励的 2×2 数值，不重建选择器本身
    const refreshCostumeBonusStats = () => {
        const el = document.getElementById('modal-costume-bonus-stats');
        if (el) el.innerHTML = costumeBonusStatsHTML(readCostumeSets());
    };

    const talentSystemHTML = filterInputs.showLbTalentDetailsCheckbox.checked ? `
        <div id="modal-talent-system-wrapper">
            <div class="filter-header" data-target="modal-talent-settings-content" data-cookie="modal_settings_state">
                <h2 data-lang-key="modalTalentSettingsTitle">${langDict.modalTalentSettingsTitle}</h2>
                <button class="toggle-button">▼</button>
            </div>
            <div id="modal-talent-settings-content" class="filter-content collapsed">
                <div class="modal-talent-settings-wrapper">
                    <div class="modal-talent-settings-grid">
                        <div class="details-selector-item"><label for="modal-limit-break-select" data-lang-key="limitBreakSetting">${langDict.limitBreakSetting}</label><select id="modal-limit-break-select"><option value="none" data-lang-key="noLimitBreak">${langDict.noLimitBreak}</option><option value="lb1" data-lang-key="lb1">${langDict.lb1}</option><option value="lb2" data-lang-key="lb2">${langDict.lb2}</option></select></div>
                        <div class="details-selector-item"><label for="modal-talent-select" data-lang-key="talentSetting">${langDict.talentSetting}</label><select id="modal-talent-select"><option value="none" data-lang-key="noTalent">${langDict.noTalent}</option><option value="talent20" data-lang-key="talent20">${langDict.talent20}</option><option value="talent25" data-lang-key="talent25">${langDict.talent25}</option></select></div>
                        <div class="details-selector-item"><label for="modal-talent-strategy-select" data-lang-key="prioritySetting">${langDict.prioritySetting}</label><select id="modal-talent-strategy-select"><option value="atk-def-hp" data-lang-key="attackPriority">${langDict.attackPriority}</option><option value="atk-hp-def" data-lang-key="attackPriority2">${langDict.attackPriority2}</option><option value="def-hp-atk" data-lang-key="defensePriority">${langDict.defensePriority}</option><option value="def-atk-hp" data-lang-key="defensePriority2">${langDict.defensePriority2}</option><option value="hp-def-atk" data-lang-key="healthPriority">${langDict.healthPriority}</option><option value="hp-atk-def" data-lang-key="healthPriority2">${langDict.healthPriority2}</option></select></div>
                        <div class="details-selector-item details-toggle-item"><label for="modal-mana-priority-checkbox" data-lang-key="manaPriorityLabel">${langDict.manaPriorityLabel}</label><div class="checkbox-container"><input type="checkbox" id="modal-mana-priority-checkbox"><label for="modal-mana-priority-checkbox" class="checkbox-label" data-lang-key="manaPriorityToggle">${langDict.manaPriorityToggle}</label></div></div>
                        ${costumePickerHTML}
                    </div>
                </div>
            </div>

            <div class="filter-header" data-target="modal-custom-talent-content" data-cookie="modal_custom_talent_state">
                <h2 data-lang-key="customTalentTitle">${langDict.customTalentTitle || '自定义天赋'}</h2>
                <button class="toggle-button">▼</button>
            </div>
            <div id="modal-custom-talent-content" class="filter-content collapsed">
                <div class="mobile-tabs-container">
                    <button class="tab-link active" data-tab="bonus-cost-panel">${langDict.bonusAndCostTitle}</button>
                    <button class="tab-link" data-tab="talent-tree-panel">${langDict.talentTreeTitle}</button>
                </div>
                <div class="desktop-side-by-side">
                    <div id="bonus-cost-panel" class="mobile-tab-content active">
                        <h3 class="desktop-only-header">${langDict.bonusAndCostTitle}</h3>
                        <div id="modal-talent-bonus-display"></div>
                        <hr class="divider">
                        <div id="modal-talent-cost-display">
                            <div class="cost-item"><img loading="lazy" src="imgs/emblems/${classIcon}.webp" decoding="async" class="cost-icon" alt="纹章图标">${langDict.emblemCostLabel}<span id="cost-emblem">0</span></div>
                            <div class="cost-item"><img loading="lazy" src="imgs/farm/Food.webp" decoding="async" class="cost-icon" alt="食物图标">${langDict.foodCostLabel}<span id="cost-food">0</span></div>
                            <div class="cost-item"><img loading="lazy" src="imgs/farm/Iron.webp" decoding="async" class="cost-icon" alt="铁矿图标">${langDict.ironCostLabel}<span id="cost-iron">0</span></div>
                            <div class="cost-item"><img loading="lazy" src="imgs/emblems/master_${classIcon}.webp" decoding="async" class="cost-icon" alt="大师纹章图标">${langDict.masterEmblemCostLabel}<span id="cost-master-emblem">0</span></div>
                        </div>
                    </div>
                    <div id="talent-tree-panel" class="mobile-tab-content">
                        <h3 class="desktop-only-header">${langDict.talentTreeTitle}</h3>
                        <div id="modal-talent-tree-wrapper" style="padding:0;">
                            <div class="loader-spinner" style="margin: 3rem auto;"></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    ` : '';
    
    const specialId = hero.parent_specialId || hero.specialId;
    const specialSkillIconHTML = specialId
        ? `<img loading="lazy" src="imgs/skill_icon/special_${specialId}.webp" decoding="async" class="special-skill-icon" alt="${specialId} icon" onerror="this.style.display='none'">`
        : '';

    // 技能类别部分 - 根据设置决定是否显示
    const skillTypesSection = showSkillTypesInDetails ? `
    <p class="uniform-style">${langDict.modalSkillType}</p>
    ${heroTypesContent}
  ` : '';

    const detailsHTML = `
        <div class="details-header">
            <div class="details-header-main">
                 <h2 id="modal-title-h2" style="cursor: pointer;" title="返回顶部">${langDict.modalHeroDetails}</h2>
                 <div class="scroll-to-section-btns">
                    <button id="scroll-to-stats-btn" class="scroll-btn action-button">${langDict.modalAttributeTalentBtn}</button>
                    <button id="scroll-to-skill-tags-btn" class="scroll-btn action-button">${langDict.modalSkillDetailsBtn}</button>
                    <button id="scroll-to-skill-effects-btn" class="scroll-btn action-button">${langDict.modalSkillEffectBtn}</button>
                    ${hasAetherPower ? `<button id="scroll-to-aether-btn" class="scroll-btn action-button">${_aetherLabel}</button>` : ''}
                    <button id="scroll-to-passives-btn" class="scroll-btn action-button">${langDict.modalPassiveBtn}</button>
                    ${familyBonus.length > 0 ? `<button id="scroll-to-family-btn" class="scroll-btn action-button">${langDict.modalFamilyBonusBtn}</button>` : ''}
                 </div>
            </div>
            <div class="details-header-buttons">
                <button class="favorite-btn" id="favorite-hero-btn" title="${langDict.favoriteButtonTitle}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.4l2.66 5.4 5.94.86-4.3 4.2 1.02 5.92L12 17.0l-5.32 2.78 1.02-5.92-4.3-4.2 5.94-.86z"/></svg></button>
                <button class="share-btn" id="share-hero-btn" title="${langDict.shareButtonTitle}"><svg class="icon-link" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10.2 13.8a4.3 4.3 0 0 0 6.1 0l2.3-2.3a4.3 4.3 0 0 0-6.1-6.1l-1.2 1.2"/><path d="M13.8 10.2a4.3 4.3 0 0 0-6.1 0l-2.3 2.3a4.3 4.3 0 0 0 6.1 6.1l1.2-1.2"/></svg><svg class="icon-check" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.4 4.4L19 6.9"/></svg></button>
                <button class="close-btn" id="hide-details-btn" title="${langDict.closeBtnTitle}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.4 6.4l11.2 11.2"/><path d="M17.6 6.4L6.4 17.6"/></svg></button>
            </div>
        </div>
        <div class="hero-title-block">${nameBlockHTML}${hero.fancy_name ? `<p class="hero-fancy-name">${hero.fancy_name}</p>` : ''}${hero['Release date'] ? `<div class="modal-release-date-row modal-release-date-row-title">${variantPrevHTML}<p class="modal-release-date modal-release-date-title" data-release-date="${hero['Release date']}"><span class="modal-release-date-text">📅 ${formatLocalDate(hero['Release date'])}</span></p>${variantNextHTML}</div>` : ''}</div>
        <div class="details-body">
            <div class="details-top-left">
                <div class="hero-avatar-container-modal ${avatarGlowClass}">
                    <div class="hero-avatar-background-modal" style="background: ${modalGradientBg};"></div>
                    <img src="${modalImageSrc}" decoding="async" id="modal-hero-avatar-img" class="hero-avatar-image-modal" alt="${hero.name}" loading="lazy" onerror="this.src='imgs/not_found.webp'">
                    
                    <div class="hero-avatar-overlays overlays-hidden">
                        ${starsHTML}
                        ${classIconHTML}
                        ${costumeIconHTML}
                        ${familyIconHTML}
                        <div id="modal-rank-container"></div>
                        ${passiveSkillsHtml}
                        ${aetherPowerIconHTML}
                    </div>
                </div>
                ${hero['Release date'] ? `<div class="modal-release-date-row modal-release-date-row-rail">${variantPrevHTML}<p class="hero-info-block modal-release-date modal-release-date-rail" data-release-date="${hero['Release date']}"><span class="modal-release-date-text">📅 ${formatLocalDate(hero['Release date'])}</span></p>${variantNextHTML}</div>` : ''}
            </div>
            <div class="details-top-right">
                <h3 id="modal-core-stats-header">${langDict.modalCoreStats}${balancedToggleHTML(hero, 'stats')}</h3>
                <div class="details-stats-grid">
                    <div><p class="metric-value-style">💪 ${hero.displayStats.power || 0}</p></div>
                    <div><p class="metric-value-style">⚔️ ${hero.displayStats.attack || 0}</p></div>
                    <div><p class="metric-value-style">🛡️ ${hero.displayStats.defense || 0}</p></div>
                    <div><p class="metric-value-style">❤️ ${hero.displayStats.health || 0}</p></div>
                </div>
            </div>
        </div>
        <div class="details-bottom-section">
            ${talentSystemHTML}
            <h3 id="modal-skill-details-header">${langDict.modalSkillTagsHeader}</h3>
            <div class="skill-category-block">
                <div class="skill-header-container">
                    ${specialSkillIconHTML}
                    <div class="skill-name-speed-block">
                        <p class="uniform-style">${langDict.modalSkillName} <span class="skill-value">${hero.skill && hero.skill !== 'nan' ? hero.skill : langDict.none}</span></p>
                        <p class="uniform-style">${langDict.modalSpeed} <span class="skill-value skill-type-tag" data-filter-type="speed" data-filter-value="${hero.speedId || hero.speed}">${hero.speed || langDict.none}</span></p>
                    </div>
                </div>
                ${skillTypesSection}
            </div>
            <div id="modal-skill-effects-section" class="skill-category-block">
                <p class="uniform-style">${langDict.modalSpecialSkill}${balancedToggleHTML(hero, 'effects')}</p>
                <ul class="skill-list">${renderListAsHTML(hero.effects, 'effects', { clickable: isSkillQuickSearchOn() })}</ul>
            </div>
            ${aetherPowerSectionHTML}
            ${passivesSectionHTML}
            ${familyBonusSectionHTML}
        </div>
        <div class="modal-footer"><button class="close-bottom-btn" id="hide-details-bottom-btn">${langDict.detailsCloseBtn}</button></div>
    `;

    modalContent.innerHTML = detailsHTML;

    // 立刻重排成紧凑布局（与微任务的观察器同一份逻辑，这里显式调一次，
    // 保证「旧版布局」连一帧都不会被画出来 —— 头像/加成圆环不会从上往下“掉”）
    if (typeof window.__detailCompactTransform === 'function') {
        try { window.__detailCompactTransform(modalContent); } catch (e) { /* 重排失败则退回观察器兜底 */ }
    }

    // 「切换平衡数据」按钮：每个按钮只切自己那一节（`data-section`）
    (modalContent.querySelectorAll ? modalContent.querySelectorAll('.balanced-toggle') : []).forEach(el => {
        el.addEventListener('click', () => toggleBalancedData(hero, el.getAttribute('data-section')));
    });

    // 本体 / 服装箭头：换英雄 → 重渲染 → 地址栏 replaceState（见 ui.js::switchHeroDetailVariant）
    (modalContent.querySelectorAll ? modalContent.querySelectorAll('.hero-variant-arrow') : []).forEach(el => {
        el.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const targetId = el.getAttribute('data-hero-id');
            if (targetId && typeof switchHeroDetailVariant === 'function') {
                switchHeroDetailVariant(targetId);
            }
        });
    });

    // --- JS逻辑部分 ---
    const modalHeroImg = document.getElementById('modal-hero-avatar-img');
    const overlaysContainer = modalContent.querySelector('.hero-avatar-overlays');

    if (modalHeroImg && overlaysContainer) {
        const showOverlays = () => {
            overlaysContainer.classList.remove('overlays-hidden');
            overlaysContainer.classList.add('overlays-visible');
        };

        if (modalHeroImg.complete) {
            showOverlays();
        } else {
            modalHeroImg.addEventListener('load', showOverlays);
        }
        modalHeroImg.addEventListener('error', showOverlays);
    }

    // 滚动到指定区域的按钮事件监听
    const scrollToSection = (sectionId) => {
        const section = modalContent.querySelector(`#${sectionId}`);
        const header = modalContent.querySelector('.details-header');
        if (section && header) {
            const layout = modalContent.querySelector('.cy-layout');
            const useLayoutScroll = layout && getComputedStyle(layout).overflowY === 'auto';
            const scroller = useLayoutScroll ? layout : uiElements.modal;
            const sectionTop = section.getBoundingClientRect().top
                - scroller.getBoundingClientRect().top
                + scroller.scrollTop
                - (useLayoutScroll ? 8 : header.offsetHeight + 15);
            scroller.scrollTo({
                top: Math.max(0, sectionTop),
                behavior: 'smooth'
            });
        }
    };

    document.getElementById('scroll-to-stats-btn')?.addEventListener('click', () => scrollToSection('modal-core-stats-header'));
    document.getElementById('scroll-to-skill-tags-btn')?.addEventListener('click', () => scrollToSection('modal-skill-details-header'));
    document.getElementById('scroll-to-skill-effects-btn')?.addEventListener('click', () => scrollToSection('modal-skill-effects-section'));
    document.getElementById('scroll-to-aether-btn')?.addEventListener('click', () => scrollToSection('modal-aether-power-section'));
    document.getElementById('scroll-to-passives-btn')?.addEventListener('click', () => scrollToSection('modal-passives-section'));
    document.getElementById('scroll-to-family-btn')?.addEventListener('click', () => scrollToSection('modal-family-bonus-section'));

    // 为标题添加返回顶部功能
    document.getElementById('modal-title-h2')?.addEventListener('click', () => {
        uiElements.modal.scrollTo({
            top: 0,
            behavior: 'smooth'
        });
    });

    // ============================================================
    // 长按标题 → 复制英雄 ID
    // ============================================================
    const detailsTitleEl = document.getElementById('modal-title-h2');
    if (detailsTitleEl && hero.heroId) {
        const LONG_PRESS_DURATION = 600; // 长按判定时长（毫秒）

        let longPressTimer = null;
        let longPressFired = false;
        let resetFiredTimer = null;

        const clearLongPressTimer = () => {
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        };

        // 避免长按选中文字 / 弹出系统菜单
        detailsTitleEl.style.userSelect = 'none';
        detailsTitleEl.style.webkitUserSelect = 'none';
        detailsTitleEl.style.webkitTouchCallout = 'none';
        detailsTitleEl.style.touchAction = 'manipulation';

        detailsTitleEl.addEventListener('pointerdown', (e) => {
            // 只响应鼠标左键（触摸 / 笔一律响应）
            if (e.pointerType === 'mouse' && e.button !== 0) return;

            longPressFired = false;
            clearTimeout(resetFiredTimer);
            clearLongPressTimer();

            longPressTimer = setTimeout(async () => {
                longPressTimer = null;
                longPressFired = true;

                // 兜底：若随后的 click 未触发（移动端长按常见），
                // 800ms 后自动复位，避免误吞下一次正常点击
                resetFiredTimer = setTimeout(() => { longPressFired = false; }, 800);

                const copiedLabel = langDict.heroIdCopied ||
                    ((state.currentLang === 'cn' || state.currentLang === 'tc')
                        ? '已复制英雄ID'
                        : 'Hero ID copied');

                try {
                    await copyTextToClipboard(String(hero.heroId));
                    showCopyToast(`✅ ${copiedLabel}: ${hero.heroId}`);
                } catch (err) {
                    console.error('复制英雄ID失败:', err);
                    showCopyToast('❌ Copy failed');
                }
            }, LONG_PRESS_DURATION);
        });

        detailsTitleEl.addEventListener('pointerup', clearLongPressTimer);
        detailsTitleEl.addEventListener('pointerleave', clearLongPressTimer);
        detailsTitleEl.addEventListener('pointercancel', clearLongPressTimer);

        // 阻止移动端长按弹出"保存图片 / 复制"等系统菜单
        detailsTitleEl.addEventListener('contextmenu', (e) => e.preventDefault());

        // 长按已触发时，拦截随后的 click，避免触发原本绑在
        // #modal-title-h2 上的"滚动回顶部"逻辑。
        // 注意：#modal-title-h2 自身已有 click 处理器，同元素上的捕获
        // 监听器不保证先执行，所以在父元素 .details-header-main 捕获阶段拦截。
        const headerMain = modalContent.querySelector('.details-header-main');
        if (headerMain) {
            headerMain.addEventListener('click', (e) => {
                if (longPressFired && e.target.closest('#modal-title-h2')) {
                    longPressFired = false;
                    clearTimeout(resetFiredTimer);
                    e.stopPropagation();
                    e.preventDefault();
                }
            }, true);
        }
    }


    // 统一处理所有可折叠区块及其状态记忆
    modalContent.querySelectorAll('[data-cookie]').forEach(header => {
        const button = header.querySelector('.toggle-button');
        const contentId = header.dataset.target;
        const cookieName = header.dataset.cookie;
        const contentElement = document.getElementById(contentId);

        if (!button || !contentElement || !cookieName) return;

        // 1. 恢复状态：从Cookie读取状态并应用
        const savedState = getCookie(cookieName);
        const shouldExpand = (savedState === 'expanded'); // 默认折叠，只有当cookie明确记录为'expanded'时才展开
        contentElement.classList.toggle('collapsed', !shouldExpand);
        button.classList.toggle('expanded', shouldExpand);

        // 2. 绑定事件到整个header
        header.addEventListener('click', () => {
            // 整个 header 都可触发（不限点击区域）
            const isCurrentlyCollapsed = contentElement.classList.contains('collapsed');

            contentElement.classList.toggle('collapsed', !isCurrentlyCollapsed);
            button.classList.toggle('expanded', isCurrentlyCollapsed);

            // 3. 保存新状态到Cookie
            const newState = isCurrentlyCollapsed ? 'expanded' : 'collapsed';
            setCookie(cookieName, newState, 365);
        });
    });
    // 动态伤害值计算逻辑，确保始终执行
    // 1. 定义一个 settings 对象：原地重渲染沿用详情页当前档位，否则取「高级筛选」面板的全局设置。
    const settingsToUse = {
        lb: tierPreset ? tierPreset.lb : filterInputs.defaultLimitBreakSelect.value,
        talent: tierPreset ? tierPreset.talent : filterInputs.defaultTalentSelect.value,
        strategy: tierPreset ? tierPreset.strategy : filterInputs.defaultTalentStrategySelect.value,
        manaPriority: tierPreset ? tierPreset.manaPriority : filterInputs.defaultManaPriorityCheckbox.checked,
        // 服装奖励：读选择器（上面已按 tierPreset 还原选中态）；
        // 没有选择器（无服装奖励表 / 未开天赋面板）⇒ 直接用最多套（无表时 costumeBonusEntry 返回 null，等于不加）
        costume: readCostumeSets()
    };

    // 2. 无论天赋详情UI是否显示，都根据全局设置计算英雄的最终属性。
    const initialStats = calculateHeroStats(hero, settingsToUse);

    // 3. 立即调用函数，使用计算出的攻击力去更新模态框中的DoT伤害值。
    updateDynamicDoTDisplay(hero, initialStats.attack);

    // 移动端选项卡切换逻辑
    const tabsContainer = modalContent.querySelector('.mobile-tabs-container');
    if (tabsContainer) {
        tabsContainer.addEventListener('click', (event) => {
            if (event.target.tagName === 'BUTTON') {
                const tabId = event.target.dataset.tab;
                modalContent.querySelectorAll('.tab-link').forEach(btn => btn.classList.remove('active'));
                modalContent.querySelectorAll('.mobile-tab-content').forEach(panel => panel.classList.remove('active'));
                event.target.classList.add('active');
                document.getElementById(tabId).classList.add('active');
            }
        });
    }

    // ▼▼▼ 将头像容器的 CSS 类切换逻辑移至外部，确保始终执行 ▼▼▼
    const avatarContainerModal = modalContent.querySelector('.hero-avatar-container-modal');
    if (avatarContainerModal) {
        // 根据全局设置，判断是否为 LB2 状态并切换 .is-lb2 类
        avatarContainerModal.classList.toggle('is-lb2', settingsToUse.lb === 'lb2');

        // 根据全局设置，判断是否有天赋节点并切换 .has-talents 类
        const initialNodeCount = parseInt(settingsToUse.talent.replace('talent', ''), 10) || 0;
        avatarContainerModal.classList.toggle('has-talents', initialNodeCount > 0);
    }

    // ▼▼▼ 始终根据全局默认设置，渲染初始段位信息 ▼▼▼
    const rankContainer = document.getElementById('modal-rank-container');
    if (rankContainer) {
        // 1. 从全局筛选器获取默认设置
        const defaultLbSetting = uiElements.filterInputs.defaultLimitBreakSelect.value;
        const defaultTalentSetting = uiElements.filterInputs.defaultTalentSelect.value;

        // 2. 根据默认天赋设置，近似计算初始天赋节点数
        const initialNodeCount = parseInt(defaultTalentSetting.replace('talent', ''), 10) || 0;

        // 3. 生成并插入HTML
        const rankHtml = generateRankHtml(hero, defaultLbSetting, defaultTalentSetting, initialNodeCount);
        if (rankHtml) {
            rankContainer.innerHTML = rankHtml;
            // 首次渲染时添加入场动画
            const rankContainerInner = rankContainer.querySelector('.hero-avatar-rank-container');
            if (rankContainerInner) {
                rankContainerInner.classList.add('animate-rank-in');
            }
        }
    }

    // 天赋系统相关逻辑 (如果启用)
    if (filterInputs.showLbTalentDetailsCheckbox.checked) {
        const modalLbSelect = document.getElementById('modal-limit-break-select');
        const modalTalentSelect = document.getElementById('modal-talent-select');
        const modalStrategySelect = document.getElementById('modal-talent-strategy-select');
        const modalManaCheckbox = document.getElementById('modal-mana-priority-checkbox');
        // 用于在内存中缓存天赋树计算出的最新加成状态
        let currentTalentBonuses = { attack_flat: 0, attack_percent: 0, defense_flat: 0, defense_percent: 0, health_flat: 0, health_percent: 0, mana_percent: 0, healing_percent: 0, crit_percent: 0 };
        let currentNodeCount = 0;
        // 手动状态：`context.tier.nodes` 只在"当前树 ≠ 预设自动路径"时才带进来；本次会话里用户再点树也算
        // （见下面 wrapper 的 click 监听）。改「天赋档位 / 策略 / 法力优先」= 明确要求重算 ⇒ 作废手动状态；
        // 换破限档、换服装、切平衡数据都不作废 ⇒ 树**完全保留**（不按档位裁剪）。
        let manualTree = !!(tierPreset && tierPreset.nodes && tierPreset.nodes.length);
        const pinnedNodes = manualTree ? tierPreset.nodes.slice() : null;

        const updateRankDisplay = (currentNodeCount = -1) => {
            const lbSetting = modalLbSelect.value;
            const talentSetting = modalTalentSelect.value;
            const rankContainer = document.getElementById('modal-rank-container');

            if (!rankContainer) return;

            // 检查容器在更新前是否已有内容
            const hadContent = rankContainer.hasChildNodes();

            let talentCountToUse = 0;
            if (currentNodeCount !== -1) {
                talentCountToUse = currentNodeCount;
            } else {
                talentCountToUse = parseInt(talentSetting.replace('talent', ''), 10) || 0;
            }

            const newHtml = generateRankHtml(hero, lbSetting, talentSetting, talentCountToUse);
            const hasNewContent = newHtml.trim() !== '';

            // 更新HTML内容
            rankContainer.innerHTML = newHtml;

            // 仅在容器之前为空、现在有内容时，才触发一次动画
            // 由于现在总是预先渲染，hadContent 几乎总是 true，所以这个动画逻辑主要由上面的初始渲染代码触发。
            if (!hadContent && hasNewContent) {
                const newRankContainerInner = rankContainer.querySelector('.hero-avatar-rank-container');
                if (newRankContainerInner) {
                    newRankContainerInner.classList.add('animate-rank-in');
                }
            }
        };

        // `settingsToUse` 用函数开头那一份（同一来源，别再按筛选面板默认值重算一遍）
        modalLbSelect.value = settingsToUse.lb;
        modalTalentSelect.value = settingsToUse.talent;
        modalStrategySelect.value = settingsToUse.strategy;
        modalManaCheckbox.checked = settingsToUse.manaPriority;

        function _updateModalStatsWithBonuses(hero, settings, bonuses, nodeCount) {
            // 档位三围（破限 + 服装奖励、天赋前）唯一来源见 filters.js::heroTierStats
            const baseStats = heroTierStats(hero, settings);
            let finalStats = { attack: baseStats.attack, defense: baseStats.defense, health: baseStats.health };
            if (nodeCount > 0 && bonuses) {
                finalStats.attack += bonuses.attack_flat + Math.floor(baseStats.attack * (bonuses.attack_percent / 100));
                finalStats.defense += bonuses.defense_flat + Math.floor(baseStats.defense * (bonuses.defense_percent / 100));
                finalStats.health += bonuses.health_flat + Math.floor(baseStats.health * (bonuses.health_percent / 100));
            }
            const STAR_BASE_POWER = { 1: 0, 2: 10, 3: 30, 4: 50, 5: 90 };
            // 战力 = 天赋前三围 + 每点天赋固定 5 ⇒ 与"选了哪条路径"无关
            finalStats.power = (STAR_BASE_POWER[hero.rarity] || 0) + Math.floor((baseStats.attack * 0.35) + (baseStats.defense * 0.28) + (baseStats.health * 0.14)) + 35 + (nodeCount * 5);
            modal.querySelector('.details-stats-grid > div:nth-child(1) p').innerHTML = `💪 ${finalStats.power || 0}`;
            modal.querySelector('.details-stats-grid > div:nth-child(2) p').innerHTML = `⚔️ ${finalStats.attack || 0}`;
            modal.querySelector('.details-stats-grid > div:nth-child(3) p').innerHTML = `🛡️ ${finalStats.defense || 0}`;
            modal.querySelector('.details-stats-grid > div:nth-child(4) p').innerHTML = `❤️ ${finalStats.health || 0}`;
            updateDynamicDoTDisplay(hero, finalStats.attack);
        }

        function _updateBonusAndCostDisplay(bonuses, nodeCount, baseStats) {
            const bonusDisplay = document.getElementById('modal-talent-bonus-display');
            const calculatedBonuses = {
                attack: bonuses.attack_flat + Math.floor((baseStats.attack || 0) * (bonuses.attack_percent / 100)),
                defense: bonuses.defense_flat + Math.floor((baseStats.defense || 0) * (bonuses.defense_percent / 100)),
                health: bonuses.health_flat + Math.floor((baseStats.health || 0) * (bonuses.health_percent / 100)),
                mana: bonuses.mana_percent,
                healing: bonuses.healing_percent,
                crit: bonuses.crit_percent
            };
            const iconMap = { attack: 'attack.webp', defense: 'defense.webp', health: 'health.webp', mana: 'mana.webp', healing: 'healing.webp', crit: 'critical.webp' };
            const bonusMap = {
                attack: { value: calculatedBonuses.attack, label: langDict.attackBonusLabel, isPercent: false },
                defense: { value: calculatedBonuses.defense, label: langDict.defenseBonusLabel, isPercent: false },
                health: { value: calculatedBonuses.health, label: langDict.healthBonusLabel, isPercent: false },
                mana: { value: calculatedBonuses.mana, label: langDict.manaBonusLabel, isPercent: true },
                healing: { value: calculatedBonuses.healing, label: langDict.healingBonusLabel, isPercent: true },
                crit: { value: calculatedBonuses.crit, label: langDict.critBonusLabel, isPercent: true }
            };
            let bonusHTML = '';
            for (const key in bonusMap) {
                const bonus = bonusMap[key];
                if (bonus.value > 0) {
                    bonusHTML += `<div class="bonus-item"><img loading="lazy" src="imgs/talents/${iconMap[key]}" decoding="async" class="bonus-icon" alt="${bonus.label}">${bonus.label}<span>+${bonus.value}${bonus.isPercent ? '%' : ''}</span></div>`;
                }
            }
            bonusDisplay.innerHTML = bonusHTML || `<div class="bonus-item">${langDict.noBonusLabel}</div>`;

            const costs = { emblem: 0, food: 0, iron: 0, masterEmblem: 0 };
            const relevantCosts = costData.filter(item => Math.floor(item.slot / 100) === hero.rarity);
            for (let i = 0; i < nodeCount; i++) {
                if (relevantCosts[i]) {
                    costs.emblem += parseInt(relevantCosts[i].emblem) || 0;
                    costs.food += parseInt(String(relevantCosts[i].food).replace(/,/g, '')) || 0;
                    costs.iron += parseInt(String(relevantCosts[i].iron).replace(/,/g, '')) || 0;
                    costs.masterEmblem += parseInt(relevantCosts[i].masteremblem) || 0;
                }
            }
            document.getElementById('cost-emblem').textContent = costs.emblem.toLocaleString();
            document.getElementById('cost-food').textContent = costs.food.toLocaleString();
            document.getElementById('cost-iron').textContent = costs.iron.toLocaleString();
            document.getElementById('cost-master-emblem').textContent = costs.masterEmblem.toLocaleString();
        }

        const talentChangeCallback = (bonuses, nodeCount) => {
            currentTalentBonuses = bonuses;
            currentNodeCount = nodeCount;
            updateCommonUI(bonuses, nodeCount);
        };

        // 一个通用的UI更新函数
        const updateCommonUI = (bonuses, nodeCount) => {
            refreshCostumeBonusStats();
            const settings = {
                lb: modalLbSelect.value,
                talent: modalTalentSelect.value,
                costume: readCostumeSets()
            };
            _updateModalStatsWithBonuses(hero, settings, bonuses, nodeCount);

            // 天赋百分比是相对"含服装奖励的当前档位三围"算的 ⇒ 与自动路径共用同一个来源
            _updateBonusAndCostDisplay(bonuses, nodeCount, heroTierStats(hero, settings));
            const avatarContainerModal = modalContent.querySelector('.hero-avatar-container-modal');
            if (avatarContainerModal) {
                // 根据是否为 LB2，切换 .is-lb2 类
                avatarContainerModal.classList.toggle('is-lb2', settings.lb === 'lb2');

                // 根据是否有天赋节点，切换 .has-talents 类
                avatarContainerModal.classList.toggle('has-talents', nodeCount > 0);
            }

            updateRankDisplay(nodeCount);
        };

        // 仅用于“突破设置”的处理器，它不会触碰天赋树
        const handleStatUpdateOnly = () => {
            updateCommonUI(currentTalentBonuses, currentNodeCount);
        };

        // 天赋相关设置的处理器：刷新天赋树。
        // ⚠ 突破/服装也要走它 —— 自动路径现在按"这一档的三围"给节点估值，档位一变百分比节点就不等值了。
        const handleTreeAndStatUpdate = () => {
            const newTalentLevel = modalTalentSelect.value;
            const isDisabled = (newTalentLevel === 'none');
            modalStrategySelect.disabled = isDisabled;
            modalManaCheckbox.disabled = isDisabled;

            if (typeof TalentTree !== 'undefined' && hero.class) {
                // 「无天赋」的自动路径是空集 ⇒ 没有手动钉住时 `setPath` 的效果就等于清空
                const tierStats = heroTierStats(hero, {
                    lb: modalLbSelect.value, costume: readCostumeSets()
                });
                TalentTree.setPath(modalStrategySelect.value, modalManaCheckbox.checked,
                    newTalentLevel, tierStats, pinForTree());
            } else {
                handleStatUpdateOnly();
            }
        };

        // 1. 先初始化天赋树 (即使它会错误地设置下拉菜单)
        if (typeof TalentTree !== 'undefined' && hero.class) {
            TalentTree.init(document.getElementById('modal-talent-tree-wrapper'), hero.classId,
                Object.assign({}, settingsToUse, { pinnedNodes: pinnedNodes }),
                talentChangeCallback, langDict.talentTerms);
        }

        // 2. 然后，保存的正确设置，强制覆盖下拉菜单的值
        modalLbSelect.value = settingsToUse.lb;
        modalTalentSelect.value = settingsToUse.talent;
        modalStrategySelect.value = settingsToUse.strategy;
        modalManaCheckbox.checked = settingsToUse.manaPriority;

        // 手动状态一旦建立，就以树里的**当前**选择为准（用户可能又点了几个节点），不吃旧快照
        const pinForTree = () => !manualTree ? null
            : (typeof TalentTree !== 'undefined' && TalentTree.getPath ? TalentTree.getPath() : pinnedNodes);

        // 3. 绑定事件监听器
        // 四个设置都会改变"档位三围"或路径口径 ⇒ 统一走会刷新天赋树的那个处理器
        modalLbSelect.addEventListener('change', handleTreeAndStatUpdate);
        // 档位/策略/法力优先是「请重算路径」的指令 ⇒ 先作废手动状态再走自动路径
        const _withAutoPath = (fn) => () => { manualTree = false; fn(); };
        modalTalentSelect.addEventListener('change', _withAutoPath(handleTreeAndStatUpdate));
        modalStrategySelect.addEventListener('change', _withAutoPath(handleTreeAndStatUpdate));
        modalManaCheckbox.addEventListener('change', _withAutoPath(handleTreeAndStatUpdate));
        // 树里点一下 = 进入手动状态（此后切平衡数据 / 换破限档 / 换服装都原样保留这棵树）
        const treeWrap = document.getElementById('modal-talent-tree-wrapper');
        if (treeWrap) treeWrap.addEventListener('click', () => { manualTree = true; });
        // 「服装奖励」选择器：点一个档位就选中它（服装加成会抬高百分比节点的价值 ⇒ 同样要重算路径）
        const costumePicker = document.getElementById('modal-costume-picker');
        if (costumePicker) {
            costumePicker.addEventListener('click', (ev) => {
                const btn = ev.target.closest('.costume-opt');
                if (!btn) return;
                costumePicker.querySelectorAll('.costume-opt').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                refreshCostumeBonusStats();
                handleTreeAndStatUpdate();
            });
        }

        // 4. 最后，调用一次 handleTreeAndStatUpdate 来确保天赋树的显示和段位图标都与正确的设置同步
        handleTreeAndStatUpdate();
    } else {
        // 没开"突破与天赋详情"面板 ⇒ 属性栏不用 `hero.displayStats`（那是**列表口径** =
        // 该英雄自身的服装顺序），而用 `initialStats`（含「服装奖励」下拉的档位），保持与详情页一致。
        const grid = modalContent.querySelectorAll('.details-stats-grid > div p');
        if (grid.length >= 4) {
            grid[0].innerHTML = `💪 ${initialStats.power || 0}`;
            grid[1].innerHTML = `⚔️ ${initialStats.attack || 0}`;
            grid[2].innerHTML = `🛡️ ${initialStats.defense || 0}`;
            grid[3].innerHTML = `❤️ ${initialStats.health || 0}`;
        }
    }

    document.getElementById('hide-details-btn').addEventListener('click', closeDetailsModal);
    document.getElementById('hide-details-bottom-btn').addEventListener('click', closeDetailsModal);

    const favoriteBtn = document.getElementById('favorite-hero-btn');
    if (favoriteBtn) {
        const canFav = isFavoritable(hero);      // 未到发布时间(UTC 07:00) ⇒ 禁止收藏
        const updateFavoriteButton = () => {
            // 图标是内联 SVG：只切状态类，不再改写节点文本（否则会把 svg 冲掉）
            favoriteBtn.classList.toggle('favorited', isFavorite(hero));
            favoriteBtn.setAttribute('aria-pressed', isFavorite(hero) ? 'true' : 'false');
        };
        if (!canFav) {
            favoriteBtn.disabled = true;
            favoriteBtn.classList.add('favorite-locked');
            favoriteBtn.title = (langDict.favoriteLockedTitle || '尚未发布，暂不可收藏')
                + (hero.releaseDate ? ` (${hero.releaseDate})` : '');
        }
        favoriteBtn.addEventListener('click', () => {
            if (!isFavoritable(hero)) return;
            toggleFavorite(hero);
            updateFavoriteButton();
            // 表格/卡片该格若是 ⬆️（加入精选/队伍）就不去动它；是 ★/☆ 才同步收藏状态。
            document.querySelectorAll(`.favorite-toggle-icon[data-hero-id="${hero.originalIndex}"]`).forEach(node => {
                if (node.dataset.favKind === 'featured') return;
                // 卡片里已是内联 SVG，不能改 textContent（会冲掉图标），只切状态类
                if (!node.querySelector('svg')) node.textContent = isFavorite(hero) ? '★' : '☆';
                node.classList.toggle('favorited', isFavorite(hero));
            });
        });
        updateFavoriteButton();
    }

    const shareBtn = document.getElementById('share-hero-btn');
    if (shareBtn) {
        shareBtn.addEventListener('click', () => {
            // 身份键 = 规范 heroId（见 utils.js::heroIdentity）
            const identifier = heroIdentity(hero);
            // 分享链接**只带 `hero` 一个参数**：
            //   ⚠ 不带 `lang` —— 英雄数据存的是语言无关的身份键，接收方按自己的 cookie / 浏览器语言
            //      渲染即可；带上等于把分享者的语言强加给对方（`?lang=` 的优先级还高于 cookie）。
            //   也不带当前视图/筛选（地址栏那边才会保留，见 ui.js::openDetailsModal）。
            const url = heroUrl(identifier, false);
            copyTextToClipboard(url).then(() => {
                // 图标是内联 SVG，不能用 innerText 覆盖（会冲掉 svg）；改为切「已复制」状态类
                shareBtn.classList.add('is-copied');
                shareBtn.disabled = true;
                setTimeout(() => {
                    shareBtn.classList.remove('is-copied');
                    shareBtn.disabled = false;
                }, 2000);
            }).catch(err => {
                console.error('复制链接失败:', err);
                alert(langDict.copyLinkFailed);
            });
        });
    }

    // 为技能标签点击筛选功能
    // ⚠ 用 onclick 而不是 addEventListener：modalContent 是常驻节点，
    // 每次打开详情都 addEventListener 会不断累积监听器；连续筛选时一次点击会触发
    // 多次 resetAllFilters / closeDetailsModal / applyFiltersAndRender，Chrome 会卡死崩溃。
    modalContent.onclick = (event) => {
        // ▼▼▼ 在抽奖或队伍模拟器模式下，禁用此功能 ▼▼▼
        if (state.lotterySimulatorActive || state.teamSimulatorActive) {
            return; // 直接退出
        }
        const target = event.target.closest('.skill-type-tag');
        if (!target) return;

        let filterType = target.dataset.filterType;
        let filterValue = target.dataset.filterValue;
        if (!filterType || filterValue === undefined) return;

        // 技能类别标签改走**基础筛选**：按标签所属分类填对应的 skillTag_*，
        // 不再写入高级筛选的 `[类别]`（`[]` 精确语法已废弃）。
        if (filterType === 'types') {
            const category = state.skillTagToCategoryMap && state.skillTagToCategoryMap[filterValue];
            const categoryToFilter = {
                '基础技能': 'skillTag_base',
                '特殊效果': 'skillTag_special',
                '增益效果': 'skillTag_buff',
                '负面效果': 'skillTag_debuff'
            };
            const baseFilter = categoryToFilter[category];
            if (!baseFilter) return;
            filterType = baseFilter;
        }

        // 禁用“家族奖励”快速搜索功能
        if (filterType === 'familyBonus') {
            return;
        }

        // “一键搜索”复选框的逻辑保持不变
        const isQuickSearchEnabled = uiElements.filterInputs.enableSkillQuickSearchCheckbox.checked;
        if (['effects', 'passives'].includes(filterType) && !isQuickSearchEnabled) {
            return;
        }

        resetAllFilters();

        if (state.multiSelectFilters.hasOwnProperty(filterType)) {
            // 处理非文本输入的筛选器（如：颜色、职业、星级等）
            state.multiSelectFilters[filterType] = [filterValue];
            updateFilterButtonUI(filterType);
        } else if (uiElements.filterInputs[filterType]) {
            // 在生成通用搜索词之后，精准移除5个元素的关键字。
            // 使用正则表达式匹配这些单词，并用空字符串替换它们。
            // \b 是单词边界，确保我们不会错误地替换包含这些词的更长的词。
            // i 是不区分大小写标志。
            const elementKeywordsRegex = /\b(elementred|elementpurple|elementgreen|elementyellow|elementblue|elementorange)\b/gi;
            switch (filterType) {
                case 'effects':
                case 'passives':
                    // 如果点击的是技能或被动“描述”，则使用圆括号()进行单句匹配
                    filterValue = generateGeneralSearchTerm(filterValue);
                    filterValue = filterValue.replace(elementKeywordsRegex, '').trim(); // 移除后调用 trim() 清理多余空格
                    uiElements.filterInputs[filterType].value = `(${filterValue})`;
                    break;
                default:
                    // 其他类型（如英雄名）保持通用搜索
                    filterValue = generateGeneralSearchTerm(filterValue);
                    filterValue = filterValue.replace(elementKeywordsRegex, '').trim(); // 移除后调用 trim() 清理多余空格
                    uiElements.filterInputs[filterType].value = filterValue;
                    break;
            }
        }

        // 名字筛选是筛选弹窗与主页快捷搜索共用同一个值；这里是代码直接写值，
        // 不会触发 input 事件，需显式把新值同步到快捷搜索框。
        if (filterType === 'name' && typeof window.syncQuickNameFromFilter === 'function') {
            window.syncQuickNameFromFilter();
        }

        closeDetailsModal();
        applyFiltersAndRender();
    };

    // --- 检查立绘是否存在并绑定点击事件 ---
    const avatarContainer = modalContent.querySelector('.hero-avatar-container-modal');

    if (hero.heroId && avatarContainer && overlaysContainer) {
        const avatarSrc = `imgs/avatar/${hero.heroId}.webp`;

        /**
         * 判定是否显示放大镜，并返回"点击时该走动态还是静态"。
         * 优先级：
         *   1. index.json 里有此 heroId → 预加载动态（成功则用动态，失败则回退）
         *   2. 预加载失败或无动态 → 检查静态 avatar 是否存在
         *   3. 都没有 → 隐藏放大镜
         */
        const checkPortraitAvailability = async () => {
            // 1. 优先看动态立绘
            if (hero.heroId) {
                const animIndex = await loadHeroAnimationIndex();
                if (heroHasAnimation(animIndex, hero.heroId)) {
                    try {
                        await preloadHeroAnimation(hero.heroId);   // ← 缓存动态
                        return true;                                // 动态就绪
                    } catch (e) {
                        console.warn('[立绘动画] 预加载失败，尝试静态回退：', e);
                    }
                }
            }

            // 2. 动态不可用，检查静态 avatar
            try {
                const response = await fetch(avatarSrc, { method: 'HEAD' });
                return response.status === 200;
            } catch (error) {
                return false;
            }
        };

        checkPortraitAvailability().then(exists => {
            if (exists) {
                avatarContainer.classList.add('is-clickable');
                overlaysContainer.style.pointerEvents = 'auto'; // 让覆盖层可点击

                // 在英雄图标下半部分添加查看立绘提示图标
                const viewAvatarIcon = document.createElement('img');
                viewAvatarIcon.src = 'imgs/other/view_avatar.webp';
                viewAvatarIcon.className = 'view-avatar-icon';
                viewAvatarIcon.style.position = 'absolute';
                viewAvatarIcon.style.top = '33px';
                viewAvatarIcon.style.right = '9px';
                viewAvatarIcon.style.zIndex = '5';
                viewAvatarIcon.style.width = '32px';
                viewAvatarIcon.style.height = '32px';
                viewAvatarIcon.style.opacity = '1';
                viewAvatarIcon.style.pointerEvents = 'none'; // 确保不干扰点击
                viewAvatarIcon.style.userSelect = 'none'; // 防止用户选择

                // 将提示图标添加到头像容器
                avatarContainer.appendChild(viewAvatarIcon);

                const openImageModal = async () => {
                    // 防止网络延迟期间重复点击
                    if (_portraitClickLock) return;
                    _portraitClickLock = true;
                    const imageModal = document.getElementById('image-modal');
                    const imageModalContent = document.getElementById('image-modal-content');

                    if (!imageModal || !imageModalContent) return;

                    // 清空之前的内容
                    imageModalContent.innerHTML = '';
                    // 每次打开先复位首帧保护：等内容画好后再加 .portrait-ready
                    imageModal.classList.remove('portrait-ready');

                    // ▼▼▼ 释放上一次可能残留的动态立绘播放器 ▼▼▼
                    disposeActiveAnimationPlayer();

                    // ---------- 判断该英雄是否有动态立绘 ----------
                    // 读取 imgs/animation/index.json，判断 heroId 是否在列表中
                    // 有则走 canvas 精灵动画；无则回退到静态立绘逻辑
                    let hasAnimation = false;
                    if (hero.heroId) {
                        const animIndex = await loadHeroAnimationIndex();
                        hasAnimation = heroHasAnimation(animIndex, hero.heroId);
                    }

                    // 立绘首帧保护：reduced-motion 下弹窗先透明，等内容画好再一起显示，
                    // 避免 showModal() 第一帧只有 0.95 遮罩、canvas 还没合成而闪黑。
                    let portraitReadyMarked = false;
                    const markPortraitReady = () => {
                        if (portraitReadyMarked) return;
                        portraitReadyMarked = true;
                        requestAnimationFrame(() => requestAnimationFrame(() => {
                            imageModal.classList.add('portrait-ready');
                        }));
                    };

                    // ---------- 1. 搭好外层容器（背景卡 + 光效）----------
                    // 定义获取背景后缀的函数
                    const getBackgrounSuffix = (family, costumeId) => {
                        // ✅ 只在这里算一次，全程复用，杜绝任何裸调用
                        const colorKey = getSafeColorKey(hero.elementId);

                        // 优先处理 classic 家族
                        if (family === 'classic') {
                            const classicMap = {
                                3: 'cute',
                                4: 'stainedglass',
                                5: 'stylish'
                            };
                            if (hero.rarity === 3) {
                                costumeId = costumeId + 1;
                            }
                            if (costumeId <= 2) {
                                return colorKey;
                            } else if (costumeId === 3) {
                                return colorKey + "_" + classicMap[costumeId];
                            } else if (costumeId >= 4) {
                                return classicMap[costumeId] + "_" + colorKey;
                            }
                            return colorKey;
                        }

                        // 家族 → 背景后缀映射
                        const familyToBgMap = {
                            'abyss': 's4',
                            'tales1_goodies': 'tales1',
                            'tales1_baddies': 'tales1',
                            'nidavellir': 'tales2',
                            'myrkheim': 'tales2',
                            'astral_elves': 'astral',
                            'astral_dwarfs': 'astral',
                            'astral_demons': 'astral',
                            'investigator': 'shadow',
                            'cultist': 'shadow',
                            'forsaken': 'shadow',
                            'institute': 'shadow',
                            'garrison': 'garrison_guard',
                            'super_elemental': 'elemental',
                            'wolf': 'castle',
                            'raven': 'castle',
                            'stag': 'castle',
                            'bear': 'castle',
                            'boar': 'castle',
                            'plains_hunter': 'monsterisland',
                            'abyss_hunter': 'monsterisland',
                            'jungle_hunter': 'monsterisland',
                            'zodiac': 'lunar',
                            'cupid': 'valentines',
                            'easter': 'spring',
                            'halloween': 'vampires',
                            'fleur_de_sang': 'fleurdesang',
                            'winter': 'christmas',
                            'opera': 'ballerina',
                            'knight': 'knights',
                            'fable': 'fables',
                            'shady_scoundrels': 'scoundrel',
                            'gridiron_club': 'american_football',
                        };

                        const srcKey = String(hero.sourceId || '').toLowerCase();

                        if (hero.family && (hero.family.includes('hotm'))) {
                            return colorKey + "_alt";
                        } else if (srcKey === 'season2') {
                            if (hero.family === 'japanese') {
                                return "s2oriental";
                            } else {
                                return "s2" + family;
                            }
                        } else if (srcKey === 'season3') {
                            if (hero.family === 'jotunheim' || hero.family === 'niflheim') {
                                return "s3stronghold";
                            } else if (hero.family === 'midgard' || hero.family === 'alfheim') {
                                return "s3mountains";
                            } else {
                                return "s3menacing";
                            }
                        } else if (srcKey === 'season5') {
                            return "s5" + family;
                        } else if (hero.family === 'gargoyle') {
                            if (hero.passiveSkills && hero.passiveSkills.includes('gargoyle_soft_skin')) {
                                return "fluffygargoyle";
                            } else {
                                return "gargoyle";
                            }
                        } else if (hero.family === 'sand') {
                            if (costumeId === 0) {
                                return "summer";
                            } else {
                                return "beachparty";
                            }
                        } else if (hero.family === 'mimic' || hero.family === 'trainer') {
                            return "mimic_training_" + colorKey;
                        } else {
                            return familyToBgMap[family] || family;
                        }
                    };

                    // 创建英雄立绘外层容器
                    const portraitContainer = document.createElement('div');
                    portraitContainer.className = 'hero-portrait-container hero-portrait-stage';
                    portraitContainer.style.position = 'relative';
                    portraitContainer.style.display = 'inline-block';
                    portraitContainer.style.maxWidth = '85vw';
                    portraitContainer.style.maxHeight = '85vh';

                    // 添加点击关闭功能
                    portraitContainer.addEventListener('click', closeHeroPortraitModal);

                    const bgSuffix = getBackgrounSuffix(hero.family, hero.costume_id);

                    // 创建最底层背景图片元素
                    const cardBgImage = document.createElement('img');
                    cardBgImage.src = `imgs/herocard/herocard_${bgSuffix}.webp`;
                    cardBgImage.className = 'hero-card-bg';
                    cardBgImage.style.position = 'absolute';
                    cardBgImage.style.top = '50%';
                    cardBgImage.style.left = '50%';
                    cardBgImage.style.transform = 'translate(-50%, -50%)';
                    cardBgImage.style.zIndex = '0'; // 最底层
                    cardBgImage.style.opacity = '1';
                    cardBgImage.style.pointerEvents = 'none';
                    cardBgImage.style.maxWidth = '110vw';
                    cardBgImage.style.maxHeight = '110vh';
                    cardBgImage.style.borderRadius = '20%';

                    // --- 调整渐变范围 ---
                    const maskStyle = 'radial-gradient(circle at center, black 50%, rgba(0,0,0,0.3) 80%, transparent 100%)';

                    // 应用遮罩
                    cardBgImage.style.maskImage = maskStyle;
                    cardBgImage.style.setProperty('-webkit-mask-image', maskStyle);

                    portraitContainer.appendChild(cardBgImage);

                    // 检查是否立绘光效
                    const showCircleRay = getCookie('showCircleRay') !== 'false';
                    let raysImage = null;

                    // circle_rays 贴图是正方形，尺寸只认英雄卡（1024×1024）的渲染边长，
                    // 一旦按立绘画布的竖长比例给宽高就会被拉成椭圆。
                    // 光环取卡片的 80%：贴图里的圆环几乎撑满整张方图，100% 会把背景铺满。
                    const RAYS_CARD_RATIO = 0.8;
                    const RAYS_STAGE_RATIO = 0.95;
                    const syncRaysToCard = () => {
                        if (!raysImage) return;
                        // 移动端：背景已按立绘舞台 cover 铺满，光环改取舞台短边，避免圆环撑出画面
                        // 桌面端：沿用原来的方卡边长口径
                        const stageMode = window.matchMedia('(max-width: 768px)').matches;
                        let side;
                        if (stageMode) {
                            // 用视觉盒而不是 clientWidth：inline-block 的 clientWidth 会被
                            // 绝对定位的背景卡撑大，导致光环按错误边长计算
                            const box = portraitContainer.getBoundingClientRect();
                            const w = box.width, h = box.height;
                            if (!w || !h) return;
                            side = Math.round(Math.min(w, h) * RAYS_STAGE_RATIO);
                        } else {
                            side = Math.round(cardBgImage.clientWidth * RAYS_CARD_RATIO);
                        }
                        if (!side) return;
                        raysImage.style.width = side + 'px';
                        raysImage.style.height = side + 'px';
                    };

                    if (showCircleRay) {
                        // 创建光效图片（作为子元素）
                        const randomRaysNumber = Math.floor(Math.random() * 94) + 1;
                        raysImage = document.createElement('img');
                        raysImage.src = `imgs/circle_rays/${randomRaysNumber}.webp`;
                        raysImage.className = 'rays-background';
                        raysImage.style.position = 'absolute';
                        raysImage.style.top = '50%';
                        raysImage.style.left = '50%';
                        raysImage.style.transform = 'translate(-50%, -50%)';
                        raysImage.style.zIndex = '1';
                        raysImage.style.opacity = '1';
                        raysImage.style.pointerEvents = 'none';
                        raysImage.style.maxWidth = '110vw';
                        raysImage.style.maxHeight = '110vh';

                        // 根据英雄颜色设置光效滤镜
                        const colorFilter = getColorFilterForHero(hero.elementId);
                        const brightnessLevel = 1.2; // 1 为默认亮度，值越大，亮度越高
                        raysImage.style.filter = `${colorFilter} brightness(${brightnessLevel})`;
                        portraitContainer.appendChild(raysImage);
                        cardBgImage.addEventListener('load', syncRaysToCard);
                    }

                    // ---------- 2. 立绘位：根据是否有动态立绘，选择 canvas 或 avatar 图片 ----------
                    // 两者共用同一位置（z-index=2），尺寸规则也完全一致（85vw × 85vh）

                    // ▼▼▼ 动态立绘路径 ▼▼▼
                    if (hasAnimation) {
                        try {
                            _activeAnimationPlayer = await createHeroAnimationPlayer(portraitContainer, hero.heroId, {
                                // canvas 尺寸（含窗口 resize）变化时，光效仍按英雄卡取正方形尺寸
                                onCanvasResize: syncRaysToCard
                            });
                        } catch (e) {
                            console.error('[立绘动画] 加载失败，回退到静态立绘：', e);
                            // 清理可能残留的 canvas
                            portraitContainer.querySelectorAll('canvas').forEach(c => c.remove());
                            disposeActiveAnimationPlayer();
                            hasAnimation = false;
                        }
                    }

                    // ▼▼▼ 静态立绘路径 ▼▼▼
                    if (!hasAnimation) {
                        // 创建英雄立绘图片
                        const heroImage = document.createElement('img');
                        heroImage.src = `imgs/avatar/${hero.heroId}.webp`;
                        heroImage.className = 'hero-portrait-image';
                        heroImage.style.position = 'relative';
                        heroImage.style.zIndex = '2';
                        heroImage.style.display = 'block';
                        heroImage.style.transform = 'translateY(8%)';
                        heroImage.style.maxWidth = '85vw';
                        heroImage.style.maxHeight = '85vh';
                        heroImage.style.width = 'auto';
                        heroImage.style.height = 'auto';
                        heroImage.style.opacity = '0';

                        // 立绘图片添加点击关闭功能
                        heroImage.addEventListener('click', closeHeroPortraitModal);

                        // 将立绘添加到容器
                        portraitContainer.appendChild(heroImage);

                        // 图片加载完成后计算精确尺寸
                        heroImage.onload = function () {
                            const maxWidth = window.innerWidth * 0.85;
                            const maxHeight = window.innerHeight * 0.85;

                            const imgWidth = this.naturalWidth;
                            const imgHeight = this.naturalHeight;

                            const widthRatio = maxWidth / imgWidth;
                            const heightRatio = maxHeight / imgHeight;
                            const scale = Math.min(widthRatio, heightRatio, 1);

                            const finalWidth = imgWidth * scale;
                            const finalHeight = imgHeight * scale;

                            this.style.width = finalWidth + 'px';
                            this.style.height = finalHeight + 'px';

                            if (showCircleRay) {
                                syncRaysToCard();
                            }

                            setTimeout(() => {
                                this.style.opacity = '1';
                                this.style.transition = 'opacity 0.3s ease';
                            }, 10);
                            markPortraitReady();
                        };
                        heroImage.onerror = markPortraitReady;
                        // 已在缓存里时 onload 可能不再触发，直接标记
                        if (heroImage.complete && heroImage.naturalWidth) {
                            heroImage.onload.call(heroImage);
                        }
                    }

                    // ---------- 3. 将外层容器挂到模态框并显示 ----------
                    imageModalContent.appendChild(portraitContainer);
                    syncRaysToCard();

                    // 显示立绘模态框并添加到堆栈
                    imageModal.classList.add('show-hero-portrait');
                    imageModal.setAttribute('aria-label', hero.name);
                    imageModal.classList.remove('hidden');
                    cancelModalClose(imageModal);
                    imageModal.showModal();
                    // 动态立绘：等 showModal 后真正画完一帧，再给两帧合成时间，
                    // 然后立绘和 0.95 暗底一起显示；避免 canvas 还没合成时先露出黑底。
                    if (hasAnimation) {
                        const player = _activeAnimationPlayer;
                        if (player && typeof player.waitForNextFrame === 'function') {
                            Promise.race([
                                player.waitForNextFrame(),
                                new Promise(resolve => setTimeout(resolve, 200))
                            ]).then(markPortraitReady);
                        } else {
                            markPortraitReady();
                        }
                    }
                    // dialog 打开后才真正有布局尺寸；下一帧再按舞台短边校正一次光环
                    requestAnimationFrame(() => syncRaysToCard());

                    // 将立绘模态框加入到模态框堆栈
                    history.pushState({ modal: 'heroPortrait' }, null);
                    state.modalStack.push('heroPortrait');

                    // 解锁，允许后续再次点击打开
                    _portraitClickLock = false;
                };

                overlaysContainer.addEventListener('click', openImageModal);
            } else {
                overlaysContainer.style.pointerEvents = 'none';
            }
        });
    }


}

/**
 * 渲染兑换码模态框内容
 */
function renderRedeemCodesModal() {
    const langDict = i18n[state.currentLang];
    const contentEl = document.getElementById('redeem-codes-content');

    contentEl.innerHTML = '';

    // 没有可兑换码时给一句明确空状态，避免弹窗空白像加载失败
    if (!Array.isArray(redeemcodes) || redeemcodes.length === 0) {
        contentEl.innerHTML = `<p class="redeem-empty">${langDict.redeemEmptyState || ''}</p>`;
        return;
    }

    redeemcodes.forEach(codeData => {
        const isRedeemed = state.redeemedCodes.has(codeData.code);
        const buttonText = isRedeemed ? `${langDict.redeemBtn} ✅` : langDict.redeemBtn;
        const buttonClass = isRedeemed ? 'action-button redeem-btn redeemed' : 'action-button redeem-btn';

        // 创建奖励物品HTML
        const rewardsHTML = codeData.rewards.map(reward => `
            <div class="reward-item">
                <img loading="lazy" src="${reward.img}" decoding="async" alt="Reward Image" class="reward-icon">
                <span class="reward-count">×${reward.num}</span>
            </div>
        `).join('');

        const codeRowHTML = `
            <div class="redeem-code-row">
                <div class="rewards-container">
                    ${rewardsHTML}
                </div>
                <div class="redeem-code-actions">
                <span class="code-text">${codeData.code}</span>
                    <a href="https://www.empiresandpuzzles.com/redeem?code=${codeData.code}" 
                       target="_blank" 
                       rel="noopener noreferrer" 
                       class="${buttonClass}" 
                       data-code="${codeData.code}">
                       ${buttonText}
                    </a>
                </div>
            </div>
        `;

        contentEl.innerHTML += codeRowHTML;
    })

    // 添加事件监听器
    contentEl.addEventListener('click', function (event) {
        const redeemButton = event.target.closest('.redeem-btn');
        if (redeemButton) {
            const code = redeemButton.dataset.code;
            if (code) {
                state.redeemedCodes.add(code);
                try {
                    localStorage.setItem('redeemedCodes', JSON.stringify(Array.from(state.redeemedCodes)));
                } catch (e) {
                    console.error("无法保存兑换码到 localStorage:", e);
                }
                redeemButton.innerHTML = `${langDict.redeemBtn} ✅`;
                redeemButton.classList.add('redeemed');
            }
        }
    });

    // 更新兑换码数量显示
    updateRedeemCodeCount();
}

/**
 * 根据英雄颜色获取对应的光效滤镜
 * @param {string} color - 英雄颜色
 * @returns {string} CSS滤镜字符串
 */
function getColorFilterForHero(color) {
    const colorMap = {
        'red': 'drop-shadow(0 0 20px #ff7a4c) brightness(1.2)',
        'blue': 'drop-shadow(0 0 20px #41d8fe) brightness(1.2)',
        'green': 'drop-shadow(0 0 20px #70e92f) brightness(1.2)',
        'yellow': 'drop-shadow(0 0 20px #f2e33a) brightness(1.2)',
        'purple': 'drop-shadow(0 0 20px #e290ff) brightness(1.2)'
    };

    const colorKey = String(color || '').toLowerCase();
    return colorMap[colorKey] || colorMap['white']; // 默认使用白色光效
}


/* ==================== 英雄详情弹窗·紧凑布局接入层（已并入 render.js，原 detail-compact.js） ==================== */
/* ────────────────────────────────────────────────────────────────
   detail-compact.js — 英雄详情「紧凑布局」接入层
   只做 DOM 搬家：把站点原有的节点重新摆进 .cy-shell / .cy-rail /
   .cy-main / .cy-panel，不改任何内容，也不重建节点（原有事件绑定
   跟着节点一起走）。外观全部交给 detail-compact.css。
   详情每次重渲染（换英雄 / 切平衡数据）后自动重排一次。
   ──────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var MODAL_ID = 'modal';
  var CONTENT_ID = 'modal-content';

  function div(cls) {
    var d = document.createElement('div');
    d.className = cls;
    return d;
  }

  /* 常显面板：标题节点原样放进面板头（h3 / p.uniform-style 都行） */
  function staticPanel(panelId, titleNode, nodes) {
    var sec = document.createElement('section');
    sec.className = 'skill-category-block cy-panel is-open';
    sec.id = panelId;

    var head = div('cy-panel-head cy-head-static');
    if (titleNode) head.appendChild(titleNode);
    sec.appendChild(head);

    var body = div('cy-panel-body');
    var inner = div('cy-body-inner');
    var pad = div('cy-pad');
    nodes.forEach(function (n) { if (n) pad.appendChild(n); });
    inner.appendChild(pad);
    body.appendChild(inner);
    sec.appendChild(body);
    return sec;
  }

  /* 可折叠面板（属性天赋 / 自定义天赋 / 技能标签）：
     开合状态写进站点同款 Cookie（expanded / collapsed），导入导出随之带走 */
  function readPanelOpen(cookieName, defaultOpen) {
    if (!cookieName || typeof getCookie !== 'function') return defaultOpen;
    var saved = getCookie(cookieName);
    if (saved === 'expanded') return true;
    if (saved === 'collapsed') return false;
    return defaultOpen;
  }

  function writePanelCookie(cookieName, open) {
    if (!cookieName || typeof setCookie !== 'function') return;
    setCookie(cookieName, open ? 'expanded' : 'collapsed', 365);
  }

  function togglePanel(panelId, title, contentEl, defaultOpen, cookieName) {
    var open = readPanelOpen(cookieName, defaultOpen);
    var sec = document.createElement('section');
    sec.className = 'skill-category-block cy-panel' + (open ? ' is-open' : '');
    sec.id = panelId;

    /* 用 div 当头部（标题节点原样搬进来，站点标题常带图标/按钮，塞进 <button> 会失效） */
    var head = document.createElement('div');
    head.className = 'cy-panel-head cy-panel-head-btn';
    head.setAttribute('role', 'button');
    head.tabIndex = 0;
    head.setAttribute('aria-expanded', String(open));
    if (typeof title === 'string') {
      var label = document.createElement('span');
      label.className = 'uniform-style';
      label.textContent = title;
      head.appendChild(label);
    } else if (title) {
      head.appendChild(title);
    }
    var chev = document.createElement('span');
    chev.className = 'toggle-button cy-chev' + (open ? ' expanded' : '');
    chev.setAttribute('aria-hidden', 'true');
    chev.textContent = '▼';
    head.appendChild(chev);

    var flip = function () {
      var nowOpen = !sec.classList.contains('is-open');
      sec.classList.toggle('is-open', nowOpen);
      head.setAttribute('aria-expanded', String(nowOpen));
      chev.classList.toggle('expanded', nowOpen);
      writePanelCookie(cookieName, nowOpen);
      if (nowOpen) {
        requestAnimationFrame(function () {
          window.dispatchEvent(new Event('resize'));
        });
      }
    };
    head.addEventListener('click', flip);
    head.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
    });
    sec.appendChild(head);

    var body = div('cy-panel-body');
    var inner = div('cy-body-inner');
    var pad = div('cy-pad');
    pad.appendChild(contentEl);
    inner.appendChild(pad);
    body.appendChild(inner);
    sec.appendChild(body);
    return sec;
  }

  /* 站点原有区块（技能效果 / 被动 / 家族）→ 面板：
     区块里的第一行标题搬进面板头，其余内容留在带原 id 的容器里 */
  function sectionPanel(panelId, secEl) {
    var title = secEl.querySelector('p.uniform-style');
    var wrap = div('');
    wrap.id = secEl.id;                    /* 保留原 id：站点样式/脚本都靠它 */
    while (secEl.firstChild) {
      var node = secEl.firstChild;
      if (node === title) { secEl.removeChild(node); continue; }
      wrap.appendChild(node);
    }
    secEl.remove();
    return staticPanel(panelId, title, [wrap]);
  }

  /* 各折叠面板的 Cookie 键（与站点 data-cookie 命名一致） */
  var PANEL_COOKIES = {
    'panel-settings': 'modal_settings_state',
    'panel-custom': 'modal_custom_talent_state',
    'panel-skill-tags': 'modal_skill_tags_state',
    'panel-aether': 'modal_aether_power_state'
  };

  /* 跳转：滚到对应面板；折叠的自动展开（「属性天赋」除外——只滚过去，不展开
     「突破、天赋与服装设置」，避免跳转顺手把大面板撑开、打乱滚动位置） */
  function jump(modal, panelId) {
    var target = modal.querySelector('#' + panelId);
    if (!target) return;
    var autoExpand = panelId !== 'panel-settings';
    if (autoExpand && target.classList.contains('cy-panel') && !target.classList.contains('is-open')) {
      target.classList.add('is-open');
      var head = target.querySelector('.cy-panel-head');
      if (head) {
        head.setAttribute('aria-expanded', 'true');
        var chev = head.querySelector('.cy-chev');
        if (chev) chev.classList.add('expanded');
      }
      writePanelCookie(PANEL_COOKIES[panelId], true);
    }
    var header = modal.querySelector('.details-header');
    var layout = modal.querySelector('.cy-layout');
    function scrollToTarget() {
      var useLayoutScroll = layout && getComputedStyle(layout).overflowY === 'auto';
      if (useLayoutScroll) {
        var layoutTop = target.getBoundingClientRect().top - layout.getBoundingClientRect().top
          + layout.scrollTop - 8;
        layout.scrollTo({ top: Math.max(0, layoutTop), behavior: 'smooth' });
        return;
      }
      var top = target.getBoundingClientRect().top - modal.getBoundingClientRect().top
        + modal.scrollTop - (header ? header.offsetHeight : 0) - 8;
      modal.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
    // 展开面板有 .24s 的 grid-template-rows 过渡，立刻量目标位置会少滚一段；
    // 等过渡结束再滚，折叠面板才能准确停在透明标题栏下方。
    if (autoExpand) setTimeout(scrollToTarget, 300);
    else scrollToTarget();
  }

  /* 横向排列的按钮/标签行：一行放得下就居中，折行了才左对齐 */
  function checkWrap(row) {
    if (!row || !row.firstElementChild) return;
    var first = row.firstElementChild;
    var last = row.lastElementChild;
    var wrapped = Math.abs(last.getBoundingClientRect().top - first.getBoundingClientRect().top) > 2;
    row.classList.toggle('is-wrapped', wrapped);
  }

  /* ── 名字 / 称号自适应字号 ────────────────────────────────────────
     身份卡宽度是固定的：桌面左栏 264px、手机名字列约 170px。
     德语、西语、印尼语等长名字与长称号在固定字号下会折成 2–4 行，
     把整张身份卡撑高，头像和核心属性跟着往下掉。
     这里按元素实际可用宽度定字号，而不是按视口统一缩放：
       ① 先试单行：放不下就按「可用宽度 / 文字宽度」等比缩字号；
       ② 缩到规则下限仍放不下：名字允许两行（保持下限字号），
          称号 / 英文名改成两行均衡断行，再按两行宽度重算字号。
     字号写成内联样式；容器宽度变化时先清空内联字号，回到 CSS 原字号重算。 */
  var TITLE_FIT_RULES = [
    { sel: '.hero-main-name',    min: 12.0, floor: 11.0, maxLines: 1 },
    { sel: '.hero-english-name', min: 9.6,  floor: 8.8,  maxLines: 2 },
    { sel: '.hero-fancy-name',   min: 10.6, floor: 9.2,  maxLines: 2 }
  ];

  function pxNum(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }

  /* 元素自身的左右内边距 + 边框（em 内边距会随字号变，每次都要重算） */
  function chromeX(el) {
    var cs = getComputedStyle(el);
    return pxNum(cs.paddingLeft) + pxNum(cs.paddingRight) +
           pxNum(cs.borderLeftWidth) + pxNum(cs.borderRightWidth);
  }

  /* Range 量的是文字本身，不受 max-width 截断影响 */
  function textWidth(el) {
    var r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  }

  /* 实际渲染行数：临时去掉 min-height，用内容高度 / 行高算。
     （Range.getClientRects 在 inline-flex / table 元素上分行不可靠，不能拿来判行数） */
  function lineCount(el) {
    var cs = getComputedStyle(el);
    var lh = pxNum(cs.lineHeight);
    if (!lh) lh = pxNum(cs.fontSize) * 1.2;
    var prev = el.style.minHeight;
    el.style.minHeight = '0px';
    var h = el.getBoundingClientRect().height -
            (pxNum(cs.paddingTop) + pxNum(cs.paddingBottom) +
             pxNum(cs.borderTopWidth) + pxNum(cs.borderBottomWidth));
    el.style.minHeight = prev;
    return Math.max(1, Math.round(h / lh));
  }

  /* 单行模式：返回 true = 单行放得下（字号可能已经缩小） */
  function fitOneLine(el, blockW, rule, capPx) {
    el.style.whiteSpace = 'nowrap';
    el.style.fontSize = '';
    var base = pxNum(getComputedStyle(el).fontSize) || 16;
    if (capPx && capPx < base) base = capPx;
    el.style.fontSize = base + 'px';
    var size = base;
    var avail = blockW - chromeX(el);
    var w = textWidth(el);
    if (w <= avail) return true;

    for (var i = 0; i < 8; i++) {
      var next = size * avail / w * 0.98;
      if (next > size - 0.05) next = size - 0.05;   /* 必须收敛，避免原地打转 */
      size = Math.max(rule.min, next);
      el.style.fontSize = size + 'px';
      avail = blockW - chromeX(el);
      w = textWidth(el);
      if (w <= avail) return true;
      if (size <= rule.min + 0.05) return false;
    }
    return false;
  }

  /* 两行模式：total 是单行时的文字总宽。先按总宽估一个字号并收敛到 ≤ maxLines，
     再二分往上找「仍不超过 maxLines 的最大字号」——按总宽估算偏保守（断词会浪费行尾空间），
     不往上找会把长称号缩得比实际需要更小。 */
  function fitTwoLines(el, blockW, rule, total, capPx) {
    el.style.whiteSpace = 'normal';
    el.style.fontSize = '';
    var base = pxNum(getComputedStyle(el).fontSize) || 16;
    if (capPx && capPx < base) base = capPx;
    var avail = blockW - chromeX(el);
    var size = base;
    if (total > avail * rule.maxLines) {
      size = Math.max(rule.floor, Math.min(base, base * (avail * rule.maxLines * 0.97) / total));
    }
    el.style.fontSize = size + 'px';

    for (var i = 0; i < 6; i++) {
      var lines = lineCount(el);
      if (lines <= rule.maxLines) break;
      if (size <= rule.floor + 0.05) return;
      /* 按「实际行数 / 目标行数」缩，比固定百分比收敛快 */
      size = Math.max(rule.floor, size * (rule.maxLines / lines) * 0.99);
      el.style.fontSize = size + 'px';
    }
    if (lineCount(el) > rule.maxLines) return;

    var lo = size, hi = base;
    for (var k = 0; k < 6 && hi - lo > 0.15; k++) {
      var mid = (lo + hi) / 2;
      el.style.fontSize = mid + 'px';
      if (lineCount(el) <= rule.maxLines) lo = mid; else hi = mid;
    }
    el.style.fontSize = lo + 'px';
  }

  function fitTitleBlock(scope) {
    var block = scope && scope.querySelector ? scope.querySelector('.hero-title-block') : null;
    if (!block) return;
    var blockW = block.clientWidth;
    if (blockW < 80) return;              /* 弹窗未展开 / 隐藏，等下一次重排 */

    var nameSize = 0;
    TITLE_FIT_RULES.forEach(function (rule) {
      var el = block.querySelector(rule.sel);
      if (!el) return;
      if (!(el.textContent || '').trim()) return;

      /* 主名字被缩小后，英文名与称号跟着收一点，否则会出现「称号比主名字还大」的倒挂 */
      var capPx = 0;
      if (nameSize) {
        if (rule.sel === '.hero-english-name') capPx = nameSize * 0.85;
        else if (rule.sel === '.hero-fancy-name') capPx = nameSize * 0.92;
      }

      /* 回到 CSS 原字号 + 单行，重新量（white-space 用内联，避开 .skill-type-tag 的 normal） */
      el.classList.remove('fit-nowrap', 'fit-wrap2');
      el.style.fontSize = '';
      el.style.whiteSpace = '';
      el.style.minHeight = '';

      if (fitOneLine(el, blockW, rule, capPx)) {
        el.classList.add('fit-nowrap');
      } else {
        /* 单行缩到下限仍放不下：此时 white-space 仍是 nowrap，先量文字总宽 */
        var total = textWidth(el);
        el.classList.add('fit-wrap2');
        if (rule.maxLines === 1) {
          el.style.whiteSpace = 'normal';
          el.style.fontSize = rule.min + 'px';
        } else {
          fitTwoLines(el, blockW, rule, total, capPx);
        }
      }

      if (rule.sel === '.hero-main-name') {
        nameSize = pxNum(getComputedStyle(el).fontSize);
      }
    });
  }

  /* 身份卡宽度变化（窗口缩放 / 侧栏滚动条出现）时重算，只认宽度变化 */
  var titleRO = null;
  function watchTitleBlock(shell) {
    if (typeof ResizeObserver === 'undefined' || !shell) return;
    var block = shell.querySelector('.hero-title-block');
    if (!block) return;
    if (titleRO) titleRO.disconnect();
    var lastW = Math.round(block.clientWidth);
    titleRO = new ResizeObserver(function () {
      var w = Math.round(block.clientWidth);
      if (!w || Math.abs(w - lastW) < 1) return;
      lastW = w;
      fitTitleBlock(shell);
    });
    titleRO.observe(block);
  }

  /* ── 主重排 ── */
  function transform(mc) {
    if (!mc || mc.querySelector('.cy-shell')) return;

    var detailsBody = mc.querySelector('.details-body');
    if (!detailsBody) return;                       /* 不是详情视图 */

    var modal = mc.closest('#' + MODAL_ID) || document.getElementById(MODAL_ID);
    if (modal) modal.classList.add('detail-sheet');

    var header = mc.querySelector('.details-header');
    var titleBlock = mc.querySelector('.hero-title-block');
    var topLeft = detailsBody.querySelector('.details-top-left');
    var topRight = detailsBody.querySelector('.details-top-right');
    var statsTitle = mc.querySelector('#modal-core-stats-header');
    var statsGrid = mc.querySelector('.details-stats-grid');
    var bottom = mc.querySelector('.details-bottom-section');
    var footer = mc.querySelector('.modal-footer');

    if (!titleBlock || !topLeft) return;

    /* 顶部工具条：站点把标题和跳转按钮包在 .details-header-main 里，
       拆开才能用「标题 / 跳转 / 操作」三列网格 */
    if (header) {
      var headMain = header.querySelector('.details-header-main');
      if (headMain) {
        while (headMain.firstChild) header.insertBefore(headMain.firstChild, headMain);
        headMain.remove();
      }
    }

    var shell = div('cy-shell');
    if (header) shell.appendChild(header);

    /* 顶部信息行（职业 / 服装 / 家族 / 起源 / 发布日期 chips）已按用户要求**整条删除**：
       家族与起源移到「家族加成」区块内（起源行在前），发布日期移到英雄头像下方。 */

    var layout = div('cy-layout');
    var rail = document.createElement('aside');
    rail.className = 'cy-rail';
    var main = div('cy-main');
    var colA = div('cy-col cy-col-main');
    var colB = div('cy-col cy-col-side');

    /* 身份卡：名字 / 立绘 / 核心属性 */
    rail.appendChild(titleBlock);
    rail.appendChild(topLeft);

    var stats = div('details-top-right cy-stats');
    if (statsTitle) {
      statsTitle.classList.add('cy-stats-title');   /* 桌面小标题 / 平板隐藏 靠这个类 */
      stats.appendChild(statsTitle);
    }
    if (statsGrid) stats.appendChild(statsGrid);
    if (stats.children.length) rail.appendChild(stats);
    if (topRight) topRight.remove();

    /* 属性天赋 / 自定义天赋：站点原本的「标题+折叠内容」两行，改成面板自己管开合 */
    var tsWrap = mc.querySelector('#modal-talent-system-wrapper');
    if (tsWrap) {
      var settingsContent = tsWrap.querySelector('#modal-talent-settings-content');
      var customContent = tsWrap.querySelector('#modal-custom-talent-content');
      var h2s = tsWrap.querySelectorAll('.filter-header h2');
      if (settingsContent) {
        settingsContent.classList.remove('collapsed');
        rail.appendChild(togglePanel('panel-settings',
          h2s[0] ? h2s[0].textContent.trim() : '⚙️ 属性天赋', settingsContent, false,
          PANEL_COOKIES['panel-settings']));
      }
      if (customContent) {
        customContent.classList.remove('collapsed');
        rail.appendChild(togglePanel('panel-custom',
          h2s[1] ? h2s[1].textContent.trim() : '🌳 自定义天赋', customContent, false,
          PANEL_COOKIES['panel-custom']));
      }
      if (!settingsContent || !customContent) tsWrap.remove();
      else if (tsWrap.parentNode) tsWrap.remove();
    }

    /* 技能详情（名称/法速）常显；下面的「技能标签」chips 单独做成可折叠面板 */
    var skillH3 = mc.querySelector('#modal-skill-details-header');
    if (skillH3) {
      var skillBlock = skillH3.nextElementSibling;
      var headerNodes = [];
      var tagsTitle = null;
      var tagNodes = [];
      if (skillBlock && skillBlock.classList.contains('skill-category-block')) {
        Array.prototype.slice.call(skillBlock.children).forEach(function (n) {
          if (n.classList && n.classList.contains('skill-header-container')) {
            headerNodes.push(skillBlock.removeChild(n));
          } else if (!tagsTitle && n.tagName === 'P' && n.classList.contains('uniform-style')) {
            tagsTitle = skillBlock.removeChild(n);
          } else {
            tagNodes.push(skillBlock.removeChild(n));
          }
        });
        skillBlock.remove();
      }
      colA.appendChild(staticPanel('panel-skill', skillH3, headerNodes));
      if (tagsTitle) {
        var tagWrap = div('cy-bodywrap');
        tagNodes.forEach(function (n) { tagWrap.appendChild(n); });
        colA.appendChild(togglePanel('panel-skill-tags', tagsTitle, tagWrap, true,
          PANEL_COOKIES['panel-skill-tags']));
      }
    }

    var effectsSec = mc.querySelector('#modal-skill-effects-section');
    if (effectsSec) colA.appendChild(sectionPanel('panel-effects', effectsSec));

    /* 艾瑟尔之力：可折叠面板（与「系列面板」同一套开合动画 + Cookie 记忆），排在被动技能之上 */
    var passivesSec = mc.querySelector('#modal-passives-section');
    var passivesPanel = passivesSec ? sectionPanel('panel-passives', passivesSec) : null;

    var aetherSec = mc.querySelector('#modal-aether-power-section');
    if (aetherSec) {
      var aetherTitle = aetherSec.querySelector('p.uniform-style');
      var aetherWrap = div('');
      aetherWrap.id = aetherSec.id;
      while (aetherSec.firstChild) {
        var aNode = aetherSec.firstChild;
        if (aNode === aetherTitle) { aetherSec.removeChild(aNode); continue; }
        aetherWrap.appendChild(aNode);
      }
      aetherSec.remove();
      colB.appendChild(togglePanel('panel-aether', aetherTitle, aetherWrap, true,
        'modal_aether_power_state'));
    }
    if (passivesPanel) colB.appendChild(passivesPanel);

    var familySec = mc.querySelector('#modal-family-bonus-section');
    if (familySec) colB.appendChild(sectionPanel('panel-family', familySec));

    main.appendChild(colA);
    main.appendChild(colB);
    layout.appendChild(rail);
    layout.appendChild(main);
    shell.appendChild(layout);
    if (footer) shell.appendChild(footer);

    mc.appendChild(shell);

    /* 清掉搬空的旧壳 */
    if (detailsBody.parentNode) detailsBody.remove();
    if (bottom && bottom.parentNode) bottom.remove();

    /* 顶部跳转按钮：重绑到面板（站点原来的滚动算法按 offsetTop 算，重排后不准） */
    var navMap = {
      'scroll-to-stats-btn': 'panel-settings',
      'scroll-to-skill-tags-btn': 'panel-skill-tags',
      'scroll-to-skill-effects-btn': 'panel-effects',
      'scroll-to-aether-btn': 'panel-aether',
      'scroll-to-passives-btn': 'panel-passives',
      'scroll-to-family-btn': 'panel-family'
    };
    var nav = shell.querySelector('.scroll-to-section-btns');
    if (nav) {
      Object.keys(navMap).forEach(function (btnId) {
        var btn = nav.querySelector('#' + btnId);
        if (!btn) return;
        var clone = btn.cloneNode(true);          /* 克隆=丢掉旧监听 */
        btn.parentNode.replaceChild(clone, btn);
        clone.addEventListener('click', function () { jump(modal, navMap[btnId]); });
      });
      checkWrap(nav);
      nav.addEventListener('click', function () { setTimeout(function () { checkWrap(nav); }, 60); });
    }

    /* 元信息条（生命恢复加成 / 家族 / 来源 / 日期）同一套折行对齐规则 */
    checkWrap(shell.querySelector('.details-info-line'));

    /* 顶部标题点击回顶 */
    var h2 = shell.querySelector('#modal-title-h2');
    if (h2) {
      var h2clone = h2.cloneNode(true);
      h2.parentNode.replaceChild(h2clone, h2);
      h2clone.addEventListener('click', function () {
        var layout = modal.querySelector('.cy-layout');
        if (layout && getComputedStyle(layout).overflowY === 'auto') {
          layout.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          modal.scrollTo({ top: 0, behavior: 'smooth' });
          modal.querySelectorAll('.cy-rail, .cy-col').forEach(function (col) {
            col.scrollTo({ top: 0, behavior: 'smooth' });
          });
        }
      });
    }

    /* 名字 / 称号按身份卡实际宽度定字号（长语言不折行撑高卡片） */
    fitTitleBlock(shell);
    watchTitleBlock(shell);

    /* 天赋树连接线：容器尺寸变了才会重算，推一把 */
    requestAnimationFrame(function () {
      window.dispatchEvent(new Event('resize'));
      var tree = shell.querySelector('#modal-talent-tree-wrapper');
      if (tree) tree.dispatchEvent(new Event('resize'));
    });
  }

  /* ── 触发：详情重渲染后自动重排 ──
     MutationObserver 回调是微任务，在首帧绘制前执行，这里同步重排，
     避免旧结构先被绘制一帧（旧布局规则已从 style.css 移除）。 */
  var pending = false;
  function tick() {
    if (pending) return;
    pending = true;
    try {
      var mc = document.getElementById(CONTENT_ID);
      if (!mc) return;
      var modal = document.getElementById(MODAL_ID);
      if (modal) modal.classList.add('detail-sheet');
      transform(mc);
    } finally {
      pending = false;
    }
  }

  function start() {
    var mc = document.getElementById(CONTENT_ID);
    if (!mc) { setTimeout(start, 400); return; }
    var modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.add('detail-sheet');
    new MutationObserver(tick).observe(mc, { childList: true });
    /* 宽度变化后重新判断「一行 / 折行」（导航按钮 + 元信息条 + 名字块字号） */
    var rzTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(rzTimer);
      rzTimer = setTimeout(function () {
        var m = document.getElementById(MODAL_ID);
        if (!m) return;
        m.querySelectorAll('.scroll-to-section-btns, .details-info-line').forEach(checkWrap);
        var shell = m.querySelector('.cy-shell');
        if (shell) fitTitleBlock(shell);
      }, 120);
    });
    /* 字体就绪后字宽可能变（现在站点没有 @font-face，留作兜底） */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        var m = document.getElementById(MODAL_ID);
        var shell = m && m.querySelector('.cy-shell');
        if (shell) fitTitleBlock(shell);
      });
    }
    tick();
  }

  /* 供 renderDetails 在写入 innerHTML 后立刻调用：同一任务内完成重排，
     保证旧版结构不会被画出来（头像 + 生命恢复加成圆环不会从顶部“掉”下来） */
  window.__detailCompactTransform = function (mc) {
    if (!mc) return;
    var modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.add('detail-sheet');
    transform(mc);
  };

  window.__probeCompactLoaded = 'v3';
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
