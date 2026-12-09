import type { PlayerSideView, PlayerView } from '../../player-view'
import { getAttackEnergyCost, selectEnergyPayment } from '../../energy'
import { getSupportsAfterNextActive, nextActivePressureTargetValue } from '../next-active-pressure'
import type {
  CardEffect,
  ChooseOneEffect,
  CookieCard,
  GameCard,
  PendingEffectOrderItem,
  SupportCard,
} from '../../types'
import type { AiLevel } from '../types'
import { extractCardCapabilities } from './capability-extractor'
import type { CapabilityEvidence } from './capability-model'
import type { KnowledgeState } from './knowledge-state'
import {
  createLv3StrategyContext,
  deriveTacticalPlan,
  type Lv3StrategyContext,
  type TacticalPlan,
} from './tactical-plans'
import { hasLv5OpponentAttackThreat } from './defensive-reserve'
import { chooseSupportCostIds } from './support-cost-economy'

/**
 * G5 的選擇種類。這些字串只描述規則層已開啟的決策窗口，不能作為卡牌／牌組
 * 策略 key；telemetry 可據此檢視是否仍有 fallback。
 */
export type PendingSelectionKind =
  | 'replacement'
  | 'refresh'
  | 'payment'
  | 'effect-target'
  | 'effect-order'
  | 'choose-one'
  | 'discard'
  | 'flip'
  | 'trap'
  | 'attack-response'
  | 'blocker'
  | 'extra-deck-attack'
  | 'multi-stage'

export interface PendingStrategyTelemetry {
  kind: PendingSelectionKind
  sourceCardId?: string
  planKind: TacticalPlan['kind']
  planStatus: TacticalPlan['status']
  usedUniversalSelection: boolean
  unsupportedEffectCount: number
  /** 策略只從 PlayerView／KnowledgeState 建立，供稽核 assert。 */
  publicViewOnly: true
}

export interface PendingStrategyTelemetryAggregate {
  decisions: number
  universalSelections: number
  fallbackSelections: number
  unsupportedEffectCount: number
  byKind: Partial<Record<PendingSelectionKind, number>>
}

export const aggregatePendingStrategyTelemetry = (
  entries: readonly PendingStrategyTelemetry[],
): PendingStrategyTelemetryAggregate => entries.reduce<PendingStrategyTelemetryAggregate>(
  (aggregate, entry) => ({
    decisions: aggregate.decisions + 1,
    universalSelections: aggregate.universalSelections + Number(entry.usedUniversalSelection),
    fallbackSelections: aggregate.fallbackSelections + Number(!entry.usedUniversalSelection),
    unsupportedEffectCount:
      aggregate.unsupportedEffectCount + entry.unsupportedEffectCount,
    byKind: {
      ...aggregate.byKind,
      [entry.kind]: (aggregate.byKind[entry.kind] ?? 0) + 1,
    },
  }),
  {
    decisions: 0,
    universalSelections: 0,
    fallbackSelections: 0,
    unsupportedEffectCount: 0,
    byKind: {},
  },
)

const EFFECT_VALUE: Partial<Record<CardEffect['kind'], number>> = {
  damage: 30,
  'split-damage': 24,
  'damage-all': 26,
  'make-faint': 34,
  'opponent-battle-to-trash': 32,
  'field-to-trash': 28,
  'return-to-hand': 22,
  'return-to-deck-bottom': 24,
  'field-to-deck-bottom': 24,
  draw: 16,
  'draw-up-to': 16,
  'gain-hp': 14,
  'hand-to-hp': 14,
  'support-to-hp': 14,
  'modify-attack': 16,
  'modify-all-attack': 18,
  'set-active': 15,
  'rest-cookie': 14,
  'rest-support': 12,
  'opponent-rests-support': 12,
  'hand-to-battle': 18,
  'support-to-battle': 18,
  'trash-to-battle': 19,
  'deck-to-support': 14,
  'deck-to-trash': 4,
  'inspect-deck': 12,
  'hp-to-trash': 30,
  'trash-to-hand': 14,
  'trash-to-support': 14,
  'redirect-attack': 20,
  'prevent-knockout': 22,
  'disable-block': 14,
  'disable-flip': 14,
  'prevent-opponent-on-play': 14,
}

const isUniversalLevel = (level: AiLevel | undefined): boolean =>
  level === 3 || level === 4 || level === 5

