/* site-effects.js —— 主题设置 →「界面特效」：全站飘落/飞过特效 + 页面/对话框同图铺底。
 *
 * 设计口径：
 *   · 画在 body 下的一块 fixed canvas 上，用 popover 进 top layer（pointer-events:none）
 *     ⇒ 覆盖全站、盖过原生 <dialog>，但不吃点击；
 *   · 选择写 Cookie `site_fx`（365 天），所有语言页/子页面共用同一份设置；
 *   · 每颗粒子的透明度按 `y / 视口高` 衰减 ⇒ 从上至下渐隐，底部完全透明；
 *   · 每种特效对应一张 herocard 原画；底图开关打开时，body 与所有对话框用同一张图铺底，
 *     浓度由 `site_fx_bg` 控制，面板里的滑杆实时预览；开关状态写 `site_fx_bg_on`；
 *   · “自定义背景”打开后可用下拉框从 imgs/herocard 中另选原画覆盖当前特效的默认底图，
 *     也可以导入本机图片；导入图存 IndexedDB（Cookie 只记 `user:` 开头的引用），
 *     选择写 `site_fx_custom_bg`，开关写 `site_fx_custom_bg_on`；关闭后回到当前特效默认图；
 *   · 背景显示方式写 `site_fx_bg_fit`：cover / contain / stretch / tile / center，
 *     统一写 `--fx-bg-size/repeat/position`，body、对话框与主题浮层共用；
 *   · 飘落速度/粒子密度/粒子不透明度分别写 `site_fx_speed` / `site_fx_density` / `site_fx_opacity`；
 *   · 特效选择与背景原画分开记：`site_fx` 控制当前粒子/全局关闭，`site_fx_card` 保留当前背景；
 *     顶部“关闭特效”是全局开关；下方“特效开关”和“使用背景”独立记忆，切换特效时不会被强制恢复；
 *   · 荧光蝴蝶横飞，蝙蝠斜飞，幽灵横飘，海鸥横向拍翅，爱心和气泡向上飘，
 *     闪电在顶部随机折线落下，蜘蛛从视口顶部吊丝直坠后爬回顶部，其余为飘落类；
 *   · 省电：标签页隐藏停 rAF、DPR 上限 2、粒子数随视口面积缩放（手机自然减量）。
 *
 * 对外接口：window.SiteEffects.get() / .set(id, {persist:false}) / .setBg(pct) / .setBgEnabled(bool) / .setBgFit(mode)
 *           / .setCustomBg(file) / .setCustomBgEnabled(bool)
 *           / .setSpeed(pct) / .setDensity(pct) / .setOpacity(pct)
 *
 * 粒子算法参考（均为 MIT 许可）：
 *   · ChaerryJS —— 樱花花瓣的宽高比、摆动与旋转思路
 *   · JParticles —— 雪片“近大远快”的层次处理
 *   · @moefy-canvas/theme-meteor —— 流星拖尾的渐变 + 叠加发光画法
 * 蒲公英、竹叶、枫叶、银杏叶、礼花、烟花、糖果、爱心、荧光蝴蝶、蝙蝠、幽灵、海鸥、闪电、蜘蛛为本站自绘粒子。
 */
