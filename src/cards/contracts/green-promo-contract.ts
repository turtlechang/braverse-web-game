import type { GameCard } from '../../game/types'

const canonical = (value: unknown): string => JSON.stringify(value, (_key, entry) =>
  entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([a],[b])=>a.localeCompare(b))) : entry)

/** Original-image expectations for the three green promo additions. */
export const auditGreenPromoRuntime = (id: string, card: GameCard | null): string[] => {
  if (id === 'P-104') {
    if (card?.type !== 'cookie' || !card.skill) return ['P-104 printed Cookie skill missing']
    const skill = card.skill
    return canonical(skill.effects) === canonical([{kind:'battle-to-support',
      target:{side:'self',min:0,max:1,maxLevel:2,excludeSource:true,excludeCardId:'P-104'},rested:true}]) &&
      skill.fromSupportArea === true && skill.trigger === 'on-play' && card.keywords?.includes('arena')
      ? [] : ['P-104 printed card-number exclusion, support origin or Arena badge missing']
  }
  if (!['P-167','P-168','P-177'].includes(id)) return []
  if (card?.type !== 'cookie' || !card.skill) return ['green promo Cookie skill missing']
  const skill = card.skill
  const expected = id === 'P-167'
    ? { effects:[{kind:'support-to-battle',amount:1,energyColor:'green'}],
      attack:[{kind:'draw-up-to',max:1,condition:{kind:'cookie-played-from-support-this-turn'}}],cost:{energy:{},discardHand:0} }
    : id === 'P-168'
      ? {effects:[{kind:'gain-hp',amount:1,target:{side:'self',min:1,max:1,sourceOnly:true}}],attack:[],cost:{energy:{},discardHand:0}}
      : {effects:[{kind:'support-to-trash',side:'opponent',amount:1,optional:true,restedOnly:true,
        condition:{kind:'opponent-support-count-at-least',count:7}}],
        attack:[{kind:'support-to-hand',amount:1,optional:true}],cost:{energy:{},discardHand:1}}
  const errors: string[] = []
  if (canonical(skill.effects)!==canonical(expected.effects) || canonical(card.attackEffects??[])!==canonical(expected.attack)) errors.push('green promo printed effect/Then constraints missing or changed')
  if (canonical(skill.cost)!==canonical(expected.cost)) errors.push('green promo printed payment/cost mismatch')
  if (skill.trigger!=='on-play' || Boolean(skill.fromSupportArea)!==(id!=='P-167') || skill.restSource || skill.oncePerTurn || skill.yourTurn || skill.oncePerGame || skill.faint || skill.endPhase || skill.afterDamage ||
      (id==='P-177' && !skill.effectConditionsAtResolution)) errors.push('green promo origin/timing constraints missing or changed')
  return errors
}