const visibleCards = (view: PlayerView): readonly GameCard[] => [
  ...view.hand,
  ...view.self.battleArea.map((cookie) => cookie.card),
  ...view.self.supportArea.map((support) => support.card),
  ...view.self.breakArea,
  ...view.self.discardPile,
  ...(view.self.stage ? [view.self.stage.card] : []),
  ...view.opponent.battleArea.map((cookie) => cookie.card),
  ...view.opponent.supportArea.map((support) => support.card),
  ...view.opponent.breakArea,
  ...view.opponent.discardPile,
  ...(view.opponent.stage ? [view.opponent.stage.card] : []),
]

const sourceCardFor = (
  cardsByInstanceId: ReadonlyMap<string, GameCard>,
  sourceInstanceId: string | undefined,
): GameCard | undefined =>
  sourceInstanceId ? cardsByInstanceId.get(sourceInstanceId) : undefined

const publicBattleCookie = (
  view: PlayerView,
  instanceId: string,
) =>
  [...view.self.battleArea, ...view.opponent.battleArea].find(
    (cookie) => cookie.card.instanceId === instanceId,
  )

const isOpponentBattleCookie = (
  view: PlayerView,
  instanceId: string,
): boolean => view.opponent.battleArea.some(
  (cookie) => cookie.card.instanceId === instanceId,
)

const levelsUntilBreakDefeat = (side: PlayerSideView): number =>
  10 - side.breakArea.reduce((total, card) => total + card.level, 0)

const breakDefeatTargets = (side: PlayerSideView): ReadonlySet<string> => {
  const levelsNeeded = levelsUntilBreakDefeat(side)
  return new Set(side.battleArea.filter(cookie => (cookie.printedLevel ?? cookie.card.level) >= levelsNeeded)
    .map(cookie => cookie.card.instanceId))
}

const projectedDamageKnockouts = (side: PlayerSideView, damageByTarget: ReadonlyMap<string, number>) => {
  const knockouts = new Map<string, { level: number; allHpVisible: boolean }>()
  for (const cookie of side.battleArea) {
    const id = cookie.card.instanceId
    if (cookie.hpCount === 0 || (damageByTarget.get(id) ?? 0) < cookie.hpCount) continue
    const revealedHp = cookie.faceUpHpCards ?? []
    // A visible FLIP can interrupt the damage sequence before the Cookie enters Break.
    if (revealedHp.some(({ card }) => card.flip && (card.flip.effects.length > 0 || (card.flip.attachedHpBonus ?? 0) > 0))) continue
    knockouts.set(id, { level: cookie.printedLevel ?? cookie.card.level, allHpVisible: revealedHp.length === cookie.hpCount })
  }
  return knockouts
}

const damageBreakPriorities = (side: PlayerSideView, damageByTarget: ReadonlyMap<string, number>): ReadonlyMap<string, number> => {
  const levelsNeeded = levelsUntilBreakDefeat(side)
  return new Map([...projectedDamageKnockouts(side, damageByTarget)]
    .filter(([, knockout]) => knockout.level >= levelsNeeded)
    .map(([id, knockout]) => [id, knockout.allHpVisible ? 2 : 1]))
}

const selectCombinedDamageFinish = (
  side: PlayerSideView,
  damageByTarget: ReadonlyMap<string, number>,
  selected: string[],
  alternates: readonly string[],
): string[] => {
  if (alternates.length === 0) return selected
  const knockouts = projectedDamageKnockouts(side, damageByTarget)
  const levelFor = (id: string): number => knockouts.get(id)?.level ?? 0
  const levelsNeeded = levelsUntilBreakDefeat(side)
  let projectedLevels = selected.reduce((sum, id) => sum + levelFor(id), 0)
  if (projectedLevels >= levelsNeeded) return selected

  // The largest remaining upgrade first reaches the threshold with the fewest replacements.
  const outgoing = [...selected].reverse().sort((left, right) => levelFor(left) - levelFor(right))
  const incoming = [...alternates].sort((left, right) => levelFor(right) - levelFor(left))
  const replacements = new Map<string, string>()
  for (const [index, remove] of outgoing.entries()) {
    const add = incoming[index]
    if (!add) break
    const gain = levelFor(add) - levelFor(remove)
    if (gain <= 0) break
    replacements.set(remove, add)
    projectedLevels += gain
    if (projectedLevels >= levelsNeeded) return selected.map(id => replacements.get(id) ?? id)
  }
  return selected
}