(function () {
    'use strict';

    var COOKIE = 'site_fx';
    var CARD_COOKIE = 'site_fx_card';
    var BG_COOKIE = 'site_fx_bg';
    var BG_ON_COOKIE = 'site_fx_bg_on';
    var BG_FIT_COOKIE = 'site_fx_bg_fit';
    var CUSTOM_BG_COOKIE = 'site_fx_custom_bg';
    var CUSTOM_BG_ON_COOKIE = 'site_fx_custom_bg_on';
    var CUSTOM_FX_COOKIE = 'site_fx_custom_fx';
    var CUSTOM_FX_ON_COOKIE = 'site_fx_custom_fx_on';
    var CUSTOM_FX_MOTION_COOKIE = 'site_fx_custom_fx_motion';
    var FX_ON_COOKIE = 'site_fx_on';
    var SPEED_COOKIE = 'site_fx_speed';
    var DENSITY_COOKIE = 'site_fx_density';
    var OPACITY_COOKIE = 'site_fx_opacity';
    var COOKIE_DAYS = 365;
    var BG_DEFAULT = 22;
    var SPEED_DEFAULT = 100;
    var DENSITY_DEFAULT = 100;
    var OPACITY_DEFAULT = 100;
    var OPACITY_MIN = 0;
    var OPACITY_MAX = 200;
    var SPEED_MIN = 50;
    var SPEED_MAX = 200;
    var DENSITY_MIN = 30;
    var DENSITY_MAX = 200;
    var CARD_DIR = 'imgs/herocard/';

    /* 用户导入的背景图存 IndexedDB；Cookie 里只保存 `user:<id>` 引用，避免超长 data URL
       塞进 Cookie。导入图会先等比缩到最长边 2560px 再转 WebP，20MB 原图也够用。 */
    var USER_BG_PREFIX = 'user:';
    var USER_BG_DB_NAME = 'heroplan_custom_bg';
    var USER_BG_DB_VERSION = 1;
    var USER_BG_STORE = 'images';
    var USER_BG_MAX_BYTES = 20 * 1024 * 1024;
    var USER_BG_MAX_DIM = 2560;
    var USER_BG_QUALITY = 0.85;
    var USER_BG_TYPE_RE = /^image\/(jpeg|png|webp)$/i;
    var USER_BG_EXT_RE = /\.(jpe?g|png|webp)$/i;

    /* 自定义特效图：独立库，避免和背景图混在一起；作为主特效粒子绘制。
       只接受本机导入，Cookie 记 `fx:<id>`；最长边 1024 足够粒子尺寸，也省内存。 */
    var USER_FX_PREFIX = 'fx:';
    var USER_FX_DB_NAME = 'heroplan_custom_fx';
    var USER_FX_DB_VERSION = 1;
    var USER_FX_STORE = 'images';
    var USER_FX_MAX_BYTES = 20 * 1024 * 1024;
    var USER_FX_MAX_DIM = 1024;
    var USER_FX_QUALITY = 0.92;

    /* 自定义特效的运动方式：飘落 / 上升 / 横向飞过 / 原地漂浮。 */
    var CUSTOM_FX_MOTION_DEFAULT = 'fall';
    var CUSTOM_FX_MOTIONS = {
        fall: 1,
        rise: 1,
        drift: 1,
        float: 1
    };

    /* 背景显示方式：CSS 变量统一挂到 <html>，body/对话框/主题浮层共用。
       tile 用原图尺寸重复；center 用原图尺寸居中；stretch 才会非等比拉伸。 */
    var BG_FIT_DEFAULT = 'cover';
    var BG_FITS = {
        cover:   { size: 'cover',      repeat: 'no-repeat', position: 'center' },
        contain: { size: 'contain',    repeat: 'no-repeat', position: 'center' },
        stretch: { size: '100% 100%',  repeat: 'no-repeat', position: 'center' },
        tile:    { size: 'auto',       repeat: 'repeat',    position: 'left top' },
        center:  { size: 'auto',       repeat: 'no-repeat', position: 'center' }
    };

    /* 每种特效对应的 herocard 原画。顺序不决定 UI 顺序，UI 顺序写在 index.html。 */
    var EFFECTS = {
        dandelion: { card: 'herocard_ghost.webp' },
        sakura: { card: 'herocard_dryad.webp' },
        bamboo: { card: 'herocard_ronin.webp' },
        rain: { card: 'herocard_wild_cat.webp' },
        lightning: { card: 'herocard_s3menacing.webp' },
        bubble: { card: 'herocard_tales1.webp' },
        firework: { card: 'herocard_lunar.webp' },
        maple: { card: 'herocard_fox.webp' },
        ginkgo: { card: 'herocard_faun.webp' },
        snow: { card: 'herocard_christmas.webp' },
        confetti: { card: 'herocard_ballerina.webp' },
        meteor: { card: 'herocard_astral.webp' },
        candy: { card: 'herocard_nutcracker.webp' },
        heart: { card: 'herocard_valentines.webp' },
        firefly: { card: 'herocard_moths.webp' },
        ghost: { card: 'herocard_fables.webp' },
        spider: { card: 'herocard_rodent.webp' }
    };

    /* imgs/herocard 下全部可用于自定义背景的原画。
       浏览器不能枚举静态目录，这里保留清单；新增原画时同步补一行即可。
       下拉框只接受清单内的文件名，避免 Cookie 被改写成任意路径。 */
    var CUSTOM_BG_FILES = [
        'herocard_american_football.webp',
        'herocard_astral.webp',
        'herocard_ballerina.webp',
        'herocard_bard.webp',
        'herocard_beachparty.webp',
        'herocard_beauty_beast.webp',
        'herocard_beowulf.webp',
        'herocard_blue_alt.webp',
        'herocard_blue_cute.webp',
        'herocard_blue.webp',
        'herocard_castle.webp',
        'herocard_champions.webp',
        'herocard_christmas.webp',
        'herocard_circus.webp',
        'herocard_construct.webp',
        'herocard_dryad.webp',
        'herocard_elemental.webp',
        'herocard_fables.webp',
        'herocard_faun.webp',
        'herocard_fleurdesang.webp',
        'herocard_fluffygargoyle.webp',
        'herocard_fortune.webp',
        'herocard_fox.webp',
        'herocard_gargoyle.webp',
        'herocard_garrison_guard.webp',
        'herocard_ghost.webp',
        'herocard_goblin.webp',
        'herocard_green_alt.webp',
        'herocard_green_cute.webp',
        'herocard_green.webp',
        'herocard_guardian.webp',
        'herocard_guestip1_blue.webp',
        'herocard_guestip1_green.webp',
        'herocard_guestip1_purple.webp',
        'herocard_guestip1_red.webp',
        'herocard_guestip1_yellow.webp',
        'herocard_harpy.webp',
        'herocard_journey.webp',
        'herocard_kalevala.webp',
        'herocard_kingdom.webp',
        'herocard_knights.webp',
        'herocard_lunar.webp',
        'herocard_magic_carpet.webp',
        'herocard_magic.webp',
        'herocard_mahayoddha.webp',
        'herocard_masquerade.webp',
        'herocard_mighty_pet.webp',
        'herocard_mimic_training_blue.webp',
        'herocard_mimic_training_green.webp',
        'herocard_mimic_training_purple.webp',
        'herocard_mimic_training_red.webp',
        'herocard_mimic_training_yellow.webp',
        'herocard_monsterisland.webp',
        'herocard_moths.webp',
        'herocard_musketeer.webp',
        'herocard_mystery.webp',
        'herocard_ninja.webp',
        'herocard_nutcracker.webp',
        'herocard_outlaw.webp',
        'herocard_owl.webp',
        'herocard_pirate.webp',
        'herocard_purple_alt.webp',
        'herocard_purple_cute.webp',
        'herocard_purple.webp',
        'herocard_red_alt.webp',
        'herocard_red_cute.webp',
        'herocard_red.webp',
        'herocard_rodent.webp',
        'herocard_ronin.webp',
        'herocard_s2atlantis.webp',
        'herocard_s2lagoon.webp',
        'herocard_s2oriental.webp',
        'herocard_s3menacing.webp',
        'herocard_s3mountains.webp',
        'herocard_s3stronghold.webp',
        'herocard_s4.webp',
        'herocard_s5moon.webp',
        'herocard_s5sun.webp',
        'herocard_scoundrel.webp',
        'herocard_shadow.webp',
        'herocard_shark.webp',
        'herocard_slayers.webp',
        'herocard_slime.webp',
        'herocard_spring.webp',
        'herocard_stainedglass_blue.webp',
        'herocard_stainedglass_green.webp',
        'herocard_stainedglass_purple.webp',
        'herocard_stainedglass_red.webp',
        'herocard_stainedglass_yellow.webp',
        'herocard_stylish_blue.webp',
        'herocard_stylish_green.webp',
        'herocard_stylish_purple.webp',
        'herocard_stylish_red.webp',
        'herocard_stylish_yellow.webp',
        'herocard_styx.webp',
        'herocard_summer.webp',
        'herocard_tales1.webp',
        'herocard_tales2.webp',
        'herocard_temple.webp',
        'herocard_titan_hunter.webp',
        'herocard_trainer.webp',
        'herocard_valentines.webp',
        'herocard_vampires.webp',
        'herocard_vegetable.webp',
        'herocard_villains.webp',
        'herocard_wild_cat.webp',
        'herocard_wild_west.webp',
        'herocard_wonderland.webp',
        'herocard_yellow_alt.webp',
        'herocard_yellow_cute.webp',
        'herocard_yellow.webp'
    ].sort();

    var VALID = { none: 1 };
    for (var effectId in EFFECTS) {
        if (Object.prototype.hasOwnProperty.call(EFFECTS, effectId)) VALID[effectId] = 1;
    }

    var current = 'none';
    var backgroundId = 'none';
    var bgPct = BG_DEFAULT;
    var bgEnabled = true;
    var bgFit = BG_FIT_DEFAULT;
    var customBgEnabled = false;
    var customBgFile = '';
    var fxEnabled = true;
    var speedPct = SPEED_DEFAULT;
    var densityPct = DENSITY_DEFAULT;
    var opacityPct = OPACITY_DEFAULT;
    var speedFactor = 1;
    var densityFactor = 1;
    var opacityFactor = 1;
    var bgSlider = null;
    var bgValue = null;
    var bgReset = null;
    var bgFitSelect = null;
    var customBgSwitch = null;
    var customBgSelect = null;
    var customBgBody = null;
    var customBgImport = null;
    var customBgDelete = null;
    var customBgFileInput = null;
    var customBgStatus = null;
    var userBgEntries = {};       // token -> {record, url}
    var userBgDbPromise = null;
    var userBgLoadPromise = null;
    var userBgBusy = false;

    var customFxFile = '';
    var customFxMotion = CUSTOM_FX_MOTION_DEFAULT;
    var customFxEnabled = false;
    var customFxImage = null;
    var customFxAspect = 1;
    var customFxPanel = null;
    var customFxToggle = null;
    var customFxBody = null;
    var customFxSelect = null;
    var customFxImport = null;
    var customFxDelete = null;
    var customFxFileInput = null;
    var customFxStatus = null;
    var customFxMotionSelect = null;
    var customFxMotionRow = null;
    var userFxEntries = {};       // token -> {record, url}
    var userFxDbPromise = null;
    var userFxLoadPromise = null;
    var userFxBusy = false;
    var speedSlider = null;
    var speedValue = null;
    var speedReset = null;
    var densitySlider = null;
    var densityValue = null;
    var densityReset = null;
    var opacitySlider = null;
    var opacityValue = null;
    var opacityReset = null;
    var fxSwitch = null;
    var canvas = null;
    var ctx = null;
    var dpr = 1;
    var W = 0;
    var H = 0;
    var rafId = 0;
    var lastTs = 0;
    var running = false;
    var items = [];
    var meteors = [];
    var meteorTimer = 0;
    var sparks = [];
    var flashes = [];
    var fireworkRockets = [];
    var bubblePops = [];
    var fireworkTimer = 0;
    var spiderBabies = [];
    var ground = { kind: '', cell: 8, n: 0, h: null, maxH: 0, ripples: [], marks: [], lastW: 0, lastH: 0, heat: null, heatTimer: 0, budget: 0, level: 0, started: false, variation: null, segMin: 2, segCap: 0, segN: null, segTop: null, segC: null, pending: null, colorCanvas: null, colorCtx: null, colorDirty: true, colorAt: 0 };
    var lightningBolts = [];
    var lightningTimer = 0;
    var lightningFlash = null;
    var giantTapAt = 0;
    var suppressGiantClick = false;
    var suppressGiantClickUntil = 0;
    var resizeTimer = 0;

    var glowSprite = null;       // 白色柔光（流星头 / 闪光）
    var meteorLightSprite = null;
    var snowLightSprite = null;  // 亮色主题：蓝白六角雪花片
    var snowDarkSprite = null;   // 暗色主题：冰白发光雪花片
    var petalSprites = null;     // 樱花花瓣：预渲染的渐变贴图（5 色）
    var dandelionLight = null;
    var dandelionDark = null;
    // 蒲公英种子的底部始终朝下：允许轻微摆动，但不越过水平线，也不翻成倒立。
    var DANDELION_MAX_TILT = Math.PI * 0.17;
    var bambooSprites = null;
    var mapleSprites = null;
    var ginkgoSprites = null;
    var candySprites = null;
    var heartSprites = null;
    var butterflySprites = null;
    var batFramesLight = null;
    var batFramesDark = null;
    var ghostFramesLight = null;
    var ghostFramesDark = null;
    var gullFramesLight = null;
    var gullFramesDark = null;
    var bubbleLightSprite = null;
    var bubbleDarkSprite = null;

    var CONFETTI_LIGHT = [[232, 93, 117], [242, 183, 5], [78, 205, 196], [108, 92, 231], [255, 140, 66], [66, 165, 245]];
    var CONFETTI_DARK = [[255, 138, 160], [255, 214, 102], [126, 231, 222], [167, 148, 255], [255, 170, 112], [130, 200, 255]];
    var BUTTERFLY_TRAIL = 'rgba(64, 255, 220, 1)';
    var FIREWORK_LIGHT = [[214, 69, 69], [224, 122, 31], [42, 157, 143], [142, 68, 173], [30, 120, 200]];
    var FIREWORK_DARK = [[255, 107, 107], [255, 179, 71], [78, 205, 196], [199, 125, 255], [125, 200, 255]];

    function rand(min, max) {
        return min + Math.random() * (max - min);
    }

    function readCookie(name) {
        try {
            var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
            return m ? decodeURIComponent(m[1]) : null;
        } catch (e) {
            return null;
        }
    }

    function writeCookie(name, value) {
        try {
            var expires = new Date(Date.now() + COOKIE_DAYS * 864e5).toUTCString();
            document.cookie = name + '=' + encodeURIComponent(value) +
                '; Path=/; SameSite=Lax; Expires=' + expires;
        } catch (e) { }
    }

    /** 取当前语言 i18n 文案；i18n 是页面级 `window.i18n[state.currentLang]`，不在 Lang.t 的表里。
        语言表尚未加载时用传入的中文兜底。 */
    function tr(key, fallback) {
        try {
            var lang = window.state && window.state.currentLang;
            var dict = window.i18n && window.i18n[lang];
            if (dict && typeof dict[key] === 'string') return dict[key];
        } catch (e) { }
        return fallback || key;
    }

    function normalize(id) {
        return (id && VALID[id] === 1) ? id : 'none';
    }

    function normalizeBg(value) {
        var n = parseInt(value, 10);
        if (!isFinite(n)) return BG_DEFAULT;
        return Math.max(0, Math.min(100, n));
    }

    function normalizeBgFit(value) {
        return (value && Object.prototype.hasOwnProperty.call(BG_FITS, value)) ? value : BG_FIT_DEFAULT;
    }

    function normalizePct(value, min, max, fallback) {
        var n = parseInt(value, 10);
        if (!isFinite(n)) return fallback;
        return Math.max(min, Math.min(max, n));
    }

    function normalizeSpeed(value) {
        return normalizePct(value, SPEED_MIN, SPEED_MAX, SPEED_DEFAULT);
    }

    function normalizeDensity(value) {
        return normalizePct(value, DENSITY_MIN, DENSITY_MAX, DENSITY_DEFAULT);
    }

    function normalizeOpacity(value) {
        return normalizePct(value, OPACITY_MIN, OPACITY_MAX, OPACITY_DEFAULT);
    }

    function normalizeBgOn(value) {
        if (value === null || value === undefined || value === '') return true;
        return value !== '0' && value !== 'false';
    }

    function normalizeCustomOn(value) {
        return value === '1' || value === 'true';
    }

    function isUserBgToken(value) {
        return typeof value === 'string' && /^user:bg_[a-z0-9_]+$/i.test(value);
    }

    function normalizeCustomFile(value) {
        if (value && CUSTOM_BG_FILES.indexOf(value) !== -1) return value;
        return isUserBgToken(value) ? value : '';
    }

    function userBgIdOf(token) {
        return token.slice(USER_BG_PREFIX.length);
    }

    function isUserFxToken(value) {
        return typeof value === 'string' && /^fx:[a-z0-9_]+$/i.test(value);
    }

    function normalizeCustomFxFile(value) {
        return isUserFxToken(value) ? value : '';
    }

    function normalizeCustomFxMotion(value) {
        return (value && Object.prototype.hasOwnProperty.call(CUSTOM_FX_MOTIONS, value))
            ? value : CUSTOM_FX_MOTION_DEFAULT;
    }

    function userFxIdOf(token) {
        return token.slice(USER_FX_PREFIX.length);
    }

    /** 打开自定义背景但还没选过图时，先用当前特效的默认原画，视觉上不跳图。 */
    function defaultCustomBgFile() {
        var fx = EFFECTS[backgroundId];
        if (fx && CUSTOM_BG_FILES.indexOf(fx.card) !== -1) return fx.card;
        return CUSTOM_BG_FILES[0] || '';
    }

    /** 从上至下渐隐：顶部 5% 淡入；接近地面时保留一部分可见度，落下的花瓣/叶子不至于在触地前消失。 */
    function fadeAt(y) {
        if (y <= 0 || y >= H) return 0;
        var t = y / H;
        return Math.min(1, t / 0.05) * Math.max(0.52, Math.pow(1 - t, 0.55));
    }

    function makeGlowSprite(rgb, coreAlpha) {
        var c = document.createElement('canvas');
        c.width = c.height = 64;
        var g = c.getContext('2d');
        var grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, 'rgba(' + rgb + ',1)');
        grad.addColorStop(0.2, 'rgba(' + rgb + ',.92)');
        grad.addColorStop(0.48, 'rgba(' + rgb + ',.36)');
        grad.addColorStop(1, 'rgba(' + rgb + ',0)');
        g.fillStyle = grad;
        g.beginPath();
        g.arc(32, 32, 32, 0, Math.PI * 2);
        g.fill();
        // 实心亮芯：纯径向渐变会糊成一团光斑，加一颗小实心点才有光点/光晕的“颗粒感”。
        g.fillStyle = 'rgba(' + rgb + ',' + coreAlpha + ')';
        g.beginPath();
        g.arc(32, 32, 6.5, 0, Math.PI * 2);
        g.fill();
        return c;
    }

    /**
     * 仿真雪花片：六向主枝 + 三组 V 形侧枝 + 端部分叉，中心六边形。
     * 不再用“径向渐变 + 实心点”的圆点，缩到 12px 仍能看出六个角。
     */
    function makeSnowflakeSprite(dark) {
        var c = document.createElement('canvas');
        c.width = c.height = 56;
        var g = c.getContext('2d');
        g.translate(28, 28);
        var outer = dark ? 'rgba(184, 226, 255, .96)' : 'rgba(112, 154, 204, .92)';
        var main = dark ? 'rgba(248, 253, 255, .99)' : 'rgba(255, 255, 255, .99)';
        var glow = g.createRadialGradient(0, 0, 1, 0, 0, 27);
        glow.addColorStop(0, dark ? 'rgba(228, 248, 255, .3)' : 'rgba(188, 216, 246, .24)');
        glow.addColorStop(0.56, dark ? 'rgba(174, 222, 255, .1)' : 'rgba(148, 188, 232, .08)');
        glow.addColorStop(1, 'rgba(160, 210, 255, 0)');
        g.fillStyle = glow;
        g.beginPath();
        g.arc(0, 0, 27, 0, Math.PI * 2);
        g.fill();

        g.lineCap = 'round';
        g.lineJoin = 'round';
        var branchLengths = [10.8, 8.4, 6.0];
        var branchRadii = [9.2, 14.6, 19.2];
        for (var k = 0; k < 6; k++) {
            g.save();
            g.rotate(-Math.PI / 2 + k * Math.PI / 3);
            // 主枝先画深一点的冰蓝外缘，再压亮白芯，暗色背景也不会糊成一片。
            g.strokeStyle = outer;
            g.lineWidth = 3.8;
            g.beginPath();
            g.moveTo(4.2, 0);
            g.lineTo(23.4, 0);
            g.stroke();
            g.strokeStyle = main;
            g.lineWidth = 2.1;
            g.beginPath();
            g.moveTo(4.6, 0);
            g.lineTo(23.2, 0);
            g.stroke();

            for (var j = 0; j < 3; j++) {
                var radius = branchRadii[j];
                var len = branchLengths[j];
                for (var side = -1; side <= 1; side += 2) {
                    var bx = radius + Math.cos(0.98) * len;
                    var by = Math.sin(0.98) * len * side;
                    g.strokeStyle = outer;
                    g.lineWidth = 3.0;
                    g.beginPath();
                    g.moveTo(radius, 0);
                    g.lineTo(bx, by);
                    g.stroke();
                    g.strokeStyle = main;
                    g.lineWidth = 1.5;
                    g.beginPath();
                    g.moveTo(radius, 0);
                    g.lineTo(bx, by);
                    g.stroke();
                    // 侧枝末端再挑一小根细枝，更像真实冰晶。
                    if (j < 2) {
                        g.lineWidth = 1.05;
                        g.beginPath();
                        g.moveTo(bx, by);
                        g.lineTo(bx + Math.cos(0.18) * 3.1, by + Math.sin(0.18) * 3.1 * side);
                        g.stroke();
                    }
                }
            }

            // 主枝端部分叉。
            for (var tip = -1; tip <= 1; tip += 2) {
                g.strokeStyle = outer;
                g.lineWidth = 2.4;
                g.beginPath();
                g.moveTo(22.6, 0);
                g.lineTo(22.6 + Math.cos(0.7) * 4.4, Math.sin(0.7) * 4.4 * tip);
                g.stroke();
                g.strokeStyle = main;
                g.lineWidth = 1.15;
                g.beginPath();
                g.moveTo(22.8, 0);
                g.lineTo(22.8 + Math.cos(0.7) * 4.2, Math.sin(0.7) * 4.2 * tip);
                g.stroke();
            }
            g.restore();
        }

        // 中心六边形：把六条主枝收在一起。
        g.beginPath();
        for (var n = 0; n < 6; n++) {
            var a = -Math.PI / 2 + n * Math.PI / 3;
            var px = Math.cos(a) * 4.4;
            var py = Math.sin(a) * 4.4;
            if (n === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
        }
        g.closePath();
        g.fillStyle = main;
        g.fill();
        g.strokeStyle = outer;
        g.lineWidth = 1.4;
        g.stroke();
        g.fillStyle = main;
        g.beginPath();
        g.arc(0, 0, 1.5, 0, Math.PI * 2);
        g.fill();
        return c;
    }

    /* 透明度滑杆允许到 200%：默认 100% 不改变粒子 alpha，超过 100% 时把
       每帧写入的 globalAlpha 按倍率放大（上限 1），而不是只改整块画布的 CSS opacity。 */
    function installOpacityScaler(context) {
        var proto = Object.getPrototypeOf(context);
        var desc = proto && Object.getOwnPropertyDescriptor(proto, 'globalAlpha');
        if (!desc || !desc.get || !desc.set) return;
        Object.defineProperty(context, 'globalAlpha', {
            configurable: true,
            enumerable: true,
            get: function () {
                return desc.get.call(context);
            },
            set: function (value) {
                var n = Number(value);
                if (!isFinite(n)) n = 1;
                desc.set.call(context, Math.max(0, Math.min(1, n * opacityFactor)));
            }
        });
        context.globalAlpha = 1;
    }

    function ensureCanvas() {
        if (canvas) return;
        canvas = document.createElement('canvas');
        canvas.className = 'site-fx-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        // popover 能让画布进 top layer，从而盖住 showModal() 打开的原生 <dialog>。
        canvas.setAttribute('popover', 'manual');
        document.body.appendChild(canvas);
        ctx = canvas.getContext('2d');
        installOpacityScaler(ctx);
        glowSprite = makeGlowSprite('255, 255, 255', 0.95);
        meteorLightSprite = makeGlowSprite('110, 150, 210', 0.95);
        snowLightSprite = makeSnowflakeSprite(false);
        snowDarkSprite = makeSnowflakeSprite(true);
        petalSprites = [
            makePetalSprite('#FFD9E8', '#FF6FA5'),
            makePetalSprite('#FFD2E3', '#F75C93'),
            makePetalSprite('#FFE3EE', '#FF85B3'),
            makePetalSprite('#FFCCDF', '#EA4F86'),
            makePetalSprite('#FFD7E6', '#FF77A9')
        ];
        dandelionLight = makeDandelionSprite('78, 98, 122', 'rgba(112, 84, 56, .95)');
        dandelionDark = makeDandelionSprite('255, 255, 255', 'rgba(232, 214, 188, .95)');
        bambooSprites = [
            makeBambooSprite('#A8E063', '#2E7D5B'),
            makeBambooSprite('#6FBF73', '#1F5F46'),
            makeBambooSprite('#C7E86B', '#5A8F2E')
        ];
        mapleSprites = [
            makeMapleSprite('#F6A340', '#A8321E'),
            makeMapleSprite('#E85D2A', '#8E1B1B'),
            makeMapleSprite('#FFC145', '#B86A12')
        ];
        ginkgoSprites = [
            makeGinkgoSprite('#FFE066', '#D99A12'),
            makeGinkgoSprite('#FFF0A8', '#C98A0A')
        ];
        candySprites = [
            makeCandyCaneSprite('#D62839', '#FFF8EC', '#8E1B2A'),
            makeRoundCandySprite('#D62839', 'rgba(244, 163, 168, .96)', '#8E1B2A'),
            makeCandyCaneSprite('#1F9D7A', '#F5FFF8', '#0B5E54'),
            makeRoundCandySprite('#1F9D7A', 'rgba(159, 227, 201, .96)', '#0B5E54'),
            makeCandyCaneSprite('#C84B31', '#FFF4E6', '#8D2D1B'),
            makeRoundCandySprite('#C84B31', 'rgba(242, 176, 140, .96)', '#8D2D1B'),
            makeCandyCaneSprite('#2F6FD0', '#F4FAFF', '#163C78'),
            makeRoundCandySprite('#2F6FD0', 'rgba(166, 199, 246, .96)', '#163C78'),
            makeCandyCaneSprite('#7B3FB5', '#FBF7FF', '#46226C'),
            makeRoundCandySprite('#7B3FB5', 'rgba(207, 176, 240, .96)', '#46226C'),
            makeCandyCaneSprite('#E23F79', '#FFF6FA', '#8A1E47'),
            makeRoundCandySprite('#E23F79', 'rgba(247, 168, 193, .96)', '#8A1E47'),
            makeCandyCaneSprite('#E1831B', '#FFF9EE', '#8A4A0A'),
            makeRoundCandySprite('#E1831B', 'rgba(249, 194, 127, .96)', '#8A4A0A'),
            makeCandyCaneSprite('#1C9AA8', '#F4FEFF', '#0A555C'),
            makeRoundCandySprite('#1C9AA8', 'rgba(157, 224, 228, .96)', '#0A555C'),
            makeCandyCaneSprite('#B58A1B', '#FFFCEB', '#6F5208'),
            makeRoundCandySprite('#B58A1B', 'rgba(242, 216, 135, .96)', '#6F5208')
        ];
        heartSprites = [
            makeHeartSprite('#FF8FAB', '#D6336C'),
            makeHeartSprite('#FFB3C1', '#E85D75'),
            makeHeartSprite('#FF6B9A', '#C2185B')
        ];
        butterflySprites = makeButterflyFrames();
        batFramesLight = [makeBatSprite(false, -1), makeBatSprite(false, -0.34), makeBatSprite(false, 0.34), makeBatSprite(false, 1)];
        batFramesDark = [makeBatSprite(true, -1), makeBatSprite(true, -0.34), makeBatSprite(true, 0.34), makeBatSprite(true, 1)];
        var ghostPoses = [-1, -5 / 7, -3 / 7, -1 / 7, 1 / 7, 3 / 7, 5 / 7, 1];
        ghostFramesLight = ghostPoses.map(function (pose) { return makeGhostSprite(false, pose); });
        ghostFramesDark = ghostPoses.map(function (pose) { return makeGhostSprite(true, pose); });
        gullFramesLight = [makeGullSprite(false, -1), makeGullSprite(false, -0.34), makeGullSprite(false, 0.34), makeGullSprite(false, 1)];
        gullFramesDark = [makeGullSprite(true, -1), makeGullSprite(true, -0.34), makeGullSprite(true, 0.34), makeGullSprite(true, 1)];
        bubbleLightSprite = makeBubbleSprite('92, 126, 168');
        bubbleDarkSprite = makeBubbleSprite('190, 225, 255');
        resizeCanvas(true);
    }

    /** 樱花花瓣贴图：参考 ChaerryJS（MIT）的扁宽、微不对称花瓣比例，用渐变+凹口增强质感。 */
    function makePetalSprite(topColor, bottomColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 96;
        var g = c.getContext('2d');
        var w = 54;
        var h = 82;
        g.translate(48, 50);
        var grad = g.createLinearGradient(0, -h * 0.5, 0, h * 0.5);
        grad.addColorStop(0, topColor);
        grad.addColorStop(0.58, bottomColor);
        grad.addColorStop(1, bottomColor);
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, -h * 0.30);
        g.bezierCurveTo(w * 0.10, -h * 0.50, w * 0.30, -h * 0.52, w * 0.50, -h * 0.28);
        g.bezierCurveTo(w * 0.62, -h * 0.05, w * 0.48, h * 0.30, 0, h * 0.50);
        g.bezierCurveTo(-w * 0.48, h * 0.30, -w * 0.62, -h * 0.05, -w * 0.50, -h * 0.28);
        g.bezierCurveTo(-w * 0.30, -h * 0.52, -w * 0.10, -h * 0.50, 0, -h * 0.30);
        g.closePath();
        g.fill();
        g.globalAlpha = 0.28;
        g.fillStyle = '#FFFFFF';
        g.beginPath();
        g.ellipse(-w * 0.10, -h * 0.20, w * 0.15, h * 0.20, -0.35, 0, Math.PI * 2);
        g.fill();
        return c;
    }

    /** 蒲公英种子：一圈细冠毛 + 实心瘦果；亮色用蓝灰描线，暗色用白色。 */
    function makeDandelionSprite(rgb, seedColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 96;
        var g = c.getContext('2d');
        var cx = 48, cy = 61;
        g.strokeStyle = 'rgba(' + rgb + ',.9)';
        g.lineWidth = 1;
        g.lineCap = 'round';
        for (var i = 0; i < 13; i++) {
            var ang = -Math.PI * 0.92 + (i / 12) * Math.PI * 0.84;
            var len = 28 + (i % 3) * 3;
            var ex = cx + Math.cos(ang) * len;
            var ey = cy + Math.sin(ang) * len;
            g.beginPath();
            g.moveTo(cx, cy - 2);
            g.quadraticCurveTo(cx + Math.cos(ang) * len * 0.55, cy + Math.sin(ang) * len * 0.55 - 3, ex, ey);
            g.stroke();
            g.fillStyle = 'rgba(' + rgb + ',.88)';
            g.beginPath();
            g.arc(ex, ey, 1.1, 0, Math.PI * 2);
            g.fill();
            for (var j = 0.48; j < 0.9; j += 0.2) {
                var bx = cx + Math.cos(ang) * len * j;
                var by = cy + Math.sin(ang) * len * j - 2;
                g.beginPath();
                g.moveTo(bx, by);
                g.lineTo(bx + Math.cos(ang + 0.9) * 4, by + Math.sin(ang + 0.9) * 4);
                g.stroke();
            }
        }
        g.fillStyle = seedColor;
        g.beginPath();
        g.ellipse(cx, cy + 7, 2.2, 5.6, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = seedColor;
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(cx, cy + 12);
        g.lineTo(cx, cy + 19);
        g.stroke();
        return c;
    }

    /** 竹叶：细长披针形 + 中脉；三种绿色。叶片比早版更宽，缩到 30px 仍能看出叶形。 */
    function makeBambooSprite(topColor, bottomColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 96;
        var g = c.getContext('2d');
        g.translate(48, 48);
        var grad = g.createLinearGradient(0, -38, 0, 38);
        grad.addColorStop(0, topColor);
        grad.addColorStop(0.55, bottomColor);
        grad.addColorStop(1, bottomColor);
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, -38);
        g.bezierCurveTo(18, -24, 23, -3, 0, 38);
        g.bezierCurveTo(-22, -6, -16, -26, 0, -38);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(15, 58, 34, .42)';
        g.lineWidth = 1.3;
        g.stroke();
        g.strokeStyle = 'rgba(20, 70, 40, .38)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(0, -34);
        g.quadraticCurveTo(3, 0, 0, 34);
        g.stroke();
        for (var y = -24; y <= 24; y += 12) {
            g.globalAlpha = 0.24;
            g.beginPath();
            g.moveTo(0, y);
            g.lineTo(13, y + 7);
            g.moveTo(0, y);
            g.lineTo(-11, y + 7);
            g.stroke();
        }
        return c;
    }

    /** 枫叶：五裂叶轮廓 + 渐变 + 叶脉；用平滑极坐标轮廓，避免缩小时变成五角星。 */
    /* 加拿大枫叶轮廓，公有领域：Wikimedia Commons File:Maple Leaf.svg
       （viewBox -2015 -2000 4030 4030；作者 Zscout370 / MapGrid，PD）。 */
    var MAPLE_PATH_D = 'm-90 2030 45-863a95 95 0 0 0-111-98l-859 151 116-320a65 65 0 0 0-20-73l-941-762 212-99a65 65 0 0 0 34-79l-186-572 542 115a65 65 0 0 0 73-38l105-247 423 454a65 65 0 0 0 111-57l-204-1052 327 189a65 65 0 0 0 91-27l332-652 332 652a65 65 0 0 0 91 27l327-189-204 1052a65 65 0 0 0 111 57l423-454 105 247a65 65 0 0 0 73 38l542-115-186 572a65 65 0 0 0 34 79l212 99-941 762a65 65 0 0 0-20 73l116 320-859-151a95 95 0 0 0-111 98l45 863z';
    var maplePath = null;

    function makeMapleSprite(topColor, bottomColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 96;
        var g = c.getContext('2d');
        if (!maplePath && typeof Path2D !== 'undefined') maplePath = new Path2D(MAPLE_PATH_D);
        g.translate(48, 48);
        // 轮廓本身 4030 宽，缩到 86px 左右，四周留描边余量。
        var scale = 0.0215;
        g.scale(scale, scale);
        var grad = g.createLinearGradient(0, -1900, 0, 1900);
        grad.addColorStop(0, topColor);
        grad.addColorStop(0.62, bottomColor);
        grad.addColorStop(1, bottomColor);
        g.fillStyle = grad;
        if (maplePath) {
            g.fill(maplePath);
            g.strokeStyle = 'rgba(104, 42, 12, .42)';
            g.lineWidth = 1.2 / scale;
            g.stroke(maplePath);
        }
        // 主脉 + 四条侧脉：轮廓已经很像枫叶，再加一点叶脉避免看起来像纯色贴纸。
        g.strokeStyle = 'rgba(112, 45, 12, .3)';
        g.lineWidth = 1.0 / scale;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(0, 1840);
        g.lineTo(0, -1260);
        g.stroke();
        for (var k = 0; k < 4; k++) {
            var a = [-2.28, -0.86, 0.86, 2.28][k];
            g.beginPath();
            g.moveTo(0, 220);
            g.lineTo(Math.cos(a) * 1320, 220 + Math.sin(a) * 1320);
            g.stroke();
        }
        g.strokeStyle = 'rgba(92, 36, 10, .75)';
        g.lineWidth = 1.4 / scale;
        g.beginPath();
        g.moveTo(0, 1740);
        g.lineTo(0, 2020);
        g.stroke();
        return c;
    }

    /** 银杏叶：扇形叶面 + 中央深裂 + 放射叶脉；两种金黄。 */
    function makeGinkgoSprite(topColor, bottomColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 96;
        var g = c.getContext('2d');
        g.translate(48, 52);
        var grad = g.createLinearGradient(0, -44, 0, 36);
        grad.addColorStop(0, topColor);
        grad.addColorStop(0.62, bottomColor);
        grad.addColorStop(1, bottomColor);
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, 30);
        g.lineTo(-3, 10);
        g.bezierCurveTo(-26, 10, -43, -8, -41, -27);
        g.bezierCurveTo(-35, -42, -17, -46, 0, -20);
        g.bezierCurveTo(17, -46, 35, -42, 41, -27);
        g.bezierCurveTo(43, -8, 26, 10, 3, 10);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(138, 96, 6, .42)';
        g.lineWidth = 1.3;
        g.stroke();
        g.strokeStyle = 'rgba(150, 110, 10, .34)';
        g.lineWidth = 1;
        for (var i = 0; i < 9; i++) {
            var a = -Math.PI * 0.93 + (i / 8) * Math.PI * 0.86;
            g.beginPath();
            g.moveTo(0, 8);
            g.lineTo(Math.cos(a) * 35, 8 + Math.sin(a) * 40);
            g.stroke();
        }
        g.strokeStyle = 'rgba(130, 92, 10, .9)';
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(0, 10);
        g.lineTo(0, 41);
        g.stroke();
        return c;
    }

    /** 糖果：圣诞节拐杖糖，J 形糖棍 + 斜向红白条纹；三种糖色。 */
    function makeCandyCaneSprite(stripeColor, bodyColor, edgeColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 64;
        var g = c.getContext('2d');
        g.translate(32, 32);
        g.lineCap = 'round';
        g.lineJoin = 'round';
        var path = new Path2D();
        path.moveTo(-9, 24);
        path.lineTo(-9, -3);
        path.bezierCurveTo(-9, -22, 17, -22, 17, -2);
        path.lineTo(17, 5);

        // 深色外轮廓一层、浅色糖体一层、红色虚线一层，叠出糖棍的条纹。
        g.strokeStyle = edgeColor;
        g.lineWidth = 14;
        g.stroke(path);
        g.strokeStyle = bodyColor;
        g.lineWidth = 10.5;
        g.stroke(path);
        g.strokeStyle = stripeColor;
        g.lineWidth = 10.5;
        g.setLineDash([5.2, 6.4]);
        g.stroke(path);
        g.setLineDash([]);

        // 糖体高光：沿左侧走一小段细白线，避免整根糖棍像塑料管。
        g.strokeStyle = 'rgba(255,255,255,.55)';
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(-12.5, 20);
        g.lineTo(-12.5, -2);
        g.bezierCurveTo(-12.5, -17, 8, -19, 13.5, -5);
        g.stroke();
        return c;
    }

    /** 糖果混装：J 形拐杖糖之外，再画一种带糖纸的圆形薄荷糖。 */
    function makeRoundCandySprite(stripeColor, wrapperColor, edgeColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 64;
        var g = c.getContext('2d');
        g.translate(32, 32);

        // 左右糖纸：先画在糖体后面，只露出两端。
        g.fillStyle = wrapperColor;
        g.beginPath();
        g.moveTo(-14, -7);
        g.lineTo(-30, -14);
        g.lineTo(-26, -2);
        g.lineTo(-30, 11);
        g.lineTo(-14, 7);
        g.closePath();
        g.fill();
        g.beginPath();
        g.moveTo(14, -7);
        g.lineTo(30, -14);
        g.lineTo(26, -2);
        g.lineTo(30, 11);
        g.lineTo(14, 7);
        g.closePath();
        g.fill();
        g.strokeStyle = edgeColor;
        g.globalAlpha = 0.35;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(-17, -4);
        g.lineTo(-27, -8);
        g.moveTo(-17, 3);
        g.lineTo(-28, 7);
        g.moveTo(17, -4);
        g.lineTo(27, -8);
        g.moveTo(17, 3);
        g.lineTo(28, 7);
        g.stroke();
        g.globalAlpha = 1;

        // 糖体：白色椭圆 + 斜条纹，条纹裁剪在椭圆内部。
        g.save();
        g.beginPath();
        g.ellipse(0, 1, 16.5, 13.5, 0, 0, Math.PI * 2);
        g.clip();
        g.fillStyle = '#FFF9F0';
        g.fillRect(-20, -20, 40, 40);
        g.fillStyle = stripeColor;
        g.save();
        g.rotate(-0.58);
        for (var x = -34; x < 34; x += 10) {
            g.fillRect(x, -24, 4.6, 48);
        }
        g.restore();
        g.restore();

        g.strokeStyle = edgeColor;
        g.lineWidth = 1.8;
        g.beginPath();
        g.ellipse(0, 1, 16.5, 13.5, 0, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = 'rgba(255, 255, 255, .62)';
        g.beginPath();
        g.ellipse(-6.5, -4.5, 5.2, 3.1, -0.55, 0, Math.PI * 2);
        g.fill();
        return c;
    }

    /** 爱心：粉红渐变 + 左上高光；下落时缓慢旋转。 */
    function makeHeartSprite(topColor, bottomColor) {
        var c = document.createElement('canvas');
        c.width = c.height = 64;
        var g = c.getContext('2d');
        g.translate(32, 34);
        var grad = g.createLinearGradient(0, -28, 0, 24);
        grad.addColorStop(0, topColor);
        grad.addColorStop(0.62, bottomColor);
        grad.addColorStop(1, bottomColor);
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, 23);
        g.bezierCurveTo(-6, 17, -27, 3, -27, -10);
        g.bezierCurveTo(-27, -24, -8, -28, 0, -16);
        g.bezierCurveTo(8, -28, 27, -24, 27, -10);
        g.bezierCurveTo(27, 3, 6, 17, 0, 23);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(170, 20, 70, .28)';
        g.lineWidth = 1.2;
        g.stroke();
        g.globalAlpha = 0.32;
        g.fillStyle = '#FFFFFF';
        g.beginPath();
        g.ellipse(-8, -11, 6.5, 3.8, -0.72, 0, Math.PI * 2);
        g.fill();
        return c;
    }

    /** 荧光蝴蝶：侧视、固定蓝绿荧光、三帧拍翅；前翅在背上方开合，后翅在腹部下方。 */
    function makeButterflyFrame(pose) {
        var c = document.createElement('canvas');
        c.width = 104;
        c.height = 86;
        var g = c.getContext('2d');
        g.translate(52, 54);

        var TEAL = '#22F2C6';
        var EDGE = '#D9FFF7';
        var INK = 'rgba(3, 40, 42, .97)';
        var tall = [1.14, 0.88, 0.58][pose];
        var wide = [0.82, 0.96, 1.08][pose];
        var tilt = [-0.12, 0.02, 0.20][pose];

        function forePath() {
            g.beginPath();
            g.moveTo(-7, -3);
            g.bezierCurveTo(-25, -16, -26, -42, -10, -52);
            g.bezierCurveTo(2, -60, 18, -50, 20, -34);
            g.bezierCurveTo(22, -20, 14, -8, 2, -4);
            g.closePath();
        }

        function hindPath() {
            g.beginPath();
            g.moveTo(-3, 2);
            g.bezierCurveTo(10, 0, 24, 7, 23, 19);
            g.bezierCurveTo(22, 29, 9, 28, 0, 16);
            g.bezierCurveTo(-5, 9, -7, 5, -6, 0);
            g.closePath();
        }

        function paint(parts, alpha, from, to, ox, oy) {
            g.save();
            g.translate(ox, oy);
            g.rotate(tilt);
            g.scale(wide, tall);
            g.globalAlpha = alpha;

            var grad = g.createLinearGradient(-16, 8, 16, -52);
            grad.addColorStop(0, from);
            grad.addColorStop(0.55, to);
            grad.addColorStop(1, '#B8FFF4');

            g.fillStyle = grad;
            g.shadowColor = TEAL;
            g.shadowBlur = 5;
            if (parts !== 'hind') { forePath(); g.fill(); }
            if (parts !== 'fore') { hindPath(); g.fill(); }
            g.shadowBlur = 0;

            // 深色外轮廓：亮色背景下也能看清翅膀边界；再压一条亮青内边。
            g.strokeStyle = 'rgba(2, 63, 66, .82)';
            g.lineWidth = 1.5;
            g.globalAlpha = alpha * 0.95;
            if (parts !== 'hind') { forePath(); g.stroke(); }
            if (parts !== 'fore') { hindPath(); g.stroke(); }

            g.strokeStyle = 'rgba(222, 255, 249, .85)';
            g.lineWidth = 0.65;
            g.globalAlpha = alpha * 0.9;
            if (parts !== 'hind') { forePath(); g.stroke(); }
            if (parts !== 'fore') { hindPath(); g.stroke(); }

            // 翅脉：从翅基向翅尖放射。
            g.strokeStyle = 'rgba(2, 78, 76, .5)';
            g.lineWidth = 0.85;
            g.globalAlpha = alpha * 0.8;
            if (parts !== 'hind') {
                g.beginPath();
                g.moveTo(-4, -3);
                g.quadraticCurveTo(-6, -32, -10, -49);
                g.moveTo(-3, -3);
                g.quadraticCurveTo(7, -30, 14, -44);
                g.moveTo(-2, -2);
                g.quadraticCurveTo(14, -20, 19, -32);
                g.stroke();
            }
            if (parts !== 'fore') {
                g.beginPath();
                g.moveTo(0, 5);
                g.quadraticCurveTo(11, 7, 20, 16);
                g.moveTo(0, 6);
                g.quadraticCurveTo(9, 17, 12, 24);
                g.stroke();
            }

            // 翅尖荧光斑。
            g.globalAlpha = alpha * 0.95;
            g.fillStyle = '#EAFFFB';
            if (parts !== 'hind') {
                g.beginPath();
                g.ellipse(12, -42, 2.0, 2.8, -0.42, 0, Math.PI * 2);
                g.fill();
                g.beginPath();
                g.ellipse(18, -30, 1.3, 1.8, -0.2, 0, Math.PI * 2);
                g.fill();
            }
            if (parts !== 'fore') {
                g.beginPath();
                g.ellipse(18, 18, 1.5, 2.0, 0.55, 0, Math.PI * 2);
                g.fill();
            }
            g.restore();
        }

        // 远翅：整体偏后、偏暗，先画。
        paint('both', 0.62, '#056B82', '#0ABFAE', 7, 3);
        // 近后翅：画在身体下面，腹部压住它的基部。
        paint('hind', 0.92, '#078F9C', '#18E0C4', -2, 1);

        // 水平身体，头朝左；这是侧视蝴蝶的关键识别点。
        g.globalAlpha = 1;
        g.fillStyle = INK;
        g.beginPath();
        g.ellipse(2, 1, 17, 4.1, -0.02, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.arc(-23, -1, 4.2, 0, Math.PI * 2);
        g.fill();

        // 尾须。
        g.strokeStyle = INK;
        g.lineWidth = 1.8;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(18, 1);
        g.quadraticCurveTo(24, 2, 28, 6);
        g.stroke();

        // 复眼。
        g.fillStyle = '#D8FFF9';
        g.beginPath();
        g.arc(-24.5, -2, 1.15, 0, Math.PI * 2);
        g.fill();

        // 触角：从头向左上方伸出。
        g.strokeStyle = '#C4FFF5';
        g.globalAlpha = 0.95;
        g.lineWidth = 1.0;
        g.beginPath();
        g.moveTo(-25, -4);
        g.quadraticCurveTo(-34, -15, -41, -24);
        g.moveTo(-24, -4);
        g.quadraticCurveTo(-29, -18, -31, -29);
        g.stroke();
        g.fillStyle = '#EAFFFB';
        g.beginPath();
        g.arc(-41, -24, 1.2, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.arc(-31, -29, 1.2, 0, Math.PI * 2);
        g.fill();

        // 三对细腿。
        g.strokeStyle = 'rgba(4, 46, 46, .9)';
        g.globalAlpha = 0.8;
        g.lineWidth = 0.85;
        g.beginPath();
        g.moveTo(-11, 4); g.lineTo(-17, 11); g.lineTo(-24, 13);
        g.moveTo(-1, 5); g.lineTo(0, 12); g.lineTo(-5, 17);
        g.moveTo(9, 5); g.lineTo(14, 11); g.lineTo(11, 17);
        g.stroke();

        // 近前翅：最后画，基部停在身体上缘，不糊住身体。
        paint('fore', 0.98, '#05C9C4', '#36FFD6', -4, -2);

        return c;
    }

    /** 三帧拍翅：上举 → 平展 → 下压，循环使用。 */
    function makeButterflyFrames() {
        return [makeButterflyFrame(0), makeButterflyFrame(1), makeButterflyFrame(2)];
    }

    /** 蝙蝠：侧面飞行剪影。参考公开的侧视蝙蝠剪影：身体紧凑、头朝前，
     *  近侧大翼从背部扬起，后缘有三处深缺口和尖角；远侧翼只留一条窄影。 */
    function makeBatSprite(dark, pose) {
        var c = document.createElement('canvas');
        c.width = 160;
        c.height = 150;
        var g = c.getContext('2d');
        g.translate(72, 96);
        var ink = 'rgba(15, 12, 18, .98)';
        var farInk = dark ? 'rgba(38, 31, 50, .70)' : 'rgba(24, 20, 28, .60)';
        var edge = dark ? 'rgba(188, 204, 236, .52)' : 'rgba(72, 60, 88, .28)';
        var bone = dark ? 'rgba(154, 170, 204, .28)' : 'rgba(84, 72, 99, .16)';
        var eye = 'rgba(255, 96, 108, .96)';
        var tipY = -44 + ((pose + 1) / 2) * 30;      // -44（上扇）… -14（下扇）

        if (dark) {
            var aura = g.createRadialGradient(0, 0, 8, 0, 0, 72);
            aura.addColorStop(0, 'rgba(128, 142, 204, .17)');
            aura.addColorStop(0.58, 'rgba(110, 124, 180, .07)');
            aura.addColorStop(1, 'rgba(90, 100, 150, 0)');
            g.fillStyle = aura;
            g.beginPath();
            g.ellipse(0, 0, 76, 56, 0, 0, Math.PI * 2);
            g.fill();
        }

        // 远侧翼：在身体左侧，只留一小片弯曲的翼膜，增加侧视层次。
        g.fillStyle = farInk;
        g.beginPath();
        g.moveTo(-4, 36);
        g.bezierCurveTo(-12, 24, -22, 10, -30, 2);
        g.quadraticCurveTo(-35, 7, -27, 15);
        g.bezierCurveTo(-18, 25, -8, 32, -2, 38);
        g.closePath();
        g.fill();
        if (dark) {
            g.strokeStyle = edge;
            g.lineWidth = 0.8;
            g.stroke();
        }

        // 尾巴、紧凑身体、固定短腿。
        g.fillStyle = ink;
        g.beginPath();
        g.moveTo(-18, 39);
        g.lineTo(-35, 34);
        g.quadraticCurveTo(-31, 42, -26, 46);
        g.closePath();
        g.fill();
        g.beginPath();
        g.ellipse(-1, 41, 20, 7.2, -0.04, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = ink;
        g.lineWidth = 2.8;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(-6, 47);
        g.lineTo(-8, 54);
        g.moveTo(3, 47);
        g.lineTo(5, 54);
        g.stroke();

        // 头、短吻、两只耳朵、单只红色侧眼。
        g.fillStyle = ink;
        g.beginPath();
        g.arc(21, 34, 7.0, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.moveTo(26, 32);
        g.lineTo(33, 37.5);
        g.lineTo(25, 40);
        g.closePath();
        g.fill();
        g.beginPath();
        g.moveTo(15, 29);
        g.lineTo(12, 18);
        g.lineTo(21, 26);
        g.closePath();
        g.fill();
        g.beginPath();
        g.moveTo(23, 27);
        g.lineTo(27, 16);
        g.lineTo(30, 27);
        g.closePath();
        g.fill();
        g.fillStyle = eye;
        g.shadowColor = 'rgba(255, 70, 92, .90)';
        g.shadowBlur = dark ? 4 : 2;
        g.beginPath();
        g.ellipse(23.2, 33, 1.15, 1.25, 0, 0, Math.PI * 2);
        g.fill();
        g.shadowBlur = 0;

        // 近侧主翼：从背部扬起的宽帆，后缘有三处深凹缺口和尖角。
        g.fillStyle = ink;
        g.beginPath();
        g.moveTo(-4, 38);
        g.bezierCurveTo(-13, 16, -26, -20, -38, tipY);
        g.lineTo(-34, tipY + 8);
        g.bezierCurveTo(-8, tipY + 24, 18, tipY + 34, 40, tipY + 20);
        g.quadraticCurveTo(22, tipY + 24, 30, tipY + 14);
        g.lineTo(44, tipY + 8);
        g.quadraticCurveTo(24, tipY + 18, 28, tipY + 28);
        g.lineTo(36, tipY + 36);
        g.quadraticCurveTo(14, tipY + 40, -4, 38);
        g.closePath();
        g.fill();
        g.strokeStyle = edge;
        g.lineWidth = dark ? 1.1 : 0.8;
        g.beginPath();
        g.moveTo(2, 34);
        g.bezierCurveTo(-8, 8, -23, -28, -34, tipY);
        g.stroke();
        g.strokeStyle = bone;
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(0, 33);
        g.quadraticCurveTo(-14, tipY + 14, -30, tipY + 6);
        g.moveTo(-1, 36);
        g.quadraticCurveTo(-8, tipY + 20, 4, tipY + 19);
        g.stroke();
        return c;
    }

    /** 幽灵：参考“吐舌卖萌的小幽灵”图。白色/淡紫渐变身体、一大一小两只眼、
     *  张嘴向下伸粉红舌头、左侧波浪尾；保留 emoji 的圆润 3D 观感。 */
    function makeGhostSprite(dark, pose) {
        var c = document.createElement('canvas');
        // 2× 超采样：逻辑坐标仍是 180×150，实际画布 360×300，缩小显示时边缘更圆润。
        c.width = 360;
        c.height = 300;
        var g = c.getContext('2d');
        g.scale(2, 2);
        g.translate(80, 75);
        var outline = dark ? 'rgba(190, 220, 255, .42)' : 'rgba(105, 96, 150, .38)';
        var body = g.createLinearGradient(-20, -64, 18, 60);
        body.addColorStop(0, dark ? 'rgba(255, 255, 255, 1)' : 'rgba(255, 255, 255, 1)');
        body.addColorStop(0.42, dark ? 'rgba(238, 238, 255, .98)' : 'rgba(239, 236, 255, .99)');
        body.addColorStop(0.78, dark ? 'rgba(209, 207, 245, .94)' : 'rgba(214, 210, 248, .97)');
        body.addColorStop(1, dark ? 'rgba(170, 172, 224, .88)' : 'rgba(184, 181, 229, .95)');

        // 柔和外光，暗色下像幽光。
        if (dark) {
            var aura = g.createRadialGradient(0, -4, 8, 0, -4, 82);
            aura.addColorStop(0, 'rgba(170, 205, 255, .22)');
            aura.addColorStop(0.6, 'rgba(130, 170, 240, .07)');
            aura.addColorStop(1, 'rgba(120, 150, 220, 0)');
            g.fillStyle = aura;
            g.beginPath();
            g.ellipse(0, 0, 84, 72, 0, 0, Math.PI * 2);
            g.fill();
        }

        // 主身体：参考幽灵 emoji 的圆拱形，身体两侧自然下垂、底部放松张开；
        // 不收腰、不做裙撑。底边由多段软波浪组成，并随帧轻微上下起伏。
        // 下摆比早期版本略长 6px，让下半身更从容；进深的 150px 画布仍留有边距。
        var hemY = 60;
        var hemPhase = (pose + 1) * Math.PI;
        var hemWaves = [
            [55, 71, 47, 62],
            [39, 53, 31, 64],
            [23, 74, 15, 62],
            [7, 52, -1, 64],
            [-9, 73, -17, 62],
            [-25, 53, -33, 64],
            [-41, 72, -49, 62]
        ];
        g.fillStyle = body;
        g.beginPath();
        // 头部用真正的半圆（半径 60，圆心在肩部高度），像篮球一样圆；
        // 两侧再从球的“赤道”垂下，像一块布搭在球上，避免子弹头/圆锥感。
        var flareA = 10 * Math.PI / 180;
        var flareCos = Math.cos(flareA), flareSin = Math.sin(flareA);
        var shoulderXR = 2 + 58 * flareCos;
        var shoulderY = -8 - 58 * flareSin;
        var hemR = shoulderXR + Math.tan(flareA) * (hemY - shoulderY);
        var hemL = 4 - hemR;
        g.moveTo(shoulderXR, shoulderY);
        g.lineTo(hemR, hemY);
        for (var hw = 0; hw < hemWaves.length; hw++) {
            var wv = hemWaves[hw];
            var waveOff = Math.sin(hemPhase + hw * 2.0) * 5.2;
            var waveX = Math.cos(hemPhase + hw * 1.7) * 2.6;
            g.quadraticCurveTo(wv[0] + waveX, wv[1] + waveOff, wv[2] + waveX * 0.5, wv[3] + waveOff * 0.55);
        }
        var lastOff = Math.sin(hemPhase + 12.0) * 5.2;
        var lastX = Math.cos(hemPhase + 10.2) * 2.6;
        g.quadraticCurveTo(-62 + lastX, 54 + lastOff, hemL, hemY);
        g.lineTo(2 - 58 * flareCos, shoulderY);
        g.arc(2, -8, 58, Math.PI + flareA, 2 * Math.PI - flareA, false);
        g.closePath();
        g.fill();
        g.strokeStyle = outline;
        g.lineWidth = 1.8;
        g.stroke();

        // 身体高光。底部的淡紫阴影直接交给填充渐变，避免再叠一圈像裙撑/内衬的横带。
        var glow = g.createRadialGradient(-14, -42, 4, -14, -42, 38);
        glow.addColorStop(0, 'rgba(255, 255, 255, .9)');
        glow.addColorStop(0.55, 'rgba(255, 255, 255, .28)');
        glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        g.fillStyle = glow;
        g.beginPath();
        g.ellipse(-14, -40, 38, 24, -0.2, 0, Math.PI * 2);
        g.fill();

        // 嘴巴与舌头保持固定；眼睛由 drawGhostEyes 按每只幽灵的随机眼型单独绘制。
        g.save();
        g.translate(8, 0);

        // 竖直垂下的舌头：从嘴的内侧正中起笔，向正下方落到圆钝舌尖。
        g.fillStyle = dark ? 'rgba(35, 22, 55, .98)' : 'rgba(43, 30, 64, .98)';
        g.beginPath();
        g.moveTo(1, -9);
        g.bezierCurveTo(6, -18, 26, -18, 31, -8);
        g.bezierCurveTo(35, 3, 26, 11, 16, 11);
        g.bezierCurveTo(6, 11, -2, 2, 1, -9);
        g.closePath();
        g.fill();

        var tongue = g.createLinearGradient(4, -8, 12, 25);
        tongue.addColorStop(0, dark ? 'rgba(255, 166, 182, .99)' : 'rgba(246, 139, 158, .99)');
        tongue.addColorStop(0.55, dark ? 'rgba(244, 118, 145, .98)' : 'rgba(231, 104, 132, .99)');
        tongue.addColorStop(1, dark ? 'rgba(218, 84, 120, .96)' : 'rgba(206, 75, 111, .98)');
        g.fillStyle = tongue;
        g.strokeStyle = dark ? 'rgba(94, 33, 54, .55)' : 'rgba(104, 40, 62, .46)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(1, -5);
        g.lineTo(33, -5);
        g.bezierCurveTo(33, 7, 31, 20, 26, 26);
        g.quadraticCurveTo(17, 31, 8, 26);
        g.bezierCurveTo(3, 20, 1, 7, 1, -5);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = dark ? 'rgba(255, 212, 220, .42)' : 'rgba(255, 220, 225, .55)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(17, 0);
        g.lineTo(17, 21);
        g.stroke();

        // 舌尖小高光。
        g.fillStyle = 'rgba(255, 255, 255, .5)';
        g.beginPath();
        g.ellipse(12, 17, 2.1, 3.2, 0.3, 0, Math.PI * 2);
        g.fill();
        g.restore();
        return c;
    }

    /**
     * 幽灵眼睛：每只幽灵独立随机。
     * type 0 = 圆眼，1 = 向嘴巴中间指的箭头眼，2 = 单横，3 = 双横，4 = 交叉，5 = 红色心形，6 = 向上箭头，
     * 7 = 横线右端带圆点，8 = 横线左端带圆点。
     * 双横 / 交叉 / 心形 / 向上箭头 / 圆点横线只成对出现（左右同款），圆眼、箭头、单横仍可左右混搭。
     */
    function drawGhostEyes(g, leftType, rightType, dark) {
        var ink = dark ? 'rgba(42, 27, 66, .98)' : 'rgba(45, 32, 66, .98)';
        var shine = 'rgba(255, 255, 255, .9)';

        // 成对眼型：任意一边抽到，就把两边都改成同款，保证“=”/“×”/心形/“^”/圆点横线不会单眼出现。
        function pairOnly(t) { return t === 3 || t === 4 || t === 5 || t === 6 || t === 7 || t === 8; }
        if (pairOnly(leftType) || pairOnly(rightType)) {
            var forced = pairOnly(leftType) ? leftType : rightType;
            leftType = forced;
            rightType = forced;
        }

        function roundEye(cx) {
            g.fillStyle = ink;
            g.beginPath();
            g.ellipse(cx, 43, 7.2, 10.6, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = shine;
            g.beginPath();
            g.ellipse(cx - 2.4, 37.8, 2.1, 3.1, -0.2, 0, Math.PI * 2);
            g.fill();
        }

        function arrowEye(vertexX, armX) {
            g.strokeStyle = ink;
            g.lineWidth = 4.8;
            g.lineCap = 'round';
            g.lineJoin = 'round';
            g.beginPath();
            g.moveTo(armX, 35);
            g.lineTo(vertexX, 43);
            g.lineTo(armX, 51);
            g.stroke();
        }

        // 横线眼：一条或两条短横，粗细和长度按眼睛开口大小对齐圆眼。
        function dashEye(cx, cy, half, weight) {
            g.strokeStyle = ink;
            g.lineWidth = weight;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(cx - half, cy);
            g.lineTo(cx + half, cy);
            g.stroke();
        }

        // 交叉眼：两条对角线组成一个 X，中心与圆眼对齐。
        function crossEye(cx) {
            g.strokeStyle = ink;
            g.lineWidth = 4.6;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(cx - 6.4, 36.4);
            g.lineTo(cx + 6.4, 49.6);
            g.moveTo(cx + 6.4, 36.4);
            g.lineTo(cx - 6.4, 49.6);
            g.stroke();
        }

        // 红色心形眼：两只心尖朝下，红渐变 + 一点高光，比圆眼略大一圈更醒目。
        function heartEye(cx) {
            var grad = g.createLinearGradient(cx, 30, cx, 52);
            grad.addColorStop(0, dark ? 'rgba(255, 108, 138, .99)' : 'rgba(255, 82, 116, .99)');
            grad.addColorStop(1, dark ? 'rgba(226, 28, 70, .99)' : 'rgba(210, 18, 58, .99)');
            g.fillStyle = grad;
            g.beginPath();
            g.moveTo(cx, 52);
            g.bezierCurveTo(cx - 12.4, 42, cx - 10.6, 30.9, cx - 4.5, 30.9);
            g.bezierCurveTo(cx - 1.4, 30.9, cx, 33.6, cx, 36);
            g.bezierCurveTo(cx, 33.6, cx + 1.4, 30.9, cx + 4.5, 30.9);
            g.bezierCurveTo(cx + 10.6, 30.9, cx + 12.4, 42, cx, 52);
            g.closePath();
            g.fill();
            g.fillStyle = 'rgba(255, 255, 255, .55)';
            g.beginPath();
            g.ellipse(cx - 5, 35.6, 2.3, 3.2, -0.35, 0, Math.PI * 2);
            g.fill();
        }

        // 向上箭头眼“^”：两笔折线，尖顶朝上，像眯眼笑。
        function caretEye(cx) {
            g.strokeStyle = ink;
            g.lineWidth = 4.8;
            g.lineCap = 'round';
            g.lineJoin = 'round';
            g.beginPath();
            g.moveTo(cx - 7, 48.8);
            g.lineTo(cx, 36.4);
            g.lineTo(cx + 7, 48.8);
            g.stroke();
        }

        // 圆点横线眼“￢”：一条横线，横线末端同一水平上接一个较大的实心圆点。
        // dotRight = true 时圆点在右端，false 时在左端；两只眼睛用同一个值，保证朝向一致。
        function dotDashEye(cx, dotRight) {
            var y = 40;
            var dir = dotRight ? 1 : -1;
            var dotX = cx + dir * 5;
            g.strokeStyle = ink;
            g.lineWidth = 4.8;
            g.lineCap = 'round';
            g.save();
            g.beginPath();
            g.rect(cx - 16, y - 12, 32, 24);
            g.arc(dotX, y, 6.2, 0, Math.PI * 2, true);
            g.clip('evenodd');
            g.beginPath();
            g.moveTo(cx - dir * 9, y);
            g.lineTo(dotX, y);
            g.stroke();
            g.restore();
            g.fillStyle = ink;
            g.beginPath();
            g.arc(dotX, y, 6.2, 0, Math.PI * 2);
            g.fill();
        }

        function oneEye(type, cx, isLeft) {
            if (type === 1) {
                if (isLeft) arrowEye(85, 79);
                else arrowEye(121, 127);
            } else if (type === 2) {
                dashEye(cx, 43, 8, 5.2);
            } else if (type === 3) {
                dashEye(cx, 38.2, 7.4, 4.2);
                dashEye(cx, 47.8, 7.4, 4.2);
            } else if (type === 4) {
                crossEye(cx);
            } else if (type === 5) {
                heartEye(cx);
            } else if (type === 6) {
                caretEye(cx);
            } else if (type === 7) {
                dotDashEye(cx, true);
            } else if (type === 8) {
                dotDashEye(cx, false);
            } else {
                roundEye(cx);
            }
        }

        oneEye(leftType, 83, true);
        oneEye(rightType, 125, false);
    }

    /** 把存储/调试传进来的眼型收敛到 0–8，旧数据或异常值一律按圆眼处理。 */
    function ghostEyeType(value) {
        var n = value | 0;
        return n >= 0 && n <= 8 ? n : 0;
    }
    /** 海鸥：极简侧面剪影。细长身体、小头短喙；近翼大、远翼小，两片尖翼
     *  一前一后展开，像参考图里的白色海鸥；不画眼睛和羽毛。 */
    function makeGullSprite(dark, pose) {
        var c = document.createElement('canvas');
        c.width = 128;
        c.height = 88;
        var g = c.getContext('2d');
        g.translate(60, 50);
        var white = 'rgba(255, 255, 255, 1)';
        var edge = dark ? 'rgba(230, 245, 255, .12)' : 'rgba(96, 122, 142, .24)';
        var farFill = dark ? 'rgba(240, 250, 255, .52)' : 'rgba(255, 255, 255, .66)';
        var tipY = -34 + ((pose + 1) / 2) * 24;      // 近翼：-34 … -10
        var farTipY = -20 + ((pose + 1) / 2) * 12;   // 远翼：-20 … -8

        function outline() {
            g.strokeStyle = edge;
            g.lineWidth = 0.8;
            g.stroke();
        }

        // 远侧翼：在身体前方/上方，宽大的尖翼，作为第二层白影。
        g.fillStyle = farFill;
        g.beginPath();
        g.moveTo(2, 15);
        g.bezierCurveTo(10, 4, 19, -6, 27, farTipY);
        g.bezierCurveTo(23, 4, 10, 18, 2, 19);
        g.closePath();
        g.fill();
        outline();

        // 分叉尾羽。
        g.fillStyle = white;
        g.beginPath();
        g.moveTo(-20, 19);
        g.lineTo(-36, 12);
        g.quadraticCurveTo(-32, 18, -30, 22);
        g.closePath();
        g.fill();
        outline();

        // 身体、小头、尖喙连成一条流线，避免圆胖的鸭形。
        g.beginPath();
        g.moveTo(-22, 20);
        g.quadraticCurveTo(-10, 15, 8, 15);
        g.quadraticCurveTo(14, 15, 16, 12);
        g.quadraticCurveTo(19, 10, 22, 12);
        g.quadraticCurveTo(26, 13, 29, 15);
        g.quadraticCurveTo(24, 17, 20, 17);
        g.quadraticCurveTo(6, 22, -8, 23);
        g.quadraticCurveTo(-16, 22, -22, 20);
        g.closePath();
        g.fill();
        outline();

        // 近翼：大而尖，后缘从翼尖宽宽地收回到背部，形成清楚的白翼面。
        g.beginPath();
        g.moveTo(-2, 15);
        g.bezierCurveTo(-11, 2, -25, -16, -38, tipY);
        g.bezierCurveTo(-28, 0, -10, 18, 0, 19);
        g.closePath();
        g.fill();
        outline();
        return c;
    }

    /** 气泡：透明中空 + 亮边 + 左上高光；亮色蓝灰、暗色冰蓝。 */
    function makeBubbleSprite(rgb) {
        var c = document.createElement('canvas');
        c.width = c.height = 64;
        var g = c.getContext('2d');
        var grad = g.createRadialGradient(32, 32, 3, 32, 32, 28);
        grad.addColorStop(0, 'rgba(' + rgb + ',0)');
        grad.addColorStop(0.66, 'rgba(' + rgb + ',.04)');
        grad.addColorStop(0.86, 'rgba(' + rgb + ',.2)');
        grad.addColorStop(0.96, 'rgba(' + rgb + ',.56)');
        grad.addColorStop(1, 'rgba(' + rgb + ',0)');
        g.fillStyle = grad;
        g.beginPath();
        g.arc(32, 32, 29, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(' + rgb + ',.84)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.arc(32, 32, 27, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = 'rgba(255,255,255,.85)';
        g.lineWidth = 2;
        g.lineCap = 'round';
        g.beginPath();
        g.arc(32, 32, 20, Math.PI * 1.12, Math.PI * 1.42);
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,.9)';
        g.beginPath();
        g.arc(44, 20, 2.2, 0, Math.PI * 2);
        g.fill();
        return c;
    }

    /** 视口尺寸变化时只等比换算坐标，不重新随机整批粒子：
        幽灵的眼型/方向、各特效的形态都保持连续，不会“完全重绘”。 */
    function scaleParticleCoords(list, sx, sy) {
        if (!list || !list.length) return;
        for (var i = 0; i < list.length; i++) {
            var p = list[i];
            if (!p) continue;
            if (typeof p.x === 'number') p.x *= sx;
            if (typeof p.y === 'number') p.y *= sy;
            if (typeof p.px === 'number') p.px *= sx;
            if (typeof p.py === 'number') p.py *= sy;
            if (typeof p.baseY === 'number') p.baseY *= sy;
            if (typeof p.targetY === 'number') p.targetY *= sy;
            if (typeof p.groundY === 'number') p.groundY *= sy;
            if (typeof p.sx === 'number') p.sx *= sx;
            if (typeof p.sy === 'number') p.sy *= sy;
            if (typeof p.ex === 'number') p.ex *= sx;
            if (typeof p.ey === 'number') p.ey *= sy;
        }
    }

    function adaptParticlesToResize(oldW, oldH) {
        if (!oldW || !oldH) return;
        var sx = W / oldW;
        var sy = H / oldH;
        if (Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4) return;
        scaleParticleCoords(items, sx, sy);
        scaleParticleCoords(meteors, sx, sy);
        scaleParticleCoords(sparks, sx, sy);
        scaleParticleCoords(flashes, sx, sy);
        scaleParticleCoords(fireworkRockets, sx, sy);
        scaleParticleCoords(spiderBabies, sx, sy);
        scaleParticleCoords(bubblePops, sx, sy);
        // 闪电是一次性瞬时折线，换尺寸后直接让它按新画布重新落一道即可。
        lightningBolts = [];
        lightningFlash = null;
        if (GROUND_STYLES[current]) resetGround(current);
    }

    function resizeCanvas(reseed) {
        if (!canvas) return;
        var oldW = W;
        var oldH = H;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = Math.max(1, window.innerWidth);
        H = Math.max(1, window.innerHeight);
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        canvas.style.width = W + 'px';
        canvas.style.height = H + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (reseed) seed();
        else adaptParticlesToResize(oldW, oldH);
    }

    function density() {
        var base = Math.min(1.7, Math.max(0.5, (W * H) / (1440 * 900)));
        return Math.min(3, Math.max(0.15, base * densityFactor));
    }

    function seed() {
        items = [];
        meteors = [];
        meteorTimer = 0;
        sparks = [];
        flashes = [];
        fireworkRockets = [];
        bubblePops = [];
        fireworkTimer = 0;
        spiderBabies = [];
        lightningBolts = [];
        lightningTimer = 0;
        lightningFlash = null;
        giantTapAt = 0;
        suppressGiantClick = false;
        suppressGiantClickUntil = 0;
        if (current === 'none' || !W || !H) return;
        resetGround(current);

        var d = density();
        var i;
        if (current === 'snow') {
            var n = Math.round(83 * d);
            for (i = 0; i < n; i++) {
                var r = rand(1.4, 3.4);
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    r: r,
                    // 参考 JParticles 的“近大远快”：半径越大落得越快，雪才有前后层次。
                    vy: 16 + r * 11 + rand(0, 12),
                    sway: rand(7, 22),
                    phase: rand(0, Math.PI * 2),
                    freq: rand(0.5, 1.15),
                    rot: rand(0, Math.PI * 2),
                    vr: rand(-0.65, 0.65),
                    a: Math.min(0.98, 0.42 + r * 0.16 + rand(0, 0.12))
                });
            }
        } else if (current === 'sakura') {
            var m = Math.round(62 * Math.max(0.7, d));
            for (i = 0; i < m; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    s: rand(7.0, 14.0),
                    vy: rand(22, 46),
                    vx: rand(-18, 10),
                    rot: rand(0, Math.PI * 2),
                    vr: rand(-1.3, 1.3),
                    phase: rand(0, Math.PI * 2),
                    a: rand(0.8, 1.0),
                    sprite: (Math.random() * 5) | 0
                });
            }
        } else if (current === 'rain') {
            var q = Math.round(210 * d);
            for (i = 0; i < q; i++) {
                items.push({
                    x: rand(-40, W + 40),
                    y: rand(-H, H),
                    len: rand(10, 22),
                    vx: rand(-260, -170),
                    vy: rand(780, 1060),
                    a: rand(0.18, 0.46),
                    w: rand(0.8, 1.35)
                });
            }
        } else if (current === 'lightning') {
            lightningBolts = [];
            lightningTimer = 0.3;
            lightningFlash = null;
        } else if (current === 'meteor') {
            var meteorCount = Math.max(2, Math.round(4 * Math.min(1.6, densityFactor)));
            for (i = 0; i < meteorCount; i++) spawnMeteor(true);
            meteorTimer = rand(0.3, 0.7);
        } else if (current === 'dandelion') {
            var dn = Math.round(64 * Math.max(0.7, d));
            for (i = 0; i < dn; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    s: rand(10, 20),
                    vy: rand(9, 23),
                    vx: rand(3, 18),
                    rot: rand(-0.22, 0.22),
                    vr: rand(-0.14, 0.14),
                    phase: rand(0, Math.PI * 2),
                    freq: rand(0.45, 1.0),
                    sway: rand(8, 20),
                    a: rand(0.72, 0.98)
                });
            }
        } else if (current === 'seagull') {
            var gn2 = Math.round(10 * Math.max(0.7, d));
            for (i = 0; i < gn2; i++) {
                var gy = rand(H * 0.12, H * 0.56);
                var gxx = gn2 > 1
                    ? ((i + 0.5) * W / gn2) + rand(-W * 0.04, W * 0.04)
                    : rand(-35, W + 35);
                items.push({
                    x: Math.max(-45, Math.min(W + 45, gxx)),
                    y: gy,
                    baseY: gy,
                    s: rand(6.5, 10.5),
                    vx: (Math.random() < 0.5 ? -1 : 1) * rand(46, 92),
                    vy: (Math.random() < 0.5 ? -1 : 1) * rand(18, 38),
                    phase: rand(0, Math.PI * 2),
                    freq: rand(2.0, 3.8),
                    sway: rand(7, 18),
                    a: rand(0.78, 1.0)
                });
            }
        } else if (current === 'bamboo') {
            var bn = Math.round(32 * Math.max(0.7, d));
            for (i = 0; i < bn; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    s: rand(9, 18),
                    vy: rand(28, 56),
                    vx: rand(-12, 8),
                    rot: rand(0, Math.PI * 2),
                    vr: rand(-1.2, 1.2),
                    phase: rand(0, Math.PI * 2),
                    a: rand(0.82, 1.0),
                    sprite: (Math.random() * 3) | 0
                });
            }
        } else if (current === 'maple') {
            var mn = Math.round(60 * Math.max(0.7, d));
            for (i = 0; i < mn; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    s: rand(9, 19),
                    vy: rand(32, 62),
                    vx: rand(-18, 6),
                    rot: rand(0, Math.PI * 2),
                    vr: rand(-1.4, 1.4),
                    phase: rand(0, Math.PI * 2),
                    a: rand(0.85, 1.0),
                    sprite: (Math.random() * 3) | 0
                });
            }
        } else if (current === 'ginkgo') {
            var gn = Math.round(30 * Math.max(0.7, d));
            for (i = 0; i < gn; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    s: rand(9, 19),
                    vy: rand(28, 55),
                    vx: rand(-14, 8),
                    rot: rand(0, Math.PI * 2),
                    vr: rand(-1.2, 1.2),
                    phase: rand(0, Math.PI * 2),
                    a: rand(0.85, 1.0),
                    sprite: (Math.random() * 2) | 0
                });
            }
        } else if (current === 'bubble') {
            var un = Math.round(68 * Math.max(0.7, d));
            for (i = 0; i < un; i++) {
                items.push({
                    x: rand(-20, W + 20),
                    y: rand(-H, H),
                    s: rand(5, 18),
                    vy: rand(-58, -22),
                    vx: rand(-8, 8),
                    phase: rand(0, Math.PI * 2),
                    freq: rand(0.5, 1.4),
                    sway: rand(5, 16),
                    a: rand(0.5, 0.95)
                });
            }
        } else if (current === 'confetti') {
            var cn = Math.round(118 * Math.max(0.7, d));
            for (i = 0; i < cn; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    w: rand(5, 9),
                    h: rand(9, 18),
                    vy: rand(65, 120),
                    vx: rand(-24, 14),
                    rot: rand(0, Math.PI * 2),
                    vr: rand(-4.5, 4.5),
                    phase: rand(0, Math.PI * 2),
                    spin: rand(4, 10),
                    a: rand(0.8, 1.0),
                    color: (Math.random() * 6) | 0,
                    round: Math.random() < 0.22
                });
            }
        } else if (current === 'candy') {
            var cn2 = Math.round(24 * Math.max(0.7, d));
            for (i = 0; i < cn2; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    s: rand(10, 17),
                    vy: rand(24, 48),
                    vx: rand(-9, 9),
                    rot: rand(0, Math.PI * 2),
                    vr: rand(-1.1, 1.1),
                    phase: rand(0, Math.PI * 2),
                    sway: rand(6, 16),
                    a: rand(0.85, 1.0),
                    sprite: (Math.random() * candySprites.length) | 0
                });
            }
        } else if (current === 'heart') {
            var hrt = Math.round(28 * Math.max(0.7, d));
            for (i = 0; i < hrt; i++) {
                items.push({
                    x: rand(-30, W + 30),
                    y: rand(-H, H),
                    s: rand(8, 14),
                    vy: rand(-62, -26),
                    vx: rand(-8, 8),
                    rot: rand(-0.05, 0.05),
                    vr: rand(-0.06, 0.06),
                    phase: rand(0, Math.PI * 2),
                    freq: rand(0.65, 1.3),
                    sway: rand(6, 16),
                    a: rand(0.8, 1.0),
                    sprite: (Math.random() * 3) | 0
                });
            }
        } else if (current === 'firefly') {
            var ffn = Math.round(10.5 * Math.max(0.7, d));
            for (i = 0; i < ffn; i++) {
                var fy = rand(H * 0.08, H * 0.62);
                items.push({
                    x: rand(-30, W + 30),
                    y: fy,
                    baseY: fy,
                    s: rand(4.8, 8.5),
                    vx: (Math.random() < 0.5 ? -1 : 1) * rand(38, 84),
                    phase: rand(0, Math.PI * 2),
                    freq: rand(0.6, 1.4),
                    sway: rand(8, 22),
                    a: rand(0.78, 1.0)
                });
            }
        } else if (current === 'bat') {
            var btn = Math.round(9 * Math.max(0.7, d));
            for (i = 0; i < btn; i++) {
                var bat = {};
                spawnBat(bat, true);
                items.push(bat);
            }
        } else if (current === 'ghost') {
            var ghn = Math.round(8 * Math.max(0.7, d));
            // 水平方向也预先平衡：一半向左、一半向右，再随机打乱；
            // 避免 8 只幽灵独立 50/50 时偶尔出现几乎全向右的情况。
            var ghostDirs = [];
            for (var gdi = 0; gdi < ghn; gdi++) ghostDirs.push(gdi % 2 === 0 ? 1 : -1);
            for (var gds = ghostDirs.length - 1; gds > 0; gds--) {
                var gdr = (Math.random() * (gds + 1)) | 0;
                var gdt = ghostDirs[gds];
                ghostDirs[gds] = ghostDirs[gdr];
                ghostDirs[gdr] = gdt;
            }
            // 全部眼型组合等概率随机分配，不设每批必出的固定眼型：
            // 圆眼(0)、箭头(1)、单横(2) 两两按左右眼任意搭配（左横右圆 / 左圆右横等都会随机到）；
            // 双横(3) / 交叉(4) / 心形(5) / 向上箭头(6) / 圆点横线(7 = 线在左点在右，8 = 点在左线在右)
            // 只以左右同款成对出现。
            var ghostEyeCombos = [
                [0, 0], [0, 1], [0, 2],
                [1, 0], [1, 1], [1, 2],
                [2, 0], [2, 1], [2, 2],
                [3, 3], [4, 4], [5, 5], [6, 6],
                [7, 7], [8, 8]
            ];
            var ghostEyeDeck = [];
            for (i = 0; i < ghn; i++) {
                if (ghostEyeDeck.length < 1) {
                    ghostEyeDeck = ghostEyeCombos.slice();
                    for (var ge = ghostEyeDeck.length - 1; ge > 0; ge--) {
                        var gr = (Math.random() * (ge + 1)) | 0;
                        var gt = ghostEyeDeck[ge];
                        ghostEyeDeck[ge] = ghostEyeDeck[gr];
                        ghostEyeDeck[gr] = gt;
                    }
                }
                var ghostEyes = ghostEyeDeck.pop();
                var ghy = rand(H * 0.10, H * 0.70);
                var gx = ghn > 1
                    ? ((i + 0.5) * W / ghn) + rand(-W * 0.05, W * 0.05)
                    : rand(-45, W + 45);
                items.push({
                    x: Math.max(-55, Math.min(W + 55, gx)),
                    y: ghy,
                    baseY: ghy,
                    s: rand(7.5, 11),
                    vx: ghostDirs[i] * rand(18, 42),
                    vy: (Math.random() < 0.5 ? -1 : 1) * rand(10, 24),
                    phase: rand(0, Math.PI * 2),
                    freq: rand(0.55, 1.15),
                    sway: rand(8, 20),
                    a: rand(0.72, 0.90),
                    alphaPhase: rand(0, Math.PI * 2),
                    alphaSpeed: rand(0.35, 0.72),
                    eyeLeft: ghostEyes[0],
                    eyeRight: ghostEyes[1]
                });
            }
        } else if (current === 'spider') {
            var sn = Math.max(1, Math.round((W < 600 ? 3 : 4) * densityFactor));
            for (i = 0; i < sn; i++) items.push(newSpider(i));
        } else if (current === 'firework') {
            var fw = Math.max(2, Math.round(3 * Math.min(1.6, densityFactor)));
            for (i = 0; i < fw; i++) spawnFirework(true);
            fireworkTimer = rand(0.35, 0.8);
        }
    }

    var SPIDER_MIN_SIZE = 9;
    var SPIDER_MAX_SIZE = 13.5;
    var SPIDER_GIANT_SIZE = SPIDER_MAX_SIZE * 1.5; // 最大体型再放大 1.5 倍

    /** 给新蜘蛛挑一个和现有蜘蛛保持水平间距的位置；采样多次，实在挤不下时取最远的一个。 */
    function pickSpiderX(exclude) {
        var minGap = Math.max(56, Math.min(W * 0.18, 185));
        var bestX = rand(W * 0.12, W * 0.88);
        var bestGap = -1;
        for (var tryIndex = 0; tryIndex < 24; tryIndex++) {
            var candidate = rand(W * 0.12, W * 0.88);
            var nearest = Infinity;
            for (var i = 0; i < items.length; i++) {
                var other = items[i];
                if (other === exclude || other.bursting) continue;
                var gap = Math.abs(other.x - candidate);
                if (gap < nearest) nearest = gap;
            }
            if (nearest > bestGap) {
                bestGap = nearest;
                bestX = candidate;
            }
            if (nearest >= minGap) return candidate;
        }
        return bestX;
    }

    function newSpider(index) {
        // 首次进入页面不要几只一起掉：排在上方的等待计时器里，按顺序错开。
        var order = typeof index === 'number' ? index : 0;
        // 5% 概率刷出一只最大体型 1.5 倍的巨型蜘蛛；双击它会触发小蜘蛛彩蛋。
        // 先摇巨型判定，后面的 rand 不会影响这个概率。
        var giant = Math.random() < 0.05;
        var delay = 1.0 + order * 2.3 + rand(0, 0.8);
        var y = rand(-12, -3);
        return {
            x: pickSpiderX(null),
            y: y,
            baseY: 0,
            s: giant ? SPIDER_GIANT_SIZE : rand(SPIDER_MIN_SIZE, SPIDER_MAX_SIZE),
            isGiant: giant,
            giantShown: false,
            bursting: false,
            phase: rand(0, Math.PI * 2),
            gait: rand(0, Math.PI * 2),
            state: 'wait',
            timer: delay,
            vy: rand(35, 90),
            targetY: rand(H * 0.3, H * 0.42),
            crawlSpeed: rand(16, 88)
        };
    }

    function resetSpider(p) {
        var y = rand(-12, -3);
        // 巨型蜘蛛先经过一段隐藏等待，再完整地下坠/爬行一次；爬回顶部后按 5% 概率
        // 重新决定下一轮是否还是巨型，否则恢复普通体型。若途中被双击，会进入 9999s 的 wait。
        var firstGiant = !!p.isGiant && !p.giantShown;
        var keepGiant = firstGiant || Math.random() < 0.05;
        p.isGiant = keepGiant;
        p.giantShown = keepGiant ? true : false;
        p.x = pickSpiderX(p);
        p.y = y;
        p.baseY = 0;
        p.bursting = false;
        p.s = keepGiant ? SPIDER_GIANT_SIZE : rand(SPIDER_MIN_SIZE, SPIDER_MAX_SIZE);
        p.phase = rand(0, Math.PI * 2);
        p.gait = rand(0, Math.PI * 2);
        p.state = 'drop';
        p.timer = 0;
        p.vy = rand(35, 90);
        p.targetY = rand(H * 0.3, H * 0.42);
        p.crawlSpeed = rand(16, 88);
    }

    function spawnMeteor(initial) {
        var speed = rand(600, 900) * Math.min(1, Math.max(0.55, W / 1200));
        var ang = rand(0.55, 0.78);            // 右下→左上偏角，约 31°–45°
        var vx = -Math.cos(ang) * speed;
        var vy = Math.sin(ang) * speed;
        var base = Math.min(W, 1200);
        meteors.push({
            x: rand(W * 0.22, W * 1.08),
            y: initial ? rand(-H * 0.25, H * 0.3) : rand(-H * 0.3, -20),
            vx: vx,
            vy: vy,
            len: rand(base * 0.12, base * 0.22),
            width: rand(1.8, 3.2),
            life: rand(0, 0.8)
        });
    }

    /** 烟花爆炸：只负责炸开的火花和闪光，升空阶段由 fireworkRockets 处理。 */
    function explodeFirework(x, y, color) {
        var d = density();
        var count = Math.round(rand(55, 80) * Math.max(0.55, Math.min(1.1, d)));
        var baseSpeed = rand(110, 280) * Math.min(1, Math.max(0.6, W / 1200));
        for (var i = 0; i < count; i++) {
            var ang = rand(0, Math.PI * 2);
            var sp = rand(0.35, 1) * baseSpeed;
            sparks.push({
                x: x,
                y: y,
                px: x,
                py: y,
                vx: Math.cos(ang) * sp,
                vy: Math.sin(ang) * sp,
                life: 0,
                ttl: rand(1.0, 1.7),
                size: rand(1.5, 3.0),
                color: color,
                drag: rand(0.975, 0.99),
                grav: rand(45, 70)
            });
        }
        flashes.push({ x: x, y: y, life: 0, ttl: 0.24, color: color });
    }

    /** 从页面底部发射一枚烟花；到达高点后再爆炸。 */
    function spawnFirework(initial) {
        var palette = document.documentElement.classList.contains('dark-theme') ? FIREWORK_DARK : FIREWORK_LIGHT;
        var color = palette[(Math.random() * palette.length) | 0];
        var targetY = rand(H * 0.10, H * 0.40);
        var startY = initial ? H + rand(4, 90) : H + rand(8, 44);
        fireworkRockets.push({
            x: rand(W * 0.12, W * 0.88),
            y: startY,
            targetY: targetY,
            vx: rand(-15, 15),
            vy: -rand(360, 520),
            color: color
        });
    }

    /* ---------------- 底部堆积（落叶 / 花瓣 / 雪 / 礼花 / 糖果 / 积水） ---------------- */
    var GROUND_STYLES = {
        dandelion: { shape: 'fluff', top: 'rgba(250,248,240,.95)', bottom: 'rgba(212,204,188,.92)', rim: 'rgba(255,255,255,.85)', mark: 'rgba(255,253,246,.9)' },
        sakura: { shape: 'petal', top: 'rgba(255,214,226,.95)', bottom: 'rgba(226,150,176,.92)', rim: 'rgba(255,238,244,.85)', mark: 'rgba(255,188,210,.9)' },
        bamboo: { shape: 'leaf', top: 'rgba(150,190,120,.95)', bottom: 'rgba(86,128,74,.92)', rim: 'rgba(205,232,175,.75)', mark: 'rgba(118,168,88,.95)' },
        maple: { shape: 'leaf', top: 'rgba(228,142,82,.95)', bottom: 'rgba(168,76,42,.92)', rim: 'rgba(255,192,140,.75)', mark: 'rgba(214,112,58,.95)' },
        ginkgo: { shape: 'leaf', top: 'rgba(242,208,104,.95)', bottom: 'rgba(194,148,48,.92)', rim: 'rgba(255,236,164,.8)', mark: 'rgba(238,194,74,.95)' },
        snow: { shape: 'flake', top: 'rgba(252,253,255,.96)', bottom: 'rgba(214,226,246,.92)', rim: 'rgba(255,255,255,.9)', mark: 'rgba(255,255,255,.95)', darkTop: 'rgba(246,250,255,.94)', darkBottom: 'rgba(190,208,238,.9)' },
        confetti: { shape: 'confetti', top: 'rgba(96,86,120,.22)', bottom: 'rgba(58,50,78,.32)', rim: 'rgba(255,255,255,.28)', mark: '', markColors: ['#ff6b8a', '#ffd166', '#6bd5ff', '#9d8cff', '#7ee08a'] },
        candy: { shape: 'candy', top: 'rgba(240,150,180,.94)', bottom: 'rgba(188,86,128,.92)', rim: 'rgba(255,222,236,.8)', mark: '', markColors: ['#ff8fb3', '#ffd166', '#7be0d2', '#c79bff'] },
        rain: { shape: 'water', top: 'rgba(150,185,225,.52)', bottom: 'rgba(88,122,172,.64)', rim: 'rgba(214,234,252,.72)', mark: '', darkTop: 'rgba(162,198,240,.5)', darkBottom: 'rgba(58,90,140,.66)', darkRim: 'rgba(226,243,255,.78)' }
    };

    function resetGround(kind) {
        var style = GROUND_STYLES[kind];
        if (!style) { ground.kind = ''; ground.n = 0; ground.h = null; return; }
        var maxH = Math.max(14, H * 0.05);
        // 横向固定 500 份，份数足够细，落点之间的差别才看得出来。
        var cell = Math.max(1.5, W / 500);
        var n = Math.ceil(W / cell) + 4;
        var keep = ground.kind === kind && ground.h && ground.n;
        if (keep && ground.n === n && Math.abs(ground.lastW - W) < 1 && Math.abs(ground.maxH - maxH) < 1) return;
        var old = ground.h, oldCell = ground.cell, oldN = ground.n;
        var h = new Float32Array(n);
        if (keep && old) {
            for (var i = 0; i < n; i++) {
                var f = (i * cell) / oldCell;
                var j = Math.min(oldN - 2, Math.max(0, Math.floor(f)));
                var t = Math.min(1, Math.max(0, f - j));
                h[i] = old[j] * (1 - t) + old[j + 1] * t;
            }
        }
        ground.kind = kind;
        ground.cell = cell;
        ground.n = n;
        ground.h = h;
        ground.maxH = maxH;
        ground.lastW = W;
        ground.lastH = H;
        ground.heat = new Float32Array(n);
        var vv = new Float32Array(n);
        for (i = 0; i < n; i++) vv[i] = 0.55 + Math.random() * 0.9;
        for (var pass = 0; pass < 3; pass++) {
            for (i = 1; i < n - 1; i++) vv[i] = vv[i] * 0.56 + (vv[i - 1] + vv[i + 1]) * 0.22;
        }
        ground.variation = vv;
        // 按“堆积增长的高度”分层：每格自己攒落点涨幅，攒够一层高度就记一层、取一次随机色。
        // 每格各攒各的，层的起止高度天然错开，不会整条横带共用一层颜色。
        var segMin = Math.max(3, maxH / 14);
        var segCap = Math.ceil(maxH / segMin) + 2;
        ground.segMin = segMin;
        ground.segCap = segCap;
        ground.segN = new Int16Array(n);
        ground.segTop = new Float32Array(n * segCap);
        ground.segC = new Uint8Array(n * segCap);
        ground.pending = new Float32Array(n);
        if (keep && old && style.markColors) {
            for (i = 0; i < n; i++) {
                var hh = h[i];
                var top0 = 0;
                while (top0 < hh - 0.05 && ground.segN[i] < segCap) {
                    var nt = Math.min(hh, top0 + segMin);
                    var si = i * segCap + ground.segN[i];
                    ground.segTop[si] = nt;
                    ground.segC[si] = (Math.random() * style.markColors.length) | 0;
                    ground.segN[i]++;
                    top0 = nt;
                }
            }
        }
        ground.colorDirty = true;
        ground.heatTimer = 0;
        ground.budget = 0;
        ground.level = 0;
        ground.started = false;
        ground.ripples = [];
        ground.marks = [];
        var markN = Math.round(Math.min(190, W / 6.5));
        for (i = 0; i < markN; i++) {
            ground.marks.push({
                x: rand(-24, W + 24),
                depth: Math.pow(Math.random(), 1.7) * maxH * 0.58,
                r: rand(1.0, 2.8),
                rot: rand(0, Math.PI * 2),
                a: rand(0.45, 0.82),
                c: style.markColors ? style.markColors[(Math.random() * style.markColors.length) | 0] : style.mark
            });
        }
    }

    function groundBias(x) {
        // 水面必须完全持平，不参与其它堆积的起伏。
        if (ground.kind === 'rain') return 0;
        // 起伏：三层不同波长的缓波，让顶面有高低差，而不是一条直线。
        return (Math.sin(x * 0.013 + 1.3) * 0.45 +
                Math.sin(x * 0.037 + 0.4) * 0.25 +
                Math.sin(x * 0.071 + 2.1) * 0.18 +
                Math.sin(x * 0.19 + 0.7) * 0.12) * ground.maxH * 0.13;
    }

    function groundHeightAt(x) {
        var h = ground.h;
        if (!h) return 0;
        var f = x / ground.cell;
        var i = Math.floor(f);
        var v;
        if (i < 0) v = h[0];
        else if (i >= ground.n - 1) v = h[ground.n - 1];
        else {
            var t = f - i;
            v = h[i] * (1 - t) + h[i + 1] * t;
        }
        if (v <= 0.12) return v;
        // 越厚的地方起伏越明显；薄薄一层时保持贴近地面，不影响"从无到有"。
        var k = Math.min(1, v / 6);
        return Math.min(ground.maxH, v + groundBias(x) * k);
    }

    /** 给某一格压入一层：层顶是当前高度，层色各自随机；返回色号，失败返回 -1。 */
    function groundPushSeg(i, top) {
        var style = GROUND_STYLES[ground.kind];
        var cols = style && style.markColors;
        var segN = ground.segN;
        if (!cols || !cols.length || !segN) return -1;
        var cap = ground.segCap;
        var cnt = segN[i];
        if (cnt >= cap) return -1;
        var idx = i * cap + cnt;
        var prev = cnt > 0 ? ground.segC[idx - 1] : 255;
        var pick = (Math.random() * cols.length) | 0;
        // 每格各自随机，只避开紧挨着的下一层，避免上下同色糊成一层。
        for (var t = 0; t < 3; t++) {
            if (pick !== prev) break;
            pick = (Math.random() * cols.length) | 0;
        }
        ground.segTop[idx] = top;
        ground.segC[idx] = pick;
        segN[i] = cnt + 1;
        return pick;
    }

    function groundDeposit(x, weight) {
        if (!ground.h) return;
        // 积水不按落点堆小丘：有一颗雨滴落地，水面就开始整体上涨。
        if (ground.kind === 'rain') {
            ground.started = true;
            ground.heatTimer = 0.8;
            return;
        }
        var idx = Math.round(x / ground.cell);
        // 单品只影响自己落点所在的那 1 格，不再向左右摊开。
        var r = 0;
        // 每片只在自己落点周围很窄的一小段加薄薄一层：一片几乎看不出来，十片叠在同一处才明显。
        var amt = ground.maxH * 0.005 * (weight || 1);
        var rw = 0.78 + Math.random() * 0.44;
        for (var k = -r; k <= r; k++) {
            var i = idx + k;
            if (i < 0 || i >= ground.n) continue;
            var vf = ground.variation ? ground.variation[i] : 1;
            var add = amt * Math.cos((k / (r + 1)) * Math.PI * 0.5) * vf * rw;
            var prevH = ground.h[i];
            var nextH = Math.min(ground.maxH, prevH + add);
            ground.h[i] = nextH;
            if (ground.segN && nextH > prevH) {
                // 这一格自己攒涨幅：攒够一层的高度才落一层新颜色，各格互不影响。
                ground.pending[i] += nextH - prevH;
                if (ground.pending[i] >= ground.segMin) {
                    var h0 = Math.max(0, nextH - ground.pending[i]);
                    var c = groundPushSeg(i, nextH);
                    ground.pending[i] = 0;
                    if (c >= 0 && ground.colorCanvas && !ground.colorDirty) groundPaintSeg(i, h0, nextH, c);
                }
            }
        }
    }

    function groundRipple(x) {
        if (ground.kind !== 'rain') return;
        // 还没积起水时，雨点只算落在地上，不产生水面波纹。
        if (groundHeightAt(x) < 2.5) return;
        if (ground.ripples.length > 26) ground.ripples.shift();
        ground.ripples.push({ x: x, y: H - groundHeightAt(x), r: 1.4, life: 1 });
    }

    function groundSettle(dt) {
        var h = ground.h;
        if (!h) return;
        var maxH = ground.maxH;
        if (!ground.heat || ground.heat.length !== ground.n) ground.heat = new Float32Array(ground.n);
        // 积水速率单独放慢：200% 密度 + 200% 速度时约 1 小时堆满，100%/100% 约 4 小时。
        var rate = (maxH * ground.n) / 14400;
        // 速度已经在主循环的 dt 里乘过一次，这里只再乘密度。
        var boost = densityFactor;
        if (ground.kind === 'rain') {
            if (ground.started && ground.heatTimer > 0) {
                ground.heatTimer -= dt;
                ground.level += rate * boost * dt / ground.n;
                if (ground.level > maxH) ground.level = maxH;
                if (ground.level < 0) ground.level = 0;
                for (var q = 0; q < ground.n; q++) h[q] = ground.level;
            }
        } else {
            // 落叶/花瓣/礼花/糖果：只按落点加薄薄一小片，不再按时间铺满整片热区。
            ground.heatTimer = 0;
            ground.budget = 0;
        }
        // 超过 5% 的部分向两侧摊开，峰顶保持在高度上限，旁边仍保留起伏。
        for (var i = 0; i < ground.n; i++) {
            if (h[i] > maxH) {
                var ex = h[i] - maxH;
                h[i] = maxH;
                if (i > 0) h[i - 1] += ex * 0.5;
                if (i < ground.n - 1) h[i + 1] += ex * 0.5;
            }
        }
        // 不做整片横向抹平，避免一堆叶子被摊成一整条连续的厚带。
        // 最后一次硬性封顶：多出来的部分直接舍弃，保证任何一帧都不超过 5%。
        for (i = 0; i < ground.n; i++) {
            if (h[i] > maxH) h[i] = maxH;
        }
        for (i = ground.ripples.length - 1; i >= 0; i--) {
            var rp = ground.ripples[i];
            rp.r += dt * 34;
            rp.life -= dt * 1.25;
            if (rp.life <= 0) ground.ripples.splice(i, 1);
        }
    }

    function groundPath() {
        var h = ground.h;
        if (!h) return false;
        var step = Math.max(2, Math.round(ground.cell / 2));
        ctx.beginPath();
        ctx.moveTo(-6, H + 4);
        for (var x = -6; x <= W + 6; x += step) {
            ctx.lineTo(x, H - groundHeightAt(x));
        }
        ctx.lineTo(W + 6, H + 4);
        ctx.closePath();
        return true;
    }

    function drawGroundMarks(style) {
        for (var i = 0; i < ground.marks.length; i++) {
            var m = ground.marks[i];
            var surf = H - groundHeightAt(m.x);
            var y = surf + m.depth;
            if (surf >= H - 0.5 || y > H + 4) continue;
            ctx.save();
            ctx.translate(m.x, y);
            ctx.rotate(m.rot);
            ctx.globalAlpha = m.a;
            ctx.fillStyle = m.c || style.mark;
            if (style.shape === 'leaf') {
                ctx.beginPath();
                ctx.ellipse(0, 0, m.r * 1.9, m.r * 0.72, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = m.a * 0.5;
                ctx.strokeStyle = 'rgba(40,26,12,.5)';
                ctx.lineWidth = 0.7;
                ctx.beginPath();
                ctx.moveTo(-m.r * 1.6, 0);
                ctx.lineTo(m.r * 1.6, 0);
                ctx.stroke();
            } else if (style.shape === 'petal') {
                ctx.beginPath();
                ctx.ellipse(0, 0, m.r * 1.55, m.r * 0.82, 0, 0, Math.PI * 2);
                ctx.fill();
            } else if (style.shape === 'fluff') {
                ctx.globalAlpha = m.a * 0.8;
                ctx.strokeStyle = m.c || style.mark;
                ctx.lineWidth = 0.8;
                ctx.beginPath();
                for (var a = 0; a < 6; a++) {
                    var ang = (a / 6) * Math.PI * 2;
                    ctx.moveTo(0, 0);
                    ctx.lineTo(Math.cos(ang) * m.r * 2.2, Math.sin(ang) * m.r * 2.2);
                }
                ctx.stroke();
            } else if (style.shape === 'flake') {
                ctx.beginPath();
                ctx.arc(0, 0, m.r * 0.8, 0, Math.PI * 2);
                ctx.fill();
            } else if (style.shape === 'confetti') {
                ctx.fillRect(-m.r, -m.r * 0.62, m.r * 2, m.r * 1.24);
            } else if (style.shape === 'candy') {
                ctx.beginPath();
                ctx.arc(0, 0, m.r, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = m.a * 0.55;
                ctx.fillStyle = 'rgba(255,255,255,.8)';
                ctx.beginPath();
                ctx.arc(-m.r * 0.3, -m.r * 0.3, m.r * 0.34, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    function drawGroundRipples(dark) {
        for (var i = 0; i < ground.ripples.length; i++) {
            var rp = ground.ripples[i];
            for (var k = 0; k < 2; k++) {
                var rr = rp.r * (1 - k * 0.45);
                ctx.globalAlpha = Math.max(0, rp.life) * (0.78 - k * 0.26);
                ctx.strokeStyle = dark ? 'rgba(232,246,255,.95)' : 'rgba(72,112,162,.55)';
                ctx.lineWidth = 1.6 - k * 0.5;
                ctx.beginPath();
                // 只画水面上的下半圈，避免整只椭圆浮在水面上方。
                ctx.ellipse(rp.x, rp.y, rr, rr * 0.34, 0, 0, Math.PI);
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
    }

    /** 在贴图上画一层：层区间 h0~h1，颜色 c；顺带把上方起伏余量也铺成这层色，避免露底色。 */
    function groundPaintSeg(i, h0, h1, c) {
        var style = GROUND_STYLES[ground.kind];
        var cols = style && style.markColors;
        var g = ground.colorCtx;
        if (!cols || !g) return;
        var x = i * ground.cell;
        g.fillStyle = cols[c];
        g.fillRect(x - 0.6, H - h1, ground.cell + 1.2, (h1 - h0) + 0.5);
        g.fillRect(x - 0.6, 0, ground.cell + 1.2, Math.max(0, H - h1));
    }

    /** 糖果/礼花：每格按自己堆积增长的高度分层，每层随机色，整条横带不共用颜色。 */
    function buildGroundColors(style) {
        var cols = style.markColors;
        if (!cols || !cols.length || !ground.segN) return;
        if (!ground.colorCanvas) ground.colorCanvas = document.createElement('canvas');
        var cv = ground.colorCanvas;
        var dpr2 = Math.min(window.devicePixelRatio || 1, 2);
        var cw = Math.max(1, Math.round(W * dpr2));
        var ch = Math.max(1, Math.round(H * dpr2));
        if (cv.width !== cw || cv.height !== ch) {
            cv.width = cw;
            cv.height = ch;
        }
        var c = cv.getContext('2d');
        c.setTransform(dpr2, 0, 0, dpr2, 0, 0);
        c.clearRect(0, 0, W, H);
        ground.colorCtx = c;
        var cap = ground.segCap;
        var cell = ground.cell;
        for (var i = 0; i < ground.n; i++) {
            var cnt = ground.segN[i];
            if (!cnt) continue;
            var x = i * cell;
            var prevTop = 0;
            for (var s = 0; s < cnt; s++) {
                var si = i * cap + s;
                var top = ground.segTop[si];
                var ci = ground.segC[si];
                var y0 = H - top;
                var y1 = H - prevTop;
                if (y1 - y0 > 0.03) {
                    c.fillStyle = cols[ci];
                    c.fillRect(x - 0.6, y0, cell + 1.2, (y1 - y0) + 0.4);
                }
                prevTop = top;
            }
            // 最后一层之上（含顶面起伏的余量）铺最后一层的颜色。
            c.fillStyle = cols[ground.segC[i * cap + cnt - 1]];
            c.fillRect(x - 0.6, 0, cell + 1.2, Math.max(0, H - prevTop));
        }
        ground.colorAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        ground.colorDirty = false;
    }

    function drawGroundColors(style) {
        var cols = style.markColors;
        if (!cols || !cols.length || !ground.segN) return;
        if (ground.colorDirty || !ground.colorCanvas) buildGroundColors(style);
        if (!ground.colorCanvas) return;
        ctx.globalAlpha = style.shape === 'confetti' ? 0.92 : 0.98;
        ctx.drawImage(ground.colorCanvas, 0, 0, W, H);
        ctx.globalAlpha = 1;
    }

    function drawGround(dt, dark) {
        if (!ground.h || !ground.n) return;
        var style = GROUND_STYLES[ground.kind];
        if (!style) return;
        groundSettle(dt);
        var any = false;
        for (var i = 0; i < ground.n; i++) {
            if (ground.h[i] > 0.9) { any = true; break; }
        }
        if (!any) return;
        ctx.save();
        ctx.globalAlpha = 1;
        if (!groundPath()) { ctx.restore(); return; }
        var topC = dark && style.darkTop ? style.darkTop : style.top;
        var botC = dark && style.darkBottom ? style.darkBottom : style.bottom;
        var rimC = dark && style.darkRim ? style.darkRim : style.rim;
        var grad = ctx.createLinearGradient(0, H - ground.maxH, 0, H);
        grad.addColorStop(0, topC);
        grad.addColorStop(1, botC);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.save();
        ctx.clip();
        if (style.markColors && (style.shape === 'candy' || style.shape === 'confetti')) {
            drawGroundColors(style);
        }
        drawGroundMarks(style);
        ctx.restore();
        // 顶面亮边只描有堆积的一段：没有堆积的地方断开，避免拉出整条直线。
        var step = Math.max(2, Math.round(ground.cell / 2));
        ctx.beginPath();
        var penDown = false;
        for (var x = -6; x <= W + 6; x += step) {
            var y = H - groundHeightAt(x);
            if (H - y < 0.7) {
                penDown = false;
                continue;
            }
            if (!penDown) { ctx.moveTo(x, y + 0.5); penDown = true; }
            else ctx.lineTo(x, y + 0.5);
        }
        ctx.strokeStyle = rimC;
        ctx.lineWidth = 1.2;
        ctx.lineCap = 'round';
        ctx.stroke();
        if (ground.kind === 'rain') drawGroundRipples(dark);
        ctx.restore();
    }

    if (location.search.indexOf('fxdebug') >= 0) {
        window.__fxGround = {
            reset: resetGround,
            deposit: groundDeposit,
            settle: groundSettle,
            heightAt: groundHeightAt,
            draw: drawGround,
            state: ground
        };
    }

    function drawSnow(dt, dark) {        var sprite = dark ? snowDarkSprite : snowLightSprite;
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.y += p.vy * dt;
            p.phase += p.freq * dt;
            p.rot += p.vr * dt;
            var x = p.x + Math.sin(p.phase) * p.sway;
            if (p.y > H - groundHeightAt(x) - 2) {
                groundDeposit(x, 0.18);
                p.y = -10;
                p.x = rand(-30, W + 30);
                continue;
            }
            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            var size = p.r * 7.8;
            ctx.save();
            ctx.translate(x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = alpha;
            if (!drawCustomSpriteAt(0, 0, size * 1.8, 0, alpha)) {
                ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
            }
            ctx.restore();
        }
        ctx.globalAlpha = 1;
    }

    function drawSakura(dt) {
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += 1.6 * dt;
            p.x += (p.vx + Math.sin(p.phase) * 14) * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            if (p.y > H - groundHeightAt(p.x) - 2) {
                groundDeposit(p.x, 0.7);
                p.y = -12;
                p.x = rand(-30, W + 30);
                continue;
            }
            if (p.x < -30) p.x = W + 20;
            else if (p.x > W + 30) p.x = -20;

            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            drawPetal(p, alpha);
        }
    }

    function drawPetal(p, alpha) {
        var size = p.s * 2.3;
        if (drawCustomSpriteAt(p.x, p.y, size * 1.6, p.rot, alpha)) return;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(0.55 + 0.45 * Math.abs(Math.sin(p.phase)), 1);
        ctx.globalAlpha = alpha;
        ctx.drawImage(petalSprites[p.sprite], -size / 2, -size / 2, size, size);
        ctx.restore();
    }

    function drawRain(dt, dark) {
        var rgb = dark ? '178, 208, 242' : '92, 126, 168';
        ctx.lineCap = 'round';
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.x < -60) p.x = W + 40;
            if (p.y > H - groundHeightAt(p.x)) {
                groundRipple(p.x);
                groundDeposit(p.x, 0.15);
                p.y = -24;
                p.x = rand(-40, W + 40);
                continue;
            }
            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            if (drawCustomSpriteAt(p.x, p.y, Math.max(24, p.len * 2.2), Math.atan2(p.vy, p.vx), alpha)) continue;
            var tx = p.x - p.vx * (p.len / p.vy);
            var ty = p.y - p.len;
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = 'rgb(' + rgb + ')';
            ctx.lineWidth = p.w;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
        }
    }

    /** 超细蓝白电弧：约 3px 主线 + 宽柔光；整页会随电弧白闪/压暗。 */
    function makeLightningBolt() {
        var x = rand(W * 0.16, W * 0.84);
        var top = -50;
        var bottom = rand(H * 0.55, H * 0.96);
        var steps = 4 + Math.floor(rand(0, 2));
        var pts = [{ x: x, y: top - rand(10, 50) }];
        var dir = Math.random() < 0.5 ? -1 : 1;
        var dy = (bottom - top) / steps;
        for (var i = 1; i <= steps; i++) {
            dir = -dir;
            x += dir * rand(70, 130);
            x = Math.max(W * 0.045, Math.min(W * 0.955, x));
            pts.push({
                x: x,
                y: top + dy * i + rand(-18, 18)
            });
        }
        var branches = [];
        var bn = 3 + Math.floor(rand(0, 2));
        for (var b = 0; b < bn; b++) {
            var idx = b === 0 ? pts.length - 2 : 1 + Math.floor(rand(0, Math.max(1, steps - 2)));
            var p0 = pts[Math.min(idx, pts.length - 2)];
            var bx = p0.x;
            var by = p0.y;
            var bd = Math.random() < 0.5 ? -1 : 1;
            var bp = [{ x: bx, y: by }];
            bx += bd * rand(40, 78);
            by += rand(-18, 54);
            bp.push({ x: bx, y: by });
            bx += bd * rand(28, 58);
            by += rand(15, 55);
            bp.push({ x: bx, y: by });
            branches.push(bp);
        }
        var scale = Math.max(0.78, Math.min(1.15, W / 1440));
        return {
            pts: pts,
            branches: branches,
            x0: pts[0].x,
            width: rand(2.6, 3.8) * scale,
            life: 0,
            ttl: rand(0.55, 0.85),
            seed: rand(0, 10)
        };
    }

    function strokeLightningSingle(pts, width, color) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, width);
        ctx.stroke();
    }

    /** 在折线末端补一个尖角，避免主干和分叉都像圆头水管。 */
    function fillLightningTip(pts, width, color) {
        var end = pts[pts.length - 1];
        var prev = pts[pts.length - 2];
        var dx = end.x - prev.x;
        var dy = end.y - prev.y;
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        var ux = dx / len;
        var uy = dy / len;
        var nx = -uy;
        var ny = ux;
        var half = width / 2;
        var tip = { x: end.x + ux * width * 1.35, y: end.y + uy * width * 1.35 };
        ctx.beginPath();
        ctx.moveTo(end.x + nx * half, end.y + ny * half);
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(end.x - nx * half, end.y - ny * half);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
    }

    function drawLightningBolt(bolt, dark) {
        var main = { pts: bolt.pts, w: bolt.width };
        // 初版辉光：细蓝白电弧 + 外层柔光，分叉很细、半透明，不做粗白纸片。
        ctx.save();
        ctx.shadowColor = dark ? 'rgba(90, 190, 255, .80)' : 'rgba(70, 150, 230, .62)';
        ctx.shadowBlur = dark ? 22 : 17;
        ctx.globalAlpha = 0.40;
        strokeLightningSingle(main.pts, main.w * 3.4, dark ? 'rgba(100, 200, 255, .70)' : 'rgba(85, 165, 235, .62)');
        for (var g = 0; g < bolt.branches.length; g++) {
            ctx.globalAlpha = 0.17;
            strokeLightningSingle(bolt.branches[g], main.w * 1.05, dark ? 'rgba(110, 205, 255, .64)' : 'rgba(90, 170, 235, .56)');
        }
        ctx.restore();

        ctx.globalAlpha = 1;
        // 先画细分支，再画主干：主干白芯盖住分支根部，接点不会出现亮斑。
        for (var b = 0; b < bolt.branches.length; b++) {
            ctx.globalAlpha = 0.64;
            strokeLightningSingle(bolt.branches[b], main.w * 0.56, 'rgba(214, 238, 255, .92)');
            fillLightningTip(bolt.branches[b], main.w * 0.56, 'rgba(214, 238, 255, .92)');
        }
        ctx.globalAlpha = 1;
        strokeLightningSingle(main.pts, main.w, 'rgba(224, 244, 255, .98)');
        fillLightningTip(main.pts, main.w, 'rgba(224, 244, 255, .98)');
        // 电弧白芯。
        strokeLightningSingle(main.pts, main.w * 0.38, 'rgba(255, 255, 255, .96)');
        ctx.globalAlpha = 1;
    }

    function drawLightning(dt, dark) {
        lightningTimer -= dt;
        if (lightningTimer <= 0) {
            if (lightningBolts.length < 2) {
                var firstBolt = makeLightningBolt();
                lightningBolts.push(firstBolt);
                // 第二根尽量落在画面另一侧，避免两根电弧叠成菱形/拼接感。
                if (Math.random() < 0.7 && lightningBolts.length < 2) {
                    for (var tries = 0; tries < 4; tries++) {
                        var nextBolt = makeLightningBolt();
                        if (Math.abs(nextBolt.x0 - firstBolt.x0) > W * 0.28) {
                            lightningBolts.push(nextBolt);
                            break;
                        }
                    }
                }
            }
            lightningFlash = { life: 0, ttl: rand(0.23, 0.34) };
            lightningTimer = rand(2.1, 4.2) / Math.max(0.55, densityFactor);
        }
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // 整页闪烁：先白闪、再压暗、再短促复闪，最后淡出；闪电画在覆盖层之上。
        if (lightningFlash) {
            lightningFlash.life += dt;
            var fu = lightningFlash.life / lightningFlash.ttl;
            if (fu >= 1) {
                lightningFlash = null;
            } else {
                var fa = 0;
                var fc = '255, 255, 255';
                if (fu < 0.18) fa = 0.14;
                else if (fu < 0.42) { fa = 0.26 * (1 - (fu - 0.18) / 0.24); fc = '0, 0, 0'; }
                else if (fu < 0.52) fa = 0.11;
                else if (fu < 0.80) { fa = 0.11 * (1 - (fu - 0.52) / 0.28); fc = '0, 0, 0'; }
                if (fa > 0.005) {
                    ctx.globalAlpha = fa;
                    ctx.fillStyle = 'rgba(' + fc + ', 1)';
                    ctx.fillRect(0, 0, W, H);
                    ctx.globalAlpha = 1;
                }
            }
        }
        for (var i = lightningBolts.length - 1; i >= 0; i--) {            var p = lightningBolts[i];
            p.life += dt;
            if (p.life >= p.ttl) {
                lightningBolts.splice(i, 1);
                continue;
            }
            var lifeT = p.life / p.ttl;
            var alpha = 1;
            if (lifeT < 0.05) alpha = lifeT / 0.05;
            if (lifeT > 0.88) alpha *= (1 - lifeT) / 0.12;
            if (alpha <= 0.01) continue;
            ctx.globalAlpha = Math.max(0, alpha);
            drawLightningBolt(p, dark);
        }
        ctx.restore();
    }

    function drawMeteors(dt, dark) {
        meteorTimer -= dt;
        if (meteorTimer <= 0) {
            if (meteors.length < 12) spawnMeteor(false);
            meteorTimer = rand(0.35, 0.95);
        }

        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        ctx.globalAlpha = 1;
        ctx.lineCap = 'round';
        for (var i = meteors.length - 1; i >= 0; i--) {
            var p = meteors[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.life += dt;
            if (p.life > 4 || p.y > H + p.len || p.x < -p.len * 2) {
                meteors.splice(i, 1);
                continue;
            }
            var speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1;
            var ux = p.vx / speed;
            var uy = p.vy / speed;
            var tx = p.x - ux * p.len;
            var ty = p.y - uy * p.len;
            var alpha = fadeAt(p.y) * Math.min(1, p.life / 0.18);
            if (alpha <= 0.01) continue;

            var grad = ctx.createLinearGradient(p.x, p.y, tx, ty);
            if (dark) {
                grad.addColorStop(0, 'rgba(255,255,255,' + (0.98 * alpha).toFixed(3) + ')');
                grad.addColorStop(0.25, 'rgba(196,226,255,' + (0.68 * alpha).toFixed(3) + ')');
                grad.addColorStop(1, 'rgba(120,180,255,0)');
            } else {
                grad.addColorStop(0, 'rgba(58,108,180,' + (0.95 * alpha).toFixed(3) + ')');
                grad.addColorStop(0.25, 'rgba(96,146,210,' + (0.66 * alpha).toFixed(3) + ')');
                grad.addColorStop(1, 'rgba(110,160,220,0)');
            }
            ctx.strokeStyle = grad;

            // 外层柔光 → 内层实线，避免流星看起来像一根细铅笔线。
            ctx.globalAlpha = alpha * 0.3;
            ctx.lineWidth = p.width * 3.4;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();

            ctx.globalAlpha = 1;
            ctx.lineWidth = p.width;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();

            var gs = 36;
            ctx.globalAlpha = alpha * 0.95;
            // 自定义主特效：尾巴已经画好，只把流星头部换成用户图片。
            if (!drawCustomSpriteAt(p.x, p.y, Math.max(48, p.width * 22), Math.atan2(p.vy, p.vx), alpha)) {
                ctx.drawImage(dark ? glowSprite : meteorLightSprite, p.x - gs / 2, p.y - gs / 2, gs, gs);
            }
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
    }

    function drawDandelion(dt, dark) {
        var sprite = dark ? dandelionDark : dandelionLight;
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += p.freq * dt;
            p.x += (p.vx + Math.sin(p.phase) * p.sway * 0.55) * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            if (p.rot > DANDELION_MAX_TILT) {
                p.rot = DANDELION_MAX_TILT;
                p.vr = -Math.abs(p.vr || 0.08);
            } else if (p.rot < -DANDELION_MAX_TILT) {
                p.rot = -DANDELION_MAX_TILT;
                p.vr = Math.abs(p.vr || 0.08);
            }
            if (p.y > H - groundHeightAt(p.x) - 3) {
                groundDeposit(p.x, 0.55);
                p.y = -24;
                p.x = rand(-30, W + 30);
                continue;
            }
            if (p.x > W + 40) p.x = -30;
            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            var size = p.s * 2.9;
            if (drawCustomSpriteAt(p.x, p.y, size, p.rot, alpha)) continue;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = alpha;
            ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
            ctx.restore();
        }
    }

    function drawLeafFall(dt, sprites, sizeFactor) {
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += 1.5 * dt;
            p.x += (p.vx + Math.sin(p.phase) * 11) * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            if (p.y > H - groundHeightAt(p.x) - 2) {
                groundDeposit(p.x, 1.0);
                p.y = -24;
                p.x = rand(-30, W + 30);
                continue;
            }
            if (p.x < -40) p.x = W + 25;
            else if (p.x > W + 40) p.x = -25;
            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            var size = p.s * sizeFactor;
            if (drawCustomSpriteAt(p.x, p.y, size, p.rot, alpha)) continue;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.scale(0.5 + 0.5 * Math.abs(Math.sin(p.phase)), 1);
            ctx.globalAlpha = alpha;
            ctx.drawImage(sprites[p.sprite], -size / 2, -size / 2, size, size);
            ctx.restore();
        }
    }

    function drawCandy(dt) {
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += 1.2 * dt;
            p.x += (p.vx + Math.sin(p.phase) * p.sway * 0.35) * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            if (p.y > H - groundHeightAt(p.x) - 2) {
                groundDeposit(p.x, 1.0);
                p.y = -24;
                p.x = rand(-30, W + 30);
                continue;
            }
            if (p.x < -40) p.x = W + 25;
            else if (p.x > W + 40) p.x = -25;
            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            // 糖纸圆形糖画在画布中心更“瘦”，稍微放大一点，和 J 型糖棍混在一起才不被压住。
            var size = p.s * (p.sprite % 2 ? 4.15 : 3.6);
            if (drawCustomSpriteAt(p.x, p.y, size, p.rot, alpha)) continue;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = alpha;
            ctx.drawImage(candySprites[p.sprite], -size / 2, -size / 2, size, size);
            ctx.restore();
        }
    }

    function drawHeart(dt) {
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += p.freq * dt;
            p.x += (p.vx + Math.sin(p.phase) * p.sway * 0.34) * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            // 和气泡一样向上飘：从底部重新进入，而不是上下翻转后往下落。
            if (p.y < -30) {
                p.y = H + rand(10, 50);
                p.x = rand(-30, W + 30);
            }
            if (p.x < -40) p.x = W + 25;
            else if (p.x > W + 40) p.x = -25;
            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            var size = p.s * 2.6;
            if (drawCustomSpriteAt(p.x, p.y, size, p.rot, alpha)) continue;
            var pulse = 0.93 + 0.07 * Math.sin(p.phase * 2.2);
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.scale(pulse, pulse);
            ctx.globalAlpha = alpha;
            ctx.drawImage(heartSprites[p.sprite], -size / 2, -size / 2, size, size);
            ctx.restore();
        }
    }

    /** 荧光蝴蝶横飞：侧视拍翅，固定蓝绿荧光，尺寸约为旧版一半。 */
    function drawButterfly(dt, dark) {
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.x += p.vx * dt;
            p.phase += p.freq * dt;
            if (p.x < -45) {
                p.x = W + 45;
                p.baseY = rand(H * 0.08, H * 0.62);
            } else if (p.x > W + 45) {
                p.x = -45;
                p.baseY = rand(H * 0.08, H * 0.62);
            }
            var y = p.baseY + Math.sin(p.phase) * p.sway;
            var alpha = p.a * fadeAt(y) * (0.62 + 0.38 * Math.sin(p.phase * 2.6) * Math.sin(p.phase * 2.6));
            if (alpha <= 0.01) continue;
            var w = p.s * 3.2;
            var h = w * (84 / 104);
            var frame = butterflySprites[Math.abs(Math.floor(p.phase * 24)) % 3];
            // 淡淡的方向拖尾，颜色与翅膀一致。
            ctx.globalAlpha = alpha * 0.12;
            ctx.strokeStyle = BUTTERFLY_TRAIL;
            ctx.lineWidth = Math.max(1, p.s * 0.26);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p.x - p.vx * 0.06, y - Math.cos(p.phase) * p.sway * 0.12);
            ctx.lineTo(p.x, y);
            ctx.stroke();
            ctx.globalAlpha = alpha;
            if (drawCustomSpriteAt(p.x, y, w, Math.sin(p.phase) * 0.04, alpha, p.vx > 0)) continue;
            ctx.save();
            ctx.translate(p.x, y);
            ctx.rotate(Math.sin(p.phase) * 0.04);
            // 贴图头朝左；向右飞时水平翻转。
            ctx.scale(p.vx > 0 ? -1 : 1, 1);
            ctx.drawImage(frame, -w / 2, -h / 2, w, h);
            ctx.restore();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
    }

    /** 为一只蝙蝠安排一条一次性的斜飞路径：从边缘/随机位置进入，朝另一个边缘飞出。
     *  z0/z1 控制从小到大的景深；飞到画面外后由 drawBat 重新调用本函数，不再循环绕回。 */
    function spawnBat(p, initial) {
        p.phase = rand(0, Math.PI * 2);
        p.freq = rand(1.5, 3.2);
        p.sway = rand(7, 18);
        p.a = rand(0.78, 1.0);
        p.s = rand(10, 17);
        p.ttl = rand(8, 13);
        var sx, sy, ex, ey;
        var mode = Math.floor(rand(0, 5));
        if (mode === 0) {
            // 左上 -> 右边中间
            sx = -W * 0.08;
            sy = rand(H * 0.04, H * 0.22);
            ex = W * 1.10;
            ey = rand(H * 0.36, H * 0.62);
        } else if (mode === 1) {
            // 右边中间 -> 左上
            sx = W * 1.08;
            sy = rand(H * 0.34, H * 0.64);
            ex = -W * 0.10;
            ey = rand(-H * 0.06, H * 0.16);
        } else if (mode === 2) {
            // 下方 -> 上方
            sx = rand(W * 0.10, W * 0.90);
            sy = H * 1.08;
            ex = rand(W * 0.04, W * 0.96);
            ey = -H * 0.12;
        } else if (mode === 3) {
            // 上方 -> 下方
            sx = rand(W * 0.08, W * 0.92);
            sy = -H * 0.08;
            ex = rand(W * 0.04, W * 0.96);
            ey = H * 1.08;
        } else {
            // 画面随机位置 -> 随机边缘
            sx = rand(W * 0.14, W * 0.86);
            sy = rand(H * 0.16, H * 0.60);
            var edge = Math.floor(rand(0, 4));
            if (edge === 0) {
                ex = -W * 0.10;
                ey = rand(0, H);
            } else if (edge === 1) {
                ex = W * 1.10;
                ey = rand(0, H);
            } else if (edge === 2) {
                ex = rand(0, W);
                ey = -H * 0.10;
            } else {
                ex = rand(0, W);
                ey = H * 1.10;
            }
        }
        p.sx = sx;
        p.sy = sy;
        p.ex = ex;
        p.ey = ey;
        p.x = sx;
        p.y = sy;
        p.vx = (ex - sx) / p.ttl;
        p.vy = (ey - sy) / p.ttl;
        p.facing = Math.abs(p.vx) > 8 ? (p.vx < 0 ? -1 : 1) : (Math.random() < 0.5 ? -1 : 1);
        p.z0 = rand(0.22, 0.34);
        p.z1 = rand(1.05, 1.35);
        // 首屏的蝙蝠可以已经飞了一小段，但仍然处于很小的尺寸；之后重生都从 0 开始。
        p.life = initial ? rand(0, 1.4) : 0;
        p.x += p.vx * p.life;
        p.y += p.vy * p.life;
    }

    /** 蝙蝠斜飞：按一次性路径穿屏，生命期内由小变大，飞出画面后从另一条路径重生。 */
    function drawBat(dt, dark) {
        var frames = dark ? batFramesDark : batFramesLight;
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.life += dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.phase += p.freq * dt;
            // 到寿命或飞出画面（留一点余量让翼尖完全离开）就重生，不再反弹绕回。
            if (p.life >= p.ttl || p.x < -90 || p.x > W + 90 || p.y < -90 || p.y > H + 90) {
                spawnBat(p, false);
            }
            var y = p.y + Math.sin(p.phase) * p.sway * 0.22;
            var alpha = p.a * Math.min(1, p.life / 0.55) * fadeAt(y);
            if (alpha <= 0.01) continue;
            var frame = frames[Math.abs(Math.floor(p.phase * 4.2)) % 4];
            var t = Math.min(1, p.life / p.ttl);
            // 生命前期小，越飞越近；pow 让前段保持小、后段自然放大。
            var z = p.z0 + (p.z1 - p.z0) * Math.pow(t, 0.78);
            var size = p.s * 2.9 * z;
            var h = size * (150 / 160);
            var angle = Math.atan2(p.vy, Math.abs(p.vx)) * 0.22;
            ctx.save();
            ctx.translate(p.x, y);
            ctx.rotate(angle + Math.sin(p.phase) * 0.04);
            ctx.scale(p.facing || 1, 1);
            ctx.globalAlpha = alpha;
            ctx.drawImage(frame, -size / 2, -h / 2, size, h);
            ctx.restore();
        }
    }

    /** 幽灵横飘：侧视幽灵向左/右穿屏，上下轻微漂移；暗色主题下有一圈幽光。 */
    function drawGhost(dt, dark) {
        var frames = dark ? ghostFramesDark : ghostFramesLight;
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.x += p.vx * dt;
            p.baseY += p.vy * dt;
            p.phase += p.freq * dt;
            if (typeof p.alphaPhase !== 'number') p.alphaPhase = rand(0, Math.PI * 2);
            if (typeof p.alphaSpeed !== 'number') p.alphaSpeed = rand(0.35, 0.72);
            p.alphaPhase += p.alphaSpeed * dt;
            if (p.baseY < H * 0.08) {
                p.baseY = H * 0.08;
                p.vy = Math.abs(p.vy);
            } else if (p.baseY > H * 0.68) {
                p.baseY = H * 0.68;
                p.vy = -Math.abs(p.vy);
            }
            if (p.x < -60) {
                p.x = W + 60;
                p.baseY = rand(H * 0.10, H * 0.70);
            } else if (p.x > W + 60) {
                p.x = -60;
                p.baseY = rand(H * 0.10, H * 0.70);
            }
            var y = p.baseY + Math.sin(p.phase) * p.sway;
            var breathe = 0.70 + 0.30 * (0.5 + 0.5 * Math.sin(p.alphaPhase));
            var alpha = p.a * Math.min(1, fadeAt(y) * 1.35) * breathe;
            if (alpha <= 0.01) continue;
            var w = Math.min(p.s * 10.4, W * 0.17);
            var h = w * (150 / 180);
            var frameIndex = Math.abs(Math.floor(p.phase * 4.6));
            var frame = frames[p.vx < 0 ? (frames.length - (frameIndex % frames.length)) % frames.length : frameIndex % frames.length];
            if (drawCustomSpriteAt(p.x, y, w, Math.sin(p.phase) * 0.035, alpha, p.vx < 0)) continue;
            ctx.save();
            ctx.translate(p.x, y);
            ctx.rotate(Math.sin(p.phase) * 0.035);
            ctx.scale(p.vx < 0 ? -1 : 1, 1);
            ctx.globalAlpha = alpha;
            ctx.drawImage(frame, -w / 2, -h / 2, w, h);
            // 眼睛不烘焙进帧里，才能让每只幽灵在自己的生命周期内保持随机眼型。
            ctx.save();
            ctx.translate(-w / 2, -h / 2);
            ctx.scale(w / 180, h / 150);
            ctx.globalCompositeOperation = 'source-over';
            drawGhostEyes(ctx, ghostEyeType(p.eyeLeft), ghostEyeType(p.eyeRight), dark);
            ctx.restore();
            ctx.restore();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
    }

    /** 海鸥：白色极简剪影横飞，四帧扇动翅膀，和海边的原画呼应。 */
    function drawGull(dt, dark) {
        var frames = dark ? gullFramesDark : gullFramesLight;
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.x += p.vx * dt;
            p.baseY += p.vy * dt;
            p.phase += p.freq * dt;
            if (p.baseY < H * 0.06) {
                p.baseY = H * 0.06;
                p.vy = Math.abs(p.vy);
            } else if (p.baseY > H * 0.66) {
                p.baseY = H * 0.66;
                p.vy = -Math.abs(p.vy);
            }
            if (p.x < -55) {
                p.x = W + 55;
                p.baseY = rand(H * 0.12, H * 0.56);
            } else if (p.x > W + 55) {
                p.x = -55;
                p.baseY = rand(H * 0.12, H * 0.56);
            }
            var y = p.baseY + Math.sin(p.phase) * p.sway;
            var alpha = p.a * fadeAt(y);
            if (alpha <= 0.01) continue;
            var w = Math.min(p.s * 9.8, W * 0.12);
            var h = w * (88 / 128);
            var frame = frames[Math.abs(Math.floor(p.phase * 4.4)) % 4];
            if (drawCustomSpriteAt(p.x, y, w, Math.sin(p.phase) * 0.06 + p.vy * 0.001 * (p.vx < 0 ? 1 : -1), alpha, p.vx < 0)) continue;
            ctx.save();
            ctx.translate(p.x, y);
            ctx.rotate(Math.sin(p.phase) * 0.06 + p.vy * 0.001 * (p.vx < 0 ? 1 : -1));
            ctx.scale(p.vx < 0 ? -1 : 1, 1);
            ctx.globalAlpha = alpha;
            ctx.drawImage(frame, -w / 2, -h / 2, w, h);
            ctx.restore();
        }
    }

    /** 命中测试：把视口坐标换算回画布逻辑坐标，找出被双击的巨型蜘蛛。 */
    function findGiantAt(clientX, clientY) {
        if (!running || current !== 'spider' || !canvas || !W || !H) return null;
        var rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        var x = (clientX - rect.left) * (W / rect.width);
        var y = (clientY - rect.top) * (H / rect.height);
        for (var i = items.length - 1; i >= 0; i--) {
            var p = items[i];
            if (!p.isGiant || p.bursting || p.state === 'wait') continue;
            var r = Math.max(28, p.s * 1.6);
            var dx = x - p.x;
            var dy = y - p.y;
            if (dx * dx + dy * dy <= r * r) return p;
        }
        return null;
    }

    /** 巨型蜘蛛彩蛋：在当前位置向下半圆随机方向爆出小蜘蛛；默认密度下 100 只。
     *  下落阶段保持不透明，落到页面底部后分向左右两侧爬走，爬出画面即消失。 */
    function burstGiantSpider(giant) {
        if (!giant || giant.bursting) return;
        var count = Math.max(12, Math.round(100 * densityFactor));
        var cx = giant.x;
        var cy = Math.max(0, giant.y);
        for (var i = 0; i < count; i++) {
            var angle = rand(0.06, Math.PI - 0.06);
            var speed = rand(48, 145);
            spiderBabies.push({
                x: cx + rand(-giant.s * 0.22, giant.s * 0.22),
                y: cy + rand(-giant.s * 0.12, giant.s * 0.28),
                vx: Math.cos(angle) * speed * rand(0.65, 1.0),
                vy: Math.sin(angle) * speed * rand(0.72, 1.0) + rand(-8, 8),
                rot: rand(-Math.PI, Math.PI),
                spin: rand(-5, 5),
                s: SPIDER_MIN_SIZE / 2,
                state: 'fall',
                life: 0,
                ttl: rand(14, 18),
                groundY: H - rand(10, 22),
                // 左右各一半，落地后一定同时向两边散开，不会因为巨型蜘蛛在某侧就全挤向同一边。
                dir: i % 2 === 0 ? -1 : 1,
                gait: rand(0, Math.PI * 2),
                crawlSpeed: rand(55, 105)
            });
        }
        // 巨型蜘蛛完成彩蛋后隐身，避免同一只被反复触发；等下一次密度重播种再按 5% 概率出现。
        giant.bursting = true;
        giant.state = 'wait';
        giant.timer = 9999;
        giant.y = -999;
        giantTapAt = 0;
    }

    function drawSpiderBabies(dt) {
        if (!spiderBabies.length) return;
        var ink = 'rgba(15, 12, 17, .97)';
        var legInk = 'rgba(24, 19, 27, .94)';
        var alive = [];
        for (var i = 0; i < spiderBabies.length; i++) {
            var p = spiderBabies[i];
            p.life += dt;

            if (p.state === 'fall') {
                // 比旧版慢很多的下落：重力更小、终端速度更低，保留爆开时的横向散开。
                p.vy = Math.min(175, p.vy + 190 * dt);
                p.vx *= Math.max(0.72, 1 - 0.42 * dt);
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.rot += p.spin * dt;
                if (p.y >= p.groundY) {
                    p.y = p.groundY;
                    p.vy = 0;
                    p.state = 'crawl';
                    p.rot = 0;
                    p.gait = rand(0, Math.PI * 2);
                }
                if (p.life >= p.ttl) continue;
            } else {
                // 落地后竖起身子，向最近的左边或右边爬走；完全越过画布边缘就移除。
                p.x += p.dir * p.crawlSpeed * dt;
                p.gait += dt * (5.2 + p.crawlSpeed * 0.07);
                p.y = p.groundY + Math.sin(p.gait * 1.15) * 0.7;
                if (p.x < -p.s * 2.2 || p.x > W + p.s * 2.2) continue;
            }

            var s = p.s;
            var crawl = p.state === 'crawl';
            ctx.save();
            ctx.translate(p.x, p.y);
            // 落地后头朝爬行方向：向右爬转 +90°，向左爬转 -90°；下落时保留翻滚角。
            ctx.rotate(crawl ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : p.rot);
            ctx.globalAlpha = 1;
            var bodyY = s * 0.12 + (crawl ? Math.sin(p.gait * 1.15) * 0.35 : 0);
            // 腿只画在身体轮廓外，避免半透明时腿根透进肚子。
            ctx.save();
            ctx.beginPath();
            ctx.rect(-s * 2.2, -s * 2.2, s * 4.4, s * 4.4);
            ctx.ellipse(0, bodyY, s * 0.55, s * 0.68, 0, 0, Math.PI * 2, true);
            ctx.clip('evenodd');
            ctx.beginPath();
            ctx.rect(-s * 2.2, -s * 2.2, s * 4.4, s * 4.4);
            ctx.arc(0, -s * 0.56, s * 0.4, 0, Math.PI * 2, true);
            ctx.clip('evenodd');
            ctx.strokeStyle = legInk;
            ctx.lineWidth = Math.max(0.55, s * 0.16);
            ctx.lineCap = 'round';
            for (var side = -1; side <= 1; side += 2) {
                for (var j = 0; j < 4; j++) {
                    var ay = -s * 0.52 + j * s * 0.46;
                    // 爬行时八条腿交替摆动；下落时保持放射状，像一个翻滚的小影子。
                    var swing = crawl ? Math.sin(p.gait + j * 1.35 + (side > 0 ? Math.PI : 0)) * s * 0.24 : 0;
                    ctx.beginPath();
                    ctx.moveTo(side * s * 0.2, s * 0.02);
                    ctx.quadraticCurveTo(
                        side * s * 0.9 + swing * 0.35,
                        ay - s * 0.28 + swing * 0.18,
                        side * s * (1.28 + j * 0.03) + swing,
                        ay + swing * 0.3
                    );
                    ctx.stroke();
                }
            }
            ctx.restore();
            ctx.fillStyle = ink;
            // 同一条路径一次填充，避免腹部在头部里二次叠色。
            ctx.beginPath();
            ctx.ellipse(0, bodyY, s * 0.55, s * 0.68, 0, 0, Math.PI * 2);
            ctx.arc(0, -s * 0.56, s * 0.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255, 76, 92, .95)';
            ctx.beginPath();
            ctx.arc(-s * 0.14, -s * 0.62, Math.max(0.5, s * 0.09), 0, Math.PI * 2);
            ctx.arc(s * 0.14, -s * 0.62, Math.max(0.5, s * 0.09), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            alive.push(p);
        }
        spiderBabies = alive;
    }

    /** 双击巨型蜘蛛：第一次 pointerdown 先挡住底下的页面点击，第二次在 520ms 内触发彩蛋。 */
    function onGiantPointerDown(event) {
        if (!running || current !== 'spider') return;
        if (event.button !== undefined && event.button !== 0) return;
        var giant = findGiantAt(event.clientX, event.clientY);
        if (!giant) {
            giantTapAt = 0;
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        var now = Date.now();
        suppressGiantClick = true;
        suppressGiantClickUntil = now + 450;
        if (giantTapAt && now - giantTapAt < 520) {
            giantTapAt = 0;
            burstGiantSpider(giant);
        } else {
            giantTapAt = now;
        }
    }

    function onGiantClick(event) {
        if (!suppressGiantClick) return;
        if (Date.now() > suppressGiantClickUntil) {
            suppressGiantClick = false;
            return;
        }
        suppressGiantClick = false;
        event.preventDefault();
        event.stopPropagation();
    }

    /** 蜘蛛：从视口最顶端直接吊丝坠落约 1/3 屏高 → 慢慢爬回顶部消失。 */
    function drawSpiders(dt, dark) {
        var thread = dark ? 'rgba(220,225,240,.3)' : 'rgba(92,100,112,.44)';
        // 日间/夜间都是黑色蜘蛛，只靠红色眼睛和背景拉开对比。
        var ink = 'rgba(15, 12, 17, .97)';
        var legInk = 'rgba(24, 19, 27, .94)';
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            if (p.state === 'wait') {
                p.timer -= dt;
                if (p.timer <= 0) resetSpider(p);
                continue;
            }
            p.phase += dt * 0.85;
            // 步频跟着本只蜘蛛的爬速变化，慢蜘蛛腿慢、快蜘蛛腿快。
            p.gait += dt * (p.state === 'crawl' ? (5.0 + p.crawlSpeed * 0.075) : 2.0);
            if (p.state === 'drop') {
                p.vy += 1900 * dt;
                p.y += p.vy * dt;
                if (p.y >= p.targetY) {
                    p.y = p.targetY;
                    p.state = 'crawl';
                }
            } else if (p.state === 'crawl') {
                p.y -= p.crawlSpeed * dt;
                p.x += Math.sin(p.phase) * 2.5 * dt;
                if (p.y < -20) {
                    p.state = 'wait';
                    p.timer = rand(2.4, 5.2);
                    p.y = -40;
                }
            }
            if (p.state === 'wait') continue;
            var alpha = fadeAt(p.y);
            if (alpha <= 0.01) continue;
            var s = p.s;
            var crawl = p.state === 'crawl';
            var bodyBob = crawl ? Math.sin(p.gait * 2) * s * 0.04 : 0;
            ctx.save();
            ctx.globalAlpha = alpha * 0.9;
            ctx.strokeStyle = thread;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(p.x, 0);
            // 倒吊：丝线连到朝上的尾部（旋转后腹部的上端），头朝下。
            ctx.lineTo(p.x, Math.max(0, p.y + bodyBob - s * 1.15));
            ctx.stroke();
            // 自定义主特效：丝线已经画好，只把蜘蛛本体换成用户图片。
            if (drawCustomSpriteAt(p.x, p.y + bodyBob, s * 4.8, Math.sin(p.phase) * 0.06, alpha)) {
                ctx.restore();
                continue;
            }
            ctx.globalAlpha = alpha;
            ctx.translate(p.x, p.y + bodyBob);
            // 蜘蛛整体翻转 180°，腹部朝上、头朝下。
            ctx.rotate(Math.PI + Math.sin(p.phase) * 0.06 + (crawl ? Math.sin(p.gait) * 0.018 : 0));

            // 腿只画在身体轮廓外，避免半透明时腿根透进肚子。
            ctx.save();
            ctx.beginPath();
            ctx.rect(-s * 2.6, -s * 2.6, s * 5.2, s * 5.2);
            ctx.ellipse(0, s * 0.18, s * 0.82, s * 1.02, 0, 0, Math.PI * 2, true);
            ctx.clip('evenodd');
            ctx.beginPath();
            ctx.rect(-s * 2.6, -s * 2.6, s * 5.2, s * 5.2);
            ctx.arc(0, -s * 0.72, s * 0.48, 0, Math.PI * 2, true);
            ctx.clip('evenodd');
            ctx.strokeStyle = legInk;
            ctx.lineWidth = 1.2;
            ctx.lineCap = 'round';
            for (var side = -1; side <= 1; side += 2) {
                for (var j = 0; j < 4; j++) {
                    var ay = -s * 0.55 + j * s * 0.52;
                    var bend = s * (0.75 + j * 0.18);
                    var stride = crawl ? Math.sin(p.gait + j * 1.7 + (side > 0 ? Math.PI : 0)) : 0;
                    var lift = crawl ? Math.cos(p.gait + j * 1.7 + (side > 0 ? Math.PI : 0)) * s * 0.16 : 0;
                    ctx.beginPath();
                    ctx.moveTo(side * s * 0.28, -s * 0.05);
                    ctx.quadraticCurveTo(side * s * 0.95 + stride * s * 0.18, ay - s * 0.5 + lift * 0.35, side * (bend + s * 0.65) + stride * s * 0.2, ay + lift);
                    ctx.stroke();
                }
            }
            ctx.restore();
            ctx.fillStyle = ink;
            // 腹部与头部用同一条路径一次填充，重叠处不会二次叠色，
            // 半透明时不会在头部里透出被遮住的腹部。
            ctx.beginPath();
            ctx.ellipse(0, s * 0.18, s * 0.82, s * 1.02, 0, 0, Math.PI * 2);
            ctx.arc(0, -s * 0.72, s * 0.48, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255, 76, 92, .95)';
            ctx.beginPath();
            ctx.arc(-s * 0.18, -s * 0.8, Math.max(0.8, s * 0.1), 0, Math.PI * 2);
            ctx.arc(s * 0.18, -s * 0.8, Math.max(0.8, s * 0.1), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
        drawSpiderBabies(dt);
        ctx.globalAlpha = 1;
    }

    function spawnBubblePop(x, y, size, alpha) {
        var bits = [];
        var n = 10 + ((Math.random() * 4) | 0);
        for (var i = 0; i < n; i++) {
            bits.push({ ang: rand(0, Math.PI * 2), sp: rand(26, 82), r: rand(1.0, 2.7) });
        }
        bubblePops.push({
            x: x,
            y: y,
            life: 0,
            ttl: rand(0.52, 0.72),
            r: size * 0.5,
            alpha: alpha,
            bits: bits
        });
        if (bubblePops.length > 30) bubblePops.shift();
    }

    function drawBubblePops(dt, dark) {
        for (var i = bubblePops.length - 1; i >= 0; i--) {
            var q = bubblePops[i];
            q.life += dt;
            if (q.life >= q.ttl) {
                bubblePops.splice(i, 1);
                continue;
            }
            var t = q.life / q.ttl;
            var fade = 1 - t;
            var rgb = dark ? '205, 238, 255' : '80, 115, 150';
            ctx.save();
            ctx.globalAlpha = fade * q.alpha;
            ctx.strokeStyle = 'rgba(' + rgb + ', .32)';
            ctx.fillStyle = 'rgba(' + rgb + ', .82)';
            ctx.lineCap = 'round';
            for (var j = 0; j < q.bits.length; j++) {
                var b = q.bits[j];
                var dist = q.r * 0.55 + b.sp * t;
                var bx = q.x + Math.cos(b.ang) * dist;
                var by = q.y + Math.sin(b.ang) * dist + 24 * t * t;
                // 水珠沿径向飞出，并拖一小段直线尾迹；不再画闭环，避免像环绕旋转。
                var tail = Math.min(dist, 7 + 16 * (1 - t));
                var start = Math.max(0, dist - tail);
                ctx.lineWidth = b.r * 0.75;
                ctx.beginPath();
                ctx.moveTo(q.x + Math.cos(b.ang) * start, q.y + Math.sin(b.ang) * start + 24 * t * t);
                ctx.lineTo(bx, by);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(bx, by, b.r * (1 - t * 0.4), 0, Math.PI * 2);
                ctx.fill();
            }
            // 爆点中心只留一个短促的亮闪。
            ctx.fillStyle = dark ? 'rgba(235, 250, 255, .9)' : 'rgba(255, 255, 255, .85)';
            ctx.beginPath();
            ctx.arc(q.x, q.y, q.r * 0.30 * (1 - t), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }

    function drawBubbles(dt, dark) {
        var sprite = dark ? bubbleDarkSprite : bubbleLightSprite;
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += p.freq * dt;
            p.y += p.vy * dt;
            p.x += p.vx * dt;
            if (p.x < -40) p.x = W + 30;
            else if (p.x > W + 40) p.x = -30;
            var x = p.x + Math.sin(p.phase) * p.sway;
            var progress = Math.max(0, Math.min(1, 1 - p.y / H));
            var size = p.s * (0.62 + 1.75 * progress);
            var alpha = p.a;
            // 到顶部就炸开：留下扩散水环和水珠，再从底部重新冒出一颗。
            if (p.y <= 40) {
                spawnBubblePop(x, Math.max(6, p.y), size, alpha);
                p.y = H + rand(12, 55);
                p.x = rand(-20, W + 20);
                p.s = rand(5, 18);
                continue;
            }
            if (alpha <= 0.01) continue;
            if (drawCustomSpriteAt(x, p.y, size * 1.8, 0, alpha)) continue;
            ctx.globalAlpha = alpha;
            ctx.drawImage(sprite, x - size / 2, p.y - size / 2, size, size);
        }
        drawBubblePops(dt, dark);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
    }

    function drawConfetti(dt, dark) {
        var palette = dark ? CONFETTI_DARK : CONFETTI_LIGHT;
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += p.spin * dt;
            p.x += (p.vx + Math.sin(p.phase) * 22) * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            if (p.y > H - groundHeightAt(p.x) - 2) {
                groundDeposit(p.x, 1.0);
                p.y = -24;
                p.x = rand(-30, W + 30);
                continue;
            }
            if (p.x < -40) p.x = W + 25;
            else if (p.x > W + 40) p.x = -25;
            var alpha = p.a * fadeAt(p.y);
            if (alpha <= 0.01) continue;
            if (drawCustomSpriteAt(p.x, p.y, p.w * 2.4, p.rot, alpha)) continue;
            var rgba = palette[p.color];
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.scale(0.22 + 0.78 * Math.abs(Math.cos(p.phase)), 1);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = 'rgb(' + rgba[0] + ',' + rgba[1] + ',' + rgba[2] + ')';
            if (p.round) {
                ctx.beginPath();
                ctx.arc(0, 0, p.w * 0.62, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                ctx.globalAlpha = alpha * 0.28;
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(-p.w / 2, -p.h / 2, p.w, Math.max(1, p.h * 0.22));
            }
            ctx.restore();
        }
    }

    function drawFireworks(dt, dark) {
        fireworkTimer -= dt;
        if (fireworkTimer <= 0) {
            if (sparks.length < 300 && fireworkRockets.length < 3) spawnFirework(false);
            fireworkTimer = rand(0.4, 0.9);
        }

        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        var i;

        // 升空阶段：底部发射的烟花主体。自定义主特效只替换这里的光点，爆炸部分不变。
        for (i = fireworkRockets.length - 1; i >= 0; i--) {
            var rocket = fireworkRockets[i];
            rocket.x += rocket.vx * dt;
            rocket.y += rocket.vy * dt;
            rocket.vy += 72 * dt;
            var rocketAlpha = fadeAt(rocket.y);
            if (rocketAlpha <= 0.01) {
                if (rocket.y > H + 20) fireworkRockets.splice(i, 1);
                continue;
            }
            var rc = rocket.color;
            var tailLength = Math.min(105, Math.max(24, -rocket.vy * 0.14));
            ctx.lineCap = 'round';
            ctx.globalAlpha = Math.min(0.36, rocketAlpha * 0.26);
            ctx.strokeStyle = 'rgba(' + rc[0] + ',' + rc[1] + ',' + rc[2] + ',.55)';
            ctx.lineWidth = 10;
            ctx.beginPath();
            ctx.moveTo(rocket.x, rocket.y);
            ctx.lineTo(rocket.x - rocket.vx * 0.18, rocket.y + tailLength);
            ctx.stroke();
            ctx.globalAlpha = Math.min(0.95, rocketAlpha * 0.78);
            ctx.strokeStyle = 'rgba(' + rc[0] + ',' + rc[1] + ',' + rc[2] + ',.92)';
            ctx.lineWidth = 3.4;
            ctx.beginPath();
            ctx.moveTo(rocket.x, rocket.y);
            ctx.lineTo(rocket.x - rocket.vx * 0.18, rocket.y + tailLength);
            ctx.stroke();

            // 光点主体：有自定义图时只画导入图，没有时画原本的彩色光点。
            if (!drawCustomSpriteAt(rocket.x, rocket.y, 64, 0, rocketAlpha)) {
                var rg = ctx.createRadialGradient(rocket.x, rocket.y, 0, rocket.x, rocket.y, 26);
                rg.addColorStop(0, 'rgba(255,255,255,' + (0.98 * rocketAlpha).toFixed(3) + ')');
                rg.addColorStop(0.28, 'rgba(' + rc[0] + ',' + rc[1] + ',' + rc[2] + ',' + (0.88 * rocketAlpha).toFixed(3) + ')');
                rg.addColorStop(1, 'rgba(' + rc[0] + ',' + rc[1] + ',' + rc[2] + ',0)');
                ctx.globalAlpha = 1;
                ctx.fillStyle = rg;
                ctx.beginPath();
                ctx.arc(rocket.x, rocket.y, 26, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = rocketAlpha;
                ctx.fillStyle = 'rgba(255,255,255,.98)';
                ctx.beginPath();
                ctx.arc(rocket.x, rocket.y, 4.2, 0, Math.PI * 2);
                ctx.fill();
            }

            if (rocket.y <= rocket.targetY || rocket.vy >= 0) {
                explodeFirework(rocket.x, rocket.y, rc);
                fireworkRockets.splice(i, 1);
            }
        }
        ctx.globalAlpha = 1;

        for (i = flashes.length - 1; i >= 0; i--) {
            var f = flashes[i];
            f.life += dt;
            if (f.life > f.ttl) {
                flashes.splice(i, 1);
                continue;
            }
            var fa = (1 - f.life / f.ttl) * fadeAt(f.y);
            if (fa <= 0.01) continue;
            var radius = 16 + 44 * (f.life / f.ttl);
            var grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, radius);
            grad.addColorStop(0, 'rgba(' + f.color[0] + ',' + f.color[1] + ',' + f.color[2] + ',' + (fa * (dark ? 0.55 : 0.3)).toFixed(3) + ')');
            grad.addColorStop(1, 'rgba(' + f.color[0] + ',' + f.color[1] + ',' + f.color[2] + ',0)');
            ctx.globalAlpha = 1;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(f.x, f.y, radius, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.lineCap = 'round';
        for (i = sparks.length - 1; i >= 0; i--) {
            var p = sparks[i];
            p.px = p.x;
            p.py = p.y;
            p.vx *= Math.pow(p.drag, dt * 60);
            p.vy = p.vy * Math.pow(p.drag, dt * 60) + p.grav * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.life += dt;
            if (p.life > p.ttl) {
                sparks.splice(i, 1);
                continue;
            }
            var alpha = (1 - p.life / p.ttl) * fadeAt(p.y) * Math.min(1, p.life / 0.06);
            if (alpha <= 0.01) continue;
            var lineAlpha = dark ? alpha : Math.min(1, alpha * 1.28);
            // 用速度回推 0.13s 的拖尾，比只连上一帧长得多，暗色下才像流星烟花而不是一坨光点。
            var tx = p.x - p.vx * 0.13;
            var ty = p.y - p.vy * 0.13;
            ctx.strokeStyle = 'rgba(' + p.color[0] + ',' + p.color[1] + ',' + p.color[2] + ',' + lineAlpha.toFixed(3) + ')';
            ctx.lineWidth = p.size;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            ctx.globalAlpha = lineAlpha * 0.42;
            ctx.fillStyle = 'rgb(' + p.color[0] + ',' + p.color[1] + ',' + p.color[2] + ')';
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 1.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = lineAlpha * 0.13;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 3.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
    }

    /** 自定义主特效：用导入图作为粒子本体；只替换主粒子，内置特效（蜘蛛丝/流星尾等）完全不动。 */
    function drawCustomFx(dt, dark) {
        if (!customFxImage) return;
        var iw = customFxImage.naturalWidth || customFxImage.width || 1;
        var ih = customFxImage.naturalHeight || customFxImage.height || 1;
        var ratio = customFxAspect || (ih / iw);
        ctx.globalCompositeOperation = 'source-over';
        ctx.imageSmoothingEnabled = true;
        for (var i = 0; i < items.length; i++) {
            var p = items[i];
            p.phase += p.freq * dt * 2;
            var w = p.s;
            var h = w * ratio;
            if (h > 168) { h = 168; w = h / ratio; }
            var alpha = p.a;
            if (customFxMotion === 'rise') {
                p.y += p.vy * dt;
                p.x += (p.vx + Math.sin(p.phase) * p.sway * 0.35) * dt;
                p.rot += p.vr * dt * 0.35;
                if (p.y < -h) {
                    p.y = H + h + rand(0, H * 0.25);
                    p.x = rand(-20, W + 20);
                }
                alpha *= Math.max(0, Math.min(1, p.y / (H * 0.18)));
            } else if (customFxMotion === 'drift') {
                p.x += p.vx * dt;
                p.y = p.baseY + Math.sin(p.phase) * p.sway;
                p.rot += p.vr * dt * 0.5;
                if (p.dir > 0 && p.x > W + w) p.x = -w;
                else if (p.dir < 0 && p.x < -w) p.x = W + w;
                alpha *= Math.max(0, Math.min(1, Math.min(p.x + w, W - p.x) / (W * 0.12)));
            } else if (customFxMotion === 'float') {
                p.x += (p.vx + Math.sin(p.phase) * 5) * dt;
                p.y = p.baseY + Math.cos(p.phase * 0.83) * p.sway;
                p.rot += p.vr * dt * 0.3;
                if (p.x < -w) p.x = W + w;
                else if (p.x > W + w) p.x = -w;
            } else {
                p.y += p.vy * dt;
                p.x += (p.vx + Math.sin(p.phase) * p.sway * 0.3) * dt;
                p.rot += p.vr * dt;
                if (p.y > H + h) {
                    p.y = -h - rand(0, H * 0.25);
                    p.x = rand(-20, W + 20);
                }
                alpha *= Math.max(0, Math.min(1, (H - p.y) / (H * 0.18)));
            }
            alpha = Math.max(0, Math.min(1, alpha));
            if (alpha <= 0.01) continue;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = alpha;
            ctx.drawImage(customFxImage, -w / 2, -h / 2, w, h);
            ctx.restore();
        }
        ctx.globalAlpha = 1;
    }

    /** 把当前这一帧画到画布上；dt=0 表示只重绘、不推进粒子运动。 */
    function drawCurrentFrame(dt) {
        if (!ctx || !W || !H) return;
        ctx.clearRect(0, 0, W, H);
        ctx.globalAlpha = 1;
        var menuClip = currentFxMenuClip();
        ctx.save();
        if (menuClip) {
            // 外圈整屏 + 内圈反向菜单矩形，用非零环绕规则挖空菜单区域。
            ctx.beginPath();
            ctx.rect(0, 0, W, H);
            ctx.moveTo(menuClip.x, menuClip.y);
            ctx.lineTo(menuClip.x, menuClip.y + menuClip.h);
            ctx.lineTo(menuClip.x + menuClip.w, menuClip.y + menuClip.h);
            ctx.lineTo(menuClip.x + menuClip.w, menuClip.y);
            ctx.closePath();
            ctx.clip();
        }
        var dark = document.documentElement.classList.contains('dark-theme');
        if (current === 'snow') drawSnow(dt, dark);
        else if (current === 'sakura') drawSakura(dt);
        else if (current === 'rain') drawRain(dt, dark);
        else if (current === 'lightning') drawLightning(dt, dark);
        else if (current === 'meteor') drawMeteors(dt, dark);
        else if (current === 'dandelion') drawDandelion(dt, dark);
        else if (current === 'bamboo') drawLeafFall(dt, bambooSprites, 2.8);
        else if (current === 'maple') drawLeafFall(dt, mapleSprites, 2.85);
        else if (current === 'ginkgo') drawLeafFall(dt, ginkgoSprites, 2.8);
        else if (current === 'bubble') drawBubbles(dt, dark);
        else if (current === 'confetti') drawConfetti(dt, dark);
        else if (current === 'firework') drawFireworks(dt, dark);
        else if (current === 'candy') drawCandy(dt);
        else if (current === 'heart') drawHeart(dt);
        else if (current === 'firefly') drawButterfly(dt, dark);
        else if (current === 'bat') drawBat(dt, dark);
        else if (current === 'ghost') drawGhost(dt, dark);
        else if (current === 'seagull') drawGull(dt, dark);
        else if (current === 'spider') drawSpiders(dt, dark);
        if (GROUND_STYLES[current]) drawGround(dt, dark);

        ctx.restore();
    }

    /** 画布尺寸变化 / popover 重新入 top layer 后立即补画一帧，
        避免浏览器在下一帧 rAF 到来前把空画布合成上屏而闪一下。 */
    function repaintNow() {
        if (!running || !ctx) return;
        drawCurrentFrame(0);
    }

    function frame(ts) {
        if (!running) return;
        var dt = lastTs ? (ts - lastTs) / 1000 : 0.016;
        lastTs = ts;
        // 先限制掉切回标签页/卡顿造成的超大帧，再乘速度倍率；
        // 上限略放宽，2× 速度时仍不会一帧跨越整屏。
        if (dt > 0.05) dt = 0.05;
        dt = Math.min(0.08, dt * speedFactor);

        drawCurrentFrame(dt);
        rafId = window.requestAnimationFrame(frame);
    }

    function start() {
        ensureCanvas();
        resizeCanvas(true);
        if (canvas) {
            canvas.style.display = 'block';
            canvas.style.opacity = '1';
        }
        running = true;
        lastTs = 0;
        showOverlay();
        if (rafId) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(frame);
    }

    function stop() {
        running = false;
        if (rafId) {
            window.cancelAnimationFrame(rafId);
            rafId = 0;
        }
        if (ctx) ctx.clearRect(0, 0, W, H);
        hideOverlay();
        if (canvas) canvas.style.display = 'none';
    }

    /* popover 的 top layer 顺序按“进入 top layer 的先后”排；dialog 是后来 showModal()
       打开的，所以每次 dialog 打开后把画布重新 show 一遍，才能继续盖在它上面。 */
    function isOverlayOpen() {
        try {
            return !!(canvas && canvas.matches && canvas.matches(':popover-open'));
        } catch (e) {
            return false;
        }
    }

    function showOverlay() {
        if (!canvas || typeof canvas.showPopover !== 'function') return;
        try {
            if (!isOverlayOpen()) canvas.showPopover();
        } catch (e) { }
    }

    function hideOverlay() {
        if (!canvas || typeof canvas.hidePopover !== 'function') return;
        try {
            if (isOverlayOpen()) canvas.hidePopover();
        } catch (e) { }
    }

    function raiseOverlay() {
        if (!running || !canvas || typeof canvas.showPopover !== 'function') return;
        try {
            if (isOverlayOpen()) canvas.hidePopover();
            canvas.showPopover();
        } catch (e) { }
    }

    function onDialogToggle(event) {
        var target = event.target;
        if (target && target.tagName === 'DIALOG' && target.open) {
            window.requestAnimationFrame(function () {
                raiseOverlay();
                repaintNow();
            });
        }
    }

    /* dialog 的 toggle 事件是异步任务；等它再等一帧才 raiseOverlay，期间浏览器
       可能已经先画出“弹窗盖住幽灵”的一帧，看起来就是特效闪了一下。
       这里直接在 showModal() 返回后同步把画布重新放进 top layer 并立即补画，
       所有步骤都在同一个任务里完成，浏览器只会合成一次最终画面。 */
    function watchDialogs() {
        var proto = window.HTMLDialogElement && window.HTMLDialogElement.prototype;
        if (proto && typeof proto.showModal === 'function' && !proto.__siteFxShowModalPatched) {
            try {
                var nativeShowModal = proto.showModal;
                proto.showModal = function () {
                    var result = nativeShowModal.apply(this, arguments);
                    if (running) {
                        raiseOverlay();
                        repaintNow();
                    }
                    return result;
                };
                proto.__siteFxShowModalPatched = true;
                return;
            } catch (e) { }
        }
        document.addEventListener('toggle', onDialogToggle, true);
    }

    function syncButtons() {
        var buttons = document.querySelectorAll('#theme-fx-grid [data-fx]');
        for (var i = 0; i < buttons.length; i++) {
            buttons[i].setAttribute('aria-pressed', String(buttons[i].getAttribute('data-fx') === current));
        }
    }

    /** 顶部“关闭特效”是全局开关：它把 current 置为 none 时背景区也隐藏。
       下方的特效开关只停粒子，背景区仍按独立背景开关显示。 */
    function syncEffectControls() {
        var hasBackground = current !== 'none' && backgroundId !== 'none';
        var hasParticles = current !== 'none';
        var bgWrap = document.querySelector('.theme-fx-bg');
        var tuneWrap = document.querySelector('.theme-fx-tuning');
        if (bgWrap) bgWrap.hidden = !hasBackground;
        if (tuneWrap) tuneWrap.hidden = !hasParticles;
        syncCustomFxControls();
    }

    /* ---------- 用户导入背景：IndexedDB 存图，Cookie 只存 user:<id> 引用 ---------- */

    function openUserBgDb() {
        if (userBgDbPromise) return userBgDbPromise;
        userBgDbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            var req;
            try {
                req = window.indexedDB.open(USER_BG_DB_NAME, USER_BG_DB_VERSION);
            } catch (e) {
                reject(e);
                return;
            }
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains(USER_BG_STORE)) {
                    db.createObjectStore(USER_BG_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
        });
        return userBgDbPromise;
    }

    function userBgList() {
        return openUserBgDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(USER_BG_STORE, 'readonly');
                var store = tx.objectStore(USER_BG_STORE);
                var out = [];
                var req = store.openCursor();
                req.onsuccess = function () {
                    var cursor = req.result;
                    if (cursor) {
                        out.push(cursor.value);
                        cursor.continue();
                    } else {
                        resolve(out);
                    }
                };
                req.onerror = function () { reject(req.error || new Error('IndexedDB read failed')); };
            });
        });
    }

    function userBgPut(record) {
        return openUserBgDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(USER_BG_STORE, 'readwrite');
                tx.oncomplete = function () { resolve(record); };
                tx.onerror = function () { reject(tx.error || new Error('IndexedDB write failed')); };
                tx.onabort = function () { reject(tx.error || new Error('IndexedDB write aborted')); };
                tx.objectStore(USER_BG_STORE).put(record);
            });
        });
    }

    function userBgRemove(id) {
        return openUserBgDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(USER_BG_STORE, 'readwrite');
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { reject(tx.error || new Error('IndexedDB delete failed')); };
                tx.onabort = function () { reject(tx.error || new Error('IndexedDB delete aborted')); };
                tx.objectStore(USER_BG_STORE).delete(id);
            });
        });
    }

    function openUserFxDb() {
        if (userFxDbPromise) return userFxDbPromise;
        userFxDbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            var req;
            try {
                req = window.indexedDB.open(USER_FX_DB_NAME, USER_FX_DB_VERSION);
            } catch (e) {
                reject(e);
                return;
            }
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains(USER_FX_STORE)) {
                    db.createObjectStore(USER_FX_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
        });
        return userFxDbPromise;
    }

    function userFxList() {
        return openUserFxDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(USER_FX_STORE, 'readonly');
                var store = tx.objectStore(USER_FX_STORE);
                var out = [];
                var req = store.openCursor();
                req.onsuccess = function () {
                    var cursor = req.result;
                    if (cursor) {
                        out.push(cursor.value);
                        cursor.continue();
                    } else {
                        resolve(out);
                    }
                };
                req.onerror = function () { reject(req.error || new Error('IndexedDB read failed')); };
            });
        });
    }

    function userFxPut(record) {
        return openUserFxDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(USER_FX_STORE, 'readwrite');
                tx.oncomplete = function () { resolve(record); };
                tx.onerror = function () { reject(tx.error || new Error('IndexedDB write failed')); };
                tx.onabort = function () { reject(tx.error || new Error('IndexedDB write aborted')); };
                tx.objectStore(USER_FX_STORE).put(record);
            });
        });
    }

    function userFxRemove(id) {
        return openUserFxDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(USER_FX_STORE, 'readwrite');
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { reject(tx.error || new Error('IndexedDB delete failed')); };
                tx.onabort = function () { reject(tx.error || new Error('IndexedDB delete aborted')); };
                tx.objectStore(USER_FX_STORE).delete(id);
            });
        });
    }

    function isSupportedUserBg(file) {
        if (!file) return false;
        var typeOk = USER_BG_TYPE_RE.test(file.type || '');
        var extOk = USER_BG_EXT_RE.test(file.name || '');
        return typeOk || extOk;
    }

    function userBgName(name) {
        return String(name || 'image')
            .replace(/[\u0000-\u001f\u007f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 100) || 'image';
    }

    function userBgDisplayName(name) {
        var base = userBgName(name).replace(/\.[^.]+$/, '');
        return base.length > 42 ? base.slice(0, 39) + '…' : base;
    }

    /** 先让 <img> 按 EXIF 方向解码，再等比缩到最长边 maxDim，最后转成 WebP Blob。
        背景图用 2560；特效图用 1024，粒子尺寸下足够清晰。 */
    function prepareUserImage(file, maxDim, quality) {
        return new Promise(function (resolve, reject) {
            var srcUrl = URL.createObjectURL(file);
            var img = new Image();
            var settled = false;
            function fail(err) {
                if (settled) return;
                settled = true;
                try { URL.revokeObjectURL(srcUrl); } catch (e) { }
                reject(err || new Error('image decode failed'));
            }
            img.onload = function () {
                if (settled) return;
                var w = img.naturalWidth || img.width;
                var h = img.naturalHeight || img.height;
                if (!w || !h) { fail(new Error('empty image')); return; }
                var scale = Math.min(1, maxDim / Math.max(w, h));
                var cw = Math.max(1, Math.round(w * scale));
                var ch = Math.max(1, Math.round(h * scale));
                var canvas = document.createElement('canvas');
                canvas.width = cw;
                canvas.height = ch;
                var ctx = canvas.getContext('2d');
                try {
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.drawImage(img, 0, 0, cw, ch);
                } catch (e) {
                    fail(e);
                    return;
                }
                try { URL.revokeObjectURL(srcUrl); } catch (e) { }
                settled = true;
                if (!canvas.toBlob) { reject(new Error('canvas toBlob unavailable')); return; }
                canvas.toBlob(function (blob) {
                    if (!blob) reject(new Error('image encode failed'));
                    else resolve({ blob: blob, width: cw, height: ch });
                }, 'image/webp', quality);
            };
            img.onerror = function () { fail(new Error('image decode failed')); };
            img.src = srcUrl;
        });
    }

    function prepareUserBg(file) {
        return prepareUserImage(file, USER_BG_MAX_DIM, USER_BG_QUALITY);
    }

    function prepareUserFx(file) {
        return prepareUserImage(file, USER_FX_MAX_DIM, USER_FX_QUALITY);
    }

    function importUserBg(file) {
        if (!file || userBgBusy) return;
        if (!isSupportedUserBg(file) || file.size > USER_BG_MAX_BYTES) {
            setCustomBgStatus('effectCustomBgImportFailed', true, '导入失败：请选择 20MB 以内的 JPG、PNG 或 WebP 图片');
            return;
        }
        userBgBusy = true;
        setCustomBgStatus('', false);
        syncCustomBgControls();
        // 首次导入时顺手申请持久化存储，降低浏览器回收 IndexedDB 的概率。
        try {
            if (navigator.storage && typeof navigator.storage.persist === 'function') {
                navigator.storage.persist().catch(function () { });
            }
        } catch (e) { }
        ensureUserBgLoaded().then(function () {
            return prepareUserBg(file);
        }).then(function (prepared) {
            var id = 'bg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
            var record = {
                id: id,
                name: userBgName(file.name),
                type: prepared.blob.type || 'image/webp',
                width: prepared.width,
                height: prepared.height,
                bytes: prepared.blob.size,
                createdAt: Date.now(),
                blob: prepared.blob
            };
            return userBgPut(record).then(function () { return record; });
        }).then(function (record) {
            var token = USER_BG_PREFIX + record.id;
            userBgEntries[token] = { record: record, url: URL.createObjectURL(record.blob) };
            rebuildCustomBgOptions();
            customBgFile = token;
            writeCookie(CUSTOM_BG_COOKIE, token);
            customBgEnabled = true;
            writeCookie(CUSTOM_BG_ON_COOKIE, '1');
            syncBgControls();
            applyCard(backgroundId);
            revealCustomBg();
        }).catch(function (err) {
            console.warn('[site-effects] 导入自定义背景失败', err);
            setCustomBgStatus('effectCustomBgImportFailed', true, '导入失败：请选择 20MB 以内的 JPG、PNG 或 WebP 图片');
        }).then(function () {
            userBgBusy = false;
            syncCustomBgControls();
        });
    }

    function deleteCurrentUserBg() {
        if (userBgBusy || !isUserBgToken(customBgFile)) return;
        var token = customBgFile;
        var entry = userBgEntries[token];
        if (!entry) return;
        if (!window.confirm(tr('effectCustomBgDeleteConfirm', '删除这张自定义背景图片？'))) return;
        userBgBusy = true;
        syncCustomBgControls();
        userBgRemove(entry.record.id).then(function () {
            setCustomBgStatus('', false);
            try { URL.revokeObjectURL(entry.url); } catch (e) { }
            delete userBgEntries[token];
            customBgFile = defaultCustomBgFile();
            writeCookie(CUSTOM_BG_COOKIE, customBgFile || '');
            rebuildCustomBgOptions();
            syncBgControls();
            applyCard(backgroundId);
        }).catch(function (err) {
            console.warn('[site-effects] 删除自定义背景失败', err);
            setCustomBgStatus('effectCustomBgDeleteFailed', true, '删除失败，请重试');
        }).then(function () {
            userBgBusy = false;
            syncCustomBgControls();
        });
    }

    function loadUserBgRecords() {
        if (userBgLoadPromise) return userBgLoadPromise;
        userBgLoadPromise = userBgList().then(function (records) {
            records = (records || []).filter(function (record) {
                return record && record.id && record.blob;
            }).sort(function (a, b) {
                return (b.createdAt || 0) - (a.createdAt || 0);
            });
            for (var oldToken in userBgEntries) {
                if (!Object.prototype.hasOwnProperty.call(userBgEntries, oldToken)) continue;
                try { URL.revokeObjectURL(userBgEntries[oldToken].url); } catch (e) { }
            }
            userBgEntries = {};
            records.forEach(function (record) {
                var token = USER_BG_PREFIX + record.id;
                userBgEntries[token] = { record: record, url: URL.createObjectURL(record.blob) };
            });
            rebuildCustomBgOptions();
            if (isUserBgToken(customBgFile) && !userBgEntries[customBgFile]) {
                customBgFile = defaultCustomBgFile();
                writeCookie(CUSTOM_BG_COOKIE, customBgFile || '');
            }
            syncCustomBgControls();
            applyCard(backgroundId);
        }).catch(function (err) {
            console.warn('[site-effects] 读取自定义背景库失败', err);
            if (isUserBgToken(customBgFile)) {
                customBgFile = defaultCustomBgFile();
                writeCookie(CUSTOM_BG_COOKIE, customBgFile || '');
                syncCustomBgControls();
                applyCard(backgroundId);
            }
        });
        return userBgLoadPromise;
    }

    function ensureUserBgLoaded() {
        return loadUserBgRecords();
    }

    /* ---------- 自定义特效：主特效粒子用导入图，原有内置特效（含蜘蛛丝/流星尾）不动 ---------- */

    function customFxFileLabel(token) {
        var entry = userFxEntries[token];
        return '★ ' + (entry && entry.record ? userBgDisplayName(entry.record.name) : 'image');
    }

    function setCustomFxStatus(key, isError, fallback) {
        if (!customFxStatus) return;
        if (!key) {
            customFxStatus.hidden = true;
            customFxStatus.textContent = '';
            customFxStatus.removeAttribute('data-lang-key');
            customFxStatus.classList.remove('is-error');
            return;
        }
        customFxStatus.textContent = tr(key, fallback);
        customFxStatus.setAttribute('data-lang-key', key);
        customFxStatus.classList.toggle('is-error', !!isError);
        customFxStatus.hidden = false;
        if (isError) revealCustomFx();
    }

    function rebuildCustomFxOptions() {
        if (!customFxSelect) return;
        while (customFxSelect.firstChild) customFxSelect.removeChild(customFxSelect.firstChild);
        var tokens = Object.keys(userFxEntries);
        tokens.sort(function (a, b) {
            var ra = userFxEntries[a].record || {};
            var rb = userFxEntries[b].record || {};
            return (rb.createdAt || 0) - (ra.createdAt || 0);
        });
        if (!tokens.length) {
            var empty = document.createElement('option');
            empty.value = '';
            empty.disabled = true;
            empty.textContent = tr('effectCustomFxEmpty', '还没有导入特效图片');
            customFxSelect.appendChild(empty);
        } else {
            tokens.forEach(function (token) {
                var option = document.createElement('option');
                option.value = token;
                option.textContent = customFxFileLabel(token);
                var entry = userFxEntries[token];
                if (entry && entry.record) option.title = entry.record.name;
                customFxSelect.appendChild(option);
            });
        }
        if (customFxFile && selectHasValue(customFxSelect, customFxFile)) {
            customFxSelect.value = customFxFile;
        } else if (!customFxFile && tokens.length) {
            customFxSelect.value = tokens[0];
        }
    }

    /** 把当前选中的自定义特效图解码成可 drawImage 的 Image。 */
    function customFxActive() {
        return !!customFxEnabled && !!customFxImage && current !== 'none' && current !== 'custom';
    }

    /** 把自定义主特效图以指定尺寸/旋转画在画布上；返回是否已接管主图形。 */
    function drawCustomSpriteAt(x, y, w, rot, alpha, flipX) {
        if (!customFxActive()) return false;
        var ratio = customFxAspect || 1;
        var h = w * ratio;
        if (h > 220) { h = 220; w = h / ratio; }
        if (h < 8) { h = 8; w = h / ratio; }
        ctx.save();
        ctx.translate(x, y);
        if (rot) ctx.rotate(rot);
        if (flipX) ctx.scale(-1, 1);
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.drawImage(customFxImage, -w / 2, -h / 2, w, h);
        ctx.restore();
        return true;
    }

    function applyCustomFxImage() {
        customFxImage = null;
        if (!isUserFxToken(customFxFile)) {
            syncCustomFxControls();
            return;
        }
        var entry = userFxEntries[customFxFile];
        if (!entry) {
            syncCustomFxControls();
            return;
        }
        var token = customFxFile;
        var img = new Image();
        img.decoding = 'async';
        img.onload = function () {
            if (customFxFile !== token) return;
            customFxImage = img;
            customFxAspect = (img.naturalHeight || img.height || 1) / (img.naturalWidth || img.width || 1);
            setCustomFxStatus('', false);
            if (customFxActive()) {
                seed();
                if (fxEnabled && opacityPct > 0) start();
            }
            syncCustomFxControls();
        };
        img.onerror = function () {
            if (customFxFile !== token) return;
            customFxImage = null;
            setCustomFxStatus('effectCustomFxMissing', true, '当前特效图片不在本机，请重新导入');
            syncCustomFxControls();
        };
        img.src = entry.url;
    }

    function setCustomFxFile(token, persist) {
        var next = normalizeCustomFxFile(token);
        if (!next || !userFxEntries[next]) return;
        customFxFile = next;
        if (persist) writeCookie(CUSTOM_FX_COOKIE, next);
        setCustomFxStatus('', false);
        applyCustomFxImage();
        syncCustomFxControls();
    }

    function setCustomFxEnabled(enabled, persist) {
        customFxEnabled = !!enabled;
        if (persist) writeCookie(CUSTOM_FX_ON_COOKIE, customFxEnabled ? '1' : '0');
        if (current !== 'none') {
            seed();
            if (customFxEnabled && !customFxFile) {
                setCustomFxStatus('effectCustomFxEmpty', false, '还没有导入特效图片');
            } else {
                setCustomFxStatus('', false);
            }
            if (fxEnabled && opacityPct > 0) start();
        }
        syncCustomFxControls();
        if (customFxEnabled) revealCustomFx();
    }

    function importUserFx(file) {
        if (!file || userFxBusy) return;
        if (!isSupportedUserBg(file) || file.size > USER_FX_MAX_BYTES) {
            setCustomFxStatus('effectCustomBgImportFailed', true, '导入失败：请选择 20MB 以内的 JPG、PNG 或 WebP 图片');
            return;
        }
        userFxBusy = true;
        setCustomFxStatus('', false);
        syncCustomFxControls();
        try {
            if (navigator.storage && typeof navigator.storage.persist === 'function') {
                navigator.storage.persist().catch(function () { });
            }
        } catch (e) { }
        ensureUserFxLoaded().then(function () {
            return prepareUserFx(file);
        }).then(function (prepared) {
            var id = 'fx_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
            var record = {
                id: id,
                name: userBgName(file.name),
                type: prepared.blob.type || 'image/webp',
                width: prepared.width,
                height: prepared.height,
                bytes: prepared.blob.size,
                createdAt: Date.now(),
                blob: prepared.blob
            };
            return userFxPut(record).then(function () { return record; });
        }).then(function (record) {
            var token = USER_FX_PREFIX + record.id;
            userFxEntries[token] = { record: record, url: URL.createObjectURL(record.blob) };
            customFxFile = token;
            customFxEnabled = true;
            writeCookie(CUSTOM_FX_COOKIE, token);
            writeCookie(CUSTOM_FX_ON_COOKIE, '1');
            rebuildCustomFxOptions();
            applyCustomFxImage();
            syncCustomFxControls();
            if (current !== 'none') {
                seed();
                if (fxEnabled && opacityPct > 0) start();
            }
            revealCustomFx();
        }).catch(function (err) {
            console.warn('[site-effects] 导入自定义特效失败', err);
            setCustomFxStatus('effectCustomBgImportFailed', true, '导入失败：请选择 20MB 以内的 JPG、PNG 或 WebP 图片');
        }).then(function () {
            userFxBusy = false;
            syncCustomFxControls();
        });
    }

    function deleteCurrentUserFx() {
        if (userFxBusy || !isUserFxToken(customFxFile)) return;
        var token = customFxFile;
        var entry = userFxEntries[token];
        if (!entry) return;
        if (!window.confirm(tr('effectCustomFxDeleteConfirm', '删除这张自定义特效图片？'))) return;
        userFxBusy = true;
        syncCustomFxControls();
        userFxRemove(entry.record.id).then(function () {
            try { URL.revokeObjectURL(entry.url); } catch (e) { }
            delete userFxEntries[token];
            var tokens = Object.keys(userFxEntries);
            customFxFile = tokens[0] || '';
            writeCookie(CUSTOM_FX_COOKIE, customFxFile);
            customFxImage = null;
            rebuildCustomFxOptions();
            if (customFxFile) applyCustomFxImage();
            else {
                setCustomFxStatus('effectCustomFxEmpty', false, '还没有导入特效图片');
            }
            if (current !== 'none') {
                seed();
                if (fxEnabled && opacityPct > 0) start();
            }
            syncCustomFxControls();
        }).catch(function (err) {
            console.warn('[site-effects] 删除自定义特效失败', err);
            setCustomFxStatus('effectCustomBgDeleteFailed', true, '删除失败，请重试');
        }).then(function () {
            userFxBusy = false;
            syncCustomFxControls();
        });
    }

    function loadUserFxRecords() {
        if (userFxLoadPromise) return userFxLoadPromise;
        userFxLoadPromise = userFxList().then(function (records) {
            records = (records || []).filter(function (record) {
                return record && record.id && record.blob;
            }).sort(function (a, b) {
                return (b.createdAt || 0) - (a.createdAt || 0);
            });
            for (var oldToken in userFxEntries) {
                if (!Object.prototype.hasOwnProperty.call(userFxEntries, oldToken)) continue;
                try { URL.revokeObjectURL(userFxEntries[oldToken].url); } catch (e) { }
            }
            userFxEntries = {};
            records.forEach(function (record) {
                var token = USER_FX_PREFIX + record.id;
                userFxEntries[token] = { record: record, url: URL.createObjectURL(record.blob) };
            });
            rebuildCustomFxOptions();
            if (isUserFxToken(customFxFile) && !userFxEntries[customFxFile]) {
                customFxFile = '';
                writeCookie(CUSTOM_FX_COOKIE, '');
            }
            if (!customFxFile && Object.keys(userFxEntries).length) {
                customFxFile = Object.keys(userFxEntries)[0];
                writeCookie(CUSTOM_FX_COOKIE, customFxFile);
            }
            applyCustomFxImage();
            syncCustomFxControls();
            if (customFxActive()) {
                seed();
                if (fxEnabled && opacityPct > 0) start();
            }
        }).catch(function (err) {
            console.warn('[site-effects] 读取自定义特效库失败', err);
            setCustomFxStatus('effectCustomFxMissing', true, '当前特效图片不在本机，请重新导入');
        });
        return userFxLoadPromise;
    }

    function ensureUserFxLoaded() {
        return loadUserFxRecords();
    }

    function syncCustomFxControls() {
        if (customFxPanel) customFxPanel.hidden = current === 'none';
        if (customFxToggle) customFxToggle.checked = !!customFxEnabled;
        if (customFxBody) customFxBody.hidden = !customFxEnabled;
        if (customFxSelect) {
            customFxSelect.disabled = userFxBusy || !customFxEnabled || !Object.keys(userFxEntries).length;
            if (customFxFile && selectHasValue(customFxSelect, customFxFile)) {
                customFxSelect.value = customFxFile;
            }
        }
        if (customFxImport) customFxImport.disabled = userFxBusy || !customFxEnabled;
        if (customFxDelete) {
            var hasUserFile = isUserFxToken(customFxFile) && !!userFxEntries[customFxFile];
            customFxDelete.hidden = !hasUserFile || !customFxEnabled;
            customFxDelete.disabled = userFxBusy;
        }
        syncCustomFxVisibility();
    }

    /* 主题菜单在画布下方，不能靠 visibility 把整张特效画布隐藏；改为在每帧绘制时
       把菜单矩形从画布中挖空。这样打开设置时特效仍继续播放，也不会盖住设置控件。 */
    function currentFxMenuClip() {
        var menu = document.getElementById('theme-picker-menu');
        if (!menu || menu.classList.contains('hidden')) return null;
        var r = menu.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        var pad = 10;
        var x1 = Math.max(0, r.left - pad);
        var y1 = Math.max(0, r.top - pad);
        var x2 = Math.min(W, r.right + pad);
        var y2 = Math.min(H, r.bottom + pad);
        if (x2 <= x1 || y2 <= y1) return null;
        return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }

    function syncCustomFxVisibility() {
        if (!canvas) return;
        // 不再隐藏整块画布；菜单区域的挖空在 frame() 里按当前菜单位置实时计算。
        canvas.style.visibility = '';
    }

    /** 打开自定义主特效后，把该区域滚进特效面板可视范围。
        只改内容面板的 scrollTop；scrollIntoView 会连带滚动外层弹层，把标题和合页滚出窗口。 */
    function revealCustomFx() {
        if (!customFxPanel) return;
        window.requestAnimationFrame(function () {
            if (customFxPanel.hidden) return;
            var panel = document.getElementById('theme-panel-effects');
            if (!panel) return;
            var panelRect = panel.getBoundingClientRect();
            if (panelRect.height <= 0) return;
            var bodyRect = customFxPanel.getBoundingClientRect();
            var overflow = bodyRect.bottom - (panelRect.bottom - 6);
            if (overflow > 0) panel.scrollTop += overflow;
        });
    }

    function initCustomFxControls() {
        customFxPanel = document.getElementById('theme-fx-custom-fx');
        customFxToggle = document.getElementById('theme-fx-custom-fx-enabled');
        customFxBody = document.getElementById('theme-fx-custom-fx-body');
        customFxSelect = document.getElementById('theme-fx-custom-fx-select');
        customFxImport = document.getElementById('theme-fx-custom-fx-import');
        customFxDelete = document.getElementById('theme-fx-custom-fx-delete');
        customFxFileInput = document.getElementById('theme-fx-custom-fx-file');
        customFxStatus = document.getElementById('theme-fx-custom-fx-status');
        rebuildCustomFxOptions();
        if (customFxToggle) {
            customFxToggle.addEventListener('change', function () {
                setCustomFxEnabled(this.checked, true);
            });
        }
        if (customFxSelect) {
            customFxSelect.addEventListener('change', function () {
                setCustomFxFile(this.value, true);
            });
        }
        if (customFxImport && customFxFileInput) {
            customFxImport.addEventListener('click', function () {
                if (!customFxImport.disabled) customFxFileInput.click();
            });
            customFxFileInput.addEventListener('change', function () {
                var file = this.files && this.files[0];
                this.value = '';
                if (file) importUserFx(file);
            });
        }
        if (customFxDelete) {
            customFxDelete.addEventListener('click', deleteCurrentUserFx);
        }
    }

    function cardUrl(id) {
        var fx = EFFECTS[id];
        if (!fx) return '';
        return new URL(CARD_DIR + fx.card, document.baseURI).href;
    }

    function customCardUrl() {
        if (!customBgEnabled || !customBgFile) return '';
        if (isUserBgToken(customBgFile)) {
            var entry = userBgEntries[customBgFile];
            return entry ? entry.url : '';
        }
        return new URL(CARD_DIR + customBgFile, document.baseURI).href;
    }

    function customFileLabel(file) {
        if (isUserBgToken(file)) {
            var entry = userBgEntries[file];
            return '★ ' + (entry && entry.record ? userBgDisplayName(entry.record.name) : 'image');
        }
        return file.replace(/^herocard_/, '').replace(/\.webp$/i, '').replace(/_/g, ' ');
    }

    /** 把当前特效的 herocard 原画挂到 <html> 的 --fx-card 上；CSS 负责铺满 body 和所有对话框。
       自定义背景开启且选到有效文件时，用它覆盖当前特效的默认原画。 */
    function applyCard(id) {
        var root = document.documentElement;
        if (current === 'none' || !bgEnabled || !id || id === 'none' || !EFFECTS[id]) {
            root.classList.remove('site-fx-on');
            root.style.removeProperty('--fx-card');
            return;
        }
        var url = customCardUrl() || cardUrl(id);
        if (!url) {
            root.classList.remove('site-fx-on');
            root.style.removeProperty('--fx-card');
            return;
        }
        root.style.setProperty('--fx-card', 'url("' + url.replace(/"/g, '%22') + '")');
        root.classList.add('site-fx-on');
        // 提前把原画拉进缓存，切到详情/筛选弹窗时不至于先白一下。
        var im = new Image();
        im.decoding = 'async';
        im.src = url;
    }

    function applyBg(value, persist) {
        var pct = normalizeBg(value);
        bgPct = pct;
        var alpha = pct / 100;
        var root = document.documentElement;
        root.style.setProperty('--fx-card-alpha', alpha.toFixed(3));
        root.style.setProperty('--fx-veil', (1 - alpha).toFixed(3));
        if (bgSlider) {
            bgSlider.value = String(pct);
            bgSlider.setAttribute('aria-valuetext', pct + '%');
        }
        if (bgValue) bgValue.textContent = pct + '%';
        if (persist) writeCookie(BG_COOKIE, String(pct));
    }

    /** 背景显示方式：只改 CSS 变量，当前背景图不重新加载。 */
    function applyBgFit(value, persist) {
        var fit = normalizeBgFit(value);
        var spec = BG_FITS[fit];
        bgFit = fit;
        var root = document.documentElement;
        root.style.setProperty('--fx-bg-size', spec.size);
        root.style.setProperty('--fx-bg-repeat', spec.repeat);
        root.style.setProperty('--fx-bg-position', spec.position);
        if (bgFitSelect) bgFitSelect.value = fit;
        if (persist) writeCookie(BG_FIT_COOKIE, fit);
    }

    function applySpeed(value, persist) {
        var pct = normalizeSpeed(value);
        speedPct = pct;
        speedFactor = pct / 100;
        if (speedSlider) {
            speedSlider.value = String(pct);
            speedSlider.setAttribute('aria-valuetext', pct + '%');
            speedSlider.style.setProperty('--fx-slider-fill', ((pct - SPEED_MIN) / (SPEED_MAX - SPEED_MIN) * 100).toFixed(1) + '%');
        }
        if (speedValue) speedValue.textContent = pct + '%';
        if (persist) writeCookie(SPEED_COOKIE, String(pct));
    }

    function applyDensity(value, persist) {
        var pct = normalizeDensity(value);
        densityPct = pct;
        densityFactor = pct / 100;
        if (densitySlider) {
            densitySlider.value = String(pct);
            densitySlider.setAttribute('aria-valuetext', pct + '%');
            densitySlider.style.setProperty('--fx-slider-fill', ((pct - DENSITY_MIN) / (DENSITY_MAX - DENSITY_MIN) * 100).toFixed(1) + '%');
        }
        if (densityValue) densityValue.textContent = pct + '%';
        if (persist) writeCookie(DENSITY_COOKIE, String(pct));
        // 密度变化需要按新数量重新播种；速度只改每帧 dt，不必重置粒子。
        if (current !== 'none') seed();
    }

    /** 特效不透明度：只作用于画布粒子，不改变已选择的背景原画；0% 等同关闭特效。 */
    function applyOpacity(value, persist) {
        var pct = normalizeOpacity(value);
        opacityPct = pct;
        opacityFactor = pct / 100;
        if (canvas) canvas.style.opacity = '1';
        if (opacitySlider) {
            opacitySlider.value = String(pct);
            opacitySlider.setAttribute('aria-valuetext', pct + '%');
            opacitySlider.style.setProperty('--fx-slider-fill', (pct / OPACITY_MAX * 100) + '%');
        }
        if (opacityValue) opacityValue.textContent = pct + '%';
        if (persist) writeCookie(OPACITY_COOKIE, String(pct));
        if (pct <= 0) {
            if (running) stop();
        } else if (current !== 'none' && opacityPct > 0) {
            if (fxEnabled && !running) start();
        }
    }

    function setEffect(id, options) {
        var next = normalize(id);
        if (next !== 'none') {
            // 切换特效只更新当前特效和对应的背景原画。
            // 下方“特效开关 / 使用背景”是独立记忆项，切特效时不改动、不强制打开。
            backgroundId = next;
            writeCookie(CARD_COOKIE, next);
        }
        current = next;
        if (!options || options.persist !== false) writeCookie(COOKIE, next);
        syncButtons();
        syncEffectControls();
        syncBgControls();
        syncFxControls();
        applyCard(backgroundId);
        if (next === 'none' || !fxEnabled || opacityPct <= 0) stop();
        else start();
    }

    function syncFxControls() {
        fxSwitch = document.getElementById('theme-fx-enabled');
        if (fxSwitch) fxSwitch.checked = !!fxEnabled;
        var tuning = document.querySelector('.theme-fx-tuning');
        if (tuning) tuning.classList.toggle('is-off', !fxEnabled);
    }

    function setFxEnabled(enabled, persist) {
        fxEnabled = !!enabled;
        if (persist) writeCookie(FX_ON_COOKIE, fxEnabled ? '1' : '0');
        syncFxControls();
        // 下方特效开关只控制粒子；背景由独立的背景开关控制，不在这里撤掉。
        if (!fxEnabled) {
            stop();
        } else if (current !== 'none' && opacityPct > 0) {
            start();
        }
    }

    function syncBgControls() {
        var box = document.getElementById('theme-fx-bg-enabled');
        if (box) box.checked = !!bgEnabled;
        var wrap = document.querySelector('.theme-fx-bg');
        if (wrap) wrap.classList.toggle('is-off', !bgEnabled);
        if (bgSlider) {
            bgSlider.disabled = !bgEnabled;
            bgSlider.setAttribute('aria-disabled', String(!bgEnabled));
        }
        if (bgReset) bgReset.disabled = !bgEnabled;
        if (bgFitSelect) {
            bgFitSelect.value = bgFit;
            bgFitSelect.disabled = !bgEnabled;
        }
        syncCustomBgControls();
    }

    function selectHasValue(select, value) {
        if (!select || !value) return false;
        for (var i = 0; i < select.options.length; i++) {
            if (select.options[i].value === value) return true;
        }
        return false;
    }

    function syncCustomBgControls() {
        if (customBgSwitch) {
            customBgSwitch.checked = !!customBgEnabled;
            customBgSwitch.disabled = !bgEnabled;
        }
        var wrap = document.querySelector('.theme-fx-custom-bg');
        if (wrap) wrap.classList.toggle('is-off', !customBgEnabled || !bgEnabled);
        if (customBgBody) customBgBody.hidden = !customBgEnabled;
        if (customBgSelect) {
            if (customBgFile && selectHasValue(customBgSelect, customBgFile)) {
                customBgSelect.value = customBgFile;
            }
            customBgSelect.disabled = !customBgEnabled || !bgEnabled || userBgBusy;
        }
        if (customBgImport) {
            customBgImport.disabled = !customBgEnabled || !bgEnabled || userBgBusy;
        }
        if (customBgDelete) {
            var hasUserFile = isUserBgToken(customBgFile) && !!userBgEntries[customBgFile];
            customBgDelete.hidden = !hasUserFile;
            customBgDelete.disabled = !customBgEnabled || !bgEnabled || userBgBusy;
        }
    }

    function setBgEnabled(enabled, persist) {
        bgEnabled = !!enabled;
        syncBgControls();
        if (persist) writeCookie(BG_ON_COOKIE, bgEnabled ? '1' : '0');
        // 只切底图，粒子继续运行；开关关闭时 applyCard 会摘掉 site-fx-on 和 --fx-card。
        applyCard(backgroundId);
    }

    function initBgControls() {
        bgSlider = document.getElementById('theme-fx-bg-range');
        bgValue = document.getElementById('theme-fx-bg-value');
        bgReset = document.getElementById('theme-fx-bg-reset');
        bgFitSelect = document.getElementById('theme-fx-bg-fit');
        if (bgSlider) {
            bgSlider.addEventListener('input', function () {
                applyBg(this.value, false);
            });
            bgSlider.addEventListener('change', function () {
                applyBg(this.value, true);
            });
        }
        if (bgReset) {
            bgReset.addEventListener('click', function () {
                applyBg(BG_DEFAULT, true);
            });
        }
        if (bgFitSelect) {
            bgFitSelect.addEventListener('change', function () {
                applyBgFit(this.value, true);
            });
        }
        var box = document.getElementById('theme-fx-bg-enabled');
        if (box) {
            box.addEventListener('change', function () {
                setBgEnabled(this.checked, true);
            });
        }
    }

    function setCustomBgFile(file, persist) {
        var next = normalizeCustomFile(file);
        if (!next) return;
        if (isUserBgToken(next) && !userBgEntries[next]) return;
        customBgFile = next;
        if (persist) writeCookie(CUSTOM_BG_COOKIE, next);
        setCustomBgStatus('', false);
        syncCustomBgControls();
        applyCard(backgroundId);
    }

    function setCustomBgEnabled(enabled, persist) {
        customBgEnabled = !!enabled;
        if (customBgEnabled && !normalizeCustomFile(customBgFile)) {
            customBgFile = defaultCustomBgFile();
            if (persist && customBgFile) writeCookie(CUSTOM_BG_COOKIE, customBgFile);
        }
        if (persist) writeCookie(CUSTOM_BG_ON_COOKIE, customBgEnabled ? '1' : '0');
        // syncBgControls 会同步自定义背景区的启用态、下拉框和视觉。
        syncBgControls();
        applyCard(backgroundId);
        if (customBgEnabled) revealCustomBg();
    }

    /** 打开自定义背景/导入图片后，把整个背景设置区（自定义图、显示方式、不透明度）
        滚进可视范围，避免新增的模式选择被主题弹窗底部裁掉。 */
    function revealCustomBg() {
        if (!customBgBody) return;
        window.requestAnimationFrame(function () {
            var panel = document.getElementById('theme-panel-effects');
            if (!panel || customBgBody.hidden) return;
            var anchor = document.querySelector('.theme-fx-bg') || customBgBody;
            var panelRect = panel.getBoundingClientRect();
            if (panelRect.height <= 0) return;
            var bodyRect = anchor.getBoundingClientRect();
            var overflow = bodyRect.bottom - (panelRect.bottom - 6);
            if (overflow > 0) panel.scrollTop += overflow;
        });
    }

    function setCustomBgStatus(key, isError, fallback) {
        if (!customBgStatus) return;
        if (!key) {
            customBgStatus.hidden = true;
            customBgStatus.textContent = '';
            customBgStatus.removeAttribute('data-lang-key');
            customBgStatus.classList.remove('is-error');
            return;
        }
        customBgStatus.textContent = tr(key, fallback);
        customBgStatus.setAttribute('data-lang-key', key);
        customBgStatus.classList.toggle('is-error', !!isError);
        customBgStatus.hidden = false;
        if (isError) revealCustomBg();
    }

    function rebuildCustomBgOptions() {
        if (!customBgSelect) return;
        while (customBgSelect.firstChild) customBgSelect.removeChild(customBgSelect.firstChild);
        for (var i = 0; i < CUSTOM_BG_FILES.length; i++) {
            var file = CUSTOM_BG_FILES[i];
            var option = document.createElement('option');
            option.value = file;
            option.textContent = customFileLabel(file);
            customBgSelect.appendChild(option);
        }
        var tokens = Object.keys(userBgEntries);
        tokens.sort(function (a, b) {
            var ra = userBgEntries[a].record || {};
            var rb = userBgEntries[b].record || {};
            return (rb.createdAt || 0) - (ra.createdAt || 0);
        });
        if (tokens.length) {
            var separator = document.createElement('option');
            separator.value = '';
            separator.disabled = true;
            separator.textContent = '──────────';
            customBgSelect.appendChild(separator);
            tokens.forEach(function (token) {
                var userOption = document.createElement('option');
                userOption.value = token;
                userOption.textContent = customFileLabel(token);
                var entry = userBgEntries[token];
                if (entry && entry.record) userOption.title = entry.record.name;
                customBgSelect.appendChild(userOption);
            });
        }
        if (customBgFile && selectHasValue(customBgSelect, customBgFile)) {
            customBgSelect.value = customBgFile;
        }
    }

    function initCustomBgControls() {
        customBgSwitch = document.getElementById('theme-fx-custom-bg-enabled');
        customBgSelect = document.getElementById('theme-fx-custom-bg-select');
        customBgBody = document.getElementById('theme-fx-custom-bg-body');
        customBgImport = document.getElementById('theme-fx-custom-bg-import');
        customBgDelete = document.getElementById('theme-fx-custom-bg-delete');
        customBgFileInput = document.getElementById('theme-fx-custom-bg-file');
        customBgStatus = document.getElementById('theme-fx-custom-bg-status');
        rebuildCustomBgOptions();
        if (customBgSelect) {
            customBgSelect.addEventListener('change', function () {
                setCustomBgFile(this.value, true);
            });
        }
        if (customBgSwitch) {
            customBgSwitch.addEventListener('change', function () {
                setCustomBgEnabled(this.checked, true);
            });
        }
        if (customBgImport && customBgFileInput) {
            customBgImport.addEventListener('click', function () {
                if (!customBgImport.disabled) customBgFileInput.click();
            });
            customBgFileInput.addEventListener('change', function () {
                var file = this.files && this.files[0];
                this.value = '';
                if (file) importUserBg(file);
            });
        }
        if (customBgDelete) {
            customBgDelete.addEventListener('click', deleteCurrentUserBg);
        }
    }

    function initMotionControls() {
        speedSlider = document.getElementById('theme-fx-speed-range');
        speedValue = document.getElementById('theme-fx-speed-value');
        speedReset = document.getElementById('theme-fx-speed-reset');
        densitySlider = document.getElementById('theme-fx-density-range');
        densityValue = document.getElementById('theme-fx-density-value');
        densityReset = document.getElementById('theme-fx-density-reset');
        if (speedSlider) {
            speedSlider.addEventListener('input', function () {
                applySpeed(this.value, false);
            });
            speedSlider.addEventListener('change', function () {
                applySpeed(this.value, true);
            });
        }
        if (speedReset) {
            speedReset.addEventListener('click', function () {
                applySpeed(SPEED_DEFAULT, true);
            });
        }
        if (densitySlider) {
            densitySlider.addEventListener('input', function () {
                applyDensity(this.value, false);
            });
            densitySlider.addEventListener('change', function () {
                applyDensity(this.value, true);
            });
        }
        if (densityReset) {
            densityReset.addEventListener('click', function () {
                applyDensity(DENSITY_DEFAULT, true);
            });
        }
    }

    function initOpacityControls() {
        opacitySlider = document.getElementById('theme-fx-opacity-range');
        opacityValue = document.getElementById('theme-fx-opacity-value');
        opacityReset = document.getElementById('theme-fx-opacity-reset');
        if (opacitySlider) {
            opacitySlider.addEventListener('input', function () {
                applyOpacity(this.value, false);
            });
            opacitySlider.addEventListener('change', function () {
                applyOpacity(this.value, true);
            });
        }
        if (opacityReset) {
            opacityReset.addEventListener('click', function () {
                applyOpacity(OPACITY_DEFAULT, true);
            });
        }
    }

    function initFxControls() {
        fxSwitch = document.getElementById('theme-fx-enabled');
        if (fxSwitch) {
            fxSwitch.addEventListener('change', function () {
                setFxEnabled(this.checked, true);
            });
        }
    }

    window.addEventListener('resize', function () {
        if (!running) return;
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(function () {
            if (!running) return;
            // 打开/关闭详情页时 body.modal-open 会隐藏页面滚动条，浏览器会补发一次
            // resize；部分浏览器此时 innerWidth 会差一个滚动条宽度，但 canvas 尺寸
            // 实际没变，不能重新 seed。小于 32px 的纯宽度变化按滚动条抖动处理。
            var nextW = Math.max(1, window.innerWidth);
            var nextH = Math.max(1, window.innerHeight);
            var nextDpr = Math.min(window.devicePixelRatio || 1, 2);
            if (nextH === H && nextDpr === dpr && Math.abs(nextW - W) <= 32) return;
            // 只重建画布并按比例换算现有粒子，绝不 reseed：
            // 浏览器菜单栏/地址栏伸缩、窗口缩放时特效保持连续，不会整批重绘。
            resizeCanvas(false);
            repaintNow();
        }, 160);
    });

    document.addEventListener('visibilitychange', function () {
        if (!running) return;
        if (document.hidden) {
            if (rafId) {
                window.cancelAnimationFrame(rafId);
                rafId = 0;
            }
        } else if (!rafId) {
            lastTs = 0;
            rafId = window.requestAnimationFrame(frame);
        }
    });

    function init() {
        var grid = document.getElementById('theme-fx-grid');
        if (grid) {
            grid.addEventListener('click', function (event) {
                var button = event.target.closest ? event.target.closest('[data-fx]') : null;
                if (!button || !grid.contains(button)) return;
                setEffect(button.getAttribute('data-fx'));
            });
        }
        initBgControls();
        initCustomBgControls();
        initCustomFxControls();
        initMotionControls();
        initOpacityControls();
        initFxControls();
        bgEnabled = normalizeBgOn(readCookie(BG_ON_COOKIE));
        fxEnabled = normalizeBgOn(readCookie(FX_ON_COOKIE));
        bgFit = normalizeBgFit(readCookie(BG_FIT_COOKIE));
        applyBg(readCookie(BG_COOKIE), false);
        applyBgFit(bgFit, false);
        applySpeed(readCookie(SPEED_COOKIE), false);
        applyDensity(readCookie(DENSITY_COOKIE), false);
        applyOpacity(readCookie(OPACITY_COOKIE), false);
        current = normalize(readCookie(COOKIE));
        backgroundId = normalize(readCookie(CARD_COOKIE));
        if (backgroundId === 'custom') backgroundId = 'none';
        if (backgroundId === 'none' && current !== 'none' && current !== 'custom') backgroundId = current;
        customBgEnabled = normalizeCustomOn(readCookie(CUSTOM_BG_ON_COOKIE));
        customBgFile = normalizeCustomFile(readCookie(CUSTOM_BG_COOKIE));
        customFxFile = normalizeCustomFxFile(readCookie(CUSTOM_FX_COOKIE));
        customFxEnabled = normalizeCustomOn(readCookie(CUSTOM_FX_ON_COOKIE));
        customFxMotion = normalizeCustomFxMotion(readCookie(CUSTOM_FX_MOTION_COOKIE));
        if (customBgEnabled && !customBgFile) {
            // 只在开关打开时才落默认图；关闭状态不预先绑定当前特效，
            // 这样之后切换特效再打开开关，会从新特效的默认原画开始。
            customBgFile = defaultCustomBgFile();
            if (customBgFile) writeCookie(CUSTOM_BG_COOKIE, customBgFile);
        }
        syncButtons();
        syncEffectControls();
        syncBgControls();
        syncFxControls();
        applyCard(backgroundId);
        loadUserBgRecords();
        loadUserFxRecords();
        var themeMenu = document.getElementById('theme-picker-menu');
        if (themeMenu && window.MutationObserver) {
            new MutationObserver(syncCustomFxVisibility).observe(themeMenu, {
                attributes: true,
                attributeFilter: ['class']
            });
        }
        syncCustomFxVisibility();
        watchDialogs();
        document.addEventListener('pointerdown', onGiantPointerDown, true);
        document.addEventListener('click', onGiantClick, true);
        if (current !== 'none' && opacityPct > 0 && fxEnabled) start();
    }

    /* 设置导入导出用：读取当前自定义背景/特效的原始记录，交给导入导出脚本转成可传输的数据。 */
    function readCustomAssetForTransfer(token) {
        var isBg = isUserBgToken(token);
        var isFx = isUserFxToken(token);
        if (!isBg && !isFx) return Promise.resolve(null);
        var load = isBg ? ensureUserBgLoaded() : ensureUserFxLoaded();
        return load.then(function () {
            var entry = (isBg ? userBgEntries : userFxEntries)[token];
            if (!entry || !entry.record || !entry.record.blob) return null;
            var record = entry.record;
            return {
                kind: isBg ? 'bg' : 'fx',
                token: token,
                name: record.name || 'image',
                type: record.type || record.blob.type || 'image/webp',
                width: record.width || 0,
                height: record.height || 0,
                bytes: record.bytes || record.blob.size || 0,
                createdAt: record.createdAt || 0,
                blob: record.blob
            };
        });
    }

    /* 设置导入导出用：把传输过来的 Blob 写回 IndexedDB，并保留 Cookie 里的 token。 */
    function writeCustomAssetFromTransfer(asset) {
        if (!asset || typeof asset !== 'object') return Promise.reject(new Error('invalid asset'));
        var token = String(asset.token || '');
        var isBg = isUserBgToken(token);
        var isFx = isUserFxToken(token);
        if (!isBg && !isFx) return Promise.reject(new Error('invalid asset token'));
        var blob = asset.blob;
        if (!(blob instanceof Blob)) return Promise.reject(new Error('invalid asset blob'));
        var type = String(blob.type || asset.type || 'image/webp').toLowerCase();
        if (!/^image\/(jpeg|png|webp)$/.test(type)) return Promise.reject(new Error('invalid asset type'));
        var maxBytes = isBg ? USER_BG_MAX_BYTES : USER_FX_MAX_BYTES;
        if (blob.size > maxBytes) return Promise.reject(new Error('asset too large'));
        var id = isBg ? userBgIdOf(token) : token.slice(USER_FX_PREFIX.length);
        var record = {
            id: id,
            name: userBgName(asset.name || 'image'),
            type: type,
            width: Math.max(1, Number(asset.width) || 1),
            height: Math.max(1, Number(asset.height) || 1),
            bytes: blob.size,
            createdAt: Number(asset.createdAt) || Date.now(),
            blob: blob
        };
        return (isBg ? userBgPut(record) : userFxPut(record)).then(function () {
            var entries = isBg ? userBgEntries : userFxEntries;
            if (entries[token] && entries[token].url) {
                try { URL.revokeObjectURL(entries[token].url); } catch (e) { }
            }
            entries[token] = { record: record, url: URL.createObjectURL(record.blob) };
            return token;
        });
    }

    window.SiteEffects = {
        get: function () { return current; },
        set: function (id, options) { setEffect(id, options); },
        setBg: function (value, options) { applyBg(value, !options || options.persist !== false); },
        setBgEnabled: function (enabled, options) { setBgEnabled(enabled, !options || options.persist !== false); },
        setBgFit: function (value, options) { applyBgFit(value, !options || options.persist !== false); },
        setCustomBg: function (file, options) { setCustomBgFile(file, !options || options.persist !== false); },
        setCustomBgEnabled: function (enabled, options) { setCustomBgEnabled(enabled, !options || options.persist !== false); },
        setCustomFx: function (file, options) { setCustomFxFile(file, !options || options.persist !== false); },
        setCustomFxEnabled: function (enabled, options) { setCustomFxEnabled(enabled, !options || options.persist !== false); },
        setFxEnabled: function (enabled, options) { setFxEnabled(enabled, !options || options.persist !== false); },
        setSpeed: function (value, options) { applySpeed(value, !options || options.persist !== false); },
        setDensity: function (value, options) { applyDensity(value, !options || options.persist !== false); },
        setOpacity: function (value, options) { applyOpacity(value, !options || options.persist !== false); },
        readCustomAsset: readCustomAssetForTransfer,
        writeCustomAsset: writeCustomAssetFromTransfer,
        _debug: function () {
            return {
                effect: current,
                background: backgroundId,
                bgPct: bgPct,
                bgEnabled: bgEnabled,
                bgFit: bgFit,
                customBgEnabled: customBgEnabled,
                customBgFile: customBgFile,
                userBackgrounds: Object.keys(userBgEntries).length,
                userBgBusy: userBgBusy,
                customFxFile: customFxFile,
                customFxEnabled: customFxEnabled,
                customFxActive: customFxActive(),
                customFxMotion: customFxMotion,
                customFxImage: customFxImage ? { w: customFxImage.naturalWidth || customFxImage.width, h: customFxImage.naturalHeight || customFxImage.height } : null,
                userEffects: Object.keys(userFxEntries).length,
                userFxBusy: userFxBusy,
                fxEnabled: fxEnabled,
                speedPct: speedPct,
                densityPct: densityPct,
                opacityPct: opacityPct,
                opacityFactor: opacityFactor,
                running: running,
                speedFactor: speedFactor,
                densityFactor: densityFactor,
                items: items.length,
                meteors: meteors.length,
                lightningBolts: lightningBolts.length,
                lightningFlash: lightningFlash ? { life: +lightningFlash.life.toFixed(2), ttl: +lightningFlash.ttl.toFixed(2) } : null,
                batSample: current === 'bat' ? items.slice(0, 6).map(function (p) {
                    return { x: Math.round(p.x), y: Math.round(p.y), life: +p.life.toFixed(2), ttl: +p.ttl.toFixed(2), z0: +p.z0.toFixed(2), z1: +p.z1.toFixed(2) };
                }) : [],
                dandelionSample: current === 'dandelion' ? items.slice(0, 8).map(function (p) {
                    return { x: Math.round(p.x), y: Math.round(p.y), rot: +p.rot.toFixed(3), vr: +p.vr.toFixed(3) };
                }) : [],
                dandelionMaxAbs: current === 'dandelion' ? +items.reduce(function (m, p) { return Math.max(m, Math.abs(p.rot)); }, 0).toFixed(3) : 0,
                bubblePops: bubblePops.length,
                bubblePopSample: bubblePops.slice(0, 5).map(function (q) {
                    return { x: Math.round(q.x), y: Math.round(q.y), life: +q.life.toFixed(2) };
                }),
                bubbleSample: current === 'bubble' ? items.slice(0, 6).map(function (p) {
                    return { x: Math.round(p.x), y: Math.round(p.y), s: +p.s.toFixed(1) };
                }) : [],
                ghostEyes: current === 'ghost' ? items.slice(0, 10).map(function (p) {
                    var names = ['round', 'arrow', 'dash', 'double', 'cross', 'heart', 'caret', 'dotR', 'dotL'];
                    return { l: names[ghostEyeType(p.eyeLeft)], r: names[ghostEyeType(p.eyeRight)] };
                }) : [],
                ghostDirs: current === 'ghost' ? items.slice(0, 20).map(function (p) {
                    return p.vx < 0 ? 'left' : 'right';
                }) : [],
                sparks: sparks.length,
                fireworkRockets: fireworkRockets.length,
                spiderBabies: spiderBabies.length,
                babyStates: spiderBabies.reduce(function (acc, p) {
                    acc[p.state] = (acc[p.state] || 0) + 1;
                    return acc;
                }, {}),
                babySample: spiderBabies.slice(0, 8).map(function (p) {
                    return { x: Math.round(p.x), y: Math.round(p.y), state: p.state, dir: p.dir || 0 };
                }),
                giants: items.filter(function (p) { return !!p.isGiant && p.state !== 'wait'; }).length,
                giantPositions: items.filter(function (p) { return !!p.isGiant && p.state !== 'wait'; }).map(function (p) {
                    return { x: Math.round(p.x), y: Math.round(p.y), s: p.s, state: p.state };
                }),
                spiderPositions: items.map(function (p) {
                    return { x: Math.round(p.x), y: Math.round(p.y), state: p.state, s: p.s, giant: !!p.isGiant };
                }),
                rafId: rafId,
                running: running,
                W: W,
                H: H
            };
        },
        _debugSprite: function (kind, pose, dark, leftEye, rightEye) {
            var arr = kind === 'bat' ? (dark ? batFramesDark : batFramesLight)
                : kind === 'gull' ? (dark ? gullFramesDark : gullFramesLight)
                : (dark ? ghostFramesDark : ghostFramesLight);
            if (!arr || !arr[0]) return '';
            var src = arr[Math.max(0, Math.min(arr.length - 1, pose || 0))];
            var out = document.createElement('canvas');
            out.width = src.width * 3;
            out.height = src.height * 3;
            var og = out.getContext('2d');
            og.fillStyle = '#1b1f27';
            og.fillRect(0, 0, out.width, out.height);
            og.imageSmoothingEnabled = true;
            og.drawImage(src, 0, 0, out.width, out.height);
            if (kind === 'ghost') {
                og.save();
                // 幽灵帧是 2× 超采样（360×300），out 又是帧的 3×，
                // 所以 180 逻辑坐标到 out 像素的倍率是 6。
                og.scale(6, 6);
                drawGhostEyes(og, ghostEyeType(leftEye), typeof rightEye === 'number' ? ghostEyeType(rightEye) : 1, dark);
                og.restore();
            }
            return out.toDataURL('image/png');
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();











