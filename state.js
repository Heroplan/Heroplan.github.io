// state.js: 管理应用程序的全局状态。

const state = {
    // --- 核心数据 ---
    allHeroes: [],      // 从JSON加载的所有英雄原始数据
    families_bonus: [], // 从JSON加载的家族加成数据
    family_values: {},  // 从JSON加载的家族/来源等多语言名称映射

    // --- 筛选与显示状态 ---
    filteredHeroes: [], // 当前筛选后显示的英雄列表
    multiSelectFilters: {}, // 存储多选筛选器的当前选中值
    availableOptions: {}, // 缓存每个筛选器的所有可用选项
    currentLang: 'cn',  // 当前语言
    // 是否展示「默认隐藏」的英雄（判据见 utils.js::isHiddenHero：2200 年 / id 含 trainer|guestip|temp1）
    // 默认 false；后续"切换展示 2200 英雄"的开关只需改这个值并重新 applyFiltersAndRender()。
    showHiddenHeroes: false,
    currentSort: { key: 'Release date', direction: 'desc' }, // 当前表格排序规则
    // 主列表视图：'table' = 表格列表，'cards' = 头像卡片网格。默认读用户上次选择。
    listViewMode: (typeof getCookie === 'function' && getCookie('listViewMode') === 'cards') ? 'cards' : 'table',
    heroCardZoom: (() => {
        const raw = parseInt(typeof getCookie === 'function' ? getCookie('heroCardZoom') : '', 10);
        if (!Number.isFinite(raw)) return 100;
        return Math.min(140, Math.max(80, raw));
    })(),

    // 官方 `characterBalanceUpdateEvents` 当前是否启用；由 `characters.json`
    // 的 `__balanceUpdate` 元数据在 loadData 时写入（角色属性数据更新时生成）。
    // 未启用时不渲染任何“平衡数据”入口/开关，也不请求 characters_balanced.json。
    balanceEnabled: false,
    // 当前官方激活集（Set<string>）；null = 无逐英雄清单信息（兼容旧档）
    balanceActiveIds: null,
    // --- 临时筛选状态 ---
    temporaryFavorites: null, // 用于临时存储分享链接中的收藏列表
    temporaryOwnedHeroes: null, // 「打开游戏英雄列表」：存档里已拥有的规范 heroId 集合（Set<string> 或 null）
    temporaryBalancedHeroes: false, // 「查看平衡数据英雄」：只列存在平衡数据(_balanced)的英雄
    temporaryDateFilter: null,  // 用于临时存储日期筛选条件
    temporaryAcademyFilter: false,

    // --- UI与交互状态 ---
    modalStack: [], // 用于管理模态框的堆栈，支持浏览器后退关闭
    scrollPositions: { // 保存不同视图的滚动位置
        list: { top: 0, left: 0 },
        wanted: { top: 0, left: 0 },
        farming: { top: 0, left: 0 },
        chat: { top: 0, left: 0 }
    },
    // ▼▼▼ 从localStorage加载已兑换的码 ▼▼▼
    redeemedCodes: (() => {
        try {
            const savedCodes = localStorage.getItem('redeemedCodes');
            // 如果localStorage中有数据，则解析并返回一个Set，否则返回一个新的空Set
            return new Set(savedCodes ? JSON.parse(savedCodes) : []);
        } catch (e) {
            console.error("无法从 localStorage 加载兑换码:", e);
            return new Set();
        }
    })(),

    // --- 队伍模拟器状态 ---
    teamSimulatorActive: false,     // 队伍模拟器是否激活
    teamSlots: Array(5).fill(null), // 5个英雄槽位的数据
    swapModeActive: false,          // 是否处于交换英雄模式
    selectedForSwapIndex: -1,       // 在交换模式下被选中的英雄索引
    teamMemberInstanceCounter: 0,   // 为每个加入队伍的英雄实例分配唯一ID
    isViewingSharedTeams: false,    // 是否正在查看分享的队伍
    sharedTeamsDataFromUrl: [],     // 从URL解析出的分享队伍数据

    // --- 抽奖模拟器状态 (位于 state.js) ---
    lotterySimulatorActive: false,    // 抽奖模拟器是否激活
    lotteryAnimationMode: 'full',    // 动画模式的状态，默认为 'full'

    // --- 聊天模拟器状态 ---
    isSimulatorInitialized: false,  // 聊天模拟器是否已初始化
    hsv: { h: 0, s: 1, v: 1 },      // 颜色选择器的HSV值
    isDraggingHue: false,           // 是否正在拖动色相滑块
    isDraggingSV: false,            // 是否正在拖动饱和度/亮度面板

    // --- 导入/导出状态 ---
    _tempImportedSettings: null,    // 临时存储从代码中解析出的待导入设置
    skillTagToCategoryMap: {}, // 为技能标签分类映射表提供一个初始空对象

    modalContext: {}, // 用于存储模态框的上下文，例如关闭时的回调
    selectedElementalColor: null,
};