import type {
  CardEffect,
  CardSkill,
  EffectContext,
  GameCard,
  SkillTrigger,
} from '../../game/core'

export interface PendingEffect {
  sourceCard: GameCard
  context: EffectContext
  skill: CardSkill
  trigger: SkillTrigger
  effects: CardEffect[]
  effectIndex: number
  selectedTargetIds: string[]
  /** hp-to-trash 可逐目標選量時，與 selectedTargetIds 同順序的數量。 */
  selectedTargetAmounts?: number[]
  selectedPaymentIds: string[]
  selectedCostSupportToTrashIds: string[]
  selectedDiscardHandIds: string[]
  selectedHpToTrashTargetIds: string[]
  selectedTrashBattleCookieIds: string[]
  selectedTrashCookieToBreakAreaIds?: string[]
  selectedHandToBreakAreaIds?: string[]
  selectedBattleToHandIds?: string[]
  selectedPositionCostTargetIds?: string[]
  /** 未指定時視為空陣列；只有帶棄牌區代價的技能會用到。 */
  selectedTrashToDeckBottomIds?: string[]
  /** 未指定時視為空陣列；BS3-098 使用洗回牌庫的棄牌區代價。 */
  selectedTrashToDeckIds?: string[]
  skillActivated: boolean
  /** 顯示支付 HP 費用後實際被丟棄的卡片，避免條件效果結果不可見。 */
  revealedHpCard?: GameCard
  optional: boolean
  triggerLabel: string
  sourceKind: 'cookie' | 'item' | 'stage' | 'attack'
  /** Marks a passive effect queued by the end-phase resolver. */
  endPhase?: boolean
  /**
   * 玩家為「選擇一項」挑過的模式，依遇到的先後順序累積。
   * `effects` 已就地展開，這份紀錄是要讓稍後的 `begin-*` 指令
   * 在規則層重建出同一條效果佇列。
   */
  chooseOneModes?: number[]
  /** BS6-039 uses the same effect twice: mandatory break target, then optional battle target. */
  compoundEffectStep?: 'follow-up'
}
