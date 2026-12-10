export type PlayerId = 'player-one' | 'player-two'

export type CardType = 'cookie' | 'item' | 'trap' | 'stage'
export type OfficialRuntimeCardType =
  | 'cookie'
  | 'item'
  | 'trap'
  | 'stage'
  | 'flip'

export type EnergyColor =
  | 'red'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'black'
  | 'pure'

/**
 * 官方卡片分類；PURE 是通用卡牌族群與特殊能量類型，不是核心五色或萬用能量。
 */
export type CardColor = EnergyColor

export type EnergyCost = Partial<Record<EnergyColor | 'neutral', number>>

export type SkillTrigger =
  | 'activate'
  | 'on-play'
  | 'passive'
  | 'block'
  | 'opponent-attack'
  /** Triggered whenever the Cookie leaves its battle area directly into trash. */
  | 'departure'
  /** Source enters its owner's Break Area directly through an Arena card effect. */
  | 'break-by-arena-effect'

/** 回合結束效果是在來源玩家自己的回合，或對手的回合結束時觸發。 */
export type EndPhaseScope = 'your-turn' | 'opponent-turn'

export interface CardSkill {
  /** While this Cookie is equipped, its host's declared battle prevents the opponent's FLIPs. */
  equippedAttackDisablesFlip?: boolean
  /** The named host prevents the defending player's Blocker only during its declared battle. */
  equippedAttackBlockerPrevention?: { hostCardName: string }
  /** Independent of the Activate cost: resolve when this equipped Cookie's named host declares an attack. */
  equippedAttackTrigger?: { hostCardName: string; effects: CardEffect[] }
  /** When this Cookie actually battles, prevent the opponent's exact-level attack effects until this battle ends. */
  battleOpponentAttackEffectPrevention?: { level: number }
  trigger: SkillTrigger
  oncePerTurn: boolean
  yourTurn: boolean
  restSource: boolean
  /** False effect conditions do not block activation; each clause is still checked at resolution. */
  effectConditionsAtResolution?: boolean
  /** This current battle entry must have entered from this area during this turn; checked before paying costs. */
  activationOriginThisTurn?: NonNullable<CookieInBattle['enteredFrom']>
  cost: AbilityCost
  text: string
  effects: CardEffect[]
  /**
   * 複合官方卡文可同時包含獨立的 On Play 與 Activate 子句（例如
   * BS7-035）。On Play 只在登場 pending 中使用，Activate 仍走 `effects`；
   * 兩者不能合併，否則啟動技能會重複結算登場增益。
   */
  onPlayEffects?: CardEffect[]
  /** On Play 子句若有獨立代價，使用這筆代價；未指定時視為零成本。 */
  onPlayCost?: AbilityCost
  /** Independent faint clause on a Cookie that also has a Blocker or other skill. */
  faintEffects?: CardEffect[]
  /** Faint payment is separate from the primary skill's payment. */
  faintCost?: AbilityCost
  /** A living battle source reacts when another friendly Cookie actually faints. */
  friendlyFaintEffects?: CardEffect[]
  /** Static clauses that share a card with an Activate/On Play skill. */
  passiveEffects?: CardEffect[]
  /** Legacy field for optional Support Area energy payment of a triggered skill. */
  sourceEnergy?: EnergyCost
  /**
   * 「When this Cookie faints」整組技能可由持有者選擇是否發動。
   * 與單一 CardEffect 的 optional 不同，略過時會跳過同一觸發佇列的所有效果。
   */
  faintOptional?: boolean
  /** Alternate cost used by an official Special Play instruction. */
  specialPlayCost?: AbilityCost
  faint?: boolean
  endPhase?: boolean
  endPhaseScope?: EndPhaseScope
  afterDamage?: boolean
  /**
   * 整局只能發動一次（BS3-025）。官方釋疑：是每位玩家限定一次，即使同一玩家
   * 休息區有多張同名卡也共用這一次額度，因此 GameState.skillUsesThisGame
   * 記的是 `playerId:card.id`（同名卡共用），不是 card.instanceId。
   */
  oncePerGame?: boolean
  /** 技能來源在休息區時才能發動（BS3-025）；一般技能只看戰鬥區。 */
  fromBreakArea?: boolean
  /** On Play only resolves when the Cookie entered battle from its owner's break area. */
  onPlayFromBreakArea?: boolean
  fromTrashArea?: boolean
  fromSupportArea?: boolean
  /** Dynamic restriction evaluated while this Cookie is in the battle area. */
  cannotAttackCondition?: EffectCondition
}

export interface CardAbility {
  cost: AbilityCost
  text: string
  effects: CardEffect[]
  /** Printed conditional effects may allow paying first and resolving to no effect. */
  allowInactiveConditionalEffects?: boolean
  /**
   * 舊資料相容欄位，不代表已建立可選付款流程。
   * 物品 Then 的「can be used as {R}」須轉為支援區可選付款效果；
   * 不得僅把費用存於此處，或視為裝備提供的免費能量。
   */
  sourceEnergy?: EnergyCost
  /** 在這張物品仍裝備於餅乾時，該餅乾每次攻擊都取得的效果。 */
  equippedAttackEffects?: CardEffect[]
  /** 某些官方物品會在滿足回合內條件後改用另一組啟動費用。 */
  activationCostOverride?: {
    condition: 'friendly-cookie-fainted-this-turn'
    cost: AbilityCost
  }
}

/** A continuous attack-cost change supplied while a Stage remains in play. */
export interface StageAttackCostModifier {
  operation: 'increase' | 'reduce'
  energyCost: EnergyCost
  /** Whether the Stage changes its owner's attacks or every player's attacks. */
  appliesTo: 'stage-owner' | 'all-players'
  /** Restricts the continuous modifier to a printed Cookie name when present. */
  targetCardName?: string
  /** State condition evaluated either for the Stage owner or the affected attacker. */
  condition?: {
    kind: 'support-count-at-least' | 'trash-count-at-least'
    count: number
    player: 'stage-owner' | 'affected-player'
  }
}

export interface StageAbility extends CardAbility {
  placementCost: EnergyCost
  restSource: boolean
  /** Continuous attack-cost modifiers active while this Stage remains in play. */
  staticAttackCostModifiers?: StageAttackCostModifier[]
  triggered?: boolean
  /** Activate effect is limited to once per turn even when the Stage stays active. */
  oncePerTurn?: boolean
  /**
   * 「When your turn ends, ...」的被動回合結束觸發（BS5-066 Longan Palace）。
   * 由 `processEndPhaseEffects` 在回合結束階段自動結算，不需要玩家主動發動。
   */
  endPhase?: boolean
  endPhaseScope?: EndPhaseScope
  specialVictory?: SpecialVictoryCondition
  /** Triggered when the named Cookie declares an attack (candidate BS9-095). */
  triggerOnAttackCardName?: string
  /** Optional hand-size gate for an attack-triggered Stage effect. */
  triggerOnAttackHandCountAtMost?: number
  /** The activating player may use this Stage even when it is controlled by the opponent. */
  ownerIndependent?: boolean
}

export type CardKeyword = 'ancient' | 'soul-jam' | 'dragon' | 'arena' | 'beast'

export interface DistinctNamedKeywordRequirement {
  keyword: CardKeyword
  count: number
  cardType?: CardType
}

/**
 * 由主動發動的卡牌能力檢查；不會在條件自然成立時自動結束對局。
 */
export interface DistinctNamedKeywordsVictoryCondition {
  kind: 'distinct-named-keywords'
  requirements: DistinctNamedKeywordRequirement[]
}

export type SpecialVictoryCondition =
  | DistinctNamedKeywordsVictoryCondition

export interface BaseCard {
  id: string
  instanceId: string
  name: string
  imageUrl?: string
  cardColor?: CardColor
  energyColor?: EnergyColor | 'wild'
  keywords?: CardKeyword[]
  effectText?: string
  effects?: CardEffect[]
  skill?: CardSkill
  officialType?: OfficialRuntimeCardType
  flip?: FlipAbility
  trap?: TrapAbility
  item?: CardAbility
  stageAbility?: StageAbility
}

export interface CookieCard extends BaseCard {
  type: 'cookie'
  level: number
  hp: number
  attack: number
  attackCost: number
  attackEnergyCost?: EnergyCost
  /** Some official FLIP cards can be attached as HP but have no attack. */
  nonAttackable?: boolean
  attackText?: string
  attackEffects?: CardEffect[]
  /** Awakened 卡面上的 HP+N；實際 HP 由底卡剩餘 HP 加上這個數量。 */
  awakenHpBonus?: number
  /**
   * 此餅乾原本由 EXTRA Deck 進入戰鬥區。它離開戰鬥區後仍保留此標記，
   * 以落實綜合規則 6-5-2-3：不得再從手牌、棄牌區、休息區或支援區登場。
   */
  extraDeckOrigin?: 'extra' | 'awakened'
  /** Original printed EXTRA data, retained for a later return to EXTRA Deck. */
  extraDeckCard?: ExtraDeckCard
}

export interface NonCookieCard extends BaseCard {
  type: Exclude<CardType, 'cookie'>
}

export type GameCard = CookieCard | NonCookieCard

/**
 * BS8 EXTRA Deck 的卡片模型刻意不納入 `GameCard`。
 *
 * 覆蓋、主動登場、離場與效果結算尚未取得完整官方裁決；在那些規則完成前，
 * 型別隔離可避免 EXTRA 卡被錯誤移入主牌組、手牌或戰鬥區。
 */
export interface ExtraDeckCard {
  /** 官方的 base card number；同卡號的構築上限以此欄位計算。 */
  id: string
  instanceId: string
  name: string
  type: 'extra' | 'awakened'
  imageUrl?: string
  cardColor?: CardColor
  officialType?: 'extra' | 'awakened'
  energyColor?: EnergyColor | 'wild'
  keywords?: CardKeyword[]
  effectText?: string
  skill?: CardSkill
  level?: number
  hp?: number
  attack?: number
  attackCost?: number
  attackEnergyCost?: EnergyCost
  attackText?: string
  attackEffects?: CardEffect[]
  /** 卡面「EXTRA」登場前必須支付的手牌／能量代價。 */
  extraDeckPlayCost?: AbilityCost
  /** Awakened 卡面上的 HP+N；不等同於一般登場所需的完整 HP。 */
  awakenHpBonus?: number
  /** 卡面要求的登場前置條件；未填表示沒有額外條件。 */
  playRequirement?: EffectCondition
  /**
   * `extra` 卡型未必代表直接進入戰鬥區：BS8 的部分卡會改為 Awaken 疊放。
   * Awaken 依 `awakenRequirement` 對符合逐卡條件的同名 Cookie 覆蓋；
   * 不得由 UI 或 AI 以卡號特判目標。
   */
  extraDeckPlayMode?: 'enter-battle' | 'awaken'
  /**
   * Awaken 的逐卡目標契約。這是卡面文字加上綜合規則 §4-9 的資料化結果，
   * 不是 UI 或 AI 的卡號特判。
   */
  awakenRequirement?: {
    targetName: string
    /** Optional source-area restriction; omitted when the card accepts any battle-area copy. */
    playedFrom?: 'break' | 'trash'
    /** The printed requirement allows an existing target from an earlier turn. */
    allowPriorTurnTarget?: boolean
    /** Optional printed maximum remaining HP for the Awaken target. */
    maxRemainingHp?: number
    /** 官方文字要求目標具備可用的 Special Play 代價。 */
    requiresSpecialPlay?: boolean
  }
}

export interface CookieInBattle {
  card: CookieCard
  hpCards: GameCard[]
  /** 本回合暫時生效的等級；未設定時使用卡面 LV（BS11-092）。 */
  levelOverride?: number
  /** 目前 HP 堆中正面朝上的卡；離開此 HP 堆即移除公開標記。 */
  faceUpHpCardInstanceIds?: string[]
  /** Read-only online projection of effective HP; no hidden card or position is disclosed. */
  publicHp?: number
  rested: boolean
  battleEntryId?: string
  /** 此次登場的來源與回合，供「本回合從某區登場」的 Awaken 條件精確比對。 */
  enteredFrom?: 'hand' | 'trash' | 'support' | 'break' | 'extra-deck' | 'deck'
  enteredTurn?: number
  /**
   * Awakened 卡覆蓋的底卡。Awakened Cookie 昏厥時依 Rules §9-4-2 進 trash；
   * 一般出牌不會寫入此欄位。
   */
  awakenedUnderlay?: CookieCard[]
  /** Cards attached by an Equip effect. They leave with this Cookie. */
  equippedCards?: GameCard[]
}

export type EffectTargetSide = 'self' | 'opponent'

/**
 * 目標選取可以跨雙方戰鬥區（官方文字的「either player's battle area」）。
 * `either` 的擁有者必須逐一從被選中的餅乾推導，只有明確處理過的效果可以使用，
 * 包含 `damage`、`battle-to-break` 與 `battle-to-deck-top`。
 */
export type EffectTargetSelectorSide = EffectTargetSide | 'either'

export interface EffectTargetSelector {
  side: EffectTargetSelectorSide
  min: number
  max: number
  /** 每位玩家各選此數量；min: 0 可整組略過，其餘不能只選一方。 */
  countPerPlayer?: number
  /**
   * 效果必須對每一張符合此 selector 的餅乾結算；不是由玩家任選至多 `max`
   * 張（BS8-003 的「all your Cookies that have 4 or less HP」）。
   */
  allMatching?: boolean
  excludeSource?: boolean
  /** 排除該基礎卡號的所有副本與異圖；不可用來源 instance 或翻譯卡名代替。 */
  excludeCardId?: string
  sourceOnly?: boolean
  remainingHp?: number
  maxRemainingHp?: number
  minRemainingHp?: number
  minLevel?: number
  maxLevel?: number
  energyColor?: EnergyColor
  attackTargetOnly?: boolean
  excludeAttackTarget?: boolean
  /** 只有休息中的餅乾是合法目標，用於「設為活躍」類效果。 */
  restedOnly?: boolean
  /** 支援區選擇只允許啟動中的卡；這是契約／支援區證據欄位，戰鬥區匹配會忽略。 */
  activeOnly?: boolean
  /** 牌庫／棄牌區代價的牌面限制，供契約 shadow evidence 比對。 */
  excludeFlip?: boolean
  cardType?: CardType
  /** 牌面必須是非 Cookie（可包含道具／陷阱／場景）。 */
  nonCookieOnly?: boolean
  /** Restrict Cookie targets to cards carrying an official runtime keyword. */
  keyword?: CardKeyword
  /** Only Cookies whose printed skill is Blocker, regardless of current payment availability. */
  blockerOnly?: boolean
  /** Printed Special Play presence; current play costs or conditions do not affect targeting. */
  hasSpecialPlay?: boolean
  /**
   * 指名卡名目標（BS5-014 的「your opponent's [Pitaya Dragon Cookie]」）。
   * 比對 runtime `cookie.card.name`，異畫變體共用同一張基礎卡名。
  */
  cardName?: string
  /** 複數列舉卡名的目標限制（BS8-048）。 */
  cardNames?: string[]
  /**
   * 只允許技能代價（`hpToTrash`）剛選中的餅乾成為目標
   * （BS5-022 的「Place 1 card from the top of your LV.2 or higher Cookie's
   * HP into the trash. During this turn, that Cookie gains +1 attack damage.」）。
   */
  costSelected?: boolean
  /**
   * 只允許「沒有技能」的餅乾成為目標（BS5-036 Milk Cookie 的「LV.1 Cookie
   * ... that does not have Skill」）。技能存在與否以轉接層產出的
   * `CookieCard.skill` 為準（沒有技能文字的餅乾為 `null`）。
   */
  noSkillOnly?: boolean
  /** Nested `Then` effects may reuse the cards selected by the immediately preceding effect. */
  previousEffectTargetOnly?: boolean
  /** Restricts a chained cross-zone selection to the preceding card's printed level. */
  sameLevelAsPreviousEffectTarget?: boolean
  /** 僅選擇本次登場來源符合卡面指定區域的餅乾（BS8-050）。 */
  enteredFrom?: CookieInBattle['enteredFrom']
  /** 僅選擇目前回合才登場的餅乾（BS8-050）。 */
  enteredThisTurn?: boolean
}

export interface BreakLevelCondition {
  kind: 'break-level-at-least'
  level: number
}

/** The opponent's break area has reached the printed level threshold. */
export interface OpponentBreakLevelAtLeastCondition {
  kind: 'opponent-break-level-at-least'
  level: number
}

export interface OpponentTrashCountAtLeastCondition {
  kind: 'opponent-trash-count-at-least'
  count: number
}

export interface SupportCountAtLeastCondition {
  kind: 'support-count-at-least'
  count: number
  /** Intersect with the keyword filter when both are printed (BS12-008). */
  energyColor?: EnergyColor
  /** Optional official keyword filter (for example Arena cards). */
  keyword?: CardKeyword
  /** Only count rested support cards when the card text says "rested cards". */
  restedOnly?: boolean
}

/** 支援區指定顏色張數達到門檻（BS4-048 的「support area contains 7 {G} cards or more」）。 */
export interface SupportColorCountAtLeastCondition {
  kind: 'support-color-count-at-least'
  color: EnergyColor
  count: number
}

/** 支援區張數不超過門檻（BS3-067 的「support area contains 6 cards or less」）。 */
export interface SupportCountAtMostCondition {
  kind: 'support-count-at-most'
  count: number
}

/** 對手支援區張數達到門檻（BS3-072 的「if your opponent's support area contains 5 or more」）。 */
export interface OpponentSupportCountAtLeastCondition {
  kind: 'opponent-support-count-at-least'
  count: number
}

