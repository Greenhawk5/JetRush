// Jet Rush v2.0.0 REBORN — Authoritative Cosmetic Catalog (Shared Server + Client)
// 100% Cosmetic-only: NEVER alters physics, hitboxes, PRNG, scoring, or SimulationCore replay hashes.
// Server uses this module as the single source of truth for item IDs, prices, slots, and availability.

export const CATALOG_VERSION = '2.4.0-c4';

export const RETIRED_ITEM_IDS = Object.freeze([
    'char_shadow_operative',
    'char_experimental_scientist',
    'jp_cryo_reactor',
    'jp_thunder_drive',
    'jp_golden_propulsion',
    'jp_legacy_industrial',
    'trail_ice_crystals',
    'trail_golden_sparks',
    'env_industrial_night',
    'env_frozen_station',
    'env_volcanic_reactor',
    'npc_industrial_crew',
    'npc_security_unit',
    'vic_cyber_confetti'
]);
const RETIRED_ITEM_SET = new Set(RETIRED_ITEM_IDS);

export const CosmeticCategory = {
    CHARACTER: 'character_skin',
    JETPACK: 'jetpack_skin',
    TRAIL: 'trail_effect',
    ENVIRONMENT: 'environment_theme',
    NPC: 'npc_pack',
    VICTORY: 'victory_effect'
};

export const CosmeticRarity = {
    COMMON: 'common',
    RARE: 'rare',
    EPIC: 'epic',
    LEGENDARY: 'legendary',
    MYTHIC: 'mythic'
};

export const RARITY_META = {
    [CosmeticRarity.COMMON]: { color: '#64b5f6', bg: 'rgba(100,181,246,0.14)', labelEn: 'COMMON', labelFa: 'معمولی', order: 1 },
    [CosmeticRarity.RARE]: { color: '#00e5ff', bg: 'rgba(0,229,255,0.16)', labelEn: 'RARE', labelFa: 'کمیاب', order: 2 },
    [CosmeticRarity.EPIC]: { color: '#c084fc', bg: 'rgba(192,132,252,0.18)', labelEn: 'EPIC', labelFa: 'حماسی', order: 3 },
    [CosmeticRarity.LEGENDARY]: { color: '#fbbf24', bg: 'rgba(251,191,36,0.22)', labelEn: 'LEGENDARY', labelFa: 'افسانه‌ای', order: 4 },
    [CosmeticRarity.MYTHIC]: { color: '#ff477e', glow: '#fbbf24', bg: 'rgba(255,71,126,0.24)', labelEn: 'MYTHIC', labelFa: 'اسطوره‌ای', order: 5 }
};

export const DEFAULT_LOADOUT = Object.freeze({
    character_skin: 'char_vanguard_default',
    jetpack_skin: 'jp_standard_assault',
    trail_effect: 'trail_cyan_energy',
    environment_theme: 'env_classic_lab',
    npc_pack: 'npc_research_team',
    victory_effect: 'vic_classic_burst'
});

export const LOADOUT_SLOTS = Object.freeze([
    CosmeticCategory.CHARACTER,
    CosmeticCategory.JETPACK,
    CosmeticCategory.TRAIL,
    CosmeticCategory.ENVIRONMENT,
    CosmeticCategory.NPC,
    CosmeticCategory.VICTORY
]);

