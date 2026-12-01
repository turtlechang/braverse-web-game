import type {
  AbilityCost,
  CardEffect,
  CardSkill,
  EffectCondition,
  SkillTrigger,
} from '../../game'

export const exactCookieSkillSpecialPlayCosts: Partial<Record<string, AbilityCost>> = {
  'BS12-112': { energy: {}, discardHand: 0, trashBattleCookie: { count: 1, energyColor: 'black', level: 1, hasSpecialPlay: true } },
  'BS12-100': { energy: {}, discardHand: 0, trashBattleCookie: { count: 1, energyColor: 'black', level: 1 } },
  'BS12-095': { energy: {}, discardHand: 0, trashBattleCookie: { count: 1, energyColor: 'black', level: 1 } },
  'BS12-096': { energy: {}, discardHand: 0, trashBattleCookie: { count: 1, energyColor: 'black', level: 1 } },
  'BS12-098': { energy: {}, discardHand: 0, trashBattleCookie: { count: 1, energyColor: 'black', level: 1 } },
  // BS11-111～113 的 Special Play 共用「送 1 張黑色 LV.1 Cookie 進 trash」
  // 代價；On Play／攻擊 Then 的手牌代價另由一般 skill／attack cost 表示。
  'BS11-111': {
    energy: {},
    discardHand: 0,
    trashBattleCookie: { count: 1, energyColor: 'black', level: 1 },
  },
  'BS11-112': {
    energy: {},
    discardHand: 0,
    trashBattleCookie: { count: 1, energyColor: 'black', level: 1 },
  },
  'BS11-113': {
    energy: {},
    discardHand: 0,
    trashBattleCookie: { count: 1, energyColor: 'black', level: 1 },
  },
  // BS11-115 Dark Enchantress Cookie：2 張黑色 LV.2 且具有 Special Play 的
  // Cookie；hasSpecialPlay 是候選篩選條件，不是額外的付款。
  'BS11-115': {
    energy: {},
    discardHand: 0,
    trashBattleCookie: {
      count: 2,
      level: 2,
      energyColor: 'black',
      hasSpecialPlay: true,
    },
  },
}