const effectScore = (effect: CardEffect): number => {
  // 可選數量以結構化張數區分收益，避免 0 張模式與完整效果同分。
  // 只使用公開效果資料，不讀取尚未揭露的牌庫或 HP 卡面。
  if (effect.kind === 'deck-to-support' || effect.kind === 'deck-to-trash') {
    return (EFFECT_VALUE[effect.kind] ?? 4) * effect.amount
  }
  if (effect.kind === 'inspect-deck') {
    return (EFFECT_VALUE[effect.kind] ?? 4) * effect.lookCount
  }
  if (effect.kind === 'hp-to-trash') {
    const amount = effect.amountByTargetIndex?.reduce((total, value) => total + value, 0)
      ?? effect.amount * effect.target.max
    return (EFFECT_VALUE[effect.kind] ?? 4) * amount
  }
  if (effect.kind === 'choose-one') {
    return Math.max(...effect.modes.map((mode) =>
      mode.effects.reduce((score, child) => score + effectScore(child), 0),
    ), 0)
  }
  if (effect.kind === 'optional-cost-attack' || effect.kind === 'deferred-end-of-turn') {
    return effect.effects.reduce((score, child) => score + effectScore(child), 0)
  }
  if (effect.kind === 'reveal-top-deck') {
    return effect.effects.reduce((score, child) => score + effectScore(child), 0)
  }
  if (effect.kind === 'trash-to-deck-all') {
    return (effect.thenEffects ?? []).reduce(
      (score, child) => score + effectScore(child),
      EFFECT_VALUE[effect.kind] ?? 8,
    )
  }
  return EFFECT_VALUE[effect.kind] ?? 4
}

const capabilityValue = (capabilities: readonly CapabilityEvidence[]): number =>
  capabilities.reduce((total, capability) => {
    if (capability.kind === 'unsupported') return total
    return total + (capability.certainty === 'conditional' ? 2 : 4)
  }, 0)

/**
 * 由公開卡面數值、結構化能力與 TacticalPlan 評估一張公開卡的保留價值。
 * 未出現在 PlayerView 的 instance 一律回傳中性值；不會藉此讀對手手牌／HP。
 */
const cardRetentionValue = (
  card: GameCard | undefined,
  context: Lv3StrategyContext,
  view: PlayerView,
): number => {
  if (!card) return 0
  const capabilities = extractCardCapabilities(card).capabilities
  const plan = deriveTacticalPlan(context, view, card.id)
  const faceValue = card.type === 'cookie'
    ? card.level * 12 + card.hp * 4 + card.attack * 6
    : 6
  return faceValue + capabilityValue(capabilities) + plan.relativeValue
}

const modeHasConditionalPayoff = (effect: CardEffect): boolean => {
  if (effect.kind === 'choose-one') {
    return effect.modes.some((mode) => mode.effects.some(modeHasConditionalPayoff))
  }
  if (effect.kind === 'optional-cost-attack' || effect.kind === 'deferred-end-of-turn') {
    return effect.effects.some(modeHasConditionalPayoff)
  }
  if (effect.kind === 'reveal-top-deck') {
    return effect.effects.some(modeHasConditionalPayoff)
  }
  return 'condition' in effect && effect.condition !== undefined
}

const modePreference = (
  effect: ChooseOneEffect,
  plan: TacticalPlan,
): number[] => effect.modes
  .map((mode, index) => ({
    index,
    score: mode.effects.reduce((score, child) => score + effectScore(child), 0) +
      // TacticalPlan 必須影響「模式之間」的相對次序，不能把同一常數加給
      // 每個模式。只有真正承接目前可確認 payoff 的條件效果才取得加分；
      // 尚未確認的 setup 仍保持中性，避免為了猜測的連段延後確定收益。
      (plan.kind === 'payoff' && plan.status === 'confirmed' &&
      mode.effects.some(modeHasConditionalPayoff)
        ? plan.relativeValue
        : 0),
  }))
  .sort((left, right) => right.score - left.score || left.index - right.index)
  .map(({ index }) => index)

