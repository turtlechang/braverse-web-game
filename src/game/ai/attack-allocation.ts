import { getLegalTurnCommands } from '../legal-actions'
import { getAttackDamageAgainst, isEffectConditionMet, isOpponentDamagePrevented } from '../effects'
import { getEffectTargetCandidates } from '../effects/targeting'
import { getCookieEffectiveHp, getCookieEffectiveLevel, getOpponentId } from '../helpers'
import { maskGameStateForViewer } from '../masked-state'
import { createPlayerView } from '../player-view'
import { assessPublicCondition } from './strategy/public-condition'
import type { AttackCommand, PlayerActionCommand } from '../commands'
import type { GameState, PlayerId } from '../types'
import { getBreakAreaLevel } from '../victory'
import { getPublicEffectDamageByTarget } from './public-effect-damage'

interface Potential { value: number; attacks: number; breakLimit: boolean }
// Lv.4/5's legacy single-knockout bonus alone exceeds 350. Losing a public
// Break-limit line needs its own bounded penalty, above that ordinary reward;
// it is still a relative estimate and never sets terminalOutcome to 'win'.
const MISSED_BREAK_LIMIT_PENALTY = 600
const commandKey = (command: AttackCommand) => JSON.stringify([
  command.attackerInstanceId, command.targetInstanceId, [...command.supportPaymentIds].sort(),
])
const attackCommands = (state: GameState, playerId: PlayerId) =>
  getLegalTurnCommands(state, playerId).filter((c): c is AttackCommand => c.kind === 'attack')

export const hasKnownColorComposition = (state: GameState, playerId: PlayerId, color: 'green' | 'yellow' | 'blue' | 'purple'): boolean => {
  const own = state.players[playerId]
  const known = [...own.hand, ...own.battleArea.map(cookie => cookie.card),
    ...own.supportArea.map(support => support.card), ...own.breakArea,
    ...own.discardPile, ...(own.stage ? [own.stage.card] : [])]
  const colored = known.filter(card => (card.cardColor ?? card.energyColor) !== undefined)
  return colored.length >= 3 && colored.filter(card =>
    (card.cardColor ?? card.energyColor) === color).length / colored.length >= 0.6
}

/** Conditional public damage allocation, never a settlement or a guaranteed win.
 * Only one static, original-target Then with a public battle condition is projected.
 * Unknown FLIP/Trap/other Then/faint outcomes are not executed. The real response window
 * remains authoritative. Budget exhaustion declines the complete assessment.
 */