export const exactCookieSkillCosts: Partial<Record<string, AbilityCost>> = {
  'ST8-012': { energy: {}, discardHand: 0 },
  'ST8-010': { energy: {}, discardHand: 0, supportToHand: 1, supportToHandType: 'item' },
  'ST6-001': { energy: { red: 1 }, discardHand: 0, hpToTrash: { amount: 1, sourceOnly: true } },
  'BS12-110': { energy: {}, discardHand: 0, selfToTrash: true },
  'BS12-112': { energy: {}, discardHand: 0 },
  'BS12-108': { energy: {}, discardHand: 0 },
  'BS12-100': { energy: {}, discardHand: 0 },
  'BS12-095': { energy: {}, discardHand: 0 },
  'BS12-096': { energy: {}, discardHand: 0 },
  'BS12-099': { energy: {}, discardHand: 0, deckToTrash: { amount: 3 } },
  'BS12-098': { energy: {}, discardHand: 0 },
  'BS12-081': { energy: {}, discardHand: 1, discardHandColor: 'purple', discardHandKeyword: 'arena' },
  'BS12-088': { energy: {}, discardHand: 1, discardHandColor: 'purple', discardHandKeyword: 'arena' },
  'BS12-089': { energy: {}, discardHand: 1, discardHandColor: 'purple', discardHandKeyword: 'arena' },
  'BS12-090': { energy: {}, discardHand: 1, discardHandColor: 'purple', discardHandKeyword: 'arena' },
  'BS12-091': { energy: {}, discardHand: 1, discardHandColor: 'purple', discardHandKeyword: 'arena' },
  'BS12-093': { energy: {}, discardHand: 1, discardHandColor: 'purple', discardHandKeyword: 'arena' },
  'BS12-082': { energy: {}, discardHand: 0 },
  // The conditional cost comes after the public reveal, not on declaration.
  'BS12-071': { energy: {} },
  'BS12-073': { energy: {} },
  'BS12-075': { energy: {}, discardHand: 1 },
  'BS12-072': { energy: { blue: 1 } },
  'BS12-062': { energy: { blue: 1 }, discardHand: 0 },
  'BS12-077': { energy: { purple: 1 } },
  'BS12-057': { energy: {}, discardHand: 1, discardHandColor: 'blue', discardHandKeyword: 'arena' },
  'BS12-055': { energy: {}, discardHand: 1, selfToTrash: true },
  'BS12-054': { energy: {}, supportToTrash: 1 },
  'BS12-053': { energy: {}, supportToTrash: 1 },
  'BS12-045': { energy: {}, discardHand: 0 },
  'BS12-044': { energy: {}, discardHand: 0 },
  'BS12-040': { energy: {}, discardHand: 0, supportToHand: 1, supportToHandType: 'cookie' },
  'BS12-037': { energy: { yellow: 1 }, discardHand: 0 },
  'BS12-035': { energy: { yellow: 1 }, discardHand: 0, handToBreakArea: { count: 1, keyword: 'arena' } },
  'BS12-008': { energy: {}, discardHand: 0, selfToTrash: true },
  'BS12-007': { energy: { red: 1 }, discardHand: 0 },
  'BS12-006': { energy: { red: 1 }, discardHand: 0, battleCookiePosition: { count: 1, position: 'active', keyword: 'arena' } },
  // BS8 候選流程中有些尖括號是來源離場或手牌／戰鬥區移動成本；明確保留
  // 可防止通用英文 parser 漏掉 self reference 而讓技能無成本發動。
  // BS11-002 的代價文字帶有「from your hand」，沿用這張卡的精確代價
  // 定義，避免通用 discard regex 只接受句點結尾而漏掉紅色 Item 限制。
  'BS11-002': {
    energy: { red: 1 },
    discardHand: 1,
    discardHandColor: 'red',
    discardHandType: 'item',
  },
  'BS11-041': {
    energy: {},
    discardHand: 0,
    supportToHand: 1,
    supportToHandColor: 'green',
  },
  'BS11-006': {
    energy: {},
    discardHand: 1,
    discardHandColor: 'red',
    discardHandType: 'item',
  },
  'BS11-007': { energy: { red: 2 }, discardHand: 0 },
  'BS11-008': { energy: { red: 1 }, discardHand: 0 },
  // BS11-016 Fire Spirit Cookie：紅色 Cookie 的 HP 合計支付 2 張，
  // 不能縮成單一 Cookie 必須有 2 張 HP。
  'BS11-016': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 2, energyColor: 'red', totalAcrossCookies: true },
  },
  'BS11-017': { energy: {}, discardHand: 0 },
  'BS11-018': {
    energy: {},
    discardHand: 0,
    trashBattleCookie: { count: 1, faint: true, energyColor: 'red' },
  },
  'BS11-026': {
    energy: { yellow: 1 },
    discardHand: 1,
    discardHandType: 'cookie',
    discardHandHasFlip: true,
  },
  'BS11-034': { energy: {}, discardHand: 0 },
  'BS11-054': { energy: {}, discardHand: 0 },
  'BS11-056': { energy: {}, discardHand: 0 },
  'BS11-058': { energy: {}, discardHand: 2 },
  'BS11-061': { energy: { blue: 2 }, discardHand: 0 },
  'BS11-069': { energy: {}, discardHand: 0 },
  'BS11-070': {
    energy: {},
    discardHand: 1,
    discardHandType: 'cookie',
    discardHandKeyword: 'ancient',
  },
  'BS11-072': { energy: { purple: 1 }, discardHand: 0 },
  // BS11-079 Espresso Cookie：On Play 的尖括號是棄 2 張手牌代價，並非
  // 額外 Activate 代價；紫色限制屬於後續棄牌區登場效果。
  'BS11-079': { energy: {}, discardHand: 2 },
  // BS11-085 Salt Cellar Cookie：來源自我送入棄牌區是 Activate 代價；
  // 後續紫色 LV.2 以下 Cookie 的移動由 exactStarterEffects 結算。
  'BS11-085': { energy: { purple: 1 }, discardHand: 0, selfToTrash: true },
  // BS11-088 Moonlight Cookie：第一段 LV.1 紫色 Cookie 是 On Play 代價，
  // 不是可略過的效果目標；回收段則由 exactStarterEffects 保留。
  'BS11-088': {
    energy: {},
    discardHand: 0,
    trashBattleCookie: { count: 1, level: 1, energyColor: 'purple' },
  },
  // BS11-089 Silent Salt Cookie：On Play 自動將自己牌庫頂 3 張放入 trash；
  // 牌庫不足時沿用既有 Refresh continuation，不能把這段誤列為抽牌前效果。
  'BS11-089': {
    energy: {},
    discardHand: 0,
    deckToTrash: { amount: 3 },
  },
  // BS11-090 White Lily Cookie：來源自己昏厥是 Activate 技能代價。
  'BS11-090': { energy: {}, discardHand: 0, selfToFaint: true },
  // BS11-097 Cream Jelly Worm：支付 1K 與 1 張手牌。
  'BS11-097': { energy: { black: 1 }, discardHand: 1 },
  // BS11-098 Cream Skelecake Archer：只支付 1K。
  'BS11-098': { energy: { black: 1 }, discardHand: 0 },
  // BS11-099 Cream Roll Hog Rider：條件成立時無額外支付代價。
  'BS11-099': { energy: {}, discardHand: 0 },
  // BS11-114 Pomegranate Cookie：On Play 先棄 1 張黑色手牌。
  'BS11-114': { energy: {}, discardHand: 1, discardHandColor: 'black' },
  'BS11-053': { energy: { green: 1 }, discardHand: 0 },
  'BS8-052': { energy: {}, discardHand: 0, selfToTrash: true },
  'BS8-103': { energy: { purple: 1 }, discardHand: 0 },
  'BS8-059': {
    energy: { green: 1 },
    discardHand: 0,
    supportToHand: 2,
    supportToHandColor: 'green',
  },
  'BS8-060': {
    energy: {},
    discardHand: 0,
    supportToHand: 1,
    supportToHandColor: 'green',
  },
  'BS8-019': { energy: {}, discardHand: 1 },
  'BS8-031': { energy: { yellow: 1 }, trashCookieToBreakArea: { count: 1, minLevel: 3, maxLevel: 3 } },
  'BS8-032': { energy: {}, selfToBreakArea: true, handToBreakArea: { count: 1, minLevel: 2 } },
  'BS8-034': { energy: {}, selfToBreakArea: true, handToBreakArea: { count: 1 } },
  'BS8-035': { energy: {}, trashCookieToBreakArea: { count: 1 } },
  'BS8-038': { energy: {}, handToBreakArea: { count: 1, minLevel: 3, maxLevel: 3 } },
  'BS8-039': { energy: {}, handToBreakArea: { count: 1, minLevel: 2, maxLevel: 2 } },
  'BS8-078': { energy: {}, discardHand: 0, selfToDeckBottom: true },
  'BS8-079': {
    energy: {},
    discardHand: 2,
    discardHandColor: 'blue',
    selfToDeckBottom: true,
  },
  'BS8-082': { energy: {}, discardHand: 2, selfToDeckBottom: true },
  'BS8-087': {
    energy: { blue: 1 },
    discardHand: 0,
    battleCookieToHand: {
      count: 1,
      energyColor: 'blue',
      maxLevel: 1,
      excludeSource: true,
    },
  },
  'BS8-119': { energy: { purple: 1 }, discardHand: 0, selfToTrash: true },
  'BS8-120': { energy: {}, discardHand: 1 },
  // BS10-009 Cranberry Cookie：從己方任一 LV.2 以上 Cookie 的 HP 頂端
  // 支付 1 張；不能誤設 sourceOnly，因來源以外的符合條件 Cookie 也合法。
  'BS10-009': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 1, minLevel: 2 },
  },
  // BS10-102 Alchemist／BS10-118 Pastry 都把來源自己送進棄牌作為技能代價；
  // 通用 parser 對「Place this Cookie in the trash」不可靠，明確保留紫色費用。
  'BS10-102': { energy: { purple: 1 }, discardHand: 0, selfToTrash: true },
  'BS10-118': { energy: { purple: 1 }, discardHand: 0, selfToTrash: true },
  // BS10-108 Black Garlic 的 On Play 只需要棄一張手牌，目標限制由
  // exactStarterEffects 的 trash-to-hand effect 提供。
  'BS10-108': { energy: {}, discardHand: 1 },
  // BS10-058 Clover 的尖括號是回手支援成本；通用 parser 不把 Return
  // support → hand 句式轉成 AbilityCost。
  'BS10-058': { energy: {}, discardHand: 0 },
  'BS10-120': { energy: {}, discardHand: 0 },
  'BS10-121': { energy: {}, discardHand: 1 },
  'BS10-122': { energy: {}, discardHand: 0 },
  'BS10-059': { energy: { green: 1 }, discardHand: 0, supportToTrash: 1 },
  'BS10-069': { energy: { green: 1 }, discardHand: 0 },
  'BS10-074': { energy: { blue: 1 }, discardHand: 0, selfToDeckBottom: true },
  'BS10-044': {
    energy: { yellow: 1 },
    discardHand: 0,
    hpToTrash: { amount: 1, sourceOnly: true },
  },
  'BS10-071': {
    energy: { green: 2 },
    discardHand: 0,
    supportToHand: 1,
    supportToHandType: 'cookie',
    supportToHandColor: 'green',
  },
  'BS10-097': { energy: {}, discardHand: 1 },
  'BS10-117': {
    energy: { purple: 1 },
    discardHand: 0,
    trashBattleCookie: {
      count: 1,
      maxLevel: 2,
      energyColor: 'purple',
      excludeSource: true,
    },
  },
  'BS10-023': { energy: { red: 1 }, discardHand: 0 },
  // BS9-014 Candy Apple Cookie：On Play 代價是從自己「其他」Cookie
  // 的 HP 頂端移除 2 張，不能用來源卡自身支付。
  'BS9-014': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 2, excludeSource: true },
  },
  // BS9-033 GingerBrave：能量與手牌都是啟動成本；棄牌候選必須真的帶
  // runtime FLIP，不能只靠名稱或黃色卡片推定。
  'BS9-033': {
    energy: { yellow: 1 },
    discardHand: 1,
    discardHandHasFlip: true,
  },
  'BS9-034': {
    energy: { yellow: 1 },
    discardHand: 0,
  },
  'BS9-035': {
    energy: {},
    discardHand: 1,
  },
  'BS9-054': {
    energy: {},
    discardHand: 0,
    supportToTrash: 2,
  },
  'BS9-060': {
    energy: {},
    discardHand: 0,
    supportToTrash: 2,
  },
  'BS9-061': {
    energy: {},
    discardHand: 0,
  },
  'BS9-063': {
    energy: {},
    discardHand: 0,
    selfToTrash: true,
  },
  'BS9-065': {
    energy: {},
    discardHand: 0,
  },
  'BS9-078': { energy: { neutral: 1 }, discardHand: 0 },
  'BS9-080': { energy: {}, discardHand: 0, selfToDeckBottom: true },
  'BS9-081': { energy: {}, discardHand: 0 },
  'BS9-083': { energy: {}, discardHand: 0 },
  'BS9-086': { energy: {}, discardHand: 0 },
  'BS9-087': { energy: { blue: 1 }, discardHand: 0, selfToDeckBottom: true },
  'BS9-089': { energy: { blue: 1 }, discardHand: 0 },
  'BS9-096': { energy: {}, discardHand: 0 },
  'BS9-097': { energy: { neutral: 1 }, discardHand: 1 },
  'BS9-098': { energy: {}, discardHand: 0, selfToTrash: true },
  'BS9-099': { energy: { purple: 1 }, discardHand: 0 },
  'BS9-100': { energy: {}, discardHand: 0 },
  'BS9-101': { energy: { purple: 1 }, discardHand: 0, selfToTrash: true },
  'BS9-106': { energy: {}, discardHand: 0 },
  'BS9-107': { energy: {}, discardHand: 0 },
  'BS9-108': { energy: {}, discardHand: 0 },
  'BS9-112': { energy: {}, discardHand: 0 },
  'BS9-040': {
    energy: { yellow: 1 },
    discardHand: 0,
  },
  // BS8-107 的官方英文使用大寫「Item」；generic cost parser 僅接受其既有
  // 小寫句型，故在此保留實際的紫色物品棄牌成本，不能降成零成本。
  'BS8-107': {
    energy: {},
    discardHand: 1,
    discardHandColor: 'purple',
    discardHandType: 'item',
  },
  // 這兩張的手牌餅乾進休息區，需由 effect queue 帶出選卡 UI 並先結算，
  // 不能當成僅有陷阱路徑支援的 AbilityCost.handToBreakArea。
  'BS6-023': { energy: {}, discardHand: 0 },
  'BS6-032': { energy: {}, discardHand: 0 },
  'BS6-045': {
    energy: { green: 1 },
    discardHand: 0,
    trashBattleCookie: { count: 1, sourceOnly: true },
  },
  'BS6-052': {
    energy: { green: 2 },
    discardHand: 0,
    supportToHand: 2,
  },
  'BS6-057': {
    energy: { green: 1 },
    discardHand: 0,
    trashBattleCookie: { count: 1, sourceOnly: true },
    supportToHand: 1,
    supportToHandType: 'cookie',
  },
  'BS6-073': {
    energy: { blue: 1 },
    discardHand: 0,
    battleCookieToHand: {
      count: 1,
      maxLevel: 1,
      energyColor: 'blue',
    },
  },
  'BS6-082': {
    energy: {},
    discardHand: 1,
    discardHandAtLeast: true,
  },
  'BS6-001': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 2, energyColor: 'red' },
  },
  'BS6-004': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 1, energyColor: 'red' },
  },
  // BS7-006 的 On Play 尖括號代價是自身 HP，官方文字沒有 generic
  // parser 所需的標準「this Cookie」句型，明確保留 sourceOnly。
  'BS7-006': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 1, sourceOnly: true },
  },
  'BS7-008': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 1, keyword: 'arena' },
  },
  'BS7-012': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 1, keyword: 'arena' },
  },
  // BS7-027 的 Activate 費用只有 1 黃色能量；明確覆寫可避免官方
  // 尖括號標記在不同語系／格式化版本下被誤分類成一般效果成本。
  'BS7-027': {
    energy: { yellow: 1 },
    discardHand: 0,
  },
  'BS7-028': { energy: {}, discardHand: 0 },
  'BS7-029': { energy: { yellow: 1 }, discardHand: 0 },
  'BS7-031': { energy: { yellow: 1 }, discardHand: 1 },
  'BS7-032': { energy: {}, discardHand: 0 },
  // 尖括號移動先支付；排除來源自身，Arena不限顏色或活躍狀態。
  'BS7-033': { energy: {}, discardHand: 0,
    trashBattleCookie: { count: 1, keyword: 'arena', excludeSource: true, toBreakArea: true },
  },
  'BS7-036': { energy: {}, discardHand: 0 },
  // BS7-037 的 Activate 代價是將自身放入休息區，不是一般能量支付。
  'BS7-037': { energy: {}, discardHand: 0, selfToBreakArea: true },
  'BS7-044': { energy: {}, discardHand: 0 },
  'BS7-045': { energy: {}, discardHand: 0 },
  // BS7-046 的登場成本是棄 1 張牌；支援區登場效果本身另由 exact effects
  // 展開，避免把「Then」攻擊效果誤算進 On Play。
  'BS7-046': { energy: {}, discardHand: 1 },
  'BS7-048': { energy: {}, discardHand: 0 },
  'BS7-049': {
    energy: { green: 1 },
    discardHand: 0,
    supportToTrash: 1,
    supportToTrashKeyword: 'arena',
  },
  'BS7-050': { energy: {}, discardHand: 0, supportToHand: 1 },
  'BS7-051': {
    energy: {},
    discardHand: 0,
    supportToTrash: 1,
    supportToTrashKeyword: 'arena',
  },
  'BS7-053': { energy: {}, discardHand: 0 },
  'BS7-054': { energy: {}, discardHand: 0, supportToHand: 1 },
  'BS7-055': { energy: {}, discardHand: 0 },
  'BS7-057': { energy: { green: 2 }, discardHand: 0 },
  'BS7-060': { energy: {}, discardHand: 0 },
    'BS7-061': {
      energy: {},
      discardHand: 0,
      supportToTrash: 1,
      supportToTrashKeyword: 'arena',
    },
  'BS7-067': { energy: { blue: 1 }, discardHand: 0 },
  'BS7-069': { energy: {}, discardHand: 2 },
  'BS7-074': { energy: {}, discardHand: 0 },
  'BS7-075': {
    energy: {},
    discardHand: 1,
    discardHandKeyword: 'arena',
  },
  'BS7-076': { energy: {}, discardHand: 0, selfToDeckBottom: true },
  'BS7-090': { energy: {}, discardHand: 2 },
  'BS7-093': { energy: { purple: 1 }, discardHand: 0, selfToTrash: true },
  'BS7-105': { energy: { purple: 2 }, discardHand: 0 },
  'BS6-014': {
    energy: {},
    discardHand: 0,
    hpToTrash: { amount: 2 },
  },
  'BS2-015': {
    energy: { green: 4 },
    discardHand: 0,
    trashBattleCookie: { count: 1, sourceOnly: true },
  },
  'BS1-038': {
    energy: { yellow: 2 },
    discardHand: 0,
    selfToBreakArea: true,
  },
  'BS2-011': {
    energy: { yellow: 2 },
    discardHand: 0,
    selfToBreakArea: true,
  },
  'BS4-077': {
    energy: { blue: 1 },
    discardHand: 0,
    selfToDeckBottom: true,
  },
  'BS4-001': {
    energy: { red: 2 },
    discardHand: 0,
    selfToBreakArea: true,
  },
  'BS4-092': {
    energy: { purple: 1 },
    discardHand: 0,
    trashBattleCookie: {
      count: 1,
      maxLevel: 2,
      energyColor: 'purple',
      excludeSource: true,
    },
  },
  'BS2-071': {
    energy: { purple: 1 },
    discardHand: 0,
    trashBattleCookie: { count: 1, sourceOnly: true },
  },
  'BS3-075': { energy: {}, discardHand: 1 },
  'BS3-081': { energy: { blue: 2 }, discardHand: 1 },
  'BS3-112': {
    energy: { purple: 1 },
    discardHand: 0,
    trashToDeckBottom: { count: 2, nonCookieOnly: true },
  },
  'BS3-051': { energy: { green: 1 }, discardHand: 0 },
  'BS3-098': {
    energy: { purple: 1 },
    discardHand: 0,
    trashToDeck: { count: 5, energyColor: 'purple', excludeFlip: true },
  },
  // 「<Place this Cookie in the trash.>」是這個技能的代價（比照 BS2-015／
  // BS2-071 的 trashBattleCookie 寫法），generic parseAbilityCost 只認得
  // 「Place N (energy) LV.X Cookie from your battle area into the trash」
  // 這種措辭，「this Cookie」是自我指涉、抓不到，沒有這個覆寫的話發動這個
  // 技能就完全不用犧牲自己。
  'BS3-105': {
    energy: { purple: 1 },
    discardHand: 0,
    trashBattleCookie: { count: 1, sourceOnly: true },
  },
  'BS3-025': { energy: { yellow: 1 }, discardHand: 0 },
  'P-016': { energy: { yellow: 1 }, discardHand: 0 },
  'P-018': { energy: {}, discardHand: 1 },
  'P-030': { energy: {}, discardHand: 2 },
  // BS5 RED 系列代價覆寫（詳細文字在 data/candidates/ 的原始 JSON）。
  // BS5-005 Mala Sauce Cookie：【Activate】<{R}><Place 1 card from the top of
  // your {R} LV.2 or higher Cookie's HP into the trash.> 技能效果是選對手餅乾
  // 1 傷害，見 exactStarterEffects。
  'BS5-005': {
    energy: { red: 1 },
    discardHand: 0,
    hpToTrash: { energyColor: 'red', minLevel: 2 },
  },
  // BS5-007 Fire Spirit Cookie：【When this Cookie faints】<Discard 1 {R}
  // item card from your hand.> 這個棄牌是昏厥技能的代價，不能只依賴一般
  // faint 效果轉接，否則會出現技能提示但沒有支付入口的狀態。
  'BS5-007': {
    energy: {},
    discardHand: 1,
    discardHandColor: 'red',
    discardHandType: 'item',
  },
  // BS5-013 Pitaya Dragon Cookie：【On Play】<Discard 1 {R} Cookie from your
  // hand.> 紅龍 Cookie 是 DRAGON 關鍵字，本身是餅乾。
  'BS5-013': {
    energy: {},
    discardHand: 1,
    discardHandColor: 'red',
    discardHandType: 'cookie',
  },
  // BS5-015 Carol Cookie：【On Play】<Place 1 card from the top of your other
  // Cookie's HP into the trash.>（不能犧牲自己）
  'BS5-015': {
    energy: {},
    discardHand: 0,
    hpToTrash: { excludeSource: true },
  },
  // BS5-018 Flat Tofu Cookie：【On Play】<Discard 1 {R} trap card from your
  // hand.>
  'BS5-018': {
    energy: {},
    discardHand: 1,
    discardHandColor: 'red',
    discardHandType: 'trap',
  },
  // BS5-019 Pudding Cookie：【Activate】【Once Per Turn】<{R}><Discard 1 {R}
  // Cookie from your hand.> 效果是本回合自身攻擊 +1（見 exactStarterEffects）。
  'BS5-019': {
    energy: { red: 1 },
    discardHand: 1,
    discardHandColor: 'red',
    discardHandType: 'cookie',
  },
  'BS5-071': {
    energy: {},
    discardHand: 3,
    discardHandAtLeast: true,
    discardHandColor: 'blue',
  },
  'BS5-074': {
    energy: { blue: 1 },
    discardHand: 0,
  },
  'BS5-076': {
    energy: { blue: 1 },
    discardHand: 1,
  },
  'BS5-078': {
    energy: { blue: 1 },
    discardHand: 0,
  },
  'BS5-081': {
    energy: {},
    discardHand: 4,
  },
  'BS5-083': {
    energy: {},
    discardHand: 0,
    discardAllHand: true,
  },
  'BS5-084': {
    energy: {},
    discardHand: 1,
  },
  // BS5-092 Rambutan Cookie：被動回應的「<return 3 non-Cookie cards from
  // your trash to your deck and shuffle it.>」是技能代價；generic parser
  // 不認得「return … from your trash to your deck」句型。
  'BS5-092': {
    energy: {},
    discardHand: 0,
    trashToDeck: { count: 3, nonCookieOnly: true },
  },
  // BS5-093 Lychee Dragon Cookie：【Activate】<{P}><Return 3 {P} Cookies
  // that do not have FLIP from your trash to your deck and shuffle it.>
  'BS5-093': {
    energy: { purple: 1 },
    discardHand: 0,
    trashToDeck: { count: 3, energyColor: 'purple', excludeFlip: true, cookieOnly: true },
  },
}