export interface PendingSelectionStrategy {
  readonly enabled: boolean
  orderCostIds: (candidateIds: readonly string[], count: number) => string[]
  orderPaymentIds: (candidateIds: readonly string[]) => string[]
  selectEffectTargetIds: (
    effect: CardEffect,
    candidateIds: readonly string[],
    max: number,
    damageByTarget?: ReadonlyMap<string, number>,
  ) => string[]
  /**
   * 只接受本次 pending 已合法揭露給 AI 的卡面（例如自己的 inspect-deck
   * revealedCards），不得傳入牌庫其餘未知卡。這讓檢視效果也使用同一套
   * 保留價值，卻不會偷看牌序。
   */
  selectRevealedCardIds: (
    revealedCards: readonly GameCard[],
    candidateIds: readonly string[],
    max: number,
  ) => string[]
  preferredModeIndices: (
    effect: ChooseOneEffect,
    sourceInstanceId?: string,
  ) => number[]
  /** TacticalPlan 對公開來源的相對加成，供 R7/R11 防守候選並列時使用。 */
  tacticalPlanValue: (sourceInstanceId?: string) => number
  orderEffectIds: (
    items: readonly PendingEffectOrderItem[],
  ) => string[]
  chooseReplacementId: (candidateIds: readonly string[]) => string | undefined
  chooseRefreshId: (candidateIds: readonly string[]) => string | undefined
  telemetry: (
    kind: PendingSelectionKind,
    sourceInstanceId?: string,
    effect?: CardEffect,
  ) => PendingStrategyTelemetry
}

/**
 * 建立一次 pending／防守決策可重用的選擇器。輸入只有 PlayerView 與 G2
 * KnowledgeState；呼叫端負責從規則層取回合法 candidate id，再交回
 * applyGameCommand 驗證。
 */