/** 指定一方場景區存在指定卡名（BS11-116）。 */
export interface StageHasCardCondition {
  kind: 'stage-has-card'
  side: EffectTargetSide
  cardName: string
}

export interface ActiveSupportCountAtLeastCondition {
  kind: 'active-support-count-at-least'
  count: number
}

/** 指定一方的支援區全部為休息狀態（BS10-072）。空支援區視為成立。 */
export interface AllSupportRestedCondition {
  kind: 'all-support-rested'
  side: EffectTargetSide
}

export interface TrashColorCountAtLeastCondition {
  kind: 'trash-color-count-at-least'
  color: EnergyColor
  count: number
}

export interface HandCountAtMostCondition {
  kind: 'hand-count-at-most'
  count: number
}

/** The opponent's hand is at or below the printed card-count threshold. */
export interface OpponentHandCountAtMostCondition {
  kind: 'opponent-hand-count-at-most'
  count: number
}

/** 手牌張數達到門檻（BS4-083 的「if your hand contains 5 cards or more」）。 */
export interface HandCountAtLeastCondition {
  kind: 'hand-count-at-least'
  count: number
}

export interface SupportAreaDecreasedThisTurnCondition {
  kind: 'support-area-decreased-this-turn'
}

export interface OpponentHasCookieWithLevelCondition {
  kind: 'opponent-has-cookie-with-level'
  level: number
}

/** The Cookie currently attacking the source has at most the given level. */
export interface AttackerLevelAtMostCondition {
  kind: 'attacker-level-at-most'
  level: number
}

/**
 * 對手戰鬥區餅乾數量剛好等於門檻（BS4-089 的「如果對手的戰鬥區有2個餅乾」，
 * 中文卡面同一張卡另一段用「或更多」明確標示「至少」，這裡沒有那個字尾，
 * 確認是剛好等於，不是至少）。
 */
export interface OpponentBattleAreaCookieCountCondition {
  kind: 'opponent-battle-area-cookie-count'
  count: number
}

export interface BattleAreaHasCookieWithLevelCondition {
  kind: 'battle-area-has-cookie-with-level'
  side: EffectTargetSide
  level: number
}

/** 戰鬥區存在 LV. 至少達標的餅乾（例如 BS11-110 的 LV.5 以上條件）。 */
export interface BattleAreaHasCookieWithMinLevelCondition {
  kind: 'battle-area-has-cookie-with-min-level'
  side: EffectTargetSide
  minLevel: number
}

/** 戰鬥區餅乾的 LV. 總和達到門檻（BS11-107）。 */
export interface BattleAreaCookieLevelSumAtLeastCondition {
  kind: 'battle-area-cookie-level-sum-at-least'
  side: EffectTargetSide
  level: number
}

/**
 * 同一張戰鬥區餅乾同時符合最低 LV 與剩餘 HP（BS11-009）。
 * 不能拆成兩個 all-of 條件，否則會錯把不同餅乾的 LV／HP 拼成成立。
 */
export interface BattleAreaHasCookieWithLevelAndRemainingHpCondition {
  kind: 'battle-area-has-cookie-with-level-and-remaining-hp'
  side: EffectTargetSide
  minLevel: number
  maxLevel?: number
  remainingHp: number
}

export interface OpponentTrashCountAtMostCondition {
  kind: 'opponent-trash-count-at-most'
  count: number
}

export interface CookiePlacedFromBattleToDeckThisTurnCondition {
  kind: 'cookie-placed-from-battle-to-deck-this-turn'
  side: EffectTargetSide
}

export interface CookiePlacedFromBattleToDeckBottomThisTurnCondition {
  kind: 'cookie-placed-from-battle-to-deck-bottom-this-turn'
  side: EffectTargetSide
}

export interface ArenaCookiePlacedFromBattleToDeckBottomThisTurnCondition {
  kind: 'arena-cookie-placed-from-battle-to-deck-bottom-this-turn'
  side: EffectTargetSide
}

/** 戰鬥區中存在來源以外的任一張餅乾（BS8-009）。 */
export interface BattleAreaHasAnotherCookieCondition {
  kind: 'battle-area-has-another-cookie'
  side: EffectTargetSide
}

/** 場上有指定顏色的餅乾（BS4-003 的「if there is another {R} Cookie in your battle area」）。 */
export interface BattleAreaHasColorCondition {
  kind: 'battle-area-has-color'
  side: EffectTargetSide
  color: EnergyColor
  /** 同時要求官方關鍵字（例如 BS7-002 的 {R} 【Arena】Cookie）。 */
  keyword?: CardKeyword
  /** 「another」：不算來源自己。 */
  excludeSource?: boolean
  /**
   * 同一張卡要「既是這個顏色又是這個等級」才算數（BS4-094 的「{P} LV.3
   * Cookie」，中文卡面用「且」明確連接顏色與等級，是同一張卡的兩個條件，
   * 不是分開各自判定存在）。不給則只看顏色。
   */
  level?: number
}

/** 場上有指定官方關鍵字的餅乾（例如 BS7-003 的「another 【Arena】 Cookie」）。 */
export interface BattleAreaHasKeywordCondition {
  kind: 'battle-area-has-keyword'
  side: EffectTargetSide
  keyword: CardKeyword
  /** 「another」：不算來源自己。 */
  excludeSource?: boolean
  /** 只計入剩餘 HP 不超過門檻的關鍵字餅乾（BS7-017）。 */
  maxRemainingHp?: number
  /** P-175 requires the other Arena Cookie itself to be rested. */
  restedOnly?: boolean
}

/** 官方文字「某色 LV.N 餅乾在你的休息區」。 */
export interface BreakAreaHasCardCondition {
  kind: 'break-area-has-card'
  /** The same Break Cookie must match this printed name and all level filters. */
  name?: string
  side: EffectTargetSide
  color?: EnergyColor
  keyword?: CardKeyword
  minLevel?: number
  maxLevel?: number
}

export interface TrashKeywordCountAtLeastCondition {
  kind: 'trash-keyword-count-at-least'
  keyword: CardKeyword
  count: number
}

/** A Cookie with the printed name is present in the public trash area. */
export interface TrashAreaHasNamedCookieCondition {
  kind: 'trash-area-has-named-cookie'
  side: EffectTargetSide
  name: string
}

/** 己方棄牌區印刷技能為 Blocker 的餅乾數；不計其他牌區或非餅乾。 */
export interface TrashBlockerCookieCountAtLeastCondition {
  kind: 'trash-blocker-cookie-count-at-least'
  count: number
}

/** Own Break Area Cookies with a printed Blocker skill, including a newly fainted source. */
export interface BreakBlockerCookieCountAtLeastCondition {
  kind: 'break-blocker-cookie-count-at-least'
  count: number
  /** Only Cookies having both the printed Blocker and this keyword count. */
  keyword?: CardKeyword
}

export interface SourceHpReducedThisTurnCondition {
  kind: 'source-hp-reduced-this-turn'
}

export interface ArenaCookieDealtEffectDamageThisTurnCondition {
  kind: 'arena-cookie-dealt-effect-damage-this-turn'
}

export interface BirthdayCondition {
  kind: 'birthday'
}

/** FLIP effects that only draw when the FLIP was activated during its owner's turn (BS9-031). */
export interface ActivatedDuringYourTurnCondition {
  kind: 'activated-during-your-turn'
}

/** The source player has completed a deck Refresh earlier in this game. */
export interface RefreshedDuringGameCondition {
  kind: 'refreshed-during-game'
}

/** The source player has completed at least N deck Refreshes during this game. */
export interface RefreshCountDuringGameAtLeastCondition {
  kind: 'refresh-count-during-game-at-least'
  count: number
}

export interface BreakAreaCardCountAtLeastCondition {
  kind: 'break-area-card-count-at-least'
  side: EffectTargetSide
  count: number
  /** 官方文字可限定休息區餅乾顏色（例如 BS10-025 的黃色餅乾）。 */
  color?: EnergyColor
  keyword?: CardKeyword
  minLevel?: number
  maxLevel?: number
}

export interface SupportCountLessThanOpponentCondition {
  kind: 'support-count-less-than-opponent'
  difference: number
}

/** Both players have the same number of Support Area cards, regardless of type or rested state. */
export interface SupportCountEqualCondition {
  kind: 'support-count-equal'
}

export interface OpponentHandCountAtLeastCondition {
  kind: 'opponent-hand-count-at-least'
  count: number
}

/** 只保留跨回合條件需要的昏厥餅乾特徵，避免把離場卡牌整張存進 GameState。 */
export interface FaintedCookieRecord {
  energyColor?: EnergyColor | 'wild'
  level: number
}

export interface CookiesFaintedThisTurnAtLeastCondition {
  kind: 'cookies-fainted-this-turn-at-least'
  side: EffectTargetSide
  count: number
  energyColor?: EnergyColor
  minLevel?: number
  maxLevel?: number
}

/**
 * 最近一個對手回合中符合條件而昏厥的己方餅乾張數（BS9-002）。
 * 這個條件和本回合計數分開，避免在 Active Phase 重置目前回合資料時
 * 把「對手上一回合」的證據一併清掉。
 */
export interface CookiesFaintedDuringOpponentPreviousTurnCondition {
  kind: 'cookies-fainted-during-opponent-previous-turn-at-least'
  side: EffectTargetSide
  count: number
  energyColor?: EnergyColor
  minLevel?: number
  maxLevel?: number
}

export interface SupportCardsTrashedThisTurnAtLeastCondition {
  kind: 'support-cards-trashed-this-turn-at-least'
  count: number
}

export interface ItemActivatedThisTurnCondition {
  kind: 'item-activated-this-turn'
}

export interface ArenaCookiePlacedInBreakThisTurnCondition {
  kind: 'arena-cookie-placed-in-break-this-turn'
}

export interface SourceHpAtMostCondition {
  kind: 'source-hp-at-most'
  amount: number
}

export interface BreakLevelAtMostCondition {
  kind: 'break-level-at-most'
  level: number
}

export interface TrashCountAtLeastCondition {
  kind: 'trash-count-at-least'
  count: number
}

/** 己方棄牌區張數不超過門檻（BS4-110 的「if your trash contains 15 cards or less」）。 */
export interface TrashCountAtMostCondition {
  kind: 'trash-count-at-most'
  count: number
}

/** 官方文字「棄牌區有 N 張帶有 FLIP 的卡牌」。 */
export interface TrashFlipCountAtLeastCondition {
  kind: 'trash-flip-count-at-least'
  count: number
}

/** 對手休息區等級總和不超過門檻（BS3-028 的「LV.6 or lower」）。 */
export interface OpponentBreakLevelAtMostCondition {
  kind: 'opponent-break-level-at-most'
  level: number
}

/** 己方休息區等級總和高於對手（P-009 的「if your break area LV. is higher than your opponent's」）。 */
export interface BreakLevelHigherThanOpponentCondition {
  kind: 'break-level-higher-than-opponent'
  /** Official text may require a gap larger than one level (for example BS7-020). */
  minDifference?: number
}

export interface SourceHpLessThanCondition {
  kind: 'source-hp-less-than'
  amount: number
}

export interface SourceHpAtLeastCondition {
  kind: 'source-hp-at-least'
  amount: number
}

/** The source has left the battle area for its owner's break area. */
export interface SourceInBreakAreaCondition {
  kind: 'source-in-break-area'
}

/** An opponent Cookie fainted while resolving the current attack. */
export interface OpponentCookieFaintedInCurrentBattleCondition {
  kind: 'opponent-cookie-fainted-in-current-battle'
}

/**
 * 本次攻擊宣告的目標，攻擊當下的剩餘 HP 卡數達到門檻（BS3-001「when this
 * Cookie attacks your opponent's Cookie whose remaining HP is 4 or more」）。
 * 只在來源正是 `state.pendingBattle` 的攻擊者時成立，沒有進行中的戰鬥（或
 * 來源不是攻擊者）一律視為不成立。
 */
export interface AttackTargetRemainingHpAtLeastCondition {
  kind: 'attack-target-remaining-hp-at-least'
  amount: number
}

/** 本次攻擊宣告的目標，攻擊當下的剩餘 HP 卡數低於等於門檻（BS5-024 的「if the attacked Cookie's remaining HP is 2 or less」）。 */
export interface AttackTargetRemainingHpAtMostCondition {
  kind: 'attack-target-remaining-hp-at-most'
  amount: number
}

/** 來源玩家自己的餅乾在本回合內曾因效果增加過 HP（BS5-044 Ananas Dragon Cookie's Nest 的「if any of your Cookies gained HP」）。 */
export interface CookieGainedHpThisTurnCondition {
  kind: 'cookie-gained-hp-this-turn'
}

/** 來源玩家本回合曾有餅乾從棄牌區登場（BS6-107）。 */
export interface CookiePlayedFromTrashThisTurnCondition {
  kind: 'cookie-played-from-trash-this-turn'
}

/** An own Cookie was actually played from support during this turn. */
export interface CookiePlayedFromSupportThisTurnCondition {
  kind: 'cookie-played-from-support-this-turn'
}

/** 本回合曾有己方餅乾從休息區登場（BS8-028／029）。 */
export interface CookiePlayedFromBreakThisTurnCondition {
  kind: 'cookie-played-from-break-this-turn'
  /** Exact source-card level when the official text names one level (BS11-032). */
  exactLevel?: number
  /** Optional source-card level threshold. */
  minLevel?: number
}

/** 來源玩家本回合曾以 Special Play 登場餅乾（BS11-108）。 */
export interface CookiePlayedViaSpecialPlayThisTurnCondition {
  kind: 'cookie-played-via-special-play-this-turn'
}

/** 前一步選中的餅乾在結算時仍為指定剩餘 HP（BS8-050 的 Then）。 */
export interface PreviousEffectTargetRemainingHpCondition {
  kind: 'previous-effect-target-remaining-hp'
  remainingHp: number
}

/** 前一步選中的餅乾在結算時仍高於其原始 HP（BS10-038）。 */
export interface PreviousEffectTargetHpAboveOriginalCondition {
  kind: 'previous-effect-target-hp-above-original'
}

/** A Cookie selected by the immediately preceding effect is in battle with this printed name. */
export interface PreviousEffectTargetCardNameCondition {
  kind: 'previous-effect-target-card-name'
  cardName: string
}

/** 本次攻擊宣告的目標等級達到上限（BS4-009 的「if the attacked Cookie is LV.2 or lower」）。 */
export interface AttackTargetLevelAtMostCondition {
  kind: 'attack-target-level-at-most'
  level: number
}

/** 本次攻擊宣告的目標等級剛好等於門檻（BS5-012 的「if the attacked Cookie is LV.3」）。 */
export interface AttackTargetLevelEqualsCondition {
  kind: 'attack-target-level-equals'
  level: number
}

export interface SupportKeywordAtLeastCondition {
  kind: 'support-keyword-at-least'
  keyword: CardKeyword
  count: number
}

export interface DistinctNamedFamilyCountCondition {
  kind: 'distinct-named-family-count'
  family: 'marzipan-cookie'
  battleAreaCount: number
  supportAreaCount: number
}

export interface AnyBattleAreaHasBlockerCondition {
  kind: 'any-battle-area-has-blocker'
}

export interface OpponentBattleAreaHasNoBlockerCondition {
  kind: 'opponent-battle-area-has-no-blocker'
}

/**
 * 複合條件：全部子條件都成立才算成立（BS4-077 的「if your hand contains 5
 * cards or less and there is a {B} Cookie in your battle area」）。
 */
export interface AllOfCondition {
  kind: 'all-of'
  conditions: EffectCondition[]
}

export interface AnyOfCondition {
  kind: 'any-of'
  conditions: EffectCondition[]
}

/** 場上有指定卡名的餅乾（BS5-022 的「if [Pitaya Dragon Cookie] is in your battle area」）。 */
export interface BattleAreaHasNamedCookieCondition {
  kind: 'battle-area-has-named-cookie'
  side: EffectTargetSide
  name: string
  /** Bounds apply to the same named Cookie and its current effective LV. */
  minLevel?: number
  maxLevel?: number
  /** The named Cookie itself must also have this keyword. */
  keyword?: CardKeyword
  /** 「another」：不算來源自己。 */
  excludeSource?: boolean
  /** 「is not in your battle area」：反轉指定卡名存在與否。 */
  negate?: boolean
}

/** A named Cookie is present in the specified public support area, active or rested. */
export interface SupportAreaHasNamedCookieCondition {
  kind: 'support-area-has-named-cookie'
  side: EffectTargetSide
  name: string
}

/** The specified battle area contains a Cookie with an alternate Special Play cost. */
export interface BattleAreaHasSpecialPlayCookieCondition {
  kind: 'battle-area-has-special-play-cookie'
  side: EffectTargetSide
}

/**
 * 技能代價（`hpToTrash`）剛被磨進棄牌區的最上方卡不是 Cookie
 * （BS5-016 的「If that card is a non-Cookie card」）。
 * 只認 `GameState.costRecord` 存在且其 `hpTrashTopCardType` 非 cookie；
 * 沒有 costRecord（例如由其他路徑發動）一律視為不成立。
 */
export interface LastHpTrashCardNonCookieCondition {
  kind: 'last-hp-trash-card-non-cookie'
}

/** 己方戰鬥區剩餘 HP 恰好等於門檻的餅乾張數達到數量（BS5-020 的「2 Cookies whose remaining HP is 1」）。 */
export interface BattleAreaRemainingHpCountAtLeastCondition {
  kind: 'battle-area-remaining-hp-count-at-least'
  side: EffectTargetSide
  remainingHp: number
  count: number
}

/** 己方戰鬥區餅乾張數不超過門檻（BS5-086 的「If there is 1 Cookie in your battle area」）。 */
export interface BattleAreaCountAtMostCondition {
  kind: 'battle-area-count-at-most'
  count: number
}