/** 卡面同時含靜態被動句與 Activate 技能時，分開保留靜態效果。 */
export const exactCookieSkillPassiveEffects: Partial<Record<string, CardEffect[]>> = {
  'ST9-009': [{
    kind: 'hand-to-trash-trigger',
    sourceCardName: 'Sea Fairy Cookie',
    effects: [{ kind: 'draw-up-to', max: 1 }],
  }],
  // BS7-014 Capsaicin Cookie：指定卡名任一張在己方戰鬥區時自身 +1 攻擊。
  'BS7-014': [
    {
      kind: 'modify-attack',
      amount: 1,
      duration: 'persistent',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: {
        kind: 'any-of',
        conditions: [
          {
            kind: 'battle-area-has-named-cookie',
            side: 'self',
            name: 'Kouign-Amann Cookie',
          },
          {
            kind: 'battle-area-has-named-cookie',
            side: 'self',
            name: 'Prune Juice Cookie',
          },
        ],
      },
    },
  ],
  // BS10-049 Eternal Sugar：Break LV.5+ 且己方戰鬥區沒有另一張同名卡時，
  // 對手所有餅乾攻擊費用增加 1N。energy.ts 會把這個被動即時套用到攻擊者，
  // 不寫入一次性 modifier，避免來源離場／條件變化後殘留。
  'BS10-049': [{
    kind: 'modify-attack-cost',
    target: { side: 'opponent', min: 0, max: 1 },
    energyCost: { neutral: 1 },
    operation: 'increase',
    duration: 'persistent',
    condition: {
      kind: 'all-of',
      conditions: [
        { kind: 'break-level-at-least', level: 5 },
        {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Eternal Sugar Cookie',
          excludeSource: true,
          negate: true,
        },
      ],
    },
  }],
  // BS11-017 Hollyberry：剩餘 HP 至多 3 時，持續降低自身 1R 攻擊費用。
  // 這是即時被動修正，不能折成一次性 modify-attack-cost 效果。
  'BS11-017': [{
    kind: 'modify-attack-cost',
    target: { side: 'self', min: 1, max: 1, sourceOnly: true },
    energyCost: { red: 1 },
    operation: 'reduce',
    duration: 'persistent',
    condition: { kind: 'source-hp-at-most', amount: 3 },
  }],
  // BS11-044 Silverbell Cookie：支援區達 7 張時，來源 Cookie 的普通攻擊
  // 傷害固定增加 1；這是持續被動，不是一次性技能效果。
  'BS11-044': [{
    kind: 'modify-attack',
    amount: 1,
    duration: 'persistent',
    target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'support-count-at-least', count: 7 },
  }],
  // BS11-077 Dark Spirit Helmet：官方卡圖有技能文字，但候選 API 的
  // `skill.text` 為 null；只讓己方指定 Dark Choco Cookie 取得持續 +1 攻擊傷害。
  'BS11-077': [{
    kind: 'modify-attack',
    amount: 1,
    duration: 'persistent',
    target: { side: 'self', min: 1, max: 1, cardName: 'Dark Choco Cookie' },
    condition: { kind: 'trash-count-at-least', count: 15 },
  }],
}

