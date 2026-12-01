import type {
  AbilityCost,
  CardEffect,
  EnergyCost,
  TrapAbility,
} from '../../game'
import type { OfficialCardRecord } from '../types'
import { getDeckAdditionTrap } from '../bs12-deck-addition-effects'
import {
  isOptionalDraw,
  parseAbilityCost,
  parseSimpleDraw,
  parseTarget,
  stripEffectText,
} from './parsing-helpers'

const parseTrapCondition = (
  text: string,
): TrapAbility['condition'] | undefined => {
  const breakLevel = text.match(/break area is LV\.(\d+) or higher/i)
  if (breakLevel) {
    return {
      kind: 'break-level-at-least',
      level: Number(breakLevel[1]),
    }
  }

  const attackThreshold = text.match(
    /opponent's Cookies? attacks? more than (\d+) damage/i,
  )
  if (attackThreshold) {
    return {
      kind: 'attacker-attack-more-than',
      amount: Number(attackThreshold[1]),
    }
  }

  const selfHpEquals = text.match(/If\s+1\s+of\s+your\s+Cookies\s+has\s+(\d+)\s+HP/i)
  if (selfHpEquals) {
    return {
      kind: 'self-cookie-hp-equals',
      amount: Number(selfHpEquals[1]),
    }
  }

  const trashCountMatch = text.match(/(\d+)\s+cards?\s+or\s+more\s+in\s+your\s+trash/i)
  if (trashCountMatch) {
    return {
      kind: 'opponent-trash-count-at-least',
      count: Number(trashCountMatch[1]),
    }
  }

  const faintedColor = text.match(
    /(?:any|if\s+\d+)\s+of\s+your\s+\{([RYGBPK])\}\s+Cookies?\s+(?:fainted|faints)/i,
  )
  const colors = {
    R: 'red',
    Y: 'yellow',
    G: 'green',
    B: 'blue',
    P: 'purple',
    K: 'black',
  } as const
  const color = faintedColor
    ? colors[faintedColor[1] as keyof typeof colors]
    : undefined

  return color
    ? {
        kind: 'friendly-color-fainted-this-battle',
        color,
      }
    : undefined
}