export const createPendingSelectionStrategy = (
  view: PlayerView,
  knowledgeState: KnowledgeState,
  level: AiLevel | undefined,
): PendingSelectionStrategy => {
  const enabled = isUniversalLevel(level)
  const context = createLv3StrategyContext(view, knowledgeState)
  const cardsByInstanceId = new Map(
    visibleCards(view).map((card) => [card.instanceId, card]),
  )
  const planFor = (sourceInstanceId?: string): TacticalPlan => {
    const source = sourceCardFor(cardsByInstanceId, sourceInstanceId)
    return deriveTacticalPlan(context, view, source?.id)
  }
  const retention = (instanceId: string): number =>
    cardRetentionValue(cardsByInstanceId.get(instanceId), context, view) + (level === 5 ? (cardsByInstanceId.get(instanceId)?.type === 'trap' ? 18 : cardsByInstanceId.get(instanceId)?.type === 'item' ? 8 : 0) : 0)
  const revealedRetention = (card: GameCard): number =>
    cardRetentionValue(card, context, view)
  // Reapplying active can unlock an Activate or attack Then even when the
  // recipient is already active. Read structured capabilities, never card IDs.
  const reactivationPayoffIds = new Set(view.self.battleArea
    .filter(cookie => !cookie.setActiveByEffectThisTurn &&
      extractCardCapabilities(cookie.card).capabilities.some(capability =>
        capability.kind === 'conditional-payoff' &&
        (capability.timing === 'activate' || capability.timing === 'attack') &&
        capability.conditionKinds.includes('source-set-active-by-effect-this-turn')))
    .map(cookie => cookie.card.instanceId))
  const stableByRetention = (
    candidateIds: readonly string[],
    direction: 1 | -1,
  ): string[] => [...candidateIds].sort((left, right) => {
    const delta = (retention(left) - retention(right)) * direction
    return delta || left.localeCompare(right)
  })

  const targetScore = (effect: CardEffect, instanceId: string, damageByTarget?: ReadonlyMap<string, number>): number => {
    const cookie = publicBattleCookie(view, instanceId)
    const opponentCookie = isOpponentBattleCookie(view, instanceId)
    const effectTargetSide = 'target' in effect ? effect.target?.side : undefined

    // Value both the extra action and a newly enabled public reactivation payoff.
    // A buff followed by readying the same recipient also retains its buff value.
    const readiesRecipient = effect.kind === 'set-cookie-active' ||
      (effect.kind === 'modify-attack' && effect.amount > 0 &&
        effect.thenEffects?.some(child => child.kind === 'set-cookie-active' &&
          child.target.previousEffectTargetOnly) === true)
    if (readiesRecipient && cookie && !opponentCookie && effectTargetSide === 'self') {
      return (cookie.rested ? 10_000 : 0) +
        (reactivationPayoffIds.has(instanceId) ? 1_000 : 0) + retention(instanceId)
    }

    if ((effect.kind === 'damage' || effect.kind === 'damage-all') && cookie && opponentCookie) {
      const damage = damageByTarget?.get(instanceId) ?? effect.amount
      const lethal = damage > 0 && cookie.hpCount <= damage
      return (lethal ? 10_000 : 0) + (damage > 0 ? 1_000 : -10_000) - cookie.hpCount * 20 + retention(instanceId)
    }
    if (effect.kind === 'prevent-cookie-active-next-phase' && cookie) {
      const targetSide = opponentCookie ? view.opponent : view.self
      const pressure = nextActivePressureTargetValue(
        targetSide,
        instanceId,
        effect.discardHandToSetActive,
        targetSide.id === view.viewerId ? 6 : 3,
      )
      return pressure.value * 1_000 + pressure.threat * 10 + retention(instanceId)
    }
    if (
      (effect.kind === 'gain-hp' ||
        effect.kind === 'hand-to-hp' ||
        effect.kind === 'support-to-hp') &&
      cookie &&
      !opponentCookie
    ) {
      return (cookie.card.hp - cookie.hpCount) * 40 + retention(instanceId)
    }
    if (effectTargetSide === 'opponent') {
      return retention(instanceId) + (cookie ? 20 - cookie.hpCount : 0)
    }
    if (
      effect.kind === 'support-to-trash' ||
      effect.kind === 'support-to-hand' ||
      effect.kind === 'trash-to-deck' ||
      effect.kind === 'trash-to-deck-all' ||
      effect.kind === 'hand-to-break' ||
      effect.kind === 'break-to-trash'
    ) {
      return -retention(instanceId)
    }
    if (
      effect.kind === 'hand-to-support' ||
      effect.kind === 'hand-to-battle' ||
      effect.kind === 'support-to-battle' ||
      effect.kind === 'trash-to-battle' ||
      effect.kind === 'trash-to-support'
    ) {
      return retention(instanceId)
    }
    return effectTargetSide === 'self' ? retention(instanceId) : 0
  }

  return {
    enabled,
    orderCostIds: (candidateIds, count) =>
      (level === 5 ? chooseSupportCostIds(view, candidateIds, count, retention) : null) ??
      (level === 5 && candidateIds.length > 0 && candidateIds.every((id) => view.hand.some((c) => c.instanceId === id))
        ? (() => {
            const nonExtraCookiesInHand = view.hand.filter((c) => c.type === 'cookie' && !c.extraDeckOrigin).length
            const oppThreat = hasLv5OpponentAttackThreat(view)
            const handDiscardCost = (id: string): number => {
              const card = cardsByInstanceId.get(id)
              let cost = retention(id)
              if (card?.type === 'cookie' && !card.extraDeckOrigin && nonExtraCookiesInHand <= 1) cost += 120
              if (oppThreat && card?.type === 'trap' && card.trap &&
                selectEnergyPayment(card.trap.cost.energy ?? card.trap.cost, view.self.supportArea) !== null) cost += 45
              return cost
            }
            return [...candidateIds]
              .sort((left, right) => handDiscardCost(left) - handDiscardCost(right) || left.localeCompare(right))
              .slice(0, count)
          })()
        : null) ??
      stableByRetention(candidateIds, 1).slice(0, count),
    orderPaymentIds: (candidateIds) => [...candidateIds].sort((left, right) => {
      const leftSupport = view.self.supportArea.find(
        (support) => support.card.instanceId === left,
      )
      const rightSupport = view.self.supportArea.find(
        (support) => support.card.instanceId === right,
      )
      const restedDelta = Number(Boolean(rightSupport?.rested)) -
        Number(Boolean(leftSupport?.rested))
      if (restedDelta !== 0) return restedDelta
      if (level === 5 && hasLv5OpponentAttackThreat(view)) {
        const leftTrap = Number(leftSupport?.card.type === 'trap')
        const rightTrap = Number(rightSupport?.card.type === 'trap')
        if (leftTrap !== rightTrap) return leftTrap - rightTrap
      }
      return retention(left) - retention(right) || left.localeCompare(right)
    }),
    selectEffectTargetIds: (effect, candidateIds, max, damageByTarget) => {
      let candidates = candidateIds
      if (level === 5 && effect.kind === 'battle-to-break' && effect.target.max === 1 && max === 1) {
        // The caller supplies legal targets. Direct moves use the printed level in Break.
        const opponentDefeatTargets = breakDefeatTargets(view.opponent)
        const winningTarget = candidates.find(id => opponentDefeatTargets.has(id))
        if (winningTarget) return [winningTarget]
        const selfDefeatTargets = breakDefeatTargets(view.self)
        const safeTargets = candidates.filter(id => !selfDefeatTargets.has(id))
        if (safeTargets.length >= effect.target.min) candidates = safeTargets
      }
      const usefulIds = effect.kind === 'set-cookie-active' &&
        effect.target.side === 'self' && effect.target.min === 0
        ? candidates.filter(id => publicBattleCookie(view, id)?.rested ||
          reactivationPayoffIds.has(id))
        : effect.kind === 'prevent-cookie-active-next-phase' && effect.target.min === 0
          ? candidates.filter((id) => {
              const cookie = publicBattleCookie(view, id)
              if (!cookie) return false
              const targetSide = isOpponentBattleCookie(view, id) ? view.opponent : view.self
              const pressure = nextActivePressureTargetValue(
                targetSide,
                id,
                effect.discardHandToSetActive,
                targetSide.id === view.viewerId ? 6 : 3,
              )
              // This score covers ordinary attacks only; a zero score must not
              // discard a legal opponent target whose value comes from an activated skill.
              return pressure.value > 0 || effect.target.side === 'opponent'
            })
          : candidates
      const finishPriority = level === 5 && effect.kind === 'damage' && effect.target.max === 1 && max === 1 && damageByTarget
        ? damageBreakPriorities(view.opponent, damageByTarget)
        : undefined
      const ordered = [...usefulIds]
        .sort((left, right) =>
          (finishPriority?.get(right) ?? 0) - (finishPriority?.get(left) ?? 0) ||
          targetScore(effect, right, damageByTarget) - targetScore(effect, left, damageByTarget) ||
          left.localeCompare(right),
        )
      const perPlayer = 'target' in effect ? effect.target?.countPerPlayer : undefined
      if (perPlayer !== undefined) {
        return [false, true].flatMap((opponent) => ordered.filter((id) =>
          isOpponentBattleCookie(view, id) === opponent).slice(0, perPlayer))
      }
      const selected = ordered.slice(0, max)
      const combinedDamage = level === 5 && effect.kind === 'damage' && effect.target.side === 'opponent' && max > 1 && damageByTarget
      return combinedDamage
        ? selectCombinedDamageFinish(view.opponent, combinedDamage, selected, ordered.slice(max))
        : selected
    },
    selectRevealedCardIds: (revealedCards, candidateIds, max) => {
      const revealedById = new Map(revealedCards.map((card) => [card.instanceId, card]))
      return [...candidateIds]
        .filter((instanceId) => revealedById.has(instanceId))
        .sort((left, right) =>
          revealedRetention(revealedById.get(right)!) -
            revealedRetention(revealedById.get(left)!) ||
          left.localeCompare(right),
        )
        .slice(0, max)
    },
    preferredModeIndices: (effect, sourceInstanceId) =>
      modePreference(effect, planFor(sourceInstanceId)),
    tacticalPlanValue: (sourceInstanceId) =>
      planFor(sourceInstanceId).relativeValue,
    orderEffectIds: (items) => [...items]
      .sort((left, right) => {
        const leftPlan = planFor(left.sourceInstanceId)
        const rightPlan = planFor(right.sourceInstanceId)
        const planRank = (plan: TacticalPlan): number =>
          plan.kind === 'payoff' && plan.status === 'confirmed' ? 3 :
            plan.kind === 'payoff' ? 2 :
              plan.kind === 'setup' ? 1 : 0
        const planDelta = planRank(rightPlan) - planRank(leftPlan)
        if (planDelta !== 0) return planDelta
        const typeDelta = effectOrderPriority(right.kind) - effectOrderPriority(left.kind)
        return typeDelta || left.id.localeCompare(right.id)
      })
      .map((item) => item.id),
    chooseReplacementId: (candidateIds) => {
      const ranked = stableByRetention(candidateIds, -1)
      const original = cardsByInstanceId.get(ranked[0])
      if (level !== 5 || original?.type !== 'cookie') {
        return ranked[0]
      }
      const breakLevel = view.self.breakArea.reduce((sum, card) => sum + card.level, 0)
      const opponentThreat = view.opponent.battleArea.some(
        (cookie) => !cookie.rested && !cookie.card.nonAttackable && cookie.card.attack > 0,
      )
      const nextSupports = getSupportsAfterNextActive(view.self)
      const cookieCandidates = ranked
        .map((id, index) => ({ id, index, card: cardsByInstanceId.get(id) }))
        .filter((entry): entry is { id: string; index: number; card: CookieCard } => entry.card?.type === 'cookie')
      const hasMultiHpCandidate = cookieCandidates.some(({ card }) => card.hp >= 2)
      const scoreLv5Replacement = (card: CookieCard): number => {
        let score = card.hp * 14 + card.attack * 9 + card.level * 5
        if (card.hp <= 1 && hasMultiHpCandidate) {
          score -= (breakLevel >= 7 || opponentThreat) ? 85 : 55
        }
        if (breakLevel + card.level >= 10) {
          score -= 45
        }
        if (selectEnergyPayment(getAttackEnergyCost(card), nextSupports) !== null) {
          score += 10
        }
        if (card.officialType === 'flip' || Boolean(card.flip)) {
          score -= 10
        }
        return score
      }
      const bestByCombat = cookieCandidates
        .slice()
        .sort((left, right) => {
          const scoreDelta = scoreLv5Replacement(right.card) - scoreLv5Replacement(left.card)
          if (scoreDelta !== 0) return scoreDelta
          return left.index - right.index
        })[0]
      const chosen = bestByCombat ? bestByCombat.card : original
      const chosenId = bestByCombat ? bestByCombat.id : ranked[0]
      const upgradeSameStat = chooseStrictKoSameStatReplacement(
        view,
        cardsByInstanceId,
        ranked,
        chosen,
      )
      if (view.activePlayerId === view.viewerId || view.self.battleArea.length !== 1) {
        return upgradeSameStat ?? chosenId
      }
      if (breakLevel + chosen.level < 10) return upgradeSameStat ?? chosenId

      const ownCards = [...view.hand, ...view.self.battleArea.map(cookie => cookie.card),
        ...view.self.supportArea.map(support => support.card), ...view.self.breakArea,
        ...view.self.discardPile]
      const colored = ownCards.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
      const greenCount = colored.filter(card => (card.cardColor ?? card.energyColor) === 'green').length
      if (colored.length < 3 || greenCount / colored.length < 0.6) {
        return upgradeSameStat ?? chosenId
      }

      const survivor = view.self.battleArea[0]
      // This is a public printed-pressure heuristic, not a damage guarantee.
      // A vulnerable survivor still needs a replacement with enough HP.
      const visiblyVulnerable = view.opponent.battleArea.some(cookie =>
        !cookie.rested && !cookie.card.nonAttackable && cookie.card.attack >= survivor.hpCount)
      return ranked.find(id => {
        const card = cardsByInstanceId.get(id)
        return card?.type === 'cookie' && breakLevel + card.level < 10 &&
          card.level * chosen.hp <= chosen.level * card.hp &&
          (!visiblyVulnerable || card.hp >= chosen.hp)
      }) ?? upgradeSameStat ?? chosenId
    },
    chooseRefreshId: (candidateIds) => {
      const breakLevel = view.self.breakArea.reduce((sum, card) => sum + card.level, 0)
      const survivingIds = candidateIds.filter((id) => {
        const card = cardsByInstanceId.get(id)
        return card?.type === 'cookie' && breakLevel + card.level < 10
      })
      // 優先犧牲仍可存活的低保留價值餅乾；全數必敗時仍完成合法 Refresh。
      return stableByRetention(survivingIds.length ? survivingIds : candidateIds, 1)[0]
    },
    telemetry: (kind, sourceInstanceId, effect) => {
      const source = sourceCardFor(cardsByInstanceId, sourceInstanceId)
      const plan = planFor(sourceInstanceId)
      const capabilities = source
        ? extractCardCapabilities(source).capabilities
        : []
      // When the pending queue exposes an actual effect, inspect that
      // structured effect directly as well. A source card can be outside the
      // observer's PlayerView (for example a just-revealed FLIP), so counting
      // only source-card capabilities would incorrectly report unknown
      // effects as supported.
      const effectProbeUnsupportedCount = effect
        ? extractCardCapabilities({
            id: '__pending-effect__',
            instanceId: '__pending-effect__',
            name: '__pending-effect__',
            type: 'item',
            effects: [effect],
          }).unsupportedEffectKinds.length
        : 0
      return {
        kind,
        sourceCardId: source?.id,
        planKind: plan.kind,
        planStatus: plan.status,
        usedUniversalSelection: enabled,
        unsupportedEffectCount: effect
          ? effectProbeUnsupportedCount
          : capabilities.filter(
              (capability) => capability.kind === 'unsupported',
            ).length,
        publicViewOnly: true,
      }
    },
  }
}