export const createPublicAttackAllocationForecast = (options: {
  nodeBudget?: number
  shouldStop?: () => boolean
  rewardGreenContinuation?: boolean
  rewardYellowContinuation?: boolean
  rewardGeneralContinuation?: boolean
} = {}) => {
  const caches = new WeakMap<GameState, Map<PlayerId, Map<string, number> | null>>()
  return (state: GameState, playerId: PlayerId, command: PlayerActionCommand) => {
    if (command.kind !== 'attack') return null
    let cache = caches.get(state)
    if (!cache) { cache = new Map(); caches.set(state, cache) }
    if (!cache.has(playerId)) {
      const publicState = maskGameStateForViewer({ ...state, commandLog: undefined }, playerId)
      const rewardGreen = options.rewardGreenContinuation && hasKnownColorComposition(publicState, playerId, 'green')
      const rewardYellow = options.rewardYellowContinuation && hasKnownColorComposition(publicState, playerId, 'yellow')
      const initial = attackCommands(publicState, playerId)
      if (new Set(initial.map(c => c.attackerInstanceId)).size < 2) cache.set(playerId, null)
      else {
        let nodes = 0, truncated = false
        const memo = new Map<string, Potential>()
        const opponentId = getOpponentId(playerId)
        const applyNormalPotential = (current: GameState, attack: AttackCommand): { state: GameState; value: number; damage: number; projectedThen: boolean } => {
          const target = current.players[opponentId].battleArea.find(c => c.card.instanceId === attack.targetInstanceId)!
          const attacker = current.players[playerId].battleArea.find(c => c.card.instanceId === attack.attackerInstanceId)!
          let damage = Math.min(getCookieEffectiveHp(target), isOpponentDamagePrevented(current, attack.targetInstanceId, playerId) ? 0 : Math.max(0,
            getAttackDamageAgainst(current, attack.attackerInstanceId, attack.targetInstanceId)))
          let knockedOut = damage > 0 && damage === getCookieEffectiveHp(target)
          const paid = new Set(attack.supportPaymentIds)
          let next: GameState = { ...current, players: { ...current.players,
            [playerId]: { ...current.players[playerId],
              supportArea: current.players[playerId].supportArea.map(s => paid.has(s.card.instanceId) ? { ...s, rested: true } : s),
              battleArea: current.players[playerId].battleArea.map(c => c.card.instanceId === attack.attackerInstanceId ? { ...c, rested: true } : c),
            },
            [opponentId]: { ...current.players[opponentId],
              battleArea: current.players[opponentId].battleArea.flatMap(c => c.card.instanceId !== target.card.instanceId ? [c]
                : knockedOut ? [] : [{ ...c, hpCards: c.hpCards.slice(0, getCookieEffectiveHp(c) - damage), publicHp: getCookieEffectiveHp(c) - damage }]),
              breakArea: knockedOut ? [...current.players[opponentId].breakArea, target.card] : current.players[opponentId].breakArea,
            },
          } }
          const effects = attacker.card.attackEffects ?? []
          const effect = effects.length === 1 ? effects[0] : undefined
          let projectedThen = false
          if (!knockedOut && effect?.kind === 'damage' && Number.isInteger(effect.amount) && effect.amount > 0 &&
            effect.target.side === 'opponent' && effect.target.attackTargetOnly === true &&
            effect.target.min === 1 && effect.target.max === 1 &&
            !effect.selectionAsCost &&
            (!effect.condition || effect.condition.kind === 'battle-area-has-keyword') &&
            target.card.skill?.battleOpponentAttackEffectPrevention?.level !== getCookieEffectiveLevel(attacker)) {
            // Bind attackTargetOnly to this original recipient. HP counts and
            // the already rested attackers reflect the preceding public damage.
            const context = { sourcePlayerId: playerId, sourceInstanceId: attacker.card.instanceId }
            const effectState: GameState = { ...next, pendingBattle: {
              attackerPlayerId: playerId, defenderPlayerId: opponentId,
              attackerInstanceId: attacker.card.instanceId, targetInstanceId: target.card.instanceId,
              declaredDamage: damage, remainingDamage: 0, stage: 'attack-effect', trapUsed: false,
              revealedHpCard: null, preventKnockoutTargetIds: [], faintedColors: [],
              attackEffects: effects, attackEffectIndex: 0,
            } }
            if (isEffectConditionMet(effectState, context, effect) &&
              getEffectTargetCandidates(effectState, context, effect.target).some(c => c.card.instanceId === target.card.instanceId)) {
              projectedThen = true
              const remainingHp = getCookieEffectiveHp(target) - damage
              const extra = Math.min(remainingHp, Math.max(0, getPublicEffectDamageByTarget(
                effectState, playerId, context, effect, [target.card.instanceId],
              )?.get(target.card.instanceId) ?? 0))
              damage += extra
              knockedOut = extra > 0 && extra === remainingHp
              next = { ...next, players: { ...next.players, [opponentId]: { ...next.players[opponentId],
                battleArea: next.players[opponentId].battleArea.flatMap(c => c.card.instanceId !== target.card.instanceId ? [c]
                  : knockedOut ? [] : [{ ...c, hpCards: c.hpCards.slice(0, remainingHp - extra), publicHp: remainingHp - extra }]),
                breakArea: knockedOut ? [...next.players[opponentId].breakArea, target.card] : next.players[opponentId].breakArea,
              } } }
            }
          }
          // Ordinary damage is already scored by the existing target/risk model.
          // Allocation only compares knockout opportunity; equal knockouts must
          // not reward a more fragile sequence merely for removing more HP.
          return { state: next, damage, value: knockedOut ? 80 + getCookieEffectiveLevel(target) * 20 : 0, projectedThen }
        }
        // A veto for yellow's extra reward only: do not execute or value this
        // selectable Then, but avoid rewarding a later attack for a knockout
        // already available to the first attack. Paid/multi-step Then programs
        // and unknown conditions are not treated as free damage.
        const hasKnownFreeThenKnockout = (afterNormal: GameState, attack: AttackCommand): boolean => {
          const attacker = afterNormal.players[playerId].battleArea.find(c => c.card.instanceId === attack.attackerInstanceId)
          const originalTarget = afterNormal.players[opponentId].battleArea.find(c => c.card.instanceId === attack.targetInstanceId)
          const effects = attacker?.card.attackEffects ?? [], effect = effects.length === 1 ? effects[0] : undefined
          if (!attacker || !originalTarget || effect?.kind !== 'damage' || !Number.isInteger(effect.amount) || effect.amount <= 0 ||
            Object.entries(effect).some(([key, value]) => value !== undefined && !['kind', 'amount', 'target', 'condition'].includes(key)) ||
            effect.target.side !== 'opponent' || effect.target.max !== 1 ||
            Object.entries(effect.target).some(([key, value]) => value !== undefined && !['side', 'min', 'max', 'attackTargetOnly', 'excludeAttackTarget', 'energyColor', 'keyword', 'minLevel', 'maxLevel'].includes(key)) ||
            originalTarget.card.skill?.battleOpponentAttackEffectPrevention?.level === getCookieEffectiveLevel(attacker)) return false
          const context = { sourcePlayerId: playerId, sourceInstanceId: attacker.card.instanceId }
          const effectState: GameState = { ...afterNormal, pendingBattle: {
            attackerPlayerId: playerId, defenderPlayerId: opponentId,
            attackerInstanceId: attack.attackerInstanceId, targetInstanceId: attack.targetInstanceId,
            declaredDamage: 0, remainingDamage: 0, stage: 'attack-effect', trapUsed: false,
            revealedHpCard: null, preventKnockoutTargetIds: [], faintedColors: [], attackEffects: effects, attackEffectIndex: 0,
          } }
          if (effect.condition) {
            // These two rule predicates inspect only public battle cards and
            // can bind excludeSource to this known attacker. The generic view
            // assessor intentionally leaves an unbound source unknown.
            const publicBattleCondition = effect.condition.kind === 'battle-area-has-color' || effect.condition.kind === 'battle-area-has-keyword'
            if (publicBattleCondition ? !isEffectConditionMet(effectState, context, effect)
              : assessPublicCondition(createPlayerView(effectState, playerId), effect.condition, attacker.card.instanceId).state !== 'met') return false
          }
          return getEffectTargetCandidates(effectState, context, effect.target).some(target => {
            const damage = getPublicEffectDamageByTarget(effectState, playerId, context, effect, [target.card.instanceId])?.get(target.card.instanceId) ?? 0
            return damage >= getCookieEffectiveHp(target) && getCookieEffectiveHp(target) > 0
          })
        }
        const bestRemaining = (current: GameState, depth: number): Potential => {
          const breakLimit = getBreakAreaLevel(current, opponentId) >= 10
          if (options.shouldStop?.()) { truncated = true; return { value: 0, attacks: 0, breakLimit } }
          if (breakLimit || depth >= 3 || !current.players[opponentId].battleArea.length) return { value: 0, attacks: 0, breakLimit }
          const key = JSON.stringify([
            current.players[playerId].battleArea.map(c => [c.card.instanceId, c.rested]),
            current.players[playerId].supportArea.map(s => [s.card.instanceId, s.rested]),
            current.players[opponentId].battleArea.map(c => [c.card.instanceId, c.hpCards.length]),
            getBreakAreaLevel(current, opponentId),
          ])
          const found = memo.get(key)
          if (found) return found
          if (++nodes > (options.nodeBudget ?? 256)) { truncated = true; return { value: 0, attacks: 0, breakLimit: false } }
          let best: Potential = { value: 0, attacks: 0, breakLimit: false }
          for (const attack of attackCommands(current, playerId)) {
            const next = applyNormalPotential(current, attack)
            const rest = bestRemaining(next.state, depth + 1)
            const result = { value: next.value + rest.value, attacks: 1 + rest.attacks, breakLimit: rest.breakLimit }
            if ((result.breakLimit && !best.breakLimit) || (result.breakLimit === best.breakLimit &&
              (result.value > best.value || (result.value === best.value && result.attacks > best.attacks)))) best = result
            if (truncated) break
          }
          memo.set(key, best)
          return best
        }
        const results = []
        for (const attack of initial) {
          if (options.shouldStop?.()) { truncated = true; break }
          const first = applyNormalPotential(publicState, attack)
          const firstBreakLimit = getBreakAreaLevel(first.state, opponentId) >= 10
          const rest = bestRemaining(first.state, 1)
          const firstKnockout = first.value > 0 || (!truncated && rewardYellow && !first.projectedThen && hasKnownFreeThenKnockout(first.state, attack))
          results.push({
            key: commandKey(attack),
            value: first.value + rest.value,
            continuationValue: rest.value,
            firstKnockout,
            firstBreakLimit,
            attacks: 1 + rest.attacks,
            breakLimit: firstBreakLimit || rest.breakLimit,
          })
          if (truncated) break
        }
        const hasImmediateBreakLimit = Boolean(options.rewardGeneralContinuation) && results.some(r => r.firstBreakLimit)
        const hasBreakLimit = results.some(r => r.breakLimit)
        const selfBreak = getBreakAreaLevel(publicState, playerId)
        const hasImmediateKo = results.some(r => r.firstKnockout)
        const best = Math.max(...results.filter(r =>
          hasImmediateBreakLimit ? r.firstBreakLimit : (!hasBreakLimit || r.breakLimit),
        ).map(r => r.value))
        cache.set(playerId, truncated || !results.some(r => r.attacks >= 2) ? null
          : new Map(results.map(r => [r.key, hasImmediateBreakLimit
              ? (r.firstBreakLimit ? Math.max(-240, Math.min(0, r.value - best)) : -MISSED_BREAK_LIMIT_PENALTY)
              : hasBreakLimit && !r.breakLimit
                ? -MISSED_BREAK_LIMIT_PENALTY
                : Math.max(-240, Math.min(0, r.value - best)) +
                // Attack declarations stop the beam at the real response window.
                // Value a payable later knockout once, so a nonlethal first attack
                // can compete with drawing or deploying instead. This remains a
                // public conditional forecast, with no unknown FLIP settlement.
                // Yellow only bridges a nonlethal first attack; the ordinary model
                // already values an immediate knockout. Keep green unchanged.
                (rewardGreen || (rewardYellow && !r.firstKnockout)
                  ? Math.min(120, r.continuationValue)
                  : options.rewardGeneralContinuation && !r.firstKnockout && !(selfBreak >= 7 && hasImmediateKo && !hasBreakLimit)
                    ? Math.min(80, Math.round(r.continuationValue * 0.6))
                    : 0)])))
      }
    }
    const amount = cache.get(playerId)?.get(commandKey(command)) ?? 0
    return amount === 0 ? null : { id: 'attack-allocation' as const, amount,
      detail: `公開普通傷害與單段原攻擊對象Then的條件式擊倒分配：優先保留可達Break上限的順序；${options.rewardYellowContinuation && hasKnownColorComposition(state, playerId, 'yellow') ? '黃色' : '綠色'}Lv.5另評估可支付的後續擊倒機會，未結算未知FLIP／陷阱／其他Then。` }
  }
}