export const exactCookieSkillTextOverrides: Partial<Record<string, string>> = {
  // Transcribed from the official card image because the candidate API record
  // has the skill name but omits its text.
  'BS11-077': 'If there are 15 cards or more in your trash, your [Dark Choco Cookie] gains +1 attack damage.',
}

/** 動態攻擊限制不能轉為一次性 state flag，必須隨 HP 即時判定。 */
export const exactCookieSkillAttackRestrictions: Partial<Record<string, EffectCondition>> = {
  'BS10-021': { kind: 'source-hp-at-most', amount: 3 },
}

/** 卡面同時有獨立 On Play 與 Activate 子句時，保留登場效果的單次時機。 */
export const exactCookieSkillOnPlayEffects: Partial<Record<string, CardEffect[]>> = {
  // BS7-035 Kouign-Amann Cookie：登場時若己方戰鬥區有 Capsaicin 或
  // Prune Juice，這張卡本身增加 1 HP；不能放入 Activate effects，否則
  // 每次啟動傷害技能都會重複補 HP。
  'BS7-035': [
    {
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: {
        kind: 'any-of',
        conditions: [
          {
            kind: 'battle-area-has-named-cookie',
            side: 'self',
            name: 'Capsaicin Cookie',
          },
          {
            kind: 'battle-area-has-named-cookie',
            side: 'self',
            name: 'Prune Juice Cookie',
          },
        ],
      },
    },
  ],
  // BS11-035 Millennial Tree：On Play 另付 2Y，先放 1 張手牌進休息區，
  // 再把至多 1 張黃色 LV.2 以下 Cookie 回手。
  'BS11-035': [
    { kind: 'hand-to-break', amount: 1 },
    {
      kind: 'break-to-hand',
      amount: 1,
      optional: true,
      energyColor: 'yellow',
      maxLevel: 2,
    },
  ],
}

