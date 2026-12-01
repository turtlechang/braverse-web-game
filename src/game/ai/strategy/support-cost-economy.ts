import { selectEnergyPayment } from '../../energy'
import type { PlayerView } from '../../player-view'
import { extractCardCapabilities } from './capability-extractor'
import { assessPublicCondition } from './public-condition'

/** Relative retention cost only; printed affordability is not a legal attack forecast. */
const lostSupportOptions = (before: PlayerView, after: PlayerView): number => {
  const futureSupports = (view: PlayerView) => view.self.supportArea.map(support => ({ ...support, rested: false }))
  let loss = 0
  for (const cookie of before.self.battleArea) {
    const cost = cookie.card.attackEnergyCost ?? { neutral: cookie.card.attackCost }
    if (!cookie.rested && selectEnergyPayment(cost, before.self.supportArea) &&
        !selectEnergyPayment(cost, after.self.supportArea)) {
      loss += 120 + cookie.card.attack * 20
    }
    if (selectEnergyPayment(cost, futureSupports(before)) &&
        !selectEnergyPayment(cost, futureSupports(after))) loss += 50
    const seen = new Set<string>()
    for (const capability of extractCardCapabilities(cookie.card).capabilities) {
      if (capability.kind !== 'conditional-payoff' || !capability.condition ||
          !capability.conditionKinds.some(kind => kind.startsWith('support-'))) continue
      const key = JSON.stringify(capability.condition)
      if (seen.has(key)) continue
      seen.add(key)
      if (assessPublicCondition(before, capability.condition).state === 'met' &&
          assessPublicCondition(after, capability.condition).state === 'unmet') loss += 100
    }
  }
  return loss
}

/**
 * Compare whole support-cost sets, preserving active energy and public engine
 * gates. Only legal candidate IDs supplied by the caller may be returned.
 * At most 512 sets are evaluated; stable retention ordering is the fallback.
 */
export const chooseSupportCostIds = (
  view: PlayerView,
  candidateIds: readonly string[],
  count: number,
  retention: (id: string) => number,
): string[] | null => {
  const supports = new Set(view.self.supportArea.map(support => support.card.instanceId))
  if (candidateIds.some(id => !supports.has(id))) return null
  const ordered = [...new Set(candidateIds)].sort((a, b) => retention(a) - retention(b) || a.localeCompare(b))
  const required = Math.min(Math.max(0, count), ordered.length)
  if (required === 0) return []
  let best = ordered.slice(0, required)
  const value = (ids: string[]) => {
    const removed = new Set(ids)
    const after = { ...view, self: { ...view.self, supportArea: view.self.supportArea.filter(s => !removed.has(s.card.instanceId)) } }
    return ids.reduce((sum, id) => sum + retention(id), 0) + lostSupportOptions(view, after)
  }
  let bestValue = value(best)
  let evaluated = 0
  const visit = (start: number, chosen: string[]) => {
    if (evaluated >= 512) return
    if (chosen.length === required) {
      evaluated++
      const score = value(chosen)
      const key = [...chosen].sort().join('|')
      if (score < bestValue || (score === bestValue && key < [...best].sort().join('|'))) {
        best = [...chosen]; bestValue = score
      }
      return
    }
    for (let index = start; index <= ordered.length - (required - chosen.length) && evaluated < 512; index++) {
      visit(index + 1, [...chosen, ordered[index]])
    }
  }
  visit(0, [])
  return best.sort((a, b) => retention(a) - retention(b) || a.localeCompare(b))
}