/** 戰鬥區餅乾張數恰好等於門檻（BS9-012）。 */
export interface BattleAreaCookieCountCondition {
  kind: 'battle-area-cookie-count'
  side: EffectTargetSide
  count: number
  /** Count only Cookies satisfying both printed filters (BS12-004). */
  energyColor?: EnergyColor
  keyword?: CardKeyword
  /** Do not count the source Cookie when the printed text says "other". */
  excludeSource?: boolean
}

/** 來源玩家戰鬥區是否有附著對手持有的 HP 卡（BS9-022／023）。 */
export interface CookieHasOpponentHpCondition {
  kind: 'cookie-has-opponent-hp'
  side: EffectTargetSide
}

/** 雙方戰鬥區合計有至少指定數量的休息餅乾（BS8-099）。 */
export interface BattleAreaRestedCookieCountAtLeastCondition {
  kind: 'battle-area-rested-cookie-count-at-least'
  count: number
}

export type EffectCondition =
  | { kind: 'player-started-second' }
  | { kind: 'source-set-active-by-effect-this-turn' }
  | AllOfCondition
  | { kind: 'last-deck-trash-has-card'; energyColor: EnergyColor; cardType: CardType }
  | AnyOfCondition
  | BreakLevelCondition
  | OpponentBreakLevelAtLeastCondition
  | OpponentTrashCountAtLeastCondition
  | OpponentTrashCountAtMostCondition
  | CookiePlacedFromBattleToDeckThisTurnCondition
  | CookiePlacedFromBattleToDeckBottomThisTurnCondition
  | ArenaCookiePlacedFromBattleToDeckBottomThisTurnCondition
  | SupportCountAtLeastCondition
  | SupportColorCountAtLeastCondition
  | SupportCountAtMostCondition
  | OpponentSupportCountAtLeastCondition
  | StageHasCardCondition
  | ActiveSupportCountAtLeastCondition
  | AllSupportRestedCondition
  | TrashColorCountAtLeastCondition
  | TrashKeywordCountAtLeastCondition
  | TrashBlockerCookieCountAtLeastCondition
  | BreakBlockerCookieCountAtLeastCondition
  | HandCountAtMostCondition
  | OpponentHandCountAtMostCondition
  | HandCountAtLeastCondition
  | SupportAreaDecreasedThisTurnCondition
  | OpponentHasCookieWithLevelCondition
  | AttackerLevelAtMostCondition
  | OpponentBattleAreaCookieCountCondition
  | BattleAreaHasCookieWithLevelCondition
  | BattleAreaHasCookieWithMinLevelCondition
  | BattleAreaCookieLevelSumAtLeastCondition
  | BattleAreaHasCookieWithLevelAndRemainingHpCondition
  | BattleAreaHasAnotherCookieCondition
  | BattleAreaHasColorCondition
  | BattleAreaHasKeywordCondition
  | BreakAreaHasCardCondition
  | TrashAreaHasNamedCookieCondition
  | BreakAreaCardCountAtLeastCondition
  | SupportCountLessThanOpponentCondition
  | SupportCountEqualCondition
  | OpponentHandCountAtLeastCondition
  | CookiesFaintedThisTurnAtLeastCondition
  | CookiesFaintedDuringOpponentPreviousTurnCondition
  | SupportCardsTrashedThisTurnAtLeastCondition
  | ItemActivatedThisTurnCondition
  | ArenaCookiePlacedInBreakThisTurnCondition
  | SourceHpAtMostCondition
  | BreakLevelAtMostCondition
  | TrashCountAtLeastCondition
  | TrashCountAtMostCondition
  | TrashFlipCountAtLeastCondition
  | OpponentBreakLevelAtMostCondition
  | SourceHpLessThanCondition
  | SourceHpAtLeastCondition
  | SourceInBreakAreaCondition
  | OpponentCookieFaintedInCurrentBattleCondition
  | AttackTargetRemainingHpAtLeastCondition
  | AttackTargetRemainingHpAtMostCondition
  | CookieGainedHpThisTurnCondition
  | CookiePlayedFromTrashThisTurnCondition
  | CookiePlayedFromSupportThisTurnCondition
  | CookiePlayedFromBreakThisTurnCondition
  | CookiePlayedViaSpecialPlayThisTurnCondition
  | PreviousEffectTargetRemainingHpCondition
  | PreviousEffectTargetHpAboveOriginalCondition
  | PreviousEffectTargetCardNameCondition
  | AttackTargetLevelAtMostCondition
  | AttackTargetLevelEqualsCondition
  | SupportKeywordAtLeastCondition
  | DistinctNamedFamilyCountCondition
  | AnyBattleAreaHasBlockerCondition
  | OpponentBattleAreaHasNoBlockerCondition
  | BreakLevelHigherThanOpponentCondition
  | BattleAreaHasNamedCookieCondition
  | SupportAreaHasNamedCookieCondition
  | BattleAreaHasSpecialPlayCookieCondition
  | LastHpTrashCardNonCookieCondition
  | BattleAreaRemainingHpCountAtLeastCondition
  | BattleAreaCountAtMostCondition
  | BattleAreaCookieCountCondition
  | CookieHasOpponentHpCondition
  | BattleAreaRestedCookieCountAtLeastCondition
  | SourceHpReducedThisTurnCondition
  | ArenaCookieDealtEffectDamageThisTurnCondition
  | BirthdayCondition
  | ActivatedDuringYourTurnCondition
  | RefreshedDuringGameCondition
  | RefreshCountDuringGameAtLeastCondition

export interface DamageEffect {
  kind: 'damage'
  amount: number
  target: EffectTargetSelector
  /** 牌文將選擇目標列在 <> 代價內；技能付款前必須完整宣告。 */
  selectionAsCost?: boolean
  condition?: EffectCondition
}

/**
 * 讓目標餅乾昏厥（BS5-036 Milk Cookie 的「Make that Cookie faint」）。
 * 走與傷害相同的昏厥流程：餅乾卡移至休息區、HP 卡移至棄牌區、觸發
 * 目標的 faint 技能（若有的話）、補位與勝負判定。
 */