export const COSMETIC_CATALOG = Object.freeze([
    // ==================== E1. CHARACTER SKINS (8) ====================
    {
        itemId: 'char_vanguard_default',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Original Pilot',
        nameFa: 'خلبان پیشتاز',
        descEn: 'Standard Arvan Vanguard MK-IV pressurized flight exosuit with panoramic cyan HUD visor.',
        descFa: 'لباس پروازی استاندارد پیشتاز MK-IV با کلاهخود وایزر فیروزه‌ای و زره تیتانیوم.',
        price: 0,
        rarity: CosmeticRarity.COMMON,
        isDefault: true,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#22365c', suitHi: '#3d5c8c', armor: '#d4e2f2', helmet: '#e0ecf8',
            visor: '#00e5ff', visorCore: '#c8fcff', accent: '#ffce36', boot: '#4d607a',
            crest: 'aero', emblem: 'core', useAtlasDefault: true
        }
    },
    {
        itemId: 'char_arctic_engineer',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Arctic Engineer',
        nameFa: 'مهندس قطبی',
        descEn: 'Thermal sub-zero parka shell with glacier-blue goggles and frost-sealed boots.',
        descFa: 'زره عایق حرارتی قطبی با عینک یخی آبی و پوشش ضدسرمای آزمایشگاه‌های یخ‌زده.',
        price: 110,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#cfdce8', suitHi: '#ecf4fc', armor: '#7dd3fc', helmet: '#f0f7ff',
            visor: '#38bdf8', visorCore: '#e0f2fe', accent: '#0284c7', boot: '#334155',
            crest: 'hood', emblem: 'frost'
        }
    },
    {
        itemId: 'char_neon_ranger',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Neon Ranger',
        nameFa: 'رنجر نئونی',
        descEn: 'Synth-carbon recon suit illuminated with high-contrast electric magenta and cyan strips.',
        descFa: 'لباس شناسایی کربنی با خطوط نئونی سرخابی و فیروزه‌ای برای ماموریت‌های شبانه.',
        price: 150,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#181430', suitHi: '#2a2252', armor: '#e879f9', helmet: '#1f1840',
            visor: '#00ffd5', visorCore: '#ffffff', accent: '#f43f5e', boot: '#2b1e4a',
            crest: 'dual_fin', emblem: 'chevron'
        }
    },
    {
        itemId: 'char_inferno_commander',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Inferno Commander',
        nameFa: 'فرمانده آتشین',
        descEn: 'Volcanic heat-shielded assault plate with molten orange visor and horned brow crest.',
        descFa: 'زره مقاوم در برابر حرارت آتشفشانی با وایزر گدازه‌ای نارنجی و تاج فرماندهی.',
        price: 280,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#381616', suitHi: '#5e221e', armor: '#f97316', helmet: '#4a1b18',
            visor: '#ffdd44', visorCore: '#fff9c4', accent: '#ef4444', boot: '#291212',
            crest: 'horns', emblem: 'flame'
        }
    },
    {
        itemId: 'char_shadow_operative',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Shadow Operative',
        nameFa: 'مأمور سایه',
        descEn: 'Matte obsidian stealth rig with crimson tri-optic targeting visor.',
        descFa: 'زره مخفی‌کاری مشکی مات با حسگر سه‌گانه لیزری سرخ برای عملیات ویژه.',
        price: 360,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#12151f', suitHi: '#1f2536', armor: '#334155', helmet: '#0f131c',
            visor: '#ff2e4c', visorCore: '#ff99a8', accent: '#94a3b8', boot: '#0b0e16',
            crest: 'stealth', emblem: 'tri'
        }
    },
    {
        itemId: 'char_experimental_scientist',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Experimental Scientist',
        nameFa: 'دانشمند آزمایشگاهی',
        descEn: 'Chief propulsion researcher wearing an armored lab coat and emerald holo-goggles.',
        descFa: 'پژوهشگر ارشد پیشرانه با روپوش آزمایشگاهی زره‌پوش و عینک هولوگرافیک زمردی.',
        price: 680,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#dde8f2', suitHi: '#f8fbff', armor: '#10b981', helmet: '#e2e8f0',
            visor: '#34d399', visorCore: '#d1fae5', accent: '#06b6d4', boot: '#1e293b',
            crest: 'goggles', emblem: 'atom'
        }
    },
    {
        itemId: 'char_plasma_specialist',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Plasma Specialist',
        nameFa: 'متخصص پلاسما',
        descEn: 'Containment harness channeling glowing ultraviolet plasma veins across titanium plates.',
        descFa: 'زره مهار پلاسما با رگه‌های درخشان بنفش ماوراءبنفش روی صفحات تیتانیوم.',
        price: 920,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#1f163b', suitHi: '#342466', armor: '#a855f7', helmet: '#271c4a',
            visor: '#e879f9', visorCore: '#ffffff', accent: '#38bdf8', boot: '#1a1233',
            crest: 'halo_arc', emblem: 'plasma'
        }
    },
    {
        itemId: 'char_golden_aviator',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Golden Aviator',
        nameFa: 'هوانورد طلایی',
        descEn: 'Prestige anodized 24K titanium ceremonial flight armor with solar crown crest.',
        descFa: 'زره تشریفاتی طلای ۲۴ عیار تیتانیومی با تاج خورشیدی و درخشش افسانه‌ای.',
        price: 1800,
        rarity: CosmeticRarity.LEGENDARY,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#78500c', suitHi: '#b47c18', armor: '#fbbf24', helmet: '#f59e0b',
            visor: '#00f0ff', visorCore: '#ffffff', accent: '#fef08a', boot: '#452b06',
            crest: 'crown', emblem: 'star'
        }
    },

    // ==================== E2. JETPACK SKINS (8) ====================
    {
        itemId: 'jp_standard_assault',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Standard Assault',
        nameFa: 'جت‌پک تهاجمی استاندارد',
        descEn: 'Original MK-IV twin-turbine industrial chassis with rotary plasma-kinetic autocannon.',
        descFa: 'شاسی دوتوربینه صنعتی MK-IV با توپ چرخان استاندارد و نوار هشدار طلایی.',
        price: 0,
        rarity: CosmeticRarity.COMMON,
        isDefault: true,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'assault', body: '#4c5e76', hi: '#8aa2be', accent: '#ffce36',
            core: '#00e5ff', flameOuter: '#ff7616', flameInner: '#ffd63e', flameCore: '#fffef0',
            muzzleColor: '#ffe082', useAtlasDefault: true
        }
    },
    {
        itemId: 'jp_inferno_engine',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Inferno Engine',
        nameFa: 'موتور جهنمی',
        descEn: 'Forged volcanic slag turbine discharging superheated crimson magma plumes.',
        descFa: 'توربین آتشفشانی با دریچه‌های گدازه سرخ و شعله‌های آتشین پرانرژی.',
        price: 130,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'inferno', body: '#3b1815', hi: '#7c2d12', accent: '#f97316',
            core: '#ff4500', flameOuter: '#dc2626', flameInner: '#f97316', flameCore: '#fef08a',
            muzzleColor: '#fb923c'
        }
    },
    {
        itemId: 'jp_cryo_reactor',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Cryogenic Reactor',
        nameFa: 'راکتور برودتی',
        descEn: 'Pressurized liquid-nitrogen canisters venting sub-zero crystalline frost jets.',
        descFa: 'مخازن نیتروژن مایع تحت فشار با خروجی یخی کریستالی و درخشش آبی سرد.',
        price: 260,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'cryo', body: '#1e3a5f', hi: '#7dd3fc', accent: '#38bdf8',
            core: '#e0f2fe', flameOuter: '#0284c7', flameInner: '#7dd3fc', flameCore: '#ffffff',
            muzzleColor: '#bae6fd'
        }
    },
    {
        itemId: 'jp_thunder_drive',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Thunder Drive',
        nameFa: 'رانشگر تندر',
        descEn: 'Twin copper-wound Tesla coils crackling with high-voltage arc propulsion.',
        descFa: 'سیم‌پیچ‌های دوقلوی تسلا با جرقه‌های پرولتاژ و رانش قوس الکتریکی.',
        price: 380,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'thunder', body: '#232f4a', hi: '#d97706', accent: '#facc15',
            core: '#60a5fa', flameOuter: '#2563eb', flameInner: '#facc15', flameCore: '#ffffff',
            muzzleColor: '#93c5fd'
        }
    },
    {
        itemId: 'jp_plasma_core',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Plasma Core',
        nameFa: 'هسته پلاسما',
        descEn: 'Magnetic containment sphere suspending hyper-ionized magenta plasma exhaust.',
        descFa: 'کره مغناطیسی مهار پلاسما با خروجی یونیزه سرخابی-بنفش پرقدرت.',
        price: 720,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'plasma', body: '#2a184a', hi: '#a855f7', accent: '#e879f9',
            core: '#f0abfc', flameOuter: '#9333ea', flameInner: '#e879f9', flameCore: '#ffffff',
            muzzleColor: '#f5d0fe'
        }
    },
    {
        itemId: 'jp_laser_array',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Laser Array',
        nameFa: 'آرایه لیزری',
        descEn: 'Precision tri-prism optical rail array projecting focused emerald photon pulses.',
        descFa: 'آرایه سه‌منشوری نوری با پرتوهای متمرکز فوتونی سبز زمردی.',
        price: 880,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'laser', body: '#132a2e', hi: '#34d399', accent: '#10b981',
            core: '#6ee7b7', flameOuter: '#059669', flameInner: '#34d399', flameCore: '#ecfdf5',
            muzzleColor: '#a7f3d0'
        }
    },
    {
        itemId: 'jp_golden_propulsion',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Golden Propulsion',
        nameFa: 'پیشرانه طلایی',
        descEn: 'Ceremonial sculpted gold aerospace turbines with radiant solar-gold exhaust.',
        descFa: 'توربین‌های هوافضای زرین با حکاکی دقیق و شعله طلایی خیره‌کننده.',
        price: 1650,
        rarity: CosmeticRarity.LEGENDARY,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'golden', body: '#8a5a10', hi: '#fde047', accent: '#fbbf24',
            core: '#00f0ff', flameOuter: '#d97706', flameInner: '#fde047', flameCore: '#ffffff',
            muzzleColor: '#fef08a'
        }
    },
    {
        itemId: 'jp_quantum_prototype',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Quantum Prototype',
        nameFa: 'نمونه کوانتومی',
        descEn: 'Experimental zero-point gyroscopic ring thruster bending iridescent light.',
        descFa: 'پیشرانه آزمایشی حلقه‌ای کوانتومی با هسته معلق و هاله رنگی چندطیفی.',
        price: 2400,
        rarity: CosmeticRarity.LEGENDARY,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'quantum', body: '#101830', hi: '#38bdf8', accent: '#c084fc',
            core: '#00ffd5', flameOuter: '#7c3aed', flameInner: '#00e5ff', flameCore: '#ffffff',
            muzzleColor: '#67e8f9'
        }
    },

    // ==================== E3. FLIGHT TRAILS (6) ====================
    {
        itemId: 'trail_cyan_energy',
        category: CosmeticCategory.TRAIL,
        nameEn: 'Cyan Energy',
        nameFa: 'رد انرژی فیروزه‌ای',
        descEn: 'Clean ionized cyan slipstream wisps trailing your jetpack nozzle.',
        descFa: 'رد ملایم انرژی فیروزه‌ای در پشت جت‌پک هنگام پرواز.',
        price: 0,
        rarity: CosmeticRarity.COMMON,
        isDefault: true,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { colors: ['#00e5ff', '#7cf4ff', '#ffffff'], shape: 'circle', rate: 1, size: 3.0 }
    },
    {
        itemId: 'trail_fire',
        category: CosmeticCategory.TRAIL,
        nameEn: 'Fire Trail',
        nameFa: 'رد شعله آتشین',
        descEn: 'Blazing amber and crimson ember stream bursting from every climb.',
        descFa: 'رد شعله و اخگرهای آتشین نارنجی و سرخ در تمام مسیر اوج‌گیری.',
        price: 80,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { colors: ['#ff4500', '#ff9800', '#ffe066'], shape: 'spark', rate: 2, size: 3.8 }
    },
    {
        itemId: 'trail_ice_crystals',
        category: CosmeticCategory.TRAIL,
        nameEn: 'Ice Crystals',
        nameFa: 'کریستال‌های یخ',
        descEn: 'Shimmering geometric frost shards drifting behind your flight path.',
        descFa: 'بلورهای درخشان یخ که در مسیر پرواز در هوا معلق می‌مانند.',
        price: 120,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: { colors: ['#38bdf8', '#bae6fd', '#ffffff'], shape: 'diamond', rate: 2, size: 3.6 }
    },
    {
        itemId: 'trail_golden_sparks',
        category: CosmeticCategory.TRAIL,
        nameEn: 'Golden Sparks',
        nameFa: 'جرقه‌های طلایی',
        descEn: 'Glittering cascade of champagne-gold stars and metallic sparks.',
        descFa: 'آبشاری از جرقه‌ها و ستاره‌های طلایی درخشان در آسمان آزمایشگاه.',
        price: 240,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: { colors: ['#fbbf24', '#fef08a', '#ffffff'], shape: 'star', rate: 2, size: 4.0 }
    },
    {
        itemId: 'trail_electric_arc',
        category: CosmeticCategory.TRAIL,
        nameEn: 'Electric Arc',
        nameFa: 'قوس الکتریکی',
        descEn: 'Crackling cobalt-and-gold lightning jolts snapping across your wake.',
        descFa: 'صاعقه‌ها و قوس‌های الکتریکی پرانرژی آبی و طلایی در پشت خلبان.',
        price: 620,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { colors: ['#3b82f6', '#00e5ff', '#facc15'], shape: 'bolt', rate: 2, size: 4.4 }
    },
    {
        itemId: 'trail_plasma_stream',
        category: CosmeticCategory.TRAIL,
        nameEn: 'Plasma Stream',
        nameFa: 'جریان پلاسما',
        descEn: 'Radiant violet-cyan plasma rings pulsing smoothly through the corridor.',
        descFa: 'حلقه‌های پلاسمای درخشان بنفش و فیروزه‌ای با افکت نوری افسانه‌ای.',
        price: 1450,
        rarity: CosmeticRarity.LEGENDARY,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { colors: ['#c084fc', '#00e5ff', '#f472b6'], shape: 'ring', rate: 2, size: 5.2 }
    },

    // ==================== E4. ENVIRONMENT THEMES (6) ====================
    {
        itemId: 'env_classic_lab',
        category: CosmeticCategory.ENVIRONMENT,
        nameEn: 'Classic Laboratory',
        nameFa: 'آزمایشگاه کلاسیک',
        descEn: 'Signature Arvan Sector 04 slate-navy testing bay with amber floor guides.',
        descFa: 'آزمایشگاه کلاسیک بخش ۰۴ آروان با دیوارهای سرمه‌ای و خطوط راهنمای کهربایی.',
        price: 0,
        rarity: CosmeticRarity.COMMON,
        isDefault: true,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            farTop: '#0a101d', farMid: '#111b2e', farBot: '#0c1525',
            panelFill: '#131f34', panelBorder: '#1e2e49',
            pillarDark: '#121a29', pillarLight: '#2b3c57',
            caution: '#f2b822', lightCone: 'rgba(130, 225, 255, 0.13)',
            beacon: '#ff3a4a', ledA: '#00e5ff', ledB: '#00ff88',
            floorTop: '#27354d', floorBot: '#0b101b', floorStrip: '#ffbe30', floorGlow: '#fff3b0',
            ceilTop: '#0d131f', ceilBot: '#233149', plaqueText: 'SECTOR 04'
        }
    },
    {
        itemId: 'env_industrial_night',
        category: CosmeticCategory.ENVIRONMENT,
        nameEn: 'Industrial Nightshift',
        nameFa: 'شیفت شب صنعتی',
        descEn: 'Smoky graphite turbine foundry illuminated by warm sodium floodlights.',
        descFa: 'کارخانه صنعتی شبانه با سازه‌های فولادی گرافیتی و نورپردازی سدیمی گرم.',
        price: 140,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            farTop: '#0b0e12', farMid: '#171c24', farBot: '#0f1319',
            panelFill: '#1a2029', panelBorder: '#2a3340',
            pillarDark: '#161a21', pillarLight: '#38414f',
            caution: '#ff8c1a', lightCone: 'rgba(255, 183, 77, 0.13)',
            beacon: '#ff9800', ledA: '#ffb74d', ledB: '#ffd54f',
            floorTop: '#2c323b', floorBot: '#0c0f14', floorStrip: '#ff8c1a', floorGlow: '#ffe0b2',
            ceilTop: '#0c0f14', ceilBot: '#272d38', plaqueText: 'FOUNDRY 09'
        }
    },
    {
        itemId: 'env_frozen_station',
        category: CosmeticCategory.ENVIRONMENT,
        nameEn: 'Frozen Research Station',
        nameFa: 'ایستگاه پژوهشی یخی',
        descEn: 'Sub-zero arctic cryo-vault lined with glacier observation panes and aqua beacons.',
        descFa: 'ایستگاه برودتی قطبی با پنجره‌های یخ‌زده، نور آبی سرد و چراغ‌های فیروزه‌ای.',
        price: 320,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            farTop: '#07131e', farMid: '#0e2538', farBot: '#081826',
            panelFill: '#102c42', panelBorder: '#1f4969',
            pillarDark: '#0f2336', pillarLight: '#2c5270',
            caution: '#38bdf8', lightCone: 'rgba(125, 211, 252, 0.15)',
            beacon: '#38bdf8', ledA: '#7dd3fc', ledB: '#e0f2fe',
            floorTop: '#1f3f59', floorBot: '#071420', floorStrip: '#38bdf8', floorGlow: '#e0f2fe',
            ceilTop: '#071421', ceilBot: '#1c3a52', plaqueText: 'CRYO BAY 02'
        }
    },
    {
        itemId: 'env_neon_facility',
        category: CosmeticCategory.ENVIRONMENT,
        nameEn: 'Neon Research Facility',
        nameFa: 'مرکز تحقیقاتی نئون',
        descEn: 'Cybernetic indigo corridor bathed in electric magenta beams and cyan grids.',
        descFa: 'راهروی سایبری نئونی با نورپردازی بنفش، خطوط لیزری سرخابی و پنل‌های درخشان.',
        price: 650,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            farTop: '#09061a', farMid: '#181036', farBot: '#0d0924',
            panelFill: '#1d1440', panelBorder: '#35246b',
            pillarDark: '#160f30', pillarLight: '#3a2870',
            caution: '#e879f9', lightCone: 'rgba(232, 121, 249, 0.14)',
            beacon: '#f43f5e', ledA: '#00e5ff', ledB: '#e879f9',
            floorTop: '#291c52', floorBot: '#0b071c', floorStrip: '#00e5ff', floorGlow: '#f5d0fe',
            ceilTop: '#0b071e', ceilBot: '#291b54', plaqueText: 'NEON LAB X'
        }
    },
    {
        itemId: 'env_volcanic_reactor',
        category: CosmeticCategory.ENVIRONMENT,
        nameEn: 'Volcanic Reactor',
        nameFa: 'راکتور آتشفشانی',
        descEn: 'Geothermal core tunnel glowing with furnace conduits and molten gold rails.',
        descFa: 'تونل راکتور زمین‌گرمایی با دیواره‌های بازالتی و درخشش گدازه‌های طلایی.',
        price: 850,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            farTop: '#160908', farMid: '#2b110d', farBot: '#170a08',
            panelFill: '#2e1511', panelBorder: '#52241d',
            pillarDark: '#24100d', pillarLight: '#4f2720',
            caution: '#ff7043', lightCone: 'rgba(255, 112, 67, 0.15)',
            beacon: '#ff3d00', ledA: '#ff9f1c', ledB: '#ff5252',
            floorTop: '#3d1c16', floorBot: '#140806', floorStrip: '#ff9f1c', floorGlow: '#ffe082',
            ceilTop: '#160907', ceilBot: '#3b1914', plaqueText: 'CORE 7700K'
        }
    },
    {
        itemId: 'env_deep_space',
        category: CosmeticCategory.ENVIRONMENT,
        nameEn: 'Deep Space Hangar',
        nameFa: 'آشیانه اعماق فضا',
        descEn: 'Orbital dreadnought flight deck overlooking starfields and nebula light shafts.',
        descFa: 'آشیانه فضایی مداری با پنجره‌های رو به کهکشان، ستارگان و نورهای بنفش کیهانی.',
        price: 1950,
        rarity: CosmeticRarity.LEGENDARY,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            farTop: '#04060e', farMid: '#0b1124', farBot: '#050814',
            panelFill: '#101933', panelBorder: '#243461',
            pillarDark: '#0d1429', pillarLight: '#28396b',
            caution: '#818cf8', lightCone: 'rgba(129, 140, 248, 0.15)',
            beacon: '#c084fc', ledA: '#38bdf8', ledB: '#a78bfa',
            floorTop: '#1a2547', floorBot: '#060914', floorStrip: '#a78bfa', floorGlow: '#e0e7ff',
            ceilTop: '#050814', ceilBot: '#1a2547', plaqueText: 'ORBITAL 01',
            starfield: true
        }
    },

    // ==================== E5. NPC APPEARANCE PACKS (4) ====================
    {
        itemId: 'npc_research_team',
        category: CosmeticCategory.NPC,
        nameEn: 'Research Team',
        nameFa: 'تیم پژوهشی',
        descEn: 'Original Arvan lab scientists in cleanroom coats with cyan holo-visors.',
        descFa: 'دانشمندان آزمایشگاه آروان با روپوش‌های سفید و عینک‌های هولوگرافیک فیروزه‌ای.',
        price: 0,
        rarity: CosmeticRarity.COMMON,
        isDefault: true,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { style: 'research', coat: '#e8f0f8', pants: '#2c3e55', accent: '#00e5ff', helm: null, useAtlasDefault: true }
    },
    {
        itemId: 'npc_industrial_crew',
        category: CosmeticCategory.NPC,
        nameEn: 'Industrial Crew',
        nameFa: 'خدمه صنعتی',
        descEn: 'Sector technicians in amber hard-hats and high-visibility engineering coveralls.',
        descFa: 'تکنسین‌های فنی با کلاه ایمنی زرد، جلیقه شب‌نما و لباس کار صنعتی.',
        price: 90,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: { style: 'industrial', coat: '#d97706', pants: '#334155', accent: '#fde047', helm: '#facc15' }
    },
    {
        itemId: 'npc_security_unit',
        category: CosmeticCategory.NPC,
        nameEn: 'Security Unit',
        nameFa: 'واحد امنیتی',
        descEn: 'Facility patrol officers in armored navy vests and crimson tactical helmets.',
        descFa: 'افسران امنیتی مجتمع با جلیقه ضدضربه سرمه‌ای و کلاه تاکتیکی با وایزر سرخ.',
        price: 250,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: { style: 'security', coat: '#1e293b', pants: '#0f172a', accent: '#ff3850', helm: '#334155' }
    },
    {
        itemId: 'npc_experimental_robots',
        category: CosmeticCategory.NPC,
        nameEn: 'Experimental Robots',
        nameFa: 'ربات‌های آزمایشی',
        descEn: 'Autonomous chrome service droids with domed LED faces and glowing power cores.',
        descFa: 'ربات‌های هوشمند خدماتی با بدنه کرومی، نمایشگر LED چهره و هسته درخشان.',
        price: 750,
        rarity: CosmeticRarity.EPIC,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { style: 'robot', coat: '#94a3b8', pants: '#475569', accent: '#00ffd5', helm: '#cbd5e1' }
    },

    // ==================== E6. VICTORY & PROFILE EFFECTS (4) ====================
    {
        itemId: 'vic_classic_burst',
        category: CosmeticCategory.VICTORY,
        nameEn: 'Standard Telemetry',
        nameFa: 'تله‌متری استاندارد',
        descEn: 'Clean cyan-gold Arvan Edge debriefing frame on run completion.',
        descFa: 'قاب استاندارد گزارش پرواز با رنگ‌بندی فیروزه‌ای و طلایی.',
        price: 0,
        rarity: CosmeticRarity.COMMON,
        isDefault: true,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { frameColor: '#314566', accent: '#ffcc00', fx: 'none' }
    },
    {
        itemId: 'vic_cyber_confetti',
        category: CosmeticCategory.VICTORY,
        nameEn: 'Cyber Shards',
        nameFa: 'جرقه‌های سایبری',
        descEn: 'Luminous holographic cyan and mint celebration shards on Game Over summary.',
        descFa: 'بارش ذرات هولوگرافیک فیروزه‌ای و نعنایی در صفحه پایان پرواز.',
        price: 100,
        rarity: CosmeticRarity.COMMON,
        isDefault: false,
        featured: false,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: { frameColor: '#00e5ff', accent: '#00ffcc', fx: 'shards' }
    },
    {
        itemId: 'vic_solar_flare',
        category: CosmeticCategory.VICTORY,
        nameEn: 'Solar Nova',
        nameFa: 'ابرنواختر خورشیدی',
        descEn: 'Radiant rotating solar beams framing your distance card and personal bests.',
        descFa: 'پرتوهای درخشان خورشیدی چرخان پیرامون کارت رکورد در پایان پرواز.',
        price: 300,
        rarity: CosmeticRarity.RARE,
        isDefault: false,
        featured: false,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { frameColor: '#f59e0b', accent: '#fde047', fx: 'rays' }
    },
    {
        itemId: 'vic_quantum_crown',
        category: CosmeticCategory.VICTORY,
        nameEn: 'Quantum Crown',
        nameFa: 'تاج کوانتومی',
        descEn: 'Prestigious gilded-violet animated crown crest and aurora frame on your summary.',
        descFa: 'تاج طلایی-بنفش متحرک با هاله شفق کوانتومی در بالای گزارش پرواز.',
        price: 1500,
        rarity: CosmeticRarity.LEGENDARY,
        isDefault: false,
        featured: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { frameColor: '#fbbf24', accent: '#c084fc', fx: 'crown' }
    },

    // ==================== E7. LEGACY ARCHIVE — MYTHIC COLLECTION (6) ====================
    // Authentic original v1.9.1 archival designs recovered from MIT-licensed release assets.
    {
        itemId: 'char_legacy_pilot',
        category: CosmeticCategory.CHARACTER,
        nameEn: 'Legacy Pilot',
        nameFa: 'خلبان کلاسیک (آرشیو)',
        descEn: 'Authentic original Jet Rush v1.9.1 archival protagonist recovered verbatim from the classic sprite vault.',
        descFa: 'شخصیت اصلی و اصیل نسخه کلاسیک v1.9.1 جت راش بازگردانی‌شده مستقیم از آرشیو تاریخی.',
        price: 10000,
        rarity: CosmeticRarity.MYTHIC,
        isDefault: false,
        featured: true,
        isLegacy: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            suit: '#22456e', suitHi: '#3d6b9c', armor: '#d8dde6', helmet: '#4a2e18',
            visor: '#ffcc88', visorCore: '#ffffff', accent: '#e0b043', boot: '#2b221e',
            useLegacyAtlas: true, legacyRole: 'pilot'
        }
    },
    {
        itemId: 'char_legacy_scientist',
        category: CosmeticCategory.NPC,
        nameEn: 'Legacy Scientist',
        nameFa: 'دانشمند کلاسیک (آرشیو)',
        descEn: 'Authentic v1.9.1 hazmat laboratory researcher patrolling the classic sector floor.',
        descFa: 'پژوهشگر اصیل لباس‌ایمنی نسخه کلاسیک v1.9.1 در حال گشت‌زنی و کار در راهروی آزمایشگاه.',
        price: 8500,
        rarity: CosmeticRarity.MYTHIC,
        isDefault: false,
        featured: false,
        isLegacy: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'legacy_npc_solo', coat: '#e2e8f0', pants: '#334155', accent: '#f59e0b', helm: null,
            useLegacyAtlas: true, legacyNpcVariant: 0
        }
    },
    {
        itemId: 'jp_legacy_mg',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Legacy Jetpack',
        nameFa: 'جت‌پک مسلسل کلاسیک',
        descEn: 'Original v1.9.1 rotary machine-gun jetpack and classic pixel flame recovered directly from the vault.',
        descFa: 'جت‌پک مسلسل اصیل نسخه v1.9.1 با شعله کلاسیک بازگردانی‌شده از آرشیو اصلی بازی.',
        price: 8000,
        rarity: CosmeticRarity.MYTHIC,
        isDefault: false,
        featured: true,
        isLegacy: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'legacy_mg', body: '#525f52', hi: '#8d9b8d', accent: '#f2be22',
            core: '#ff9800', flameOuter: '#ff6b00', flameInner: '#ffd54f', flameCore: '#fffef0',
            muzzleColor: '#ffe082', useLegacyAtlas: true
        }
    },
    {
        itemId: 'jp_legacy_industrial',
        category: CosmeticCategory.JETPACK,
        nameEn: 'Legacy Industrial Rig',
        nameFa: 'تجهیزات صنعتی کلاسیک',
        descEn: 'Heavy riveted olive-steel twin-manifold thruster rig stamped with Sector 01 hazard chevrons.',
        descFa: 'تجهیزات پروازی سنگین صنعتی با بدنه فولادی پرچ‌شده و نوار هشدار زرد-مشکی کلاسیک.',
        price: 6500,
        rarity: CosmeticRarity.MYTHIC,
        isDefault: false,
        featured: false,
        isLegacy: true,
        available: false,
        retired: true,
        catalogVersion: CATALOG_VERSION,
        visual: {
            style: 'legacy_industrial', body: '#475247', hi: '#7b8779', accent: '#f2be22',
            core: '#fb923c', flameOuter: '#ea580c', flameInner: '#facc15', flameCore: '#fffbeb',
            muzzleColor: '#fde047'
        }
    },
    {
        itemId: 'npc_legacy_scientists',
        category: CosmeticCategory.NPC,
        nameEn: 'Legacy Scientist Pack',
        nameFa: 'تیم دانشمندان کلاسیک',
        descEn: 'Authentic original v1.9.1 laboratory scientists patrolling and panicking across the sector floor.',
        descFa: 'تیم اصیل دانشمندان آزمایشگاه از نسخه کلاسیک v1.9.1 با انیمیشن‌های کامل دویدن و فرار.',
        price: 6000,
        rarity: CosmeticRarity.MYTHIC,
        isDefault: false,
        featured: false,
        isLegacy: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { style: 'legacy_npc', coat: '#f1f5f9', pants: '#334155', accent: '#f59e0b', helm: null, useLegacyAtlas: true }
    },
    {
        itemId: 'vic_legacy_archive',
        category: CosmeticCategory.VICTORY,
        nameEn: 'Legacy Archive Crest',
        nameFa: 'نشان آرشیو کلاسیک',
        descEn: 'Mythic crimson-gold archival scanline frame honoring Jet Rush v1.9.1 veterans on every debrief.',
        descFa: 'قاب اسطوره‌ای سرخ و طلایی آرشیو کلاسیک برای نمایش باشکوه رکورد در پایان پرواز.',
        price: 5000,
        rarity: CosmeticRarity.MYTHIC,
        isDefault: false,
        featured: false,
        isLegacy: true,
        available: true,
        catalogVersion: CATALOG_VERSION,
        visual: { frameColor: '#ff477e', accent: '#fbbf24', fx: 'legacy_archive' }
    }
]);