const evaluateReplacementJointKo = (
  view: PlayerView,
  candidate: CookieCard,
): { knockouts: number; breakKOd: number; damage: number } => {
  const readyAllies: CookieCard[] = [
    ...view.self.battleArea
      .filter((cookie) =>
        !cookie.card.nonAttackable &&
        cookie.card.attack > 0 &&
        !cookie.card.skill?.cannotAttackCondition &&
        (!cookie.rested ||
          (!cookie.nextActivePhasePrevented &&
            !cookie.activePhasePreventedBySkill &&
            cookie.nextActivePhaseDiscardToActivate === undefined)),
      )
      .map((cookie) => cookie.card),
    ...(!candidate.nonAttackable && candidate.attack > 0 && !candidate.skill?.cannotAttackCondition
      ? [candidate]
      : []),
  ]
  const targets = view.opponent.battleArea
  if (readyAllies.length === 0 || targets.length === 0) {
    return { knockouts: 0, breakKOd: 0, damage: 0 }
  }
  const initialSupports = getSupportsAfterNextActive(view.self)
  const initialHps = targets.map((target) => target.hpCount)
  let best = { knockouts: 0, breakKOd: 0, damage: 0 }

  const visit = (
    attackerIndex: number,
    supports: SupportCard[],
    hps: number[],
    ko: number,
    brk: number,
    dmg: number,
  ) => {
    if (
      ko > best.knockouts ||
      (ko === best.knockouts && brk > best.breakKOd) ||
      (ko === best.knockouts && brk === best.breakKOd && dmg > best.damage)
    ) {
      best = { knockouts: ko, breakKOd: brk, damage: dmg }
    }
    if (attackerIndex >= readyAllies.length) return
    const attacker = readyAllies[attackerIndex]!
    visit(attackerIndex + 1, supports, hps, ko, brk, dmg)

    const paymentIds = selectEnergyPayment(getAttackEnergyCost(attacker), supports)
    if (!paymentIds) return
    const paidSet = new Set(paymentIds)
    const nextSupports = supports.map((support) =>
      paidSet.has(support.card.instanceId) ? { ...support, rested: true } : support,
    )
    for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
      const remainingHp = hps[targetIndex]!
      if (remainingHp <= 0) continue
      const dealt = Math.min(remainingHp, attacker.attack)
      const nextHps = [...hps]
      nextHps[targetIndex] = remainingHp - dealt
      const isKo = nextHps[targetIndex]! <= 0 ? 1 : 0
      const targetLevel = targets[targetIndex]!.printedLevel ?? targets[targetIndex]!.card.level
      visit(
        attackerIndex + 1,
        nextSupports,
        nextHps,
        ko + isKo,
        brk + (isKo ? targetLevel : 0),
        dmg + dealt,
      )
    }
  }

  visit(0, initialSupports, initialHps, 0, 0, 0)
  return best
}