export const exactCookieSkillOnPlayCosts: Partial<Record<string, AbilityCost>> = {
  'BS11-035': { energy: { yellow: 2 }, discardHand: 0 },
}

export const exactCookieSkillSourceEnergy: Partial<
  Record<string, CardSkill['sourceEnergy']>
> = {
  'P-017': { green: 1 },
  'BS8-018': { red: 1 },
  // BS7-040 Whipped Cream Cookie：昏厥效果可由自身作為 1 黃色能量支付。
  'BS7-040': { yellow: 1 },
  // BS7-048 Poison Mushroom Cookie：昏厥效果可由自身作為 1 綠色能量支付。
  'BS7-048': { green: 1 },
  // BS11-068 Black Sapphire Cookie：昏厥效果的 1B 由支援區支付，
  // 以 sourceEnergy 保留在整組 faint trigger 的單次付款上。
  'BS11-068': { blue: 1 },
}

/**
 * 通用觸發判斷靠 `{mob}`／`{ap}` 標記，但 BS3-025 的文字沒有這兩種標記
 * （只有 `{mt}`），只以「once per game」與「休息區」文意表達可主動發動，
 * 一般解析會誤判成 passive，需要明確覆寫。
 */
export const exactCookieSkillTriggers: Partial<Record<string, SkillTrigger>> = {
  'BS12-057': 'on-play',
  'BS12-053': 'opponent-attack',
  'BS12-052': 'on-play',
  'BS12-038': 'on-play',
  'BS12-035': 'on-play',
  'BS12-032': 'break-by-arena-effect',
  'BS12-033': 'break-by-arena-effect',
  'BS3-025': 'activate',
  'BS4-004': 'on-play',
  'BS5-081': 'opponent-attack',
  // BS5-092 與 BS5-081 同樣是「When your opponent's Cookie attacks」的
  // 防守方一次性回應技能，在陷阱視窗內宣告並支付代價。
  'BS5-092': 'opponent-attack',
  // BS7-079 uses the same defensive timing in plain prose without an
  // explicit `{mob}` marker: it triggers when the opponent declares an
  // attack, so it must enter the real attack-response window rather than be
  // treated as a passive aura.
  'BS7-079': 'opponent-attack',
  // BS7-044～046 的技能都寫成「從支援區登場時」，但官方資料未提供
  // `{ap}` 標記；固定為 On Play，並由 fromSupportArea 限定來源。
  'BS7-044': 'on-play',
  'BS7-045': 'on-play',
  'BS7-046': 'on-play',
  // BS10-109 Licorice：Cookie 從戰鬥區直接進棄牌區時觸發。
  'BS10-109': 'departure',
  // ST10-006 Blueberry Pie Cookie：本回合由戰鬥區直接進棄牌時觸發。
  'ST10-006': 'departure',
  // ST10-009 Space Doughnut：直接由戰鬥區進棄牌時抽牌，沒有限定回合。
  'ST10-009': 'departure',
  'BS11-006': 'on-play',
  'BS11-007': 'activate',
  'BS11-008': 'activate',
  'BS11-034': 'activate',
  'BS11-058': 'opponent-attack',
  'BS11-069': 'opponent-attack',
  'BS11-070': 'on-play',
  'BS11-072': 'activate',
  'BS11-087': 'on-play',
  'BS11-094': 'block',
  'BS12-081': 'block',
  'BS12-088': 'block',
  'BS12-089': 'block',
  'BS12-090': 'block',
  'BS12-091': 'block',
  'BS12-093': 'block',
  'BS12-082': 'passive',
  'BS11-111': 'on-play',
  'BS11-112': 'on-play',
  'BS11-113': 'on-play',
  'BS11-114': 'on-play',
  'BS11-115': 'on-play',
}

/**
 * P-002／P-003／P-013／P-014（GingerBright 黃/綠/藍/紫版本）的官方文字把
 * `{mt}` 誤植成 `{mt)`（少了右大括號），一般的 token 解析抓不到合法標記，
 * 導致 yourTurn 被判成 false。P-001（紅版本）文字正確，不需要覆寫。
 */
export const exactCookieSkillYourTurn: Partial<Record<string, boolean>> = {
  'BS12-035': true,
  'BS12-032': true,
  'BS12-033': true,
  'P-002': true,
  'P-003': true,
  'P-013': true,
  'P-014': true,
}

/**
 * 部分「When this Cookie faints」技能是整組效果的可選觸發；
 * BS3-061 的支援區卡牌是啟動代價，不能只把第一段代價當成可選效果，
 * 否則略過代價後仍可能繼續結算後面的全場傷害。
 */
export const exactCookieSkillFaintOptional: Partial<Record<string, boolean>> = {
  'BS3-061': true,
}