export const convertOfficialTrapAbility = (
  card: OfficialCardRecord,
): TrapAbility | undefined => {
  const deckAddition = getDeckAdditionTrap(card)
  if (deckAddition) return deckAddition
  if (card.type !== 'trap' || !(card.skill.text ?? card.attackText)) {
    return undefined
  }

  const text = card.skill.text ?? card.attackText!
  const condition = parseTrapCondition(text)
  const target = parseTarget(text)
  const effects: CardEffect[] = []
  const attackDecrease = text.match(
    /deals?\s+-(\d+)\s+attack damage/i,
  )
  const damage = text.match(/receives?\s+(\d+)\s+damage/i)
  const preventKnockout = /HP cannot reach 0 during this battle/i.test(text)
  const supportToTrash = text.match(
    /place\s+(\d+)\s+card(?:s)?\s+from your support area (?:in|into) the trash/i,
  )
  const deckToRestedSupport = text.match(
    /take the top card from your deck and place it in your support area as rested/i,
  )
  const supportToHand = text.match(
    /return (\d+) card(?:s)? from your support area to your hand/i,
  )
  const handToSupport = text.match(
    /place (\d+) card(?:s)? from your hand into your support area as rested/i,
  )
  const afterThen = text.split(/then/i).pop() ?? ''
  const strippedAfterThen = stripEffectText(afterThen).replace(
    /^[^A-Za-z]+/,
    '',
  )
  const trapDrawAmount = parseSimpleDraw(strippedAfterThen)
  const redirectAttack =
    /Redirect your opponent's attack to a different Cookie of your own/i.test(text)
  const setActive = text.match(
    /set\s+(?:up to\s+)?(\d+)\s+of\s+card\s+from\s+your\s+support\s+area\s+as\s+active/i,
  )

  if (supportToHand) {
    effects.push({
      kind: 'support-to-hand',
      amount: Number(supportToHand[1]),
      optional: true,
    })
  }

  if (handToSupport) {
    effects.push({
      kind: 'hand-to-support',
      amount: Number(handToSupport[1]),
      rested: true,
    })
  }

  if (attackDecrease && target) {
    effects.push({
      kind: 'modify-attack',
      amount: -Number(attackDecrease[1]),
      duration: 'this-turn',
      target,
    })
  }

  if (damage && target) {
    effects.push({
      kind: 'damage',
      amount: Number(damage[1]),
      target,
    })
  }

  if (preventKnockout && target) {
    effects.push({
      kind: 'prevent-knockout',
      target,
    })
  }

  if (redirectAttack) {
    effects.push({
      kind: 'redirect-attack',
      target: { side: 'self', min: 1, max: 1, excludeAttackTarget: true },
    })
  }

  if (supportToTrash) {
    effects.push({
      kind: 'support-to-trash',
      amount: Number(supportToTrash[1]),
    })
  }

  if (trapDrawAmount !== null) {
    effects.push(
      isOptionalDraw(strippedAfterThen)
        ? { kind: 'draw-up-to', max: trapDrawAmount }
        : { kind: 'draw', amount: trapDrawAmount },
    )
  }

  const trapDrawUpToAndDiscard = text.match(
    /draw\s+up\s+to\s+(\d+)\s+card(?:s)?\s+from\s+your\s+deck\s+and\s+discard\s+(\d+)\s+card(?:s)?\s+from\s+your\s+hand/i,
  )
  if (trapDrawUpToAndDiscard && effects.length === 0) {
    effects.push(
      { kind: 'draw-up-to', max: Number(trapDrawUpToAndDiscard[1]) },
      { kind: 'discard-hand', count: Number(trapDrawUpToAndDiscard[2]) },
    )
  }

  const battleToTrash = text.match(
    /Place\s+(\d+)\s+of\s+your\s+opponent['']s\s+(?:LV\.(\d+)(?:\s+or\s+lower)?\s+)?Cookies?\s+(?:whose\s+remaining\s+HP\s+is\s+\d+\s+or\s+less\s+)?(?:from\s+their\s+battle\s+area\s+)?into\s+the\s+trash/i,
  )
  if (battleToTrash) {
    const trapHpMatch = text.match(/remaining HP is (\d+) or less/i)
    effects.push({
      kind: 'field-to-trash',
      target: {
        side: 'opponent',
        min: Number(battleToTrash[1]),
        max: Number(battleToTrash[1]),
        ...(battleToTrash[2]
          ? { maxLevel: Number(battleToTrash[2]) }
          : {}),
        ...(trapHpMatch ? { remainingHp: Number(trapHpMatch[1]) } : {}),
      },
    } satisfies CardEffect as CardEffect)
  }

  if (deckToRestedSupport) {
    effects.push({
      kind: 'deck-to-support',
      amount: 1,
      rested: true,
    })
  }

  const gainHp = text.match(/gains?\s+\+(\d+)\s+HP/i)
  if (gainHp && target) {
    effects.push({
      kind: 'gain-hp',
      amount: Number(gainHp[1]),
      target,
    })
  }

  if (setActive) {
    effects.push({
      kind: 'set-active',
      supportCount: Number(setActive[1]),
    })
  }

  const exactTrapEffects: Partial<
    Record<
      string,
      {
        effects: CardEffect[]
        cost?: AbilityCost
        sourceEnergy?: EnergyCost
        alternativeCosts?: AbilityCost[]
        conditionalCost?: TrapAbility['conditionalCost']
        condition?: TrapAbility['condition']
        ignoreParsedCondition?: boolean
      }
    >
  > = {
    // ST10-017 Inside the Clock Tower: the optional opponent attack reduction
    // resolves before the independent top-three deck-to-trash Then.
    'ST10-017': {
      cost: { energy: { purple: 2 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'deck-to-trash',
          amount: 3,
          side: 'self',
          selectableAmount: { min: 0, max: 3 },
        },
      ],
    },
    // ST10-018 Reunion of Star and Moon: recover a purple LV.3 Cookie only
    // after the optional opponent attack reduction resolves.
    'ST10-018': {
      cost: { energy: { purple: 3 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'trash-to-hand',
          max: 1,
          energyColor: 'purple',
          cookieOnly: true,
          minLevel: 3,
          maxLevel: 3,
        },
      ],
    },
    // ST9-017 Revelation of the Seas: the printed hand-size condition gates
    // only the optional draw after the opponent-Cookie attack reduction.
    'ST9-017': {
      cost: { energy: { blue: 3 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -3,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'draw-up-to',
          max: 2,
          condition: { kind: 'hand-count-at-most', count: 3 },
        },
      ],
    },
    // ST9-018 Tower of Frozen Waves: its discard is an optional Then payment;
    // the additional reduction must remain bound to the first selected Cookie.
    'ST9-018': {
      cost: { energy: { blue: 1 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'optional-cost-attack',
          resolution: 'ability',
          cost: { energy: {}, discardHand: 1 },
          effectText: card.skill.text ?? '',
          effects: [{
            kind: 'modify-attack',
            amount: -1,
            duration: 'this-turn',
            target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
          }],
        },
      ],
    },
    // ST9-019 Curse of the Seas: the discard payment gates an independent
    // optional 1-damage target that must still have at least two HP remaining.
    'ST9-019': {
      cost: { energy: { blue: 1 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'optional-cost-attack',
          resolution: 'ability',
          cost: { energy: {}, discardHand: 2 },
          effectText: card.skill.text ?? '',
          effects: [{
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1, minRemainingHp: 2 },
          }],
        },
      ],
    },
    // ST8-019 Bad Omen: the second attack reduction applies only to the Cookie
    // selected for the first reduction, and only while Support counts match.
    'ST8-019': {
      cost: { energy: { green: 2 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [{
        kind: 'modify-attack',
        amount: -2,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
        thenEffects: [{
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
          condition: { kind: 'support-count-equal' },
        }],
      }],
    },
    // ST8-017 Hindering Darkness: the optional attack reduction resolves first;
    // only the following optional draw checks whether both support areas match.
    'ST8-017': {
      cost: { energy: { green: 2 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [
        { kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'draw-up-to', max: 1, condition: { kind: 'support-count-equal' } },
      ],
    },
    'ST7-018': {cost:{energy:{yellow:2},discardHand:0},ignoreParsedCondition:true,effects:[{kind:'gain-hp',amount:1,target:{side:'self',min:0,max:2,allMatching:true}}]},
    'ST7-017': {cost:{energy:{yellow:1},discardHand:0},ignoreParsedCondition:true,effects:[{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1},thenEffects:[{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1,previousEffectTargetOnly:true},condition:{kind:'break-level-at-least',level:4}}]}]},
    'ST6-017': {cost:{energy:{red:2},discardHand:0},ignoreParsedCondition:true,effects:[{kind:'modify-attack',amount:-2,duration:'this-turn',target:{side:'opponent',min:0,max:1},thenEffects:[{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1,previousEffectTargetOnly:true},condition:{kind:'battle-area-remaining-hp-count-at-least',side:'self',remainingHp:1,count:1}}]}]},
    'ST6-018': {cost:{energy:{red:1},discardHand:0},ignoreParsedCondition:true,effects:[{kind:'modify-damage-received',amount:-1,duration:'this-turn',damageType:'attack',target:{side:'self',min:0,max:1}}]},
    'ST6-019': {cost:{energy:{red:1},discardHand:0},ignoreParsedCondition:true,effects:[{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1}},{kind:'draw-up-to',max:1,condition:{kind:'battle-area-remaining-hp-count-at-least',side:'self',remainingHp:1,count:1}}]},
    'BS12-106': { cost: { energy: { black: 2 }, discardHand: 0 }, ignoreParsedCondition: true, effects: [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
      { kind: 'optional-cost-attack', resolution: 'ability', cost: { energy: {}, discardHand: 1 }, effectText: card.skill.text ?? '',
        effects: [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, keyword: 'arena', hasSpecialPlay: true }] }] },
    'BS12-105': {
      cost: { energy: { black: 1 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'battle-area-has-color', side: 'self', color: 'black', keyword: 'arena' } }],
    },
    'BS12-066': {
      cost: { energy: { blue: 1 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [{ kind: 'reveal-bottom-deck', requireCard: true,
        match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true,
        effects: [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } }] }],
    },
    'BS12-086': {
      cost: { energy: { purple: 1 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [{ kind: 'modify-attack', amount: 2, duration: 'own-next-turn', target: { side: 'self', min: 0, max: 1, blockerOnly: true } }],
    },
    'BS12-087': {
      cost: { energy: { purple: 2 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 },
        thenEffects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
          condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 10 } }] }],
    },
    'BS12-065': {
      cost: { energy: { blue: 1 }, discardHand: 0 },
      effects: [
        { kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'optional-cost-attack', resolution: 'ability',
          cost: { energy: {}, discardHand: 1, discardHandType: 'cookie', discardHandLevel: 2,
            discardHandKeyword: 'arena', handCostDestination: 'deck-bottom' },
          effectText: 'Then, <reveal 1 LV.2 【Arena】 Cookie from your hand and place it on the bottom of your deck.> Draw up to 1 card from your deck.',
          effects: [{ kind: 'draw-up-to', max: 1 }] },
      ],
    },
    'BS12-047': {
      cost: { energy: { green: 2 }, discardHand: 0 },
      ignoreParsedCondition: true,
      effects: [
        { kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'draw-up-to', max: 1, condition: { kind: 'support-count-at-least', count: 7 } },
      ],
    },
    'BS12-049': {
      cost: { energy: { green: 1 }, discardHand: 0 },
      effects: [
        { kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'optional-cost-attack', resolution: 'ability', cost: { energy: {}, discardHand: 0, supportToHand: 1, supportToHandKeyword: 'arena' },
          effectText: 'Then, <return 1 【Arena】 card from your support area to your hand.> Draw up to 1 card from your deck.',
          effects: [{ kind: 'draw-up-to', max: 1 }],
        },
      ],
    },
    'BS12-009': {
      cost: { energy: { red: 1 }, discardHand: 0, battleCookiePosition: { count: 2, position: 'rested', keyword: 'arena' } },
      effects: [{ kind: 'modify-attack', amount: -3, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } }],
    },
    'BS12-027': {
      cost: { energy: { yellow: 1 }, discardHand: 0 },
      conditionalCost: {
        condition: { kind: 'break-area-card-count-at-least', count: 4, color: 'yellow', keyword: 'arena' },
        cost: { energy: {}, discardHand: 0 },
      },
      effects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } }],
    },
    'BS12-029': {
      cost: { energy: { yellow: 2 }, discardHand: 0 },
      effects: [
        { kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'draw-up-to', max: 1, condition: { kind: 'break-area-card-count-at-least', side: 'self', count: 4, color: 'yellow', keyword: 'arena' } },
      ],
    },
    'BS12-010': {
      cost: { energy: { red: 1 }, discardHand: 0 },
      effects: [
        { kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'optional-cost-attack', resolution: 'ability',
          cost: { energy: {}, discardHand: 0, battleCookiePosition: { count: 2, position: 'rested', keyword: 'arena' } },
          effectText: 'Then, <set 2 【Arena】 Cookies in your battle area as rested.> Draw up to 1 card from your deck, and that Cookie deals an additional -1 attack damage.',
          effects: [{ kind: 'draw-up-to', max: 1 },
            { kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true } }],
        },
      ],
    },
    'P-036': {
      cost: { energy: { red: 3 } },
      effects: [
        { kind: 'damage-all', amount: 1, side: 'self' },
        { kind: 'damage-all', amount: 1, side: 'opponent' },
      ],
    },
    'BS10-013': {
      effects: [
        { kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1, minRemainingHp: 2 } },
      ],
    },
    'BS10-014': {
      cost: { energy: { red: 1 }, discardHand: 0 },
      conditionalCost: {
        condition: { kind: 'friendly-cookie-fainted-this-battle' },
        cost: { energy: {}, discardHand: 0 },
      },
      effects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } }],
    },
    'BS10-015': {
      // The discard is the optional Then payment, not part of the initial
      // trap activation cost. Keep it in the effect chain and pay only 3R.
      cost: { energy: { red: 3 }, discardHand: 0 },
      effects: [
        { kind: 'modify-attack', amount: -3, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'discard-hand', count: 1 },
        { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
      ],
    },
    // BS11-010 Flame's Protection：第一段攻擊傷害下降後，Then 的 N 是
    // 可選支援區付款；付款後才檢查 Fire Spirit 或 Ancient 條件，第二段
    // 另選至多一張對手 Cookie，不能共用第一段目標或降成無條件傷害。
    'BS11-010': {
      cost: { energy: { red: 1 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'optional-cost-attack',
          resolution: 'ability',
          payBeforeCondition: true,
          cost: { energy: { neutral: 1 }, discardHand: 0 },
          effectText: "Then, <{N}> if there is a [Fire Spirit Cookie] or 【Ancient】 Cookie in your battle area, select up to 1 of your opponent's Cookies. That Cookie receives 1 damage.",
          effects: [{
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
            condition: {
              kind: 'any-of',
              conditions: [
                {
                  kind: 'battle-area-has-named-cookie',
                  side: 'self',
                  name: 'Fire Spirit Cookie',
                },
                {
                  kind: 'battle-area-has-keyword',
                  side: 'self',
                  keyword: 'ancient',
                },
              ],
            },
          }],
        },
      ],
    },
    // BS11-063 Sea's Protection：第一段選填減傷後，只有己方有 Sea Fairy
    // Cookie 或 Ancient Cookie 才接續抽最多 1 張；063@1 沿用 baseCardNumber。
    'BS11-063': {
      cost: { energy: { blue: 1 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'draw-up-to',
          max: 1,
          condition: {
            kind: 'any-of',
            conditions: [
              {
                kind: 'battle-area-has-named-cookie',
                side: 'self',
                name: 'Sea Fairy Cookie',
              },
              {
                kind: 'battle-area-has-keyword',
                side: 'self',
                keyword: 'ancient',
              },
            ],
          },
        },
      ],
    },
    // BS11-082 Moonlight's Protection：先讓至多一張對手 Cookie 本回合
    // 攻擊傷害 -1；己方有 Moonlight 或 Ancient 時，再由對手選 1 張手牌
    // 放入棄牌區。082@1 由 baseCardNumber 共用此契約。
    'BS11-082': {
      cost: { energy: { purple: 1 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'opponent-discard-hand',
          count: 1,
          destination: 'trash',
          condition: {
            kind: 'any-of',
            conditions: [
              {
                kind: 'battle-area-has-named-cookie',
                side: 'self',
                name: 'Moonlight Cookie',
              },
              {
                kind: 'battle-area-has-keyword',
                side: 'self',
                keyword: 'ancient',
              },
            ],
          },
        },
      ],
    },
    // BS11-084 Freedom that Broke the Silence：先降低至多一張對手 Cookie
    // 的本回合攻擊傷害；Refresh 門檻只約束後續抽牌，不能阻止陷阱本身發動。
    'BS11-084': {
      cost: { energy: { purple: 1 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'draw-up-to',
          max: 1,
          condition: { kind: 'refreshed-during-game' },
        },
      ],
    },
    // BS11-106 World-reflecting Mirrors：卡面主費用是 1K，但己方戰鬥區有
    // LV.5 以上或具 Special Play 的 Cookie 時，啟動費用降為 0；效果仍是
    // 選填的對手 Cookie 本回合 -1 攻擊傷害。
    'BS11-106': {
      cost: { energy: { black: 1 }, discardHand: 0 },
      conditionalCost: {
        condition: { kind: 'battle-area-has-level-or-special-play-cookie' },
        cost: { energy: {}, discardHand: 0 },
      },
      effects: [{
        kind: 'modify-attack',
        amount: -1,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
      }],
    },
    // BS11-110 Draining Magic Circle：第一段固定 -1 後，只有己方戰鬥區
    // 有 LV.5 以上或具 Special Play 的 Cookie，才對同一目標再 -1。
    'BS11-110': {
      cost: { energy: { black: 1 }, discardHand: 0 },
      effects: [{
        kind: 'modify-attack',
        amount: -1,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
        thenEffects: [{
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
          condition: {
            kind: 'any-of',
            conditions: [
              { kind: 'battle-area-has-cookie-with-min-level', side: 'self', minLevel: 5 },
              { kind: 'battle-area-has-special-play-cookie', side: 'self' },
            ],
          },
        }],
      }],
    },
    // BS11-066 Milk Lake of Truth：1B 陷阱費用後，先套用選填的 -1
    // 攻擊傷害，再進入牌庫頂牌的頂／底放回決策。
    'BS11-066': {
      cost: { energy: { blue: 1 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'inspect-deck',
          lookCount: 1,
          pickCount: 0,
          restDestination: 'top-or-bottom',
          side: 'opponent',
        },
      ],
    },
    // BS11-013 Roaring Destruction：LV.3 且剩餘 HP 恰為 1 是陷阱
    // 發動條件，必須綁在 TrapAbility.condition，而不是只放在效果上。
    'BS11-013': {
      cost: { energy: { red: 1 }, discardHand: 0 },
      condition: {
        kind: 'battle-area-has-cookie-with-level-and-remaining-hp',
        minLevel: 3,
        maxLevel: 3,
        remainingHp: 1,
      },
      effects: [{
        kind: 'modify-attack',
        amount: -3,
        duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        }],
    },
    // BS11-027 Passion Escaping Paradise：先讓對手全體 Cookie 本回合
    // 攻擊傷害 -1，再選至多 1 張對手 Cookie，將其本回合攻擊費用增加 1N。
    // `increase` 不可省略，否則 runtime 會把 1N 當成取代原費用。
    'BS11-027': {
      cost: { energy: { yellow: 2 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-all-attack',
          amount: -1,
          duration: 'this-turn',
          side: 'opponent',
        },
        {
          kind: 'modify-attack-cost',
          target: { side: 'opponent', min: 0, max: 1 },
          energyCost: { neutral: 1 },
          operation: 'increase',
          duration: 'this-turn',
        },
      ],
    },
    // BS11-029 Life's Protection：初始 Y1 陷阱費用與 Then 的可選 N1
    // ability payment 分離；條件與前段減傷都保留在各自效果，不升格成
    // 陷阱發動門檻，也不把第二段錯綜成無條件回血。
    'BS11-029': {
      cost: { energy: { yellow: 1 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'optional-cost-attack',
          resolution: 'ability',
          payBeforeCondition: true,
          cost: { energy: { neutral: 1 }, discardHand: 0 },
          effectText:
            "Then, <{N}> if there is a [Millennial Tree Cookie] or 【Ancient】 Cookie in your battle area, select up to 1 of your Cookies. That Cookie gains +1 HP.",
          effects: [{
            kind: 'gain-hp',
            amount: 1,
            target: { side: 'self', min: 0, max: 1 },
            condition: {
              kind: 'any-of',
              conditions: [
                {
                  kind: 'battle-area-has-named-cookie',
                  side: 'self',
                  name: 'Millennial Tree Cookie',
                },
                {
                  kind: 'battle-area-has-keyword',
                  side: 'self',
                  keyword: 'ancient',
                },
              ],
            },
          }],
        },
      ],
    },
    // BS11-046 Awakened Apathy：初始 G2 後先 -2；支援區差距達 2 張時，
    // 付款／目標都不重開，Then 只對第一段同一目標再 -1。
    'BS11-046': {
      cost: { energy: { green: 2 }, discardHand: 0 },
      effects: [{
        kind: 'modify-attack',
        amount: -2,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
        thenEffects: [{
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
          condition: { kind: 'support-count-less-than-opponent', difference: 2 },
        }],
      }],
    },
    // BS11-048 Wind's Protection：第二段 1N 以 ability optional-cost
    // 結算，付款後才檢查 Wind Archer／Ancient，且對手只可選活躍支援卡。
    'BS11-048': {
      cost: { energy: { green: 1 }, discardHand: 0 },
      effects: [{
        kind: 'modify-attack',
        amount: -1,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
      }, {
          kind: 'optional-cost-attack',
          resolution: 'ability',
          payBeforeCondition: true,
          cost: { energy: { neutral: 1 }, discardHand: 0 },
          effectText: "Then, <{N}> if there is a [Wind Archer Cookie] or 【Ancient】 Cookie in your battle area, rest up to 1 card in your opponent's support area.",
          effects: [{
            kind: 'rest-support',
            side: 'opponent',
            amount: 1,
            activeOnly: true,
            optional: true,
            condition: {
              kind: 'any-of',
              conditions: [
                { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Wind Archer Cookie' },
                { kind: 'battle-area-has-keyword', side: 'self', keyword: 'ancient' },
              ],
            },
          }],
      }],
    },
    'BS10-062': {
      cost: { energy: { green: 2 }, discardHand: 0 },
      effects: [{ kind: 'support-to-hp', target: { side: 'self', min: 0, max: 1 }, energyColor: 'green', selectTarget: true, optional: true }],
    },
    'BS10-063': {
      cost: { energy: { green: 1 }, discardHand: 0 },
      condition: { kind: 'opponent-support-count-at-least', count: 7 },
      effects: [
        { kind: 'support-to-trash', amount: 1, side: 'self' },
        { kind: 'support-to-trash', amount: 1, side: 'opponent' },
      ],
    },
    'BS10-042': {
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
          thenEffects: [{
            kind: 'draw-up-to',
            max: 1,
            condition: { kind: 'break-level-at-least', level: 5 },
          }],
        },
      ],
    },
    'BS10-086': {
      effects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true }, condition: { kind: 'hand-count-at-least', count: 7 } }] }],
    },
    'BS10-038': {
      effects: [{
        kind: 'modify-attack',
        amount: -2,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
        thenEffects: [{
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
          condition: { kind: 'previous-effect-target-hp-above-original' },
        }],
      }],
    },
    'BS10-087': {
      effects: [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true }, condition: { kind: 'hand-count-at-least', count: 7 } }] }],
    },
    'BS10-090': {
      effects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'draw-up-to', max: 1, condition: { kind: 'hand-count-at-most', count: 2 } }] }],
    },
    'BS10-113': {
      effects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true }, condition: { kind: 'refreshed-during-game' } }] }],
    },
    'BS10-114': {
      effects: [{ kind: 'modify-attack', amount: -3, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'deck-to-trash', amount: 3, side: 'opponent' }] }],
    },
    'BS10-116': {
      effects: [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'field-to-trash', target: { side: 'opponent', min: 0, max: 1, keyword: 'beast' } }] }],
    },
    'BS8-023': {
      effects: [
        { kind: 'damage-all', amount: 1, side: 'either', sequential: true, minRemainingHp: 2,
          target: { side: 'either', min: 0, max: 4, minRemainingHp: 2 } },
      ],
    },
    'BS8-048': {
      cost: { energy: { yellow: 1 } },
      condition: { kind: 'break-level-at-least', level: 3 },
      effects: [
        {
          kind: 'trash-to-hand',
          max: 1,
          cardNames: [
            'Soul Jam: Light of Destruction',
            'Soul Jam: Light of Abundance',
          ],
        },
      ],
    },
    // BS9-045 Overtaken Other-Realm：先以實際 FLIP Cookie 支付陷阱代價，
    // 再選至多一張對手 Cookie -2 攻；選 0 仍會接續 Then 的抽牌選擇。
    'BS9-045': {
      cost: {
        energy: { yellow: 1 },
        discardHand: 2,
        discardHandType: 'cookie',
        discardHandHasFlip: true,
      },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        { kind: 'draw-up-to', max: 2 },
      ],
    },
    // BS9-046 Fragmented Soul：先讓至多一張攻擊中的對手 Cookie 本回合
    // -2 攻，Then 才回收至多一張有 FLIP 的 Cookie。選 0 前段目標仍要
    // 保留後段的可選回收決策。
    'BS9-046': {
      cost: { energy: { yellow: 2 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        { kind: 'trash-to-hand', max: 1, cookieOnly: true, hasFlip: true },
      ],
    },
    'BS8-123': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'trash-to-hand',
          max: 1,
          cardName: 'Soul Jam: Light of Resolution',
        },
      ],
    },
    // BS8-073 Noodle Cocoon：先令至多一張對手 Cookie 本回合 -1 攻，然後
    // 玩家可由支援區支付一點綠色能量；己方支援區張數較少時，才讓對手選
    // 一張活躍支援卡疲勞。付款不是陷阱來源供能。
    'BS8-073': {
      cost: { energy: { green: 1 } },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'optional-cost-attack',
          resolution: 'ability',
          cost: { energy: { green: 1 }, discardHand: 0 },
          effectText:
            "Then, <can be used as {G}.> If there are less cards in your support area than your opponent's support area, your opponent selects 1 active card from their support area. Rest that card.",
          effects: [
            {
              kind: 'opponent-rests-support',
              amount: 1,
              activeOnly: true,
              condition: {
                kind: 'support-count-less-than-opponent',
                difference: 1,
              },
            },
          ],
        },
      ],
    },
    'BS8-098': {
      cost: { energy: { blue: 2 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'optional-cost-attack',
          resolution: 'ability',
          cost: { energy: { blue: 1 }, discardHand: 0 },
          effectText:
            '接著，你可以支付 1 點藍色支援能量；若支付，且自己的手牌為 2 張或更少，則從牌庫抽最多 3 張牌。',
          effects: [{
            kind: 'draw-up-to',
            max: 3,
            condition: { kind: 'hand-count-at-most', count: 2 },
          }],
        },
      ],
    },
    // BS8-074 White Flour Fog：支援區至少少兩張時，啟動費用的綠色 1
    // 降為 0；條件不成立時仍必須支付原本的一點綠色能量。
    'BS8-074': {
      cost: { energy: { green: 1 } },
      conditionalCost: {
        condition: { kind: 'support-count-less-than-opponent', difference: 2 },
        cost: { energy: {} },
      },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
      ],
    },
    'BS8-124': {
      condition: { kind: 'trash-count-at-least', count: 15 },
      effects: [
        {
          kind: 'trash-to-hand',
          max: 1,
          energyColor: 'purple',
          cookieOnly: true,
        },
      ],
    },
    'BS3-046': {
      // 條件在戰鬥中延後判定：本次戰鬥有己方 {Y} LV.2 以上餅乾昏厥才發動。
      condition: {
        kind: 'friendly-color-fainted-this-battle',
        color: 'yellow',
        minLevel: 2,
      },
      effects: [
        {
          kind: 'break-to-battle',
          amount: 1,
          exactLevel: 1,
          energyColor: 'yellow',
        },
      ],
    },
    'BS2-050': {
      effects: [
        {
          kind: 'return-to-deck-bottom',
          target: { side: 'opponent', min: 0, max: 1, remainingHp: 3 },
        },
      ],
      cost: { energy: { blue: 3 }, discardHand: 1 },
    },
    'BS4-042': {
      cost: { energy: { yellow: 2 } },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'gain-hp',
          amount: 1,
          target: { side: 'self', min: 0, max: 1 },
        },
      ],
    },
    'BS4-064': {
      cost: { energy: { green: 2 } },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'trash-to-support',
          amount: 1,
          optional: true,
          energyColor: 'green',
          condition: { kind: 'support-color-count-at-least', color: 'green', count: 8 },
          rested: true,
        },
      ],
    },
    'BS2-079': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        { kind: 'trash-to-deck', max: 5, excludeFlip: true },
      ],
    },
    // BS2-014：先選擇是否將 LV.1 餅乾從自己的休息區返回手牌；只有
    // 實際選到卡牌（「If you did」）時，才再選一張手牌放入休息區。
    // 以 thenEffects 綁定兩段，避免略過第一段後錯誤執行第二段。
    'BS2-014': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'break-to-hand',
          amount: 1,
          minLevel: 1,
          maxLevel: 1,
          optional: true,
          thenEffects: [{ kind: 'hand-to-break', amount: 1 }],
        },
      ],
    },
    'BS3-021': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -3,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'damage',
          amount: 1,
          target: { side: 'self', min: 1, max: 1 },
        },
      ],
    },
    'BS3-022': {
      condition: {
        kind: 'break-level-at-least',
        level: 6,
      },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        },
      ],
    },
    'BS3-045': {
      effects: [
        {
          kind: 'damage-by-break-count',
          perCount: 1,
          exactBreakLevel: 3,
          target: { side: 'opponent', min: 0, max: 1 },
        },
      ],
    },
    'BS4-043': {
      effects: [
        {
          kind: 'damage-by-break-level-difference',
          target: { side: 'opponent', min: 0, max: 1 },
          condition: { kind: 'break-level-higher-than-opponent' },
        },
      ],
    },
    'BS4-065': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        { kind: 'deck-to-support', amount: 1, rested: true },
      ],
    },
    'BS4-109': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'inspect-deck',
          lookCount: 3,
          pickCount: 1,
          filterColor: 'purple',
          optionalPick: true,
          restDestination: 'trash',
        },
      ],
    },
    'BS3-069': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'support-to-trash',
          amount: 2,
        },
        {
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        },
      ],
    },
    'BS3-070': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 2 },
        },
        // 官方文字「if your support area contains 5 or more, draw up to 2
        // cards ... and discard 1 card」是單一個「若 X 則抽 N 張再棄 M 張」
        // 的複合子句，不是兩個各自獨立判斷條件的動作。過去拆成 draw-up-to
        // 與 discard-hand 兩個各掛同一條件的獨立效果，會被 playTrap 的
        // 陷阱效果迴圈連續呼叫 executeCardEffect（迴圈只在 pendingRevealTopDeck
        // 時才 break，pendingDrawUpTo 不會），導致 pendingDrawUpTo 與
        // pendingOpponentHandDiscard 在同一次結算裡就同時被設置，UI 只是
        // 剛好疊圖只顯示前者，玩家會覺得抽完牌後突然又跳出一個「無關」的
        // 棄牌視窗。改用 draw-up-to-then-discard（跟 BS3-088 同一種複合效果）
        // 才會走 resolveDrawUpTo 的 afterEffects 銜接流程，UI 才能正確顯示
        // 「步驟 1/2 → 2/2」的接續提示。
        {
          kind: 'draw-up-to-then-discard',
          max: 2,
          discardCount: 1,
          condition: { kind: 'support-count-at-least', count: 5 },
        },
      ],
    },
    'BS3-093': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'reveal-top-deck',
          match: { type: 'cookie', energyColor: 'blue', level: 2 },
          effects: [
            {
              kind: 'modify-attack',
              amount: -1,
              duration: 'this-turn',
              target: { side: 'opponent', min: 0, max: 1 },
            },
          ],
        },
      ],
    },
    'BS3-094': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'inspect-deck',
          lookCount: 3,
          pickCount: 0,
          restDestination: 'top',
        },
      ],
    },
    'BS3-117': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -3,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'field-to-trash',
          target: { side: 'opponent', min: 0, max: 1, remainingHp: 2 },
          condition: { kind: 'trash-count-at-least', count: 15 },
        } satisfies CardEffect as CardEffect,
      ],
    },
    'BS3-118': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        { kind: 'deck-to-trash', amount: 2, side: 'self' },
      ],
    },
    'P-031': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, minLevel: 3, maxLevel: 3 },
        },
        {
          kind: 'hp-to-trash',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1, minLevel: 3, maxLevel: 3 },
        },
      ],
    },
    'P-082': {
      cost: { energy: { yellow: 1, neutral: 1 } },
      alternativeCosts: [
        {
          energy: {},
          trashCookieToBreakArea: {
            count: 1,
            hp: 1,
            excludeFlip: true,
          },
        },
      ],
      effects: [
        {
          kind: 'gain-hp',
          amount: 2,
          target: { side: 'self', min: 1, max: 1 },
        },
        {
          kind: 'gain-hp',
          amount: 2,
          target: { side: 'opponent', min: 1, max: 1 },
        },
      ],
    },
    'P-029': {
      condition: { kind: 'friendly-cookie-fainted-this-battle' },
      effects: [
        {
          kind: 'trash-to-battle',
          amount: 1,
          energyColor: 'green',
        },
      ],
    },
    // BS5-021 Draconic Aura：<{R}> If there is a LV.3 Cookie in your battle
    // area, 選至多 2 張對手餅乾本回合攻擊 -1；Then 自 1 張己方餅乾的 HP 頂端
    // 回手至多 1 張卡。LV.3 條件是「發動門檻」（TrapCondition），不是個別
    // 效果的條件，條件不成立時整張陷阱不能發動。
    'BS5-021': {
      condition: { kind: 'battle-area-has-cookie-with-level', level: 3 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 2 },
        },
        {
          kind: 'hp-to-hand',
          amount: 1,
          target: { side: 'self', min: 0, max: 1 },
        },
      ],
    },
    // BS5-065 Petrification：<{G}{G}{G}> Select up to 1 of your opponent's
    // Cookies. This attack deals -2 attack damage this turn. Then, if there
    // are 7 cards or more in your support area, your opponent selects 1
    // active card from their support area. Rest that card. 無發動門檻（7 張
    // 支援區條件屬於 Then 子句，不是陷阱的 play 條件）；對手選擇橫置由
    // opponent-rests-support 效果通道處理。
    'BS5-065': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'opponent-rests-support',
          amount: 1,
          activeOnly: true,
          condition: { kind: 'support-count-at-least', count: 7 },
        },
      ],
    },
    'BS5-087': {
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'draw-up-to',
          max: 2,
          condition: { kind: 'break-level-at-least', level: 6 },
        },
      ],
    },
    'BS5-109': {
      ignoreParsedCondition: true,
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
          condition: { kind: 'trash-count-at-least', count: 15 },
        },
      ],
    },
    'BS6-020': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'hp-to-hand',
          amount: 1,
          target: { side: 'self', min: 0, max: 1 },
        },
      ],
    },
    // BS6-042 的「休息區有 3 張以上餅乾」是陷阱發動門檻，不是只略過
    // 效果的 Then 條件；用 TrapCondition 保證條件不成立時不會出現在可發動清單。
    'BS6-063': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'choose-one',
          condition: {
            kind: 'all-of',
            conditions: [
              { kind: 'support-count-at-least', count: 5 },
              { kind: 'support-count-at-most', count: 5 },
            ],
          },
          modes: [
            {
              label: '將牌庫頂 1 張卡以休息狀態放入支援區',
              effects: [{ kind: 'deck-to-support', amount: 1, rested: true }],
            },
            { label: '不放置卡牌', effects: [] },
          ],
        },
      ],
    },
    'BS6-042': {
      condition: { kind: 'break-area-card-count-at-least', count: 3 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, minLevel: 2 },
        },
        { kind: 'draw-up-to', max: 1 },
      ],
    },
    'BS6-085': {
      cost: { energy: { blue: 1 }, discardHand: 2 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'draw-up-to',
          max: 2,
          condition: { kind: 'hand-count-at-most', count: 4 },
        },
      ],
    },
    'BS6-106': {
      cost: { energy: { purple: 2 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'trash-to-battle',
          amount: 1,
          optional: true,
          energyColor: 'purple',
          maxHp: 2,
        },
      ],
    },
    // BS7-021 Labyrinth Golem Attack：己方戰鬥區有【Arena】Cookie 時，
    // 對手選定的攻擊餅乾本回合攻擊傷害 -2，Then 同一目標再受 1 傷害。
    'BS7-021': {
      cost: { energy: { red: 1, neutral: 1 }, discardHand: 0 },
      sourceEnergy: { red: 2 },
      condition: { kind: 'battle-area-has-keyword', keyword: 'arena' },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
          thenEffects: [
            {
              kind: 'damage',
              amount: 1,
              target: { side: 'opponent', min: 0, max: 1 },
            },
          ],
        },
      ],
    },
    // BS7-042 Valiant Victor's Salvation：第一段攻擊下降總是可選；
    // 第二段是 Then 條件，只有自己的休息區至少有 3 張 Arena Cookie
    // 才建立同樣的攻擊下降效果，不把條件誤當成陷阱發動門檻。
    'BS7-042': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
          condition: {
            kind: 'break-area-card-count-at-least',
            side: 'self',
            count: 3,
            keyword: 'arena',
          },
        },
      ],
    },
    // BS7-064 Cookie Windmill：第一段攻擊下降後，支付 1 張支援卡，
    // 再從棄牌區選至多 1 張 Cookie 以橫置狀態放入支援區。
    'BS7-064': {
      cost: { energy: { green: 1 }, supportToTrash: 1 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        { kind: 'support-to-trash', amount: 1 },
        { kind: 'trash-to-support', amount: 1, rested: true, optional: true },
      ],
    },
    // BS7-085 A Victory For You：攻擊下降後，只有手牌至多 2 張且
    // 己方戰鬥區有 Arena Cookie 時才抽最多 2 張。
    'BS7-085': {
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'draw-up-to',
          max: 2,
          condition: {
            kind: 'all-of',
            conditions: [
              { kind: 'hand-count-at-most', count: 2 },
              { kind: 'battle-area-has-keyword', side: 'self', keyword: 'arena' },
            ],
          },
        },
      ],
    },
    // BS7-106 Securing the First Victory：支付 1 張手牌後，
    // 從棄牌區回收至多 1 張 Arena Cookie。
    'BS7-106': {
      cost: { energy: { purple: 1 }, discardHand: 1 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        { kind: 'trash-to-hand', max: 1, keyword: 'arena' },
      ],
    },
    // BS7-108 Arena of Glory：第一段攻擊下降後，若己方休息區 LV
    // 比對手高至少 3，才可再選對手 LV.3 餅乾使其攻擊傷害 -2。
    'BS7-108': {
      cost: { energy: { neutral: 1 } },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, minLevel: 3, maxLevel: 3 },
          condition: {
            kind: 'break-level-higher-than-opponent',
            minDifference: 3,
          },
        },
      ],
    },
    // BS9-021 Stolen Light of Truth：選至多一張對手餅乾，將其最上方 HP
    // 正面朝上放到所選己方 Cookie HP 的最下方。
    'BS9-021': {
      cost: { energy: { red: 3 }, discardHand: 0 },
      effects: [
        {
          kind: 'transfer-hp',
          amount: 1,
          direction: 'to-source',
          hpPlacement: 'bottom',
          faceUp: true,
          target: { side: 'opponent', min: 0, max: 1 },
          receiverTarget: { side: 'self', min: 1, max: 1 },
        },
      ],
    },
    // BS9-022 Paper Puppet Troupe：先讓對手一張餅乾本回合攻擊 -1；
    // 若己方已有對手持有的 HP 卡，再抽最多一張。
    'BS9-022': {
      cost: { energy: { red: 1 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'draw-up-to',
          max: 1,
          condition: { kind: 'cookie-has-opponent-hp', side: 'self' },
        },
      ],
    },
    // BS9-068 Radiant Light of Protection：只有己方支援區張數少於對手時，
    // 對手所有 Cookie 本回合攻擊傷害 -1。
    'BS9-068': {
      cost: { energy: { green: 1 }, discardHand: 0 },
      condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      effects: [{
        kind: 'modify-all-attack',
        amount: -1,
        duration: 'this-turn',
        side: 'opponent',
      }],
    },
    // BS9-069 Broken Seal：第一段選對手 Cookie -2 攻後，若對手支援區
    // 至少五張，再選己方至多一張支援卡設為活躍。
    'BS9-069': {
      cost: { energy: { green: 2 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
        },
        {
          kind: 'set-active',
          supportCount: 1,
          selectable: true,
          optional: true,
          condition: { kind: 'opponent-support-count-at-least', count: 5 },
        },
      ],
    },
    // BS9-093 Reversed Prophecy：先使攻擊中的對手 Cookie -2，Then 在
    // 防守方手牌至多 5 張時抽 2 並把 1 張手牌放牌庫頂。
    'BS9-093': {
      cost: { energy: { blue: 2 }, discardHand: 0 },
      effects: [
        {
          kind: 'modify-attack',
          amount: -2,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1 },
          thenEffects: [
            {
              kind: 'draw-up-to-then-discard',
              max: 2,
              discardCount: 1,
              handDestination: 'deck-top',
              condition: { kind: 'hand-count-at-most', count: 5 },
            },
          ],
        },
      ],
    },
    // BS9-094 Shadow Milk Cookie's Tarot Card：依牌庫頂卡片類型分支，
    // Cookie 讓對手全體 -1 攻，非 Cookie 則抽最多 1 張。
    'BS9-094': {
      cost: { energy: { blue: 1 }, discardHand: 0 },
      effects: [{
        kind: 'reveal-top-deck',
        match: { type: 'cookie' },
        effects: [{ kind: 'modify-all-attack', amount: -1, duration: 'this-turn', side: 'opponent' }],
        otherwiseEffects: [{ kind: 'draw-up-to', max: 1 }],
      }],
    },
    // BS9-116 Light of False Truths：只有攻擊方棄牌區達 15 張才可發動，
    // 目標由對手（攻擊方）選擇其自己的 Cookie。
    'BS9-116': {
      cost: { energy: { purple: 1 }, discardHand: 0 },
      condition: { kind: 'attacker-trash-count-at-least', count: 15 },
      effects: [{ kind: 'hp-to-trash', amount: 1, target: { side: 'opponent', min: 1, max: 1 } }],
    },
    // BS9-117 Truth Stained With Lies：同一攻擊目標先 -2，對手棄牌達 20
    // 張時，Then 同一目標再 -1。
    'BS9-117': {
      cost: { energy: { purple: 2 }, discardHand: 0 },
      effects: [{
        kind: 'modify-attack',
        amount: -2,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
        thenEffects: [{
          kind: 'modify-attack',
          amount: -1,
          duration: 'this-turn',
          target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
          condition: { kind: 'opponent-trash-count-at-least', count: 20 },
        }],
      }],
    },
  }

  const exactTrap =
    exactTrapEffects[card.cardNumber] ?? exactTrapEffects[card.baseCardNumber]
  if (exactTrap) {
    return {
      text,
      cost: exactTrap.cost ?? parseAbilityCost(text),
      ...(exactTrap.sourceEnergy
        ? { sourceEnergy: exactTrap.sourceEnergy }
        : {}),
      ...(exactTrap.alternativeCosts
        ? { alternativeCosts: exactTrap.alternativeCosts }
        : {}),
      ...(exactTrap.conditionalCost
        ? { conditionalCost: exactTrap.conditionalCost }
        : {}),
      condition: exactTrap.ignoreParsedCondition
        ? exactTrap.condition
        : exactTrap.condition ?? condition,
      effects: exactTrap.effects,
    }
  }

  if (effects.length === 0) {
    return undefined
  }

  return {
    text,
    cost: parseAbilityCost(text),
    condition,
    effects,
  }
}