const CATALOG_MAP = new Map();
for (let i = 0; i < COSMETIC_CATALOG.length; i++) {
    CATALOG_MAP.set(COSMETIC_CATALOG[i].itemId, COSMETIC_CATALOG[i]);
}

export function getCatalogItem(itemId) {
    if (!itemId || typeof itemId !== 'string') return null;
    return CATALOG_MAP.get(itemId) || null;
}

export function getDefaultItemIds() {
    return COSMETIC_CATALOG.filter(item => item.isDefault).map(item => item.itemId);
}

export function isDefaultItemId(itemId) {
    const item = getCatalogItem(itemId);
    return Boolean(item && item.isDefault);
}

export function isRetiredItemId(itemId) {
    return typeof itemId === 'string' && RETIRED_ITEM_SET.has(itemId);
}

export function getPublicCatalog() {
    let activeCount = 0;
    let retiredCount = 0;
    const items = COSMETIC_CATALOG.map(item => {
        const retired = Boolean(item.retired);
        if (item.available) activeCount++;
        if (retired) retiredCount++;
        return {
            itemId: item.itemId,
            category: item.category,
            nameEn: item.nameEn,
            nameFa: item.nameFa,
            descEn: item.descEn,
            descFa: item.descFa,
            price: item.price,
            rarity: item.rarity,
            isDefault: item.isDefault,
            featured: item.featured,
            isLegacy: Boolean(item.isLegacy),
            available: item.available,
            retired,
            catalogVersion: item.catalogVersion
        };
    });
    return {
        catalogVersion: CATALOG_VERSION,
        activeCount,
        retiredCount,
        defaults: { ...DEFAULT_LOADOUT },
        categories: [...LOADOUT_SLOTS],
        items
    };
}

export function normalizeLoadout(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = { ...DEFAULT_LOADOUT };
    for (let i = 0; i < LOADOUT_SLOTS.length; i++) {
        const slot = LOADOUT_SLOTS[i];
        const candidate = src[slot];
        const item = getCatalogItem(candidate);
        if (item && item.category === slot) {
            out[slot] = item.itemId;
        }
    }
    return out;
}