const chooseStrictKoSameStatReplacement = (
  view: PlayerView,
  cardsByInstanceId: ReadonlyMap<string, GameCard>,
  ranked: readonly string[],
  original: CookieCard,
): string | undefined => {
  const sameStatAlts = ranked
    .map((id) => ({ id, card: cardsByInstanceId.get(id) }))
    .filter((entry): entry is { id: string; card: CookieCard } =>
      entry.card !== undefined &&
      entry.card.type === 'cookie' &&
      entry.card.id !== original.id &&
      entry.card.level === original.level &&
      entry.card.hp === original.hp &&
      entry.card.attack > original.attack,
    )
  if (sameStatAlts.length === 0) return undefined
  const baseEval = evaluateReplacementJointKo(view, original)
  let bestId: string | undefined
  let bestEval = baseEval
  for (const alt of sameStatAlts) {
    const altEval = evaluateReplacementJointKo(view, alt.card)
    if (altEval.knockouts <= baseEval.knockouts) continue
    if (
      !bestId ||
      altEval.knockouts > bestEval.knockouts ||
      (altEval.knockouts === bestEval.knockouts && altEval.breakKOd > bestEval.breakKOd) ||
      (altEval.knockouts === bestEval.knockouts &&
        altEval.breakKOd === bestEval.breakKOd &&
        altEval.damage > bestEval.damage)
    ) {
      bestId = alt.id
      bestEval = altEval
    }
  }
  return bestId
}

const effectOrderPriority = (kind: PendingEffectOrderItem['kind']): number => {
  switch (kind) {
    case 'faint-effect':
      return 50
    case 'after-damage-effect':
      return 40
    case 'stage-trigger':
      return 30
    case 'draw-up-to':
      return 20
    case 'inspect-deck':
      return 10
    case 'reveal-top-deck':
      return 0
  }
}