export interface MakeFaintEffect {
  kind: 'make-faint'
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface SplitDamageEffect {
  kind: 'split-damage'
  primaryAmount: number
  secondaryAmount: number
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface DamageAllEffect {
  kind: 'damage-all'
  amount: number
  side: EffectTargetSide | 'either'
  condition?: EffectCondition
  /** 僅傷害剩餘 HP 達到此門檻的餅乾（BS8-023）。 */
  minRemainingHp?: number
  /** 排除來源自己（P-018「Deals damage to all Cookies other than this Cookie」）。 */
  excludeSource?: boolean
  /** 排除所有具有此印刷名稱的餅乾（BS8-021）。 */
  excludeCardName?: string
  /**
   * 逐一選定並處理所有目標；每一張 HP 卡的 FLIP 都必須在下一個目標前完成。
   * 僅用於卡面明確要求全體傷害仍需依序結算的效果（BS4-005、BS7-039、
   * BS7-082）。
   */
  sequential?: boolean
  /** `sequential` 時用於 UI 選取所有合法目標，點擊順序即傷害順序。 */
  target?: EffectTargetSelector
}

export interface DamageByBreakCountEffect {
  kind: 'damage-by-break-count'
  target: EffectTargetSelector
  perCount: number
  /** 每滿 N 張符合條件的餅乾才計一次，預設 1。 */
  groupSize?: number
  minBreakLevel?: number
  exactBreakLevel?: number
  breakEnergyColor?: EnergyColor
  keyword?: CardKeyword
  condition?: EffectCondition
}

export interface DamageByBreakLevelDifferenceEffect {
  kind: 'damage-by-break-level-difference'
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface ModifyAttackByBreakCountEffect {
  kind: 'modify-attack-by-break-count'
  target: EffectTargetSelector
  duration: EffectDuration
  perCount: number
  /** 每滿 N 個計數單位才套用一次 perCount，預設 1（即「for each」）。 */
  groupSize?: number
  /**
   * 計數的是休息區卡張數（預設）或休息區已累積的總 LV.；後者用於
   * BS8-009「For each 3 levels your break area has reached」。
   */
  countMode?: 'cards' | 'break-level'
  minBreakLevel?: number
  exactBreakLevel?: number
  breakEnergyColor?: EnergyColor
  condition?: EffectCondition
}

export type EffectDuration =
  | 'this-turn'
  | 'opponent-next-turn'
  | 'own-next-turn'
  | 'persistent'

export interface ModifyAttackEffect {
  kind: 'modify-attack'
  amount: number
  duration: EffectDuration
  target: EffectTargetSelector
  condition?: EffectCondition
  /** 以同一批已選目標依序結算的後續效果（例如「that Cookie」）。 */
  thenEffects?: CardEffect[]
  /** Resolve an optional draw only when this effect's selected target meets the HP check. */
  thenDrawUpToIfTargetRemainingHp?: {
    remainingHp: number
    max: number
  }
}

export interface ModifyAttackCostEffect {
  kind: 'modify-attack-cost'
  target: EffectTargetSelector
  energyCost: EnergyCost
  /** Legacy defaults to replacement; reduce applies a per-color decrement. */
  operation?: 'set' | 'reduce' | 'increase'
  duration: EffectDuration
  condition?: EffectCondition
}

export interface MultiplyAttackDamageEffect {
  kind: 'multiply-attack-damage'
  multiplier: number
  condition?: EffectCondition
}

export interface ModifyDamageReceivedEffect {
  kind: 'modify-damage-received'
  amount: number
  duration: EffectDuration
  target: EffectTargetSelector
  /** Damage channel affected by this modifier. Legacy effects default to attack damage. */
  damageType?: 'attack' | 'effect' | 'all'
  condition?: EffectCondition
  minimumDamage?: number
  setDamageTo?: number
}

export interface DrawEffect {
  kind: 'draw'
  amount: number
  side?: 'self' | 'opponent'
  condition?: EffectCondition
  thenEffects?: CardEffect[]
}

export interface DrawUpToEffect {
  kind: 'draw-up-to'
  max: number
  /** Draw only enough cards to reach this hand size (BS7-068). */
  untilHandSize?: number
  condition?: EffectCondition
}

export interface DrawUpToThenDiscardEffect {
  kind: 'draw-up-to-then-discard'
  max: number
  discardCount: number
  /** 抽完後選出的手牌去向；預設棄牌區，`deck-top` 用於 BS3-088。 */
  handDestination?: 'trash' | 'deck-top' | 'deck-bottom' | 'deck-top-or-bottom'
  condition?: EffectCondition
  target?: EffectTargetSelector
}

export interface DrawUpToOpponentFaintedThisTurnEffect {
  kind: 'draw-up-to-opponent-fainted-this-turn'
  amountPerFainted: number
  condition?: EffectCondition
  target?: EffectTargetSelector
}

export interface HandToDeckAndDrawEffect {
  kind: 'hand-to-deck-and-draw'
}

export interface DeckToSupportEffect {
  kind: 'deck-to-support'
  amount: number
  rested?: boolean
  condition?: EffectCondition
}

/** Move cards directly from a deck's top to its discard pile; this is not a draw. */
export interface DeckToTrashEffect {
  kind: 'deck-to-trash'
  amount: number
  side: EffectTargetSide
  /** The player may choose any amount in this range instead of the fixed `amount`. */
  selectableAmount?: {
    min: number
    max: number
  }
  condition?: EffectCondition
}

export interface BreakToTrashEffect {
  kind: 'break-to-trash'
  max: number
  energyColor?: EnergyColor
  exactLevel?: number
  maxLevel?: number
  /** 指定卡牌不得作為休息區目標（例如 BS6-091 的 Schneeball Cookie）。 */
  excludeCardId?: string
  /** BS8-035: only Cookies sharing the preceding trash-to-break card's level are legal. */
  sameLevelAsPreviousEffectTarget?: boolean
  condition?: EffectCondition
}

/** 從棄牌區選餅乾放進自己的休息區（P-016，跟 `break-to-trash` 方向相反）。 */
export interface TrashToBreakEffect {
  kind: 'trash-to-break'
  amount: number
  /** 選定棄牌區目標後，先將來源移出休息區，再把選定目標放入休息區。 */
  sourceToTrashFirst?: boolean
  /** 指名卡名的休息區搬移（BS8-027）。 */
  cardName?: string
  energyColor?: EnergyColor
  exactLevel?: number
  maxLevel?: number
}

export interface GainHpEffect {
  kind: 'gain-hp'
  amount: number
  /** Gain `amount` HP for each matching Cookie in the source player's break area. */
  perBreakCard?: {
    minLevel?: number
    exactLevel?: number
    energyColor?: EnergyColor
    keyword?: CardKeyword
    /** Gain per complete group; defaults to one matching Cookie. */
    divisor?: number
  }
  target?: EffectTargetSelector
  condition?: EffectCondition
  /** 只在前段實際選到目標時接續，並可用 previousEffectTargetOnly 指回「that Cookie」。 */
  thenEffects?: CardEffect[]
}

export interface PreventKnockoutEffect {
  kind: 'prevent-knockout'
  target: EffectTargetSelector
}

export interface RedirectAttackEffect {
  kind: 'redirect-attack'
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface PlaceSourceToSupportEffect {
  kind: 'place-source-to-support'
  rested?: boolean
}

export interface SupportToTrashEffect {
  kind: 'support-to-trash'
  amount: number
  side?: EffectTargetSide
  activeOnly?: boolean
  /** P-177: only already rested support cards may be selected. */
  restedOnly?: boolean
  /** Restrict support cards by an official keyword (for example Arena). */
  keyword?: CardKeyword
  optional?: boolean
  condition?: EffectCondition
}

export interface DisableFlipEffect {
  kind: 'disable-flip'
  duration: 'this-turn'
  target: EffectTargetSelector
  /**
   * BS3-071：若被選中的目標之一等級剛好是這個數字，來源場景卡本回合結算後
   * 直接送入棄牌區。目標是攻擊當下才選定的，這個條件依附在選擇結果上，
   * 不是一般看場面狀態的 EffectCondition，所以直接掛在效果本身而不是
   * `condition` 欄位。
   */
  trashSourceIfTargetLevel?: number
}

export interface DisableBlockEffect {
  kind: 'disable-block'
  duration: 'this-turn'
  side: 'opponent'
  condition?: EffectCondition
}

/** Prevent the defending player from activating Trap cards during this battle. */
export interface DisableTrapEffect {
  kind: 'disable-traps'
  duration: 'current-battle'
  condition?: EffectCondition
}

/** While the source is in battle, opponents cannot move Cookies out of battle by effects. */
export interface PreventOpponentBattleMovementEffect {
  kind: 'prevent-opponent-battle-movement'
  /** 只保護技能來源這張餅乾；未指定時維持舊版全戰鬥區封鎖。 */
  sourceOnly?: boolean
  condition?: EffectCondition
}

/** 在指定期間把戰鬥區 Cookie 的有效 LV 改為固定值（BS11-092）。 */
export interface SetCookieLevelEffect {
  kind: 'set-cookie-level'
  level: number
  duration: 'this-turn'
  target: EffectTargetSelector
  condition?: EffectCondition
}

/** Your Cookies take no damage from your opponent while this passive is active (BS9-018). */
export interface PreventOpponentDamageEffect {
  kind: 'prevent-opponent-damage'
}

/** During the current turn, the opponent cannot add HP through card effects (BS9-035). */
export interface PreventOpponentHpGainEffect {
  kind: 'prevent-opponent-hp-gain'
}

/** During this turn, the opponent cannot activate Cookie On Play effects. */
export interface PreventOpponentOnPlayEffect {
  kind: 'prevent-opponent-on-play'
  duration: 'this-turn'
  /** Only lock Cookies at or above this level when the value is present. */
  minLevel?: number
  condition?: EffectCondition
}

/** During this turn, replace the opponent's Cookie On Play with a paid effect. */
export interface ReplaceOpponentOnPlayEffect {
  kind: 'replace-opponent-on-play'
  duration: 'this-turn'
  cost: AbilityCost
  effects: CardEffect[]
  effectText: string
  condition?: EffectCondition
}

export interface PreventEffectDamageEffect {
  kind: 'prevent-effect-damage'
  duration: 'until-source-next-turn'
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface ViewHpEffect {
  kind: 'view-hp'
  target: EffectTargetSelector
  optional?: boolean
}

/** View every HP card of a selected Cookie, then place the same cards back in any order. */
export interface ReorderHpEffect {
  kind: 'reorder-hp'
  target: EffectTargetSelector
}

export interface ModifyAllAttackEffect {
  kind: 'modify-all-attack'
  amount: number
  duration: EffectDuration
  side: EffectTargetSide
  condition?: EffectCondition
  energyColor?: CookieCard['energyColor']
  minLevel?: number
}

/** 持續光環：符合條件的己方餅乾造成效果傷害時提高傷害。 */
export interface ModifyAllEffectDamageEffect {
  kind: 'modify-all-effect-damage'
  amount: number
  duration: EffectDuration
  side: EffectTargetSide
  condition?: EffectCondition
  energyColor?: CookieCard['energyColor']
  keyword?: CardKeyword
  minLevel?: number
}

export interface BattleToSupportEffect {
  kind: 'battle-to-support'
  target: EffectTargetSelector
  /** 移入支援區時是否橫置；預設不橫置（BS4-049 的「as rested」）。 */
  rested?: boolean
}

export interface TrashToBattleEffect {
  kind: 'trash-to-battle'
  amount: number
  /** Requires a Cookie with the printed Blocker skill, regardless of its current costs. */
  blockerOnly?: boolean
  /** "Play up to N" permits resolving with no selected card. */
  optional?: boolean
  /** Restricts the returned Cookie to the printed card name. */
  cardName?: string
  /** Excludes a printed card name from an otherwise legal trash selector. */
  excludeCardName?: string
  exactLevel?: number
  minLevel?: number
  maxLevel?: number
  /** Restricts the printed HP value of the Cookie card in the trash. */
  maxHp?: number
  energyColor?: EnergyColor
  /**
   * Optional energy paid before a faint-triggered trash play resolves.
   * Normal skill/attack costs remain on their parent ability; this field is
   * for card text such as "can be used as {P}" attached to the effect itself.
   */
  energyCost?: EnergyCost
  keyword?: CardKeyword
  condition?: EffectCondition
  /** Effects that resolve only after a Cookie was actually played. */
  thenEffects?: CardEffect[]
}

export interface SupportToHandEffect {
  kind: 'support-to-hand'
  amount: number
  /** Defaults to the source player; returned cards go to their controller's hand. */
  side?: EffectTargetSide
  /** "Select any number" permits selecting every matching support card. */
  anyNumber?: boolean
  /** Choose these cards to remain in support, then return every other eligible card. */
  keepCount?: number
  /** Restricts returned support cards to a printed card type. */
  cardType?: GameCard['type']
  energyColor?: EnergyColor
  maxLevel?: number
  condition?: EffectCondition
  optional?: boolean
  /** Effects that resolve only after at least one support card was returned. */
  thenEffects?: CardEffect[]
}

export interface HandToSupportEffect {
  kind: 'hand-to-support'
  amount: number
  rested?: boolean
  energyColor?: EnergyColor
  /** Restrict the hand card to a printed card name. */
  cardName?: string
  /** Restrict the hand cards by an official keyword (for example Arena). */
  keyword?: CardKeyword
  optional?: boolean
  condition?: EffectCondition
  /** Resolve the amount from the preceding effect's selected card count. */
  sameAmountAsPreviousEffect?: boolean
}

export interface OpponentDiscardHandEffect {
  kind: 'opponent-discard-hand'
  count: number
  /** 對手選中的手牌去向；未指定時維持原本的棄牌區語意。 */
  destination?: 'trash' | 'deck-top' | 'deck-bottom' | 'deck-top-or-bottom'
  condition?: EffectCondition
}

export interface DiscardHandEffect {
  kind: 'discard-hand'
  count: number
  /** 官方文字「discard N card(s) or more」允許玩家在最低張數以上多棄。 */
  atLeast?: boolean
  /** 選出的手牌去向；預設棄牌區，`deck-top` 用於「放到牌庫頂」（BS3-088）。 */
  destination?: 'trash' | 'deck-top' | 'deck-bottom' | 'deck-top-or-bottom'
  /** 只允許選擇 Cookie（BS9-036）。 */
  cookieOnly?: boolean
  /** 只允許選擇具有 runtime FLIP 能力的卡牌（BS9-036）。 */
  hasFlip?: boolean
  condition?: EffectCondition
}

/**
 * 揭示牌庫底：BS3-073 可選展示並按類型移動；BS12-064 必須展示一張，
 * 公開確認同卡條件後才回手並執行後段，不符合時保留原位。
 */
export interface RevealBottomDeckEffect {
  kind: 'reveal-bottom-deck'
  cookieDestination?: 'deck-top' | 'hand'
  otherwiseDestination?: 'deck-top' | 'hand'
  /** Conditional printed reveal; the same bottom card must satisfy all filters. */
  match?: { type: GameCard['type']; level?: number; keyword?: CardKeyword; excludeCardName?: string }
  /** A bracketed reveal of exactly one card cannot be declared with an empty deck. */
  requireCard?: boolean
  addMatchedToHand?: boolean
  /** Reveal first, then offer the source's trash cost to play this exact bottom Cookie. */
  playMatchedAfterSourceTrash?: boolean
  effects?: CardEffect[]
  condition?: EffectCondition
}

export interface PlayRevealedBottomCookieEffect {
  kind: 'play-revealed-bottom-cookie'
  /** Publicly revealed instance; never a replacement hand/deck selection. */
  revealedInstanceId: string
  sourceBattleEntryId?: string
  condition?: EffectCondition
}

/** 從手牌讓餅乾登場（BS3-029）；HP 卡照常自牌庫頂補入。 */
export interface HandToBattleEffect {
  kind: 'hand-to-battle'
  amount: number
  /** Restrict the hand selection to a printed card name (e.g. BS9-091). */
  cardName?: string
  energyColor?: EnergyColor
  /** 登場前需支付的能量（BS3-029）。 */
  energyCost?: EnergyCost
  minLevel?: number
  maxLevel?: number
  optional?: boolean
  /** 登場後額外補入的 HP 卡數。 */
  gainHp?: number
  /** 登場成功後接續結算的效果（例如 BS9-015）。 */
  thenEffects?: CardEffect[]
  condition?: EffectCondition
}

export interface ChooseOneMode {
  /** 顯示給玩家的模式說明。 */
  label: string
  effects: CardEffect[]
}

/**
 * 官方文字的「Select 1 of the following.」（BS3-068）。
 * 這個效果本身不會被執行：玩家或 AI 選定模式後，會就地展開成該模式的效果，
 * 之後每個子效果照常各自走目標選取流程。
 */
export interface ChooseOneEffect {
  kind: 'choose-one'
  modes: ChooseOneMode[]
  condition?: EffectCondition
}

/** 從對手棄牌區選餅乾放進對手休息區（BS3-028）。 */
export interface OpponentTrashToBreakEffect {
  kind: 'opponent-trash-to-break'
  max: number
  exactLevel?: number
  maxLevel?: number
  condition?: EffectCondition
}

export interface OpponentBattleToTrashEffect {
  kind: 'opponent-battle-to-trash'
  /** Defaults to 1 so legacy effects still require a target. */
  min?: number
  maxLevel?: number
  minLevel?: number
  remainingHp?: number
  minRemainingHp?: number
  destination?: 'trash' | 'break'
  condition?: EffectCondition
}

export interface FieldToTrashEffect {
  kind: 'field-to-trash'
  target: EffectTargetSelector
  allowStage?: boolean
  stageOnly?: boolean
  stageLevel?: number
  condition?: EffectCondition
  autoSelect?: boolean
}

export interface FieldToTrashAllEffect {
  kind: 'field-to-trash-all'
  maxLevel?: number
  minLevel?: number
}

export interface DisableAttackEffect {
  kind: 'disable-attack'
  duration: EffectDuration
  target: EffectTargetSelector
}

export interface SetActiveEffect {
  kind: 'set-active'
  supportCount: number
  /** Restricts selectable/readied support cards to an official energy colour. */
  energyColor?: EnergyColor
  /** When true, the controller chooses the support cards instead of using engine order. */
  selectable?: boolean
  /** When false, the declared number of rested support cards must be chosen. */
  optional?: boolean
  /** Selectable support effects normally require rested cards; false permits already active cards. */
  restedOnly?: boolean
  condition?: EffectCondition
}

export interface RevealTopDeckEffect {
  kind: 'reveal-top-deck'
  match: {
    type?: GameCard['type']
    energyColor?: EnergyColor
    level?: number
    /** Requires the revealed Cookie to expose a runtime FLIP ability. */
    hasFlip?: boolean
  }
  effects: CardEffect[]
  /** Optional branch used when the revealed card does not match `match` (BS9-094). */
  otherwiseEffects?: CardEffect[]
}

export interface HandToBreakEffect {
  kind: 'hand-to-break'
  amount: number
  energyColor?: EnergyColor
  minLevel?: number
  maxLevel?: number
  nonCookieOnly?: boolean
  keyword?: CardKeyword
  optional?: boolean
  /**
   * 只可移動本效果鏈先前展示的手牌實體（BS8-047）。這不是新的目標選擇，
   * 而是消費 `costRecord.revealedHandCardInstanceIds`，避免展示 A、放入
   * Break 的卻是 B。
   */
  revealedCardOnly?: boolean
  /**
   * 選到手牌送入休息區後才展開的後續效果（例如 BS7-038 的
   * 「選一張 LV.1 Arena Cookie 返回手牌」）。
   */
  thenEffects?: CardEffect[]
}

export interface HandToBreakBySumEffect {
  kind: 'hand-to-break-by-level-sum'
  targetSum: number
  energyColor?: EnergyColor
}

export interface BreakToHandEffect {
  kind: 'break-to-hand'
  amount: number
  energyColor?: EnergyColor
  keyword?: CardKeyword
  minLevel?: number
  maxLevel?: number
  optional?: boolean
  /**
   * 效果成功移回休息區餅乾後才執行的後續效果（例如 BS2-014 的
   * 「If you did, place 1 Cookie from your hand into your break area」）。
   * 由 pending ability queue 在實際選到至少一張卡時展開，避免玩家略過
   * 前一步後仍被錯誤要求支付／選擇後續效果。
   */
  thenEffects?: CardEffect[]
  /**
   * 只排除同一攻擊後效果前一步剛放入休息區的卡（BS7-038）。
   * 實際 instance ids 由攻擊結算時暫存於 PendingBattle。
   */
  excludePreviousHandToBreak?: boolean
}

export interface HandToHpEffect {
  kind: 'hand-to-hp'
  condition?: EffectCondition
  target: EffectTargetSelector
  /** Only a printed Cookie with a Special Play instruction may become HP. */
  handHasSpecialPlay?: boolean
  /** After choosing a Cookie, exactly one eligible hand card must be placed. */
  handPlacementRequired?: boolean
  energyColor?: EnergyColor
  optional?: boolean
  /** When true, select the hand card and the destination Cookie together. */
  selectTarget?: boolean
  /** 取牌來源；未指定時沿用來源玩家手牌。 */
  handSide?: 'self' | 'opponent'
  /** 未指定時沿用放在 HP 最上方、面朝下。 */
  hpPlacement?: 'top' | 'bottom'
  faceUp?: boolean
}

export interface HpToHandEffect {
  kind: 'hp-to-hand'
  amount: number
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface CycleHpEffect {
  kind: 'cycle-hp'
  target: EffectTargetSelector
  energyColor?: EnergyColor
}

/**
 * 在來源餅乾與選定餅乾之間搬移 HP 卡。取牌在 HP 頂端（`hpCards` 陣列尾端）。
 * 放牌預設在頂端；卡文指定最下方時使用 hpPlacement: 'bottom'。
 * `to-source` 是把選定餅乾的 HP 移給來源（BS3-031），
 * `from-source` 則是把來源的 HP 移給選定餅乾（BS3-089）。
 * 供牌方 HP 歸零時照常昏厥。
 */
export interface TransferHpEffect {
  kind: 'transfer-hp'
  amount: number
  direction: 'to-source' | 'from-source'
  hpPlacement?: 'top' | 'bottom'
  faceUp?: boolean
  target: EffectTargetSelector
  /**
   * Optional explicit receiving Cookie for effects whose source is not a
   * Cookie (for example a Trap that steals an opponent Cookie's HP).  When
   * omitted, the historical source Cookie remains the receiver.
   */
  receiverTarget?: EffectTargetSelector
  condition?: EffectCondition
}

/**
 * 讓技能來源自己從休息區登場，並以固定張數的 HP 卡上場（BS3-025）。
 * 與 `break-to-battle` 不同：對象固定是效果來源，且 HP 不是卡面 HP。
 */
export interface BreakSourceToBattleEffect {
  kind: 'break-source-to-battle'
  hpCount: number
  condition?: EffectCondition
}

/** 來源場景卡自己離開場景區、送回牌庫頂或底（BS3-095「Then」分支）。 */
export interface StageSourceToDeckEffect {
  kind: 'stage-source-to-deck'
  destination: 'top' | 'bottom'
  condition?: EffectCondition
}

/** 來源場景卡自己離開場景區、送入棄牌區（BS3-120「Then」分支）。 */
export interface StageSourceToTrashEffect {
  kind: 'stage-source-to-trash'
  condition?: EffectCondition
  /** 此效果無可選目標，但為了與 CardEffect union 中其他帶 target 的型別相容，保留 target = undefined。 */
  target?: undefined
}

/** 讓選定的餅乾解除休息；`set-active` 只處理支援區，兩者不共用。 */
export interface SetCookieActiveEffect {
  kind: 'set-cookie-active'
  target: EffectTargetSelector
  condition?: EffectCondition
}

/**
 * 棄置任意數量的指定手牌，然後抽取等量的牌（BS8-100）。這不是啟動代價：
 * 必須先讓玩家選擇實際棄置的張數，才能決定後續抽牌張數。
 */
export interface DiscardHandThenDrawSameEffect {
  kind: 'discard-hand-then-draw-same'
  energyColor?: EnergyColor
  condition?: EffectCondition
}

/** Passive source-only exception to automatic Active Phase readying (BS12-014). */
export interface PreventSourceActivePhaseEffect {
  kind: 'prevent-source-active-phase'
  condition: EffectCondition
}

/**
 * Marks a battle Cookie so it remains rested during its controller's next
 * Active Phase (BS8-079／083). The mark is consumed at that phase rather than
 * using a turn number, because each player has their own next Active Phase.
 */
export interface PreventCookieActiveNextPhaseEffect {
  kind: 'prevent-cookie-active-next-phase'
  target: EffectTargetSelector
  condition?: EffectCondition
  /**
   * BS8-076：目標在下一個 Active Phase 可選擇恰好棄置指定張數的手牌，
   * 以換取照常設為 active。未指定時維持一般「必定不 active」的效果。
   */
  discardHandToSetActive?: number
}

/** Until the target controller's next turn ends, its Activate skill needs a hand discard. */
export interface RequireCookieActivateDiscardHandEffect {
  kind: 'require-cookie-activate-discard-hand'
  target: EffectTargetSelector
  count: number
  condition?: EffectCondition
}

/** Continuous battle-area restriction: the opponent pays this hand cost for each Item activation. */
export interface RequireItemActivateDiscardHandEffect {
  kind: 'require-item-activate-discard-hand'
  count: number
}

/** Until the end of the target controller's next turn, its Cookie attacks need a hand discard. */
export interface RequireCookieAttackDiscardHandEffect {
  kind: 'require-cookie-attack-discard-hand'
  target: EffectTargetSelector
  count: number
  condition?: EffectCondition
}

/** Marks an opponent support card so it remains rested during its next Active Phase (BS8-042). */
export interface PreventSupportActiveNextPhaseEffect {
  kind: 'prevent-support-active-next-phase'
  target: EffectTargetSelector
  condition?: EffectCondition
}

/**
 * 休息中的來源會要求對手在宣告攻擊前棄置手牌。這是戰鬥宣告門檻，不是
 * 攻擊後效果；付款完成後才建立 `pendingBattle`（BS8-084）。
 */
export interface RequireOpponentAttackDiscardHandEffect {
  kind: 'require-opponent-attack-discard-hand'
  count: number
  whileSourceRested?: boolean
  condition?: EffectCondition
}

/** 依雙方戰鬥區中指定等級的餅乾數量決定抽牌上限（BS3-092）。 */
export interface DrawUpToBattleCookieCountEffect {
  kind: 'draw-up-to-battle-cookie-count'
  level: number
  amountPerCookie: number
  condition?: EffectCondition
}

/** 依自己休息區中符合等級的餅乾數量決定抽牌上限（BS6-030）。 */
export interface DrawUpToBreakCookieCountEffect {
  kind: 'draw-up-to-break-cookie-count'
  minLevel?: number
  amountPerCookie: number
  condition?: EffectCondition
}

/** 將棄牌區所有卡牌洗回牌庫；與 `trash-to-deck` 不同，不需要選擇。 */
export interface TrashToDeckAllEffect {
  kind: 'trash-to-deck-all'
  /** Defaults to the source player's trash; `both` is used by BS11-081. */
  side?: 'self' | 'both'
  condition?: EffectCondition
  /**
   * 洗回牌庫後接著執行的效果（官方文字的「Then, ...」）。
   * 必須內嵌而不能拆成同層的下一個效果：本效果會清空棄牌區，
   * 若下一個效果重複掛同一個棄牌區條件，重新判定時必定失敗而被跳過。
   */
  thenEffects?: CardEffect[]
}

export interface BattleToDeckTopEffect {
  kind: 'battle-to-deck-top'
  target: EffectTargetSelector
}

export interface RestSupportEffect {
  kind: 'rest-support'
  side: EffectTargetSide
  amount: number
  energyColor?: EnergyColor
  activeOnly?: boolean
  optional?: boolean
  condition?: EffectCondition
}

export interface RestSupportAndDamageEffect {
  kind: 'rest-support-and-damage'
  supportSide: EffectTargetSide
  supportAmount: number
  supportEnergyColor?: EnergyColor
  activeOnly?: boolean
  target: EffectTargetSelector
}

export interface SupportToHpEffect {
  kind: 'support-to-hp'
  target: EffectTargetSelector
  energyColor?: EnergyColor
  optional?: boolean
  /** When true, select the support card and the destination Cookie together. */
  selectTarget?: boolean
}

export interface EquipSourceEffect {
  kind: 'equip-source'
  /** Defaults to trash for existing Item Equip effects. */
  sourceZone?: 'battle'
  /** Cookie Equip lifecycle supplied by the card-specific ruling. */
  battleSourceDisposition?: { hp: 'trash'; replacement: 'none' }
  target: EffectTargetSelector
  requiredCookieId?: string
  requiredKeyword?: CardKeyword
  maxRemainingHp?: number
  /** 裝備成功後，只有符合此 HP 門檻才套用攻擊／減傷加成。 */
  bonusMaxRemainingHp?: number
  attackBonus?: number
  gainHp?: number
  damageReceivedReduction?: number
  /** Conditional continuous bonus (for example BS9-092's hand/turn gate). */
  bonusCondition?: EffectCondition
}

/**
 * 從指定一方戰鬥區的 Cookie 取下已裝備卡，改放回該 Cookie 的 HP 最上方。
 * 已裝備卡本來是公開資訊；卡面要求正面朝上時，以公開 HP 標記保留可見性。
 */
export interface EquippedToHpEffect {
  kind: 'equipped-to-hp'
  side: EffectTargetSide
  max: number
  keyword?: CardKeyword
  faceUp?: boolean
  condition?: EffectCondition
}

/**
 * 未被選走的檢視卡去向；`bottom`／`top` 由玩家決定順序，`trash` 直接棄置，
 * `top-or-bottom` 代表先揭示後由玩家決定單一放置位置。
 */
export type InspectDeckRestDestination =
  | 'bottom'
  | 'top'
  | 'trash'
  | 'support-rested'
  | 'top-or-bottom'

export interface InspectDeckEffect {
  kind: 'inspect-deck'
  lookCount: number
  pickCount: number
  restDestination: InspectDeckRestDestination
  /** 檢視哪一方的牌庫；未指定時沿用來源玩家。 */
  side?: 'self' | 'opponent'
  condition?: EffectCondition
  /** 被選走的卡去向；預設加入手牌，`battle` 代表直接登場（BS3-114）。 */
  pickDestination?: 'hand' | 'battle' | 'support'
  /** `pickDestination: 'support'` 時是否橫置放入；預設維持既有的橫置。 */
  pickSupportRested?: boolean
  filterColor?: EnergyColor
  /** 只有此類型的卡可被選走，例如 BS3-114 限定 Cookie。 */
  filterType?: GameCard['type']
  /** 只有帶有指定官方關鍵字的卡可被選走（例如 BS7-051 的 Arena 卡）。 */
  filterKeyword?: CardKeyword
  /** 只有具有官方 Special Play 能力的卡可被選走（BS11-109）。 */
  filterHasSpecialPlay?: boolean
  /** 官方文字的「up to」：可以一張都不選（BS3-114）。 */
  optionalPick?: boolean
  /** 依卡文展示所選卡；其他檢視卡在進入公開區域前仍屬私密。 */
  revealPicked?: boolean
  /**
   * 登場時附帶的額外 HP 卡張數（BS5-086 的「Play that Cookie with
   * +1 HP」）；只在 `pickDestination: 'battle'` 時有意義。
   */
  extraHp?: number
}

export interface OptionalCostAttackEffect {
  kind: 'optional-cost-attack'
  /**
   * `attack`（預設）代表攻擊後效果；`ability` 代表技能 Then 的可選效果。
   * 兩者共用付款與目標驗證，但後者不應要求 `pendingBattle`，也不應被
   * 攻擊後 UI／戰鬥收尾誤當成一次攻擊。
   */
  resolution?: 'attack' | 'ability'
  cost: AbilityCost
  effects: CardEffect[]
  effectText: string
  /** 攻擊餅乾自身能提供的額外費用；其餘費用才由支援區支付。 */
  sourceEnergy?: EnergyCost
  /**
   * 明確規定此攻擊後續代價不能略過時使用。沿用既有 pending 管道以共用付款／
   * 目標驗證，但規則與 UI 都必須拒絕 skip。
   */
  mandatory?: boolean
  /** Official ruling: this Then discard cost also triggers matching hand-to-trash passives. */
  discardedHandCardsTriggerPassives?: boolean
  /** The printed condition belongs after the optional cost, so the player may pay even when it will not resolve. */
  payBeforeCondition?: boolean
}

export interface ReturnToHandEffect {
  kind: 'return-to-hand'
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface ReturnToDeckBottomEffect {
  kind: 'return-to-deck-bottom'
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface OpponentRandomDiscardEffect {
  kind: 'opponent-random-discard'
  count: number
  condition?: EffectCondition
}

export interface HpToTrashEffect {
  kind: 'hp-to-trash'
  amount: number
  /** Different amounts for the ordered targets, resolved as one effect. */
  amountByTargetIndex?: number[]
  /**
   * The player chooses the amount independently for each selected target.
   * This is a UI hint; the authoritative per-target values travel with the
   * resolve command as `amountByTargetIndex`.
   */
  selectableAmount?: {
    min: number
    max: number
  }
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface HpToTrashAllEffect {
  kind: 'hp-to-trash-all'
  amount: number
  side: EffectTargetSide
  /** Optional candidate filter; the effect still resolves against every matching Cookie. */
  target?: EffectTargetSelector
  condition?: EffectCondition
}

export interface RestCookieEffect {
  kind: 'rest-cookie'
  target: EffectTargetSelector
  condition?: EffectCondition
}

export interface BreakSourceToTrashEffect {
  kind: 'break-source-to-trash'
  /** 括號內的來源移動代價；來源不在休息區時，整組後續效果不能發動。 */
  asCost?: boolean
  condition?: EffectCondition
}

export interface RevealHandEffect {
  kind: 'reveal-hand'
  amount: number
  /** Defaults to the source player's hand; opponent is used by view-all effects. */
  side?: 'self' | 'opponent'
  /** View the whole selected hand without creating a card-selection step. */
  viewAll?: boolean
  /** Selection bounds for effects whose printed amount is a level-sum ceiling. */
  minAmount?: number
  maxAmount?: number
  /** Require the selected Cookie levels to add up exactly to this value. */
  levelSum?: number
  /** 展示屬角括號代價，begin 指令需連同付款原子確認首段選牌。 */
  asCost?: boolean
  /** 是否要求玩家指定實際展示的手牌；未指定時維持既有的純條件檢查。 */
  selectCard?: boolean
  cookieOnly?: boolean
  energyColor?: EnergyColor
  minLevel?: number
  maxLevel?: number
  /** Restrict a hand-play effect to the printed card name (BS9-091). */
  cardName?: string
  keyword?: CardKeyword
  condition?: EffectCondition
}

export interface TrashToSupportEffect {
  kind: 'trash-to-support'
  amount: number
  /** Defaults to Cookies; false permits any card matching the other filters. */
  cookieOnly?: boolean
  rested?: boolean
  optional?: boolean
  energyColor?: EnergyColor
  keyword?: CardKeyword
  /** Restrict the discard-pile card to a printed card name. */
  cardName?: string
  minLevel?: number
  maxLevel?: number
  condition?: EffectCondition
}

export interface TrashToHandEffect {
  kind: 'trash-to-hand'
  max: number
  energyColor?: EnergyColor
  /** 只有 Cookie 是合法選擇（BS3-112 的「{P} Cookie」）。 */
  cookieOnly?: boolean
  /** Restricts recovered Cookies to their printed Blocker skill. */
  blockerOnly?: boolean
  keyword?: CardKeyword
  /** Restricts recovered Cookies to the printed minimum level. */
  minLevel?: number
  maxLevel?: number
  /** 限定官方印刷卡名；異圖仍依各自 runtime card name 比對。 */
  cardName?: string
  /** 限定多個列舉的官方印刷卡名（BS8-048 的 Soul Jam 二選一）。 */
  cardNames?: string[]
  /** Excludes a printed card name from an otherwise legal trash selector. */
  excludeCardName?: string
  /** 只允許具有 runtime FLIP 能力的卡牌（BS9-037）。 */
  hasFlip?: boolean
  /** 只允許具有官方 Special Play 能力的 Cookie（BS11-103）。 */
  hasSpecialPlay?: boolean
  condition?: EffectCondition
}

export interface TrashToDeckEffect {
  kind: 'trash-to-deck'
  max: number
  /** Minimum number of cards when the official text says a fixed amount. */
  min?: number
  excludeFlip?: boolean
  energyColor?: EnergyColor
  cookieOnly?: boolean
  keyword?: CardKeyword
  nonCookieOnly?: boolean
  /** 指定牌庫底時保留玩家選取順序；未指定時維持洗回牌庫。 */
  destination?: 'bottom'
}

export interface HpToSupportEffect {
  kind: 'hp-to-support'
  amount: number
  target: EffectTargetSelector
  rested?: boolean
}

export interface BreakToBattleEffect {
  /** Reject every alternate print of the Cookie just paid into Break. */
  excludeBreakPaymentCardNumber?: boolean
  condition?: EffectCondition
  kind: 'break-to-battle'
  amount: number
  /** 「up to N」可選擇不從休息區登場（BS8-047）。 */
  optional?: boolean
  exactLevel?: number
  maxLevel?: number
  energyColor?: EnergyColor
  keyword?: CardKeyword
  /** Restricts a break-area revival to the printed Cookie name (BS8-032／034). */
  cardName?: string
  /** Uses a stated HP count instead of the revived Cookie's printed HP (BS8-034). */
  hpCount?: number
}

/** 從自己支援區選餅乾登場戰鬥區（BS4-058），跟 break-to-battle 同一種形狀，只是來源區不同。 */
export interface SupportToBattleEffect {
  kind: 'support-to-battle'
  amount: number
  /** 「Play up to」允許 0 張；未標示 up to 的官方效果可設為 false。 */
  optional?: boolean
  exactLevel?: number
  minLevel?: number
  maxLevel?: number
  energyColor?: EnergyColor
  keyword?: CardKeyword
  condition?: EffectCondition
  /** 成功登場後才執行的後續效果（例如 BS7-065 的「If you do, draw up to 1」）。 */
  thenEffects?: CardEffect[]
}

export interface BattleToBreakEffect {
  kind: 'battle-to-break'
  target: EffectTargetSelector
  condition?: EffectCondition
  /** Attack-only continuation that runs after a Cookie was moved (BS11-032). */
  thenEffects?: CardEffect[]
}

export interface BreakToHandBySumEffect {
  kind: 'break-to-hand-by-level-sum'
  targetSum: number
  energyColor?: EnergyColor
  /** Defaults to an exact total; BS8-031 uses the printed "or lower" bound. */
  targetSumMode?: 'exact' | 'at-most'
  /** When printed, requires exactly this many Cookies instead of any valid sum. */
  cardCount?: number
}

export interface FlipToSupportEffect {
  kind: 'flip-to-support'
  rested?: boolean
  condition?: EffectCondition
}

export interface FlipToBreakEffect {
  kind: 'flip-to-break'
  condition?: EffectCondition
}

export interface DiscardHandAllEffect {
  kind: 'discard-hand-all'
}

export interface DrawUntilHandEqualsOpponentEffect {
  kind: 'draw-until-hand-equals-opponent'
}

export interface FieldToDeckBottomEffect {
  kind: 'field-to-deck-bottom'
  target: EffectTargetSelector
  /** Move only the selected Cookie's top HP card, not the whole Cookie. */
  hpOnly?: boolean
  allowStage?: boolean
  /** When `target.side` is `either`, restrict Cookie targets without restricting stages. */
  battleSide?: EffectTargetSide
  /** Legacy quarantine flag; confirmed R008 effects must omit it. */
  deferAwakenedUnderlay?: boolean
  condition?: EffectCondition
}

export interface FieldToDeckBottomAllEffect {
  kind: 'field-to-deck-bottom-all'
  maxLevel?: number
  minLevel?: number
}

/**
 * 攻擊後續效果／技能的「Then, when your turn ends, ...」（BS5-056／060）。
 * 執行時不立即結算，而是把內層效果存入 `pendingEndOfTurnEffects`，
 * 等到本回合結束階段（`processEndPhaseEffects`）才依序結算。
 */
export interface DeferredEndOfTurnEffect {
  kind: 'deferred-end-of-turn'
  effects: CardEffect[]
  condition?: EffectCondition
}

/** 攻擊後棄置的 FLIP Cookie 仍可立即發動其 FLIP 效果（BS9-030）。 */
export interface ActivateDiscardedFlipEffect {
  kind: 'activate-discarded-flip'
}

/**
 * A passive trigger emitted when a Cookie is placed from hand into trash by a
 * Shadow Milk Cookie effect (BS9-106～108).  The discarded card itself remains
 * the effect source so its controller and card identity are preserved.
 */
export interface ShadowMilkDiscardTriggerEffect {
  kind: 'shadow-milk-discard-trigger'
  effects: CardEffect[]
}

/** A passive trigger when a named Cookie effect moves this Cookie from hand to trash. */
export interface HandToTrashTriggerEffect {
  kind: 'hand-to-trash-trigger'
  sourceCardName: string
  effects: CardEffect[]
}

/** Passive refresh replacement: do not place a Cookie in break (BS9-096). */
export interface PreventRefreshCookieBreakEffect {
  kind: 'prevent-refresh-cookie-break'
}

/** Passive refresh replacement requiring a fixed number of Cookies in break (BS9-111). */
export interface RefreshCookieBreakCountEffect {
  kind: 'refresh-cookie-break-count'
  count: number
}

/** Reveal a named EXTRA Cookie and resolve that card's printed attack effect (BS9-079). */
export interface ActivateExtraDeckAttackEffect {
  kind: 'activate-extra-deck-attack'
  cardName: string
  optional?: boolean
}

/** Moves the revealed FLIP card itself, never its former HP bearer. */
export interface FlipToHandEffect {
  kind: 'flip-to-hand'
  condition?: EffectCondition
}

/** Reveal a named EXTRA Cookie and resolve its printed On Play or Activate skill. */
export interface ActivateExtraDeckSkillEffect {
  kind: 'activate-extra-deck-skill'
  cardName: string
  skillTrigger: 'on-play' | 'activate'
  optional?: boolean
}

/** Play a named EXTRA Cookie directly from the Extra Deck (BS11-090). */
export interface PlayExtraDeckCookieEffect {
  kind: 'play-extra-deck-cookie'
  cardName: string
  /** Ignore the printed EXTRA play requirement for this effect. */
  ignorePlayRequirements?: boolean
  optional?: boolean
  /** Additional HP cards gained after the Cookie enters the battle area. */
  gainHp?: number
}

/**
 * 官方文字的「your opponent selects N active card(s) from their support
 * area. Rest that card.」（BS5-065）。選擇權在對手：由對手的支援區
 * （`activeOnly` 限定活躍卡）挑 N 張橫置。沒有合法候選時直接略過。
 */
export interface OpponentRestsSupportEffect {
  kind: 'opponent-rests-support'
  amount: number
  activeOnly?: boolean
  condition?: EffectCondition
}

/**
 * BS6-039: first trash one Cookie from the opponent's break area, then
 * optionally move an opponent battle Cookie exactly one level higher into break.
 * The second target is determined by the first selected card, so this remains a
 * single serialized effect instead of exposing an invalid static target selector.
 */
export interface OpponentBreakToTrashThenBattleToBreakEffect {
  kind: 'opponent-break-to-trash-then-battle-to-break'
  condition?: EffectCondition
}

export type CardEffect =
  | DamageEffect
  | SplitDamageEffect
  | DamageAllEffect
  | DamageByBreakCountEffect
  | DamageByBreakLevelDifferenceEffect
  | ModifyAttackByBreakCountEffect
  | ModifyAttackEffect
  | SetCookieLevelEffect
  | ModifyAttackCostEffect
  | MultiplyAttackDamageEffect
  | ModifyDamageReceivedEffect
  | DrawEffect
  | DrawUpToEffect
  | DrawUpToThenDiscardEffect
  | DrawUpToOpponentFaintedThisTurnEffect
  | HandToDeckAndDrawEffect
  | DeckToSupportEffect
  | DeckToTrashEffect
  | BreakToTrashEffect
  | GainHpEffect
  | PreventKnockoutEffect
  | RedirectAttackEffect
  | PlaceSourceToSupportEffect
  | SupportToTrashEffect
  | DisableFlipEffect
  | DisableBlockEffect
  | DisableTrapEffect
  | PreventOpponentBattleMovementEffect
  | PreventOpponentDamageEffect
  | PreventOpponentHpGainEffect
  | PreventOpponentOnPlayEffect
  | ReplaceOpponentOnPlayEffect
  | PreventEffectDamageEffect
  | ViewHpEffect
  | ReorderHpEffect
  | ModifyAllAttackEffect
  | ModifyAllEffectDamageEffect
  | BattleToSupportEffect
  | TrashToBattleEffect
  | SupportToHandEffect
  | HandToSupportEffect
  | OpponentDiscardHandEffect
  | DiscardHandEffect
  | DiscardHandThenDrawSameEffect
  | OpponentBattleToTrashEffect
  | FieldToTrashEffect
  | ReturnToHandEffect
  | ReturnToDeckBottomEffect
  | OpponentRandomDiscardEffect
  | HpToTrashEffect
  | HpToTrashAllEffect
  | RestCookieEffect
  | BreakSourceToTrashEffect
  | RevealHandEffect
  | TrashToSupportEffect
  | SetActiveEffect
  | InspectDeckEffect
  | OptionalCostAttackEffect
  | FieldToTrashAllEffect
  | DisableAttackEffect
  | TrashToHandEffect
  | TrashToDeckEffect
  | HpToSupportEffect
  | BreakToBattleEffect
  | SupportToBattleEffect
  | BattleToBreakEffect
  | BreakToHandBySumEffect
  | HandToBreakBySumEffect
  | FlipToSupportEffect
  | FlipToBreakEffect
  | FlipToHandEffect
  | RevealTopDeckEffect
  | HandToBreakEffect
  | BreakToHandEffect
  | HandToHpEffect
  | HpToHandEffect
  | CycleHpEffect
  | BattleToDeckTopEffect
  | RestSupportEffect
  | RestSupportAndDamageEffect
  | SupportToHpEffect
  | EquipSourceEffect
  | EquippedToHpEffect
  | TransferHpEffect
  | SetCookieActiveEffect
  | PreventCookieActiveNextPhaseEffect
  | PreventSourceActivePhaseEffect
  | RequireCookieActivateDiscardHandEffect
  | RequireItemActivateDiscardHandEffect
  | RequireCookieAttackDiscardHandEffect
  | PreventSupportActiveNextPhaseEffect
  | RequireOpponentAttackDiscardHandEffect
  | DrawUpToBattleCookieCountEffect
  | DrawUpToBreakCookieCountEffect
  | TrashToDeckAllEffect
  | DiscardHandAllEffect
  | DrawUntilHandEqualsOpponentEffect
  | FieldToDeckBottomEffect
  | FieldToDeckBottomAllEffect
  | RevealBottomDeckEffect
  | PlayRevealedBottomCookieEffect
  | HandToBattleEffect
  | OpponentTrashToBreakEffect
  | ChooseOneEffect
  | BreakSourceToBattleEffect
  | StageSourceToDeckEffect
  | StageSourceToTrashEffect
  | TrashToBreakEffect
  | MakeFaintEffect
  | RestCookieEffect
  | DeferredEndOfTurnEffect
  | ActivateDiscardedFlipEffect
  | OpponentRestsSupportEffect
  | OpponentBreakToTrashThenBattleToBreakEffect
  | ShadowMilkDiscardTriggerEffect
  | HandToTrashTriggerEffect
  | PreventRefreshCookieBreakEffect
  | RefreshCookieBreakCountEffect
  | ActivateExtraDeckAttackEffect
  | ActivateExtraDeckSkillEffect
  | PlayExtraDeckCookieEffect

export type TargetedCardEffect =
  | DamageEffect
  | SplitDamageEffect
  | DamageByBreakCountEffect
  | DamageByBreakLevelDifferenceEffect
  | ModifyAttackByBreakCountEffect
  | ModifyAttackEffect
  | SetCookieLevelEffect
  | ModifyAttackCostEffect
  | ModifyDamageReceivedEffect
  | PreventKnockoutEffect
  | PreventEffectDamageEffect
  | DisableFlipEffect
  | ViewHpEffect
  | ReorderHpEffect
  | BattleToSupportEffect
  | ReturnToHandEffect
  | ReturnToDeckBottomEffect
  | FieldToTrashEffect
  | RedirectAttackEffect
  | HpToTrashEffect
  | DisableAttackEffect
  | HpToSupportEffect
  | HandToHpEffect
  | HpToHandEffect
  | SupportToHpEffect
  | EquipSourceEffect
  | BattleToBreakEffect
  | TransferHpEffect
  | SetCookieActiveEffect
  | RequireCookieActivateDiscardHandEffect
  | RequireCookieAttackDiscardHandEffect
  | CycleHpEffect
  | RestSupportAndDamageEffect
  | FieldToDeckBottomEffect
  | MakeFaintEffect
  | RestCookieEffect

/** A replacement that is active for a player's Cookie On Play effects. */
export interface OnPlayReplacement {
  turn: number
  cost: AbilityCost
  effects: CardEffect[]
  effectText: string
}

export type AbilityCost = EnergyCost & {
  /** Set selected battle Cookies to the required position as a cost, not an effect. */
  battleCookiePosition?: {
    count: number
    position: 'active' | 'rested'
    keyword?: CardKeyword
    energyColor?: EnergyColor
    excludeSource?: boolean
  }
  energy?: EnergyCost
  discardHand?: number
  discardHandColor?: EnergyColor
  discardHandKeyword?: CardKeyword
  /** Exact printed Cookie level for a selected hand cost. */
  discardHandLevel?: number
  /** Publicly reveal the selected hand cost and place the same card on the deck bottom. */
  handCostDestination?: 'deck-bottom'
  discardHandHasFlip?: boolean
  /**
   * 「Discard 3 or more {B} cards.」（BS5-071）類代價：只要張數達到
   * `discardHand` 即可，玩家可棄更多；未設定時維持精確張數。
   */
  discardHandAtLeast?: boolean
  /** 「Discard your entire hand.」（BS5-083）：整副手牌全部進棄牌區。 */
  discardAllHand?: boolean
  /** 限定棄置的手牌類型，例如「Discard 1 {R} Trap card」。 */
  discardHandType?: GameCard['type']
  /** 限定棄置的手牌不是 Cookie，例如 BS8-122 的「non-Cookie card」。 */
  discardHandNonCookie?: boolean
  supportToTrash?: number
  /**
   * 從自己牌庫頂磨指定張數進棄牌區作為代價（例如 BS10-121）。
   * 這是自動支付的公開牌庫代價，不需要玩家挑選卡牌。
   */
  deckToTrash?: {
    amount: number
  }
  /** 限定送入棄牌區的支援卡關鍵字（例如 BS7-049／051 的 Arena）。 */
  supportToTrashKeyword?: CardKeyword
  supportToHand?: number
  /** Optional restriction for support cards returned as a cost (for example, Cookie only). */
  supportToHandType?: GameCard['type']
  /** Optional energy-color restriction for support cards returned as a cost (BS8-060). */
  supportToHandColor?: EnergyColor
  /** Restrict cards returned from support as a cost to an official keyword. */
  supportToHandKeyword?: CardKeyword
  hpToTrash?: {
    amount?: number
    untilRemainingHp?: number
    /** 「your Cookies' HP」類代價以選取的多張餅乾合計支付 amount。 */
    totalAcrossCookies?: boolean
    /** 「this Cookie's HP」類代價只能由技能來源本身支付。 */
    sourceOnly?: boolean
    /** 「your other Cookie」類代價不能選擇技能來源。 */
    excludeSource?: boolean
    /** 限定可支付 HP 的餅乾顏色，例如「your {R} Cookie's HP」。 */
    energyColor?: EnergyColor
    /** 限定可支付 HP 的餅乾等級範圍。 */
    minLevel?: number
    maxLevel?: number
    /** 限定可支付 HP 的餅乾必須帶有官方關鍵字。 */
    keyword?: CardKeyword
  }
  /** 「return 1 card from the top of your Cookie's HP to your hand」類代價。 */
  hpToHand?: {
    amount?: number
    /** 限定由攻擊來源餅乾支付。 */
    sourceOnly?: boolean
    /** 限定不能選擇攻擊來源餅乾。 */
    excludeSource?: boolean
    energyColor?: EnergyColor
    minLevel?: number
    maxLevel?: number
    keyword?: CardKeyword
  }
  trashBattleCookie?: {
    count: number
    /** Directly place the selected Cookies in Break as a cost, without faint triggers. */
    toBreakArea?: boolean
    keyword?: CardKeyword
    /** Make the selected Cookies faint (Break + faint triggers), rather than discard them directly. */
    faint?: boolean
    /** Only Cookies with their own official alternate Special Play cost qualify. */
    hasSpecialPlay?: boolean
    level?: number
    minLevel?: number
    maxLevel?: number
    energyColor?: EnergyColor
    sourceOnly?: boolean
    excludeSource?: boolean
  }
  /** Return Cookies from the battle area to hand as an ability cost. */
  battleCookieToHand?: {
    count: number
    level?: number
    minLevel?: number
    maxLevel?: number
    energyColor?: EnergyColor
    sourceOnly?: boolean
    excludeSource?: boolean
  }
  /** 從自己的棄牌區將符合條件的餅乾放入休息區，作為替代代價。 */
  trashCookieToBreakArea?: {
    count: number
    minLevel?: number
    maxLevel?: number
    hp?: number
    energyColor?: EnergyColor
    excludeFlip?: boolean
  }
  selfToBreakArea?: boolean
  /** 來源自己昏厥並進入休息區作為技能代價（BS11-090）。 */
  selfToFaint?: boolean
  selfToTrash?: boolean
  /** 場景來源自己進入垃圾桶作為啟動代價（BS8-100）。 */
  stageSourceToTrash?: boolean
  /**
   * 來源自己離開戰鬥區、放到自己牌庫最下方作為發動代價（BS4-077）。
   * 這不是卡牌效果，因此不受 BS6-010 的「效果移動」封鎖。
   */
  selfToDeckBottom?: boolean
  /**
   * 從棄牌區選指定條件的卡牌洗回牌庫作為代價（BS3-098）。
   * 與 `trashToDeckBottom` 不同，結算後會將選取卡牌與牌庫合併並洗牌。
   */
  trashToDeck?: {
    count: number
    energyColor?: EnergyColor
    excludeFlip?: boolean
    /** 限定只能選 Cookie（例如 BS5-094 的紫色 Cookie 代價）。 */
    cookieOnly?: boolean
    keyword?: CardKeyword
    nonCookieOnly?: boolean
  }
  /**
   * 從棄牌區選卡放到牌庫底作為代價（BS3-112）。
   * 依支付 ID 的順序放到牌庫底；餅乾技能與場景能力共用候選規則。
   */
  trashToDeckBottom?: {
    count: number
    nonCookieOnly?: boolean
    cookieOnly?: boolean
    blockerOnly?: boolean
  }
  /**
   * 將手牌餅乾放入自己的休息區作為代價（BS3-046）。
   * 與 `discardHand`（放入棄牌區）不同，這會推進自己的 break 等級。
   * 陷阱與餅乾技能共用此成本描述；技能另依 minLevel／maxLevel 篩選付款。
   */
  handToBreakArea?: {
    count: number
    minLevel?: number
    maxLevel?: number
    energyColor?: EnergyColor
    keyword?: CardKeyword
  }
  /** A single combined choice from the printed zones, paid before an attack Then. */
  cookieToBreakArea?: {
    count: number
    zones: ('hand' | 'battle')[]
    keyword?: CardKeyword
    /** Printed other Cookie excludes the attacking source. */
    excludeSource?: boolean
  }
}

export interface FlipAbility {
  text: string
  cost: AbilityCost
  /** Selected hand cost cards are revealed and placed on the owner's deck bottom; omitted means discard. */
  handCostDestination?: 'deck-bottom'
  effects: CardEffect[]
  /**
   * FLIP 發動後，使原附著餅乾從牌庫補入的 HP 卡張數。
   * 保留既有欄位名稱相容卡牌資料；這是支付代價後的一次性效果，
   * 未翻開時不提供持續 HP 加成，也不得影響公開 HP 或條件判定。
  */
  attachedHpBonus?: number
  /**
   * Optional recipient redirect for an attached-HP FLIP.  When the FLIP is
   * activated during its owner's turn, the player may select another Cookie
   * matching this selector to receive the bonus; with no selection the Cookie
   * that held the revealed HP card remains the recipient.  This describes a
   * recipient choice only—the revealed FLIP card always goes to its normal
   * destination and is never re-attached.
   */
  attachedHpAlternateTarget?: EffectTargetSelector
}

/**
 * 注意：`'opponent-trash-count-at-least'` 這個 kind 名稱在 TrapCondition 與
 * CardEffect 的 EffectCondition（見上方 OpponentTrashCountAtLeastCondition／
 * effects/targeting.ts 的 isEffectConditionMet）語意不同：
 * - TrapCondition（本檔案下方、由 battle.ts 的 isTrapConditionMet 評估）：
 *   檢查的是陷阱擁有者（防守方）自己的棄牌區，不是對手／攻擊方的。
 * - EffectCondition（供 item／skill／attack-effect 使用）：檢查的才是對手的
 *   棄牌區（getOpponentId(context.sourcePlayerId)）。
 * 這是官方卡牌文字裡「if there are N cards or more in your trash」的陷阱版
 * 解析結果（parseTrapCondition，見 official-effect-adapter.ts），「your」對
 * 陷阱擁有者而言就是自己，命名沿用舊有 kind 字串、未特別更名以免影響既有資料，
 * 不要因為名稱看起來像「檢查對手」就去「修正」battle.ts 的評估邏輯。
 */
export type TrapCondition =
  | {
      kind: 'break-level-at-least'
      level: number
    }
  | {
      /**
       * 陷阱擁有者的休息區至少有指定張數的餅乾（BS6-042）。
       * 這是「張數」而不是休息區 LV 合計，不能復用 break-level-at-least。
       */
      kind: 'break-area-card-count-at-least'
      count: number
      /** Optional intersection filters on the trap owner's break Cookies. */
      color?: EnergyColor
      keyword?: CardKeyword
    }
  | {
      kind: 'attacker-attack-more-than'
      amount: number
    }
  | {
      kind: 'friendly-color-fainted-this-battle'
      color: EnergyColor
      /**
       * 只有等級達標的己方餅乾昏厥才算數（BS3-046 的「LV.2 or higher」）。
       * 未指定時沿用舊行為：只看本次戰鬥有沒有該顏色的餅乾昏厥，不分擁有者與等級。
       */
      minLevel?: number
    }
  | {
      kind: 'friendly-cookie-fainted-this-battle'
    }
  | {
      kind: 'self-cookie-hp-equals'
      amount: number
    }
  | {
      kind: 'opponent-trash-count-at-least'
      count: number
    }
  | {
      /** 陷阱文字明確指向攻擊方（對手）的棄牌區（BS9-116）。 */
      kind: 'attacker-trash-count-at-least'
      count: number
    }
  | {
      /** 陷阱擁有者自己的棄牌區至少有指定張數（BS8-124）。 */
      kind: 'trash-count-at-least'
      count: number
    }
  | {
      kind: 'battle-area-has-cookie-with-level'
      level: number
    }
  | {
      /** BS11-106：LV.5 以上或具有 Special Play 的 Cookie 可降低陷阱費用。 */
      kind: 'battle-area-has-level-or-special-play-cookie'
    }
  | {
      /** 陷阱擁有者戰鬥區同一張 Cookie 必須同時符合 LV 與剩餘 HP。 */
      kind: 'battle-area-has-cookie-with-level-and-remaining-hp'
      minLevel: number
      maxLevel?: number
      remainingHp: number
    }
  | {
      /** 陷阱擁有者戰鬥區存在指定關鍵字餅乾（BS7-021）。 */
      kind: 'battle-area-has-keyword'
      keyword: CardKeyword
    }
  | {
      /** 陷阱擁有者的支援區張數至少比對手少指定張數（BS8-074）。 */
      kind: 'support-count-less-than-opponent'
      difference: number
    }
  | {
      /** 陷阱文字檢查對手支援區至少達指定張數（BS10-063）。 */
      kind: 'opponent-support-count-at-least'
      count: number
    }

/** 依對戰當下狀態取代陷阱啟動費用（例如 BS8-074 的綠色費用減少）。 */
export interface ConditionalTrapCost {
  condition: TrapCondition
  cost: AbilityCost
}

export interface TrapAbility {
  text: string
  cost: AbilityCost
  /** 官方「can be used as {R}」的來源能量敘述；不屬於陷阱啟動費用。 */
  sourceEnergy?: EnergyCost
  /** 陷阱可選的替代支付方式；未指定時只使用 `cost`。 */
  alternativeCosts?: AbilityCost[]
  /** 條件成立時取代卡面主費用，不和一般 alternativeCosts 混用。 */
  conditionalCost?: ConditionalTrapCost
  condition?: TrapCondition
  effects: CardEffect[]
}

export interface AttackModifier {
  sourceInstanceId: string
  targetInstanceId: string
  amount: number
  expiresAfterTurn: number | null
  /** Modifier is active only while the target's remaining HP is at most this value. */
  maxTargetRemainingHp?: number
  condition?: EffectCondition
}

export interface AttackCostModifier {
  sourceInstanceId: string
  targetInstanceId: string
  energyCost: EnergyCost
  /** Legacy modifiers omit this and therefore replace the current cost. */
  operation?: 'set' | 'reduce' | 'increase'
  expiresAfterTurn: number | null
}

export interface DamageReceivedModifier {
  sourceInstanceId: string
  targetInstanceId: string
  amount: number
  expiresAfterTurn: number | null
  /** Damage channel affected by this modifier. Legacy modifiers default to attack damage. */
  damageType?: 'attack' | 'effect' | 'all'
  /** Modifier is active only while the target's remaining HP is at most this value. */
  maxTargetRemainingHp?: number
  minimumDamage?: number
  setDamageTo?: number
  condition?: EffectCondition
}

export interface EffectContext {
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName?: string
  /**
   * 攻擊宣告當下明確傳入的目標，優先於 `state.pendingBattle`（BS3-001）。
   * `beginAttack` 計算宣告傷害時，`pendingBattle` 尚未寫入 state，
   * 這時只能靠呼叫端把當次目標直接帶進 context。
   */
  attackTargetInstanceId?: string
}

export interface SupportCard {
  card: GameCard
  rested: boolean
}

export interface StageCard {
  card: GameCard
  rested: boolean
}

export interface PlayerState {
  id: PlayerId
  name: string
  deck: GameCard[]
  /** Original main-deck card numbers, known only to this player through PlayerView. */
  deckComposition?: string[]
  /**
   * 獨立於 60 張主牌組，不會被洗入、抽入或 Refresh。
   * Optional preserves pre-BS8 replay snapshots; `createGame` always writes `[]`.
   */
  extraDeck?: ExtraDeckCard[]
  /** Original EXTRA Deck card numbers, known only to this player through PlayerView. */
  extraDeckComposition?: string[]
  hand: GameCard[]
  battleArea: CookieInBattle[]
  supportArea: SupportCard[]
  breakArea: CookieCard[]
  discardPile: GameCard[]
  stage: StageCard | null
  hasMulliganed: boolean
  startingCookieSelected: boolean
  freeMulliganDecided?: boolean
  forcedMulliganCount?: number
}

export type TurnPhase = 'active' | 'draw' | 'support' | 'main' | 'end'

export type GameStatus = 'setup' | 'playing' | 'finished'

export type DefeatReason =
  | 'break-level-limit'
  | 'no-cookie-available'
  | 'refresh-unavailable'

export type VictoryReason = 'special-victory'

export type GameEndReason = DefeatReason | VictoryReason

export interface GameResult {
  winnerId: PlayerId
  loserId: PlayerId
  reason: GameEndReason
}

export interface ReplacementTask {
  playerId: PlayerId
  remaining: number
}

export interface PendingFaintEffect {
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName?: string
  /** A friendly-faint listener must still be a living Cookie in battle. */
  triggerReason?: 'friendly-faint'
  /** 略過時跳過此來源本次昏厥觸發佇列的所有效果。 */
  optional?: boolean
  effect: CardEffect
  context: EffectContext
  /**
   * 觸發昏厥技能本身的手牌／支援區代價。這些代價必須在效果目標前
   * 完成，並與一般技能啟動共用同一套候選卡判定。
   */
  cost?: Pick<
    AbilityCost,
    | 'discardHand'
    | 'discardHandColor'
    | 'discardHandType'
    | 'supportToTrash'
    | 'supportToHand'
    | 'supportToHandType'
    | 'supportToHandColor'
    | 'deckToTrash'
  >
  /** 昏厥技能來源餅乾可提供的替代能量（例如 BS7-040 的 {Y}）。 */
  sourceEnergy?: EnergyCost
}

export interface PendingAfterDamageEffect {
  /** The existing source-effect queue also accepts direct Break entry triggers. */
  triggerReason?: 'break-by-arena-effect'
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName?: string
  effect: CardEffect
  context: EffectContext
}

export type PendingEffectOrderKind =
  | 'faint-effect'
  | 'after-damage-effect'
  | 'draw-up-to'
  | 'inspect-deck'
  | 'reveal-top-deck'
  | 'stage-trigger'

export interface PendingEffectOrderItem {
  id: string
  kind: PendingEffectOrderKind
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName: string
}

export interface PendingEffectOrder {
  playerId: PlayerId
  items: PendingEffectOrderItem[]
  resolvedOrder?: string[]
}

export interface PendingReplacement {
  tasks: ReplacementTask[]
}

/** A deferred skill command waiting for the target Cookie's extra hand discard. */
export interface PendingItemActivation {
  kind: 'play-item' | 'begin-play-item'
  playerId: PlayerId
  instanceId: string
  paymentIds: string[]
  supportToTrashIds?: string[]
  supportToHandIds?: string[]
  discardHandIds?: string[]
  hpToTrashTargetIds?: string[]
  trashBattleCookieIds?: string[]
  handToBreakAreaIds?: string[]
  effectTargets?: string[][]
  targetIds?: string[]
  chooseOneModes?: number[]
  shuffleSeed?: number
}

export interface PendingCookieActivateSkill {
  positionCostTargetIds?: string[]
  kind: 'activate-skill' | 'begin-activate-skill'
  playerId: PlayerId
  sourceInstanceId: string
  trigger: SkillTrigger
  paymentIds: string[]
  costSupportToTrashIds: string[]
  discardHandIds: string[]
  hpToTrashTargetIds: string[]
  trashBattleCookieIds: string[]
  battleToHandIds: string[]
  trashToDeckBottomIds: string[]
  trashToDeckIds: string[]
  supportToHandIds: string[]
  trashCookieToBreakAreaIds: string[]
  handToBreakAreaIds: string[]
  targetIds?: string[]
  effectTargets?: string[][]
  chooseOneModes?: number[]
  shuffleSeed?: number
}

export interface PendingOpponentHandDiscard {
  /** Battle step waiting for this FLIP draw-then-discard decision. */
  battleContinuation?: BattleContinuation
  playerId: PlayerId
  count: number
  /** 允許在最低張數以上多選手牌（例如 BS7-082）。 */
  atLeast?: boolean
  /**
   * Active Phase 的「可以棄 N 張以恢復 active」選項（BS8-076）。
   * 選擇數只能是 0 或恰好 `count`，不能用 `atLeast` 冒充。
   */
  optional?: boolean
  /** 僅允許棄置指定能量顏色的手牌（BS8-100）。 */
  energyColor?: EnergyColor
  /** 僅允許棄置 Cookie。 */
  cookieOnly?: boolean
  /** 僅允許棄置具有 runtime FLIP 能力的卡牌。 */
  hasFlip?: boolean
  /** 這些卡牌已被技能的其他手牌代價保留，不能再次作為本次門檻棄牌。 */
  excludedCardIds?: string[]
  /** 棄置後強制抽取與實際棄置張數相同的牌。 */
  drawEqualDiscarded?: boolean
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName: string
  effectText: string
  /** 未指定時視為 `trash`，與此欄位加入前的行為一致。 */
  destination?: 'trash' | 'deck-top' | 'deck-bottom' | 'deck-top-or-bottom'
  /** Only a resolving discard effect can trigger hand-to-trash passives; costs do not. */
  handDiscardOrigin?: 'effect' | 'cost'
  /**
   * 這個棄牌決策是不是緊接在同一張卡的 draw-up-to-then-discard 之後
   * （BS3-070／BS3-088）。UI 用這個欄位判斷要不要顯示「步驟 2/2」的接續
   * 提示，讓玩家感覺是同一個效果的兩個步驟，而不是兩個互不相關的彈窗。
   */
  chainedFromDrawUpTo?: boolean
  /**
   * BS8-084 的攻擊宣告前門檻。手牌棄置完成後，commands 只能以這個已保存的
   * 宣告重新進入 battle pipeline，不能由 UI 直接略過付款或任意改目標。
   */
  attackDeclaration?: {
    attackerPlayerId: PlayerId
    attackerInstanceId: string
    targetInstanceId: string
    supportPaymentIds: string[]
  }
  /**
   * 這個棄牌決策是 Active Phase 中「讓特定 Cookie 轉為 active」的唯一
   * 分支。commands 解完手牌後會恢復 Active Phase，而非攻擊／一般效果鏈。
   */
  activePhaseCookieInstanceId?: string
  /** BS11-031：棄牌完成後續接原本的 Cookie Activate 技能命令。 */
  cookieActivateSkill?: PendingCookieActivateSkill
  /** BS12-082: select a separate extra cost, then atomically pay and resume the saved Item command. */
  itemActivation?: PendingItemActivation
}

/**
 * BS8-076 在對手下一個 Active Phase 前保存的條件式 active 阻止標記。
 * 欄位不直接使用 turn number，因為每位玩家的「下一個 Active Phase」不同；
 * 由 turn.ts 消耗，並在該時點才詢問目標控制者是否棄牌。
 */
export interface ConditionalCookieActivePrevention {
  cookieInstanceId: string
  discardHandToSetActive: number
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName: string
  effectText: string
}

/** BS11-031：特定 Cookie 在期限內發動 Activate 前必須先棄牌。 */
export interface CookieActivateDiscardRequirement {
  cookieInstanceId: string
  count: number
  expiresAfterTurn: number
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName: string
  effectText: string
}

/** BS11-054：指定 Cookie 在期限內宣告攻擊前需要棄牌。 */
export interface CookieAttackDiscardRequirement {
  cookieInstanceId: string
  count: number
  expiresAfterTurn: number
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName: string
  effectText: string
}

/**
 * 官方文字的「your opponent selects N active card(s) from their support
 * area. Rest that card.」（BS5-065）。`playerId` 是必須做選擇的對手玩家，
 * 選定後由 `resolveOpponentRestSupport` 把對應支援卡橫置。
 */
export interface PendingOpponentRestSupport {
  playerId: PlayerId
  count: number
  activeOnly?: boolean
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName: string
  effectText: string
}

/**
 * BS9-079 的「reveal up to 1 [Shadow Milk Cookie] from your Extra Deck」
 * 選擇視窗。候選以 instanceId 快照保存，避免同名 EXTRA 卡被固定取第一張，
 * 也避免選擇視窗開啟後牌組順序變動而改變可選實體。
 */
export interface PendingExtraDeckAttack {
  /** 目前必須送出選擇指令的玩家（攻擊者或技能來源玩家）。 */
  playerId: PlayerId
  sourcePlayerId: PlayerId
  sourceInstanceId: string
  sourceCardName: string
  cardName: string
  candidateIds: string[]
  /** `true` 時可省略 instanceId 略過；079 的 up-to-1 屬此情況。 */
  optional: boolean
  /** Existing pending protocol shared by EXTRA attack and skill resolutions. */
  resolution?: 'attack' | 'skill' | 'play'
  /** Additional HP cards to place when resolving a direct EXTRA play. */
  extraHp?: number
  /** Whether the direct EXTRA play bypasses the card's printed requirement. */
  ignorePlayRequirements?: boolean
  skillTrigger?: 'on-play' | 'activate'
  battleContinuation?: BattleContinuation
}

/** 對戰紀錄的分類標籤，供 UI 篩選 chip 使用。見 command-log.ts 的 LOG_CATEGORY_BY_COMMAND_KIND。 */
export type LogCategory =
  | 'draw'
  | 'deploy'
  | 'attack'
  | 'activate'
  | 'damage'
  | 'flip'
  | 'phase'
  | 'system'

/** 一個對戰紀錄步驟：說明文字＋這個步驟實際用到的卡片（供顯示縮圖用）。 */
export interface LogStepDetail {
  text: string
  cards?: GameCard[]
}

export interface CommandLogEntry {
  /** Ordered, optional visual receipts; older replays need no migration. */
  presentation?: import('./presentation').PresentationEvent[]
  id: number
  turnNumber: number
  phase: TurnPhase
  playerId: PlayerId
  commandKind: string
  payload: Record<string, unknown>
  summary?: string
  /**
   * 同一個因果鏈（例如攻擊宣告→陷阱回應→逐張HP結算→FLIP→戰鬥自動結算）
   * 底下所有 entry 共用同一個 groupId，方便 UI 把它們摺疊成一組可展開的
   * 動作。獨立、沒有後續待決定事項的動作，groupId 等於自己的 id。
   */
  groupId?: number
  category?: LogCategory
  /** 這筆指令結算完成當下，雙方的休息區等級（用於回合分隔的進度條顯示）。 */
  breakLevel?: Record<PlayerId, number>
  /**
   * 「單筆 entry 但 payload 已經帶齊所有子步驟資料」的批次指令（play-trap／
   * activate-skill／play-item／activate-stage／attack）在附加當下就合成好的
   * 逐步驟文字，供 UI 展開顯示。必須在 appendCommandLogEntry 當下算好存起來
   * ——UI 端只看得到最終 GameState，沒有每筆 entry 對應的歷史狀態可以重算。
   * 其餘 kind（步驟本來就分散在同一 groupId 底下的其他 entry）維持 undefined。
   */
  steps?: LogStepDetail[]
  /**
   * 這筆指令主要「關於」哪一張卡，供 UI 顯示卡圖縮圖用。純系統/階段類指令
   * （advance-phase／skip-trap……）沒有對應單一卡片，維持 undefined。
   */
  card?: GameCard
}

export interface GameState {
  /** Internal command-scoped receipts. Removed before returning an accepted state. */
  presentationSteps?: import('./presentation').PresentationEvent[]
  /** Cards moved by the current source's latest deck-to-trash effect, including Refresh continuation. */
  deckTrashResolution?: { sourcePlayerId: PlayerId; sourceInstanceId: string; cards: GameCard[] }
  players: Record<PlayerId, PlayerState>
  firstPlayerId: PlayerId
  activePlayerId: PlayerId
  turnNumber: number
  phase: TurnPhase
  status: GameStatus
  result: GameResult | null
  commandLog?: CommandLogEntry[]
  supportPlacedThisTurn: boolean
  skillUsesThisTurn: string[]
  /** BS12-005: battlefield entry keys set active by a card effect this turn. */
  cookiesSetActiveByEffectThisTurn?: Record<string, true>
  /** 整局只能發動一次的技能已用過的卡片 instanceId。 */
  skillUsesThisGame?: string[]
  nextBattleEntrySequence: number
  attackModifiers: AttackModifier[]
  attackCostModifiers?: AttackCostModifier[]
  damageReceivedModifiers: DamageReceivedModifier[]
  flipDisabledUntilTurn?: Record<string, number>
  /** Battle Cookie instanceIds that must remain rested during each owner's next Active Phase. */
  preventCookieActiveNextPhase?: Partial<Record<PlayerId, string[]>>
  /** Support-card instanceIds that must remain rested during each owner's next Active Phase. */
  preventSupportActiveNextPhase?: Partial<Record<PlayerId, string[]>>
  /** Cookie Activate skills that require an extra hand discard until a turn ends. */
  cookieActivateDiscardRequirements?: Partial<Record<PlayerId, CookieActivateDiscardRequirement[]>>
  /** BS11-054：指定 Cookie 的攻擊在期限內需要額外棄牌。 */
  cookieAttackDiscardRequirements?: Partial<Record<PlayerId, CookieAttackDiscardRequirement[]>>
  attackDisabledUntilTurn?: Record<string, number>
  blockDisabledUntilTurn?: Partial<Record<PlayerId, number>>
  /** Players currently forbidden from activating Cookie On Play effects. */
  onPlayDisabledUntilTurn?: Partial<Record<PlayerId, number>>
  /** Per-level On Play locks for effects such as BS11-112. */
  onPlayDisabledMinLevelUntilTurn?: Partial<Record<PlayerId, {
    turn: number
    minLevel: number
  }>>
  /** Replacement effect to use instead of a Cookie On Play during this turn. */
  onPlayReplacementUntilTurn?: Partial<Record<PlayerId, OnPlayReplacement>>
  /** Players currently forbidden from adding HP through card effects. Reset at turn end. */
  preventHpGainThisTurn?: Partial<Record<PlayerId, boolean>>
  pendingReplacement: PendingReplacement | null
  departedCookieCounts: Record<PlayerId, number>
  pendingOnPlay?: {
    playerId: PlayerId
    sourceInstanceId: string
    /** On Play created while resolving a faint effect, before remaining faint effects. */
    nestedFaintEffect?: boolean
    origin?: 'hand' | 'trash' | 'support' | 'break' | 'extra-deck' | 'deck'
  } | null
  pendingDrawUpTo?: {
    playerId: PlayerId
    max: number
    sourcePlayerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    /** 來源卡號，讓 UI／對戰紀錄能明確指出是哪一張卡的效果。 */
    sourceCardId?: string
    effectText?: string
    /** 觸發這次抽牌的條件（例如 P-059 的啟動支援卡數量）。 */
    condition?: EffectCondition
    afterEffects?: CardEffect[]
    afterEffectContext?: EffectContext
    afterEffectsRequireDraw?: boolean
    /**
     * 這次抽牌完成後若還有需要互動的 Then 效果，指定其效果來源種類。
     * 由 FLIP／陷阱等戰鬥續接建立的抽牌決策，不能在結算時把目標效果
     * 靜默當成選 0；改由 pendingAbilityEffect 交給同一個 UI／AI 通道。
     */
    afterEffectSourceKind?: 'skill' | 'item' | 'stage' | 'trap' | 'flip'
    /**
     * 抽牌決策完成後要接續的戰鬥流程。BS9-030 的 detached FLIP
     * 可能在攻擊後效果佇列中開啟 draw-up-to；抽牌確認後必須回到同一條
     * attack-effect 佇列，而不是留下已超出索引的 PendingBattle。
     */
    battleContinuation?: BattleContinuation
  } | null
  effectDamagePreventedUntilTurn?: Record<string, number>
  cookiesFaintedThisTurn?: Record<PlayerId, number>
  /** Whether each player has completed at least one deck Refresh this game. */
  refreshedDuringGame?: Partial<Record<PlayerId, boolean>>
  /** Number of deck Refreshes each player has completed during this game. */
  refreshCountDuringGame?: Partial<Record<PlayerId, number>>
  /** 本回合昏厥餅乾的顏色／等級快照，供跨回合條件使用。 */
  cookiesFaintedThisTurnDetails?: Partial<Record<PlayerId, FaintedCookieRecord[]>>
  /** 最近結束的對手回合中昏厥餅乾快照（BS9-002）。 */
  cookiesFaintedDuringOpponentPreviousTurn?: Partial<Record<PlayerId, FaintedCookieRecord[]>>
  /** 來源餅乾 instanceId 對應其 HP 堆中由對手持有的卡片 instanceIds。 */
  foreignHpCardInstanceIds?: Record<string, string[]>
  supportCardsTrashedThisTurn?: Partial<Record<PlayerId, number>>
  arenaCookiesPlacedInBreakThisTurn?: Partial<Record<PlayerId, number>>
  itemsActivatedThisTurn?: Partial<Record<PlayerId, number>>
  cookiesHpReducedThisTurn?: Partial<Record<PlayerId, Record<string, boolean>>>
  arenaCookieDealtEffectDamageThisTurn?: Partial<Record<PlayerId, boolean>>
  /** A Cookie left battle for its owner's deck top/bottom during this turn. */
  cookiesPlacedFromBattleToDeckThisTurn?: Partial<Record<PlayerId, boolean>>
  /** Actual Cookie movement from its owner's battle area to that owner's deck bottom. */
  cookiesPlacedFromBattleToDeckBottomThisTurn?: Partial<Record<PlayerId, boolean>>
  /** Actual Arena Cookie movement from its owner's battle area to that owner's deck bottom. */
  arenaCookiesPlacedFromBattleToDeckBottomThisTurn?: Partial<Record<PlayerId, boolean>>
  /** Discarded hand cards whose trigger was caused by a Shadow Milk effect. */
  pendingShadowMilkDiscardTriggers?: Array<{
    playerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    effects: CardEffect[]
  }>
  /** Discarded hand Cookies whose passive trigger belongs to the source effect. */
  pendingHandToTrashTriggers?: Array<{
    playerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    effects: CardEffect[]
  }>
  /** Cookie skills triggered by direct battle-to-trash movement that still require target selection. */
  pendingDepartureSkillTriggers?: Array<{
    playerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    effects: CardEffect[]
    battleContinuation?: BattleContinuation
  }>
  isBirthday?: boolean
  pendingRefresh: {
    playerId: PlayerId
    remainingDraws: number
    /**
     * 抽牌決策因牌庫耗盡而暫停時，保留同一個效果的 Then 佇列。
     * Refresh 完成後必須先恢復這段佇列，再讓外層流程繼續；否則
     * `draw-up-to-then-discard` 會在牌庫剛好抽空時靜默遺失後續效果。
     */
    afterDrawContinuation?: {
      effects: CardEffect[]
      context: EffectContext
      sourceKind: 'skill' | 'item' | 'stage' | 'trap' | 'flip'
      battleContinuation?: BattleContinuation
    }
    remainingDeckToTrash?: { effect: DeckToTrashEffect; context: EffectContext; movedCards: GameCard[] }
    /**
     * 「增加 HP」途中牌庫耗盡時，Refresh 後要繼續補入的 HP 卡。
     * target player 與 pendingRefresh.playerId 相同。
     */
    remainingHpGain?: {
      targetInstanceId: string
      amount: number
    }
    /**
     * 多個餅乾同時增加 HP 時，Refresh 後依原結算順序續補的佇列。
     * 單一目標仍使用 `remainingHpGain`，維持既有序列化格式與相容性。
     */
    remainingHpGains?: Array<{
      targetInstanceId: string
      amount: number
    }>
    /**
     * 餅乾登場設置 HP 途中牌庫耗盡時，Refresh 後要繼續補入的 HP 卡。
     * 只記錄實際被中斷的登場，不能用場上所有餅乾的缺額推測。
     */
    remainingHpSetup?: Array<{
      targetInstanceId: string
      amount: number
    }>
  } | null
  pendingBattle?: PendingBattle | null
  pendingFaintEffects?: PendingFaintEffect[]
  pendingAfterDamageEffects?: PendingAfterDamageEffect[]
  pendingEffectOrder?: PendingEffectOrder | null
  /**
   * 最近一次 `hpToTrash` 技能代價的結算紀錄，供接續的效果／條件讀取：
   * - `hpTrashCookieInstanceId`：被磨 HP 的餅乾（BS5-022 的「that Cookie」）。
   * - `hpTrashTopCardInstanceId`：實際被磨進棄牌區的 HP 卡，供 UI 與對戰紀錄顯示。
   * - `hpTrashTopCardType`：被磨進棄牌區的那張 HP 卡的類型（BS5-016 的
   *   「If that card is a non-Cookie card」）。
   * 僅在 `payAbilityCost` 支付 `hpToTrash` 時寫入；同一個命令鏈內由後續
   * 效果或條件消費，不跨回合保留。
   */
  costRecord?: {
    cookieToBreakPayment?: {
      playerId: PlayerId
      sourceInstanceId: string
      turnNumber: number
      cards: { instanceId: string; cardNumber: string }[]
    }
    /** 本次棄牌→休息區代價的等級快照，不依賴後续目標或移動後區域。 */
    trashToBreakPayment?: {
      playerId: PlayerId
      sourceInstanceId: string
      turnNumber: number
      cards: { instanceId: string; level: number }[]
    }
    hpTrashCookieInstanceId?: string
    hpTrashTopCardInstanceId?: string
    hpTrashTopCardType?: GameCard['type']
    /** 跨多張餅乾合計 HP 代價的實際支付順序與頂牌快照。 */
    hpTrashCookieInstanceIds?: string[]
    hpTrashTopCardInstanceIds?: string[]
    hpTrashTopCardTypes?: GameCard['type'][]
    /** BS8-047：展示成本選到的手牌實體，供後續 Then 精確移動。 */
    revealedHandCardInstanceIds?: string[]
    revealedHandSourceInstanceId?: string
  }
  pendingOpponentHandDiscard?: PendingOpponentHandDiscard | null
  /** 等待攻擊者從自己的 EXTRA Deck 選擇要 reveal/activate 的同名卡（BS9-079）。 */
  pendingExtraDeckAttack?: PendingExtraDeckAttack | null
  /**
   * Last completed HP inspection for each player. These are immutable snapshots
   * of an authorized effect result, never permission to read the live HP zone.
   * Online projections include only the viewer's entry; retain it across later
   * commands so delayed snapshots do not lose the legitimate inspection result.
   */
  hpInspectionResults?: Partial<Record<PlayerId, {
    sequence: number
    sourceInstanceId: string
    piles: Array<{
      targetInstanceId: string
      targetCardName: string
      cards: GameCard[]
    }>
  }>>
  /** Last completed view-all opponent-hand result, visible only to the viewer. */
  handInspectionResults?: Partial<Record<PlayerId, {
    sequence: number
    sourceInstanceId: string
    targetPlayerId: PlayerId
    cards: GameCard[]
  }>>
  pendingInspectDeck?: {
    playerId: PlayerId
    /** 實際被移出／放回的牌庫擁有者；未指定時與決策玩家相同。 */
    deckPlayerId?: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    revealedCards: GameCard[]
    lookCount: number
    pickCount: number
    /** 未指定時視為 `bottom`，與此欄位加入前的行為一致。 */
    restDestination?: InspectDeckRestDestination
    pickDestination?: 'hand' | 'battle' | 'support'
    pickSupportRested?: boolean
    filterColor?: EnergyColor
    filterType?: GameCard['type']
    filterKeyword?: CardKeyword
    filterHasSpecialPlay?: boolean
    optionalPick?: boolean
    revealPicked?: boolean
    extraHp?: number
  } | null
  pendingRevealTopDeck?: {
    playerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    revealedCard: GameCard
    matched: boolean
    nestedEffects: CardEffect[]
    /** Existing public reveal/confirm channel also presents conditional bottom reveals. */
    deckPosition?: 'bottom'
    addMatchedToHand?: boolean
    playMatchedAfterSourceTrash?: boolean
    sourceBattleEntryId?: string
    /**
     * 翻牌結算完之後欠戰鬥流程什麼動作。少了這個欄位就分不出兩種來源的 reveal，
     * 會拿攻擊後的收尾邏輯去處理陷阱裡的翻牌，把還沒打的傷害整個吃掉。
     *
     * - `finish`：BS3-076／080 這種攻擊後的 reveal。`finishBattle` 為了讓巢狀
     *   damage 的 `attackTargetOnly` 找得到攻擊目標而刻意保留 `pendingBattle`，
     *   翻牌結算完要回頭收尾。
     * - `after-trap`：BS3-093 這種陷阱裡的 reveal。戰鬥還停在陷阱視窗，巢狀效果
     *   可能再改一次攻擊力，結算完才由 `advanceBattleAfterTrap` 重算傷害並推進到
     *   傷害階段。
     * - `undefined`：這次翻牌與戰鬥無關（主要階段的技能／道具）。
     */
    battleContinuation?: BattleContinuation
  } | null
  pendingOptionalCostAttack?: {
    playerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    cost: AbilityCost
    effects: CardEffect[]
    effectText: string
    resolution?: 'attack' | 'ability'
    sourceEnergy?: EnergyCost
    mandatory?: boolean
    discardedHandCardsTriggerPassives?: boolean
    payBeforeCondition?: boolean
    /** EXTRA 登場前代價結算後要接續實體化的卡片 instance。 */
    extraDeckPlayInstanceId?: string
  } | null
  /**
   * 延後到目標控制者下一個 Active Phase 的「棄手牌才可 active」標記。
   * 與一般 preventCookieActiveNextPhase 分離，避免把條件式付款誤降成必定
   * 保持 rested 的效果。
   */
  conditionalCookieActivePreventions?: Partial<
    Record<PlayerId, ConditionalCookieActivePrevention[]>
  >
  pendingStageTrigger?: {
    playerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    effectText: string
    sourceKind?: 'stage' | 'cookie-skill' | 'cookie-equip'
    /** Original battle entry owns this waiting Once use, even after public movement. */
    sourceSkillUseKey?: string
    /** Attack-declaration equipment remains attached to this host while its trigger resolves. */
    hostInstanceId?: string
    effects?: CardEffect[]
    sourceEnergy?: EnergyCost
  } | null
  /**
   * 等待對手從自己支援區選卡橫置的決策（BS5-065 的「your opponent selects
   * 1 active card from their support area. Rest that card.」）。
   * 沒有合法候選時不建立，效果直接略過。
   */
  pendingOpponentRestSupport?: PendingOpponentRestSupport | null
  /**
   * 攻擊後續效果的「Then, when your turn ends, ...」（BS5-056／060）。
   * 攻擊結算時只排隊，回合結束階段由 `processEndPhaseEffects` 依序結算；
   * 內層效果需要選目標時照常走 `pendingAbilityEffect` 通道。
   */
  pendingEndOfTurnEffects?: {
    playerId: PlayerId
    sourcePlayerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    effects: CardEffect[]
    effectIndex: number
  }[]
  /**
   * 技能/道具/場景卡多效果的逐步待處理效果鏈。中途若出現其他待處理決策
   * （pendingRefresh/pendingOnPlay 等）會保留此欄位，供之後恢復繼續執行剩餘效果。
   */
  pendingAbilityEffect?: {
    playerId: PlayerId
    sourcePlayerId: PlayerId
    sourceInstanceId: string
    sourceCardName?: string
    sourceKind: 'skill' | 'item' | 'stage' | 'trap' | 'flip'
    /** The end-phase skill still needs its controller to choose and pay its cost. */
    awaitingActivation?: boolean
    /**
     * 內部標記：這個 pending 只是昏厥觸發的傷害效果暫存，
     * 不是外層技能／物品效果佇列。避免巢狀昏厥時誤覆寫或誤推進外層索引。
     */
    isFaintEffectContinuation?: boolean
    /** On Play started within a faint effect, before the remaining faint queue. */
    nestedFaintEffect?: boolean
    trigger?: 'activate' | 'on-play' | 'passive' | 'attacker-faint' | 'departure'
    effects: CardEffect[]
    effectIndex: number
    /** IDs selected by the preceding effect for a nested `Then` target. */
    previousEffectTargetIds?: string[]
    /**
     * 兩階段選擇的第一階段結算完且目標未昏厥時，停在
     * 此處等待玩家決定第二階段「選擇手牌放到該餅乾 HP 最上方」
     * （cycle-hp BS4-030 / hand-to-hp BS4-044）；為空時
     * `pendingAbilityEffect` 本身仍是活躍決策，`effectIndex` 不推進。
     */
    pendingPlace?: {
      targetInstanceId: string
    }
    /** BS6-034: after choosing a Cookie, its complete HP pile must be reordered. */
    pendingReorderHp?: {
      targetPlayerId: PlayerId
      targetInstanceId: string
    }
    /** BS6-039: the trashed opponent break Cookie determines the next target level. */
    pendingOpponentBreakToTrashThenBattleToBreak?: {
      selectedBreakCardLevel: number
    }
    /**
     * 效果鏈跑完後欠戰鬥流程什麼動作。由
     * `pendingRevealTopDeck.battleContinuation` 傳遞下來，語意與該欄位相同。
     */
    battleContinuation?: BattleContinuation
  }
  /** Parent ability queues paused while an entered Cookie resolves its On Play. */
  suspendedAbilityEffects?: NonNullable<GameState['pendingAbilityEffect']>[]
  supportAreaDecreasedThisTurn?: Partial<Record<PlayerId, boolean>>
  /** 各玩家本回合是否有餅乾因效果增加過 HP（BS5-044 的「if any of your Cookies gained HP」）。每回合開始時重置。 */
  cookiesGainedHpThisTurn?: Partial<Record<PlayerId, boolean>>
  /** 各玩家本回合是否曾從棄牌區讓餅乾登場（BS6-107）。每回合開始時重置。 */
  cookiesPlayedFromTrashThisTurn?: Partial<Record<PlayerId, boolean>>
  /** Kept even if the played Cookie subsequently leaves battle; reset each turn. */
  cookiesPlayedFromSupportThisTurn?: Partial<Record<PlayerId, boolean>>
  /** 本回合曾從休息區登場；離場或覺醒覆蓋後仍保留，換回合時重置。 */
  cookiesPlayedFromBreakThisTurn?: Partial<Record<PlayerId, boolean>>
  /** Levels of Cookies played from the break area this turn (BS11-032). */
  cookieLevelsPlayedFromBreakThisTurn?: Partial<Record<PlayerId, number[]>>
  /** 各玩家本回合是否曾以 Special Play 登場餅乾（BS11-108）。 */
  cookiesPlayedViaSpecialPlayThisTurn?: Partial<Record<PlayerId, boolean>>
  /** 綜合規則 6-5-2-2：目前回合是否已從 EXTRA Deck 登場一張卡。 */
  extraDeckPlayUsedThisTurn?: boolean
}

/**
 * 待處理決策結算完之後，欠戰鬥流程的動作。
 * 見 `GameState.pendingRevealTopDeck.battleContinuation`。
 */
export type BattleContinuation = 'finish' | 'after-trap' | 'attack-effect' | 'flip-damage'

/**
 * 效果傷害逐點結算完成後，原本被暫停的流程要如何接續。
 *
 * `ability-effect` 代表技能／物品／場景／陷阱佇列中的目前效果；
 * `attack-effect` 代表一般攻擊後效果；其餘兩項則是保留原戰鬥流程。
 */
export type EffectDamageContinuation =
  | 'ability-effect'
  | 'attack-effect'
  | 'finish-battle'
  | 'after-trap'

export interface EffectDamageTarget {
  playerId: PlayerId
  instanceId: string
  damage: number
}

export type PendingBattleStage =
  | 'trap'
  | 'damage'
  | 'flip'
  | 'attack-effect'

export interface PendingBattle {
  attackerPlayerId: PlayerId
  defenderPlayerId: PlayerId
  attackerInstanceId: string
  targetInstanceId: string
  declaredDamage: number
  remainingDamage: number
  stage: PendingBattleStage
  trapUsed: boolean
  /** A current-battle effect, such as BS6-008, prevents the defender's Traps. */
  trapsDisabled?: boolean
  /** Captured at attack declaration and retained only for this battle. */
  flipBlocker?: { playerId: PlayerId; sourceInstanceId: string; sourceCardName: string }
  blockerPrevention?: { playerId: PlayerId; sourceInstanceId: string; sourceCardName: string }
  /** Automatic participant restrictions captured before ordinary damage and retained through faint/FLIP continuations. */
  attackEffectPreventions?: { playerId: PlayerId; sourceInstanceId: string; sourceCardName: string; level: number }[]
  /** Effective attacking level at the damage step, used only after the attacking Cookie has left battle. */
  attackerLevelAtDamage?: number
  revealedHpCard: GameCard | null
  preventKnockoutTargetIds: string[]
  faintedColors: EnergyColor[]
  /**
   * 本次戰鬥昏厥餅乾的完整資訊。`faintedColors` 只留顏色，
   * 需要判斷擁有者或等級的延遲觸發（BS3-046）必須看這裡。
   */
  faintedCookies?: {
    playerId: PlayerId
    energyColor?: EnergyColor | 'wild'
    level: number
  }[]
  attackEffects: CardEffect[]
  attackEffectIndex: number
  /** 攻擊後「手牌放休息區」剛選取的 instance，供後續排除該張卡。 */
  lastHandToBreakIds?: string[]
  damagePlayerId?: PlayerId
  damageTargetInstanceId?: string
  /** 攻擊後棄置手牌中的 FLIP Cookie，等待其獨立 FLIP 決策（BS9-030）。 */
  detachedFlip?: boolean
  suspendedAttackDamage?: number
  damagedInstanceIds?: string[]
  delayedTrap?: {
    playerId: PlayerId
    sourceInstanceId: string
    sourceCardName: string
    color?: EnergyColor
    anyFriendlyCookie?: boolean
    /** 對應 TrapCondition 的 minLevel；設定時改以 faintedCookies 判定擁有者與等級。 */
    minLevel?: number
    effects: CardEffect[]
  }
  /**
   * 非攻擊效果的逐一傷害序列。沿用既有傷害／FLIP state machine，
   * 但不開啟陷阱或攻擊後效果，並在所有已選目標完成後才收尾。
   */
  effectDamageSequence?: {
    remainingTargetInstanceIds: string[]
    /** The Cookie/effect owner that caused this damage point. */
    damageSourcePlayerId?: PlayerId
    /** Public Arena effect provenance retained through HP/FLIP damage decisions. */
    arenaBreakEntryContext?: EffectContext
    /** Preserve the declared attack target while an effect visits other Cookies. */
    originalAttackTargetInstanceId?: string
    damage: number
    afterCurrentDamageResolved?: boolean
    /** 目標可能跨玩家，或 split-damage 需要不同傷害量時使用。 */
    remainingTargets?: EffectDamageTarget[]
    /** 結算完這段效果傷害後，接回原本被暫停的流程。 */
    continuation?: EffectDamageContinuation
    /** Parent ability owner can differ from the original attacker's Cookie. */
    continuationSourceInstanceId?: string
    /** 是否仍需保留建立序列前的外層 PendingBattle。 */
    resumeBattleAfterAbility?: boolean
    /**
     * 昏厥或 after-damage 觸發的巢狀效果若插入另一條尚未完成的技能
     * 佇列，結算完巢狀傷害後不應把外層效果索引再往前推一次。未設定時
     * 維持一般效果序列的既有 +1 行為；設定為 0 代表回到原本等待中的
     * 外層效果。
     */
    resumeAbilityEffectAdvance?: number
  }
}

export interface PlayerSetup {
  id: PlayerId
  name: string
  deck: GameCard[]
  /** Optional to preserve BS1–BS7 setup fixtures and replay snapshots. */
  extraDeck?: ExtraDeckCard[]
}
export type Shuffle = (cards: GameCard[]) => GameCard[]
