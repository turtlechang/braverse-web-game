import type {
  AbilityCost,
  CardAbility,
  CardSkill,
  CardEffect,
  EffectTargetSelector,
  ReturnToHandEffect,
  StageAbility,
  StageAttackCostModifier,
} from '../game'
import { parseOfficialCardText } from './official-text-parser'
import type { OfficialCardRecord } from './types'
import {
  P_EXACT_EFFECTS,
  P_EXACT_ITEM_ACTIVATION_COST_OVERRIDES,
  P_EXACT_SKILL_COSTS,
  P_EXACT_SPECIAL_PLAY_COSTS,
  P_EXACT_SKILL_TRIGGERS,
  P_FROM_SUPPORT,
  P_FROM_TRASH,
  P_SOURCE_ENERGY,
} from './p-card-effects'
import {
  FAINT_TRIGGER_PATTERN,
  RESTS_THIS_CARD_PATTERN,
  STAGE_ACTIVATE_MARKER_PATTERN,
  getEffectText,
  getEndPhaseScope,
  isOptionalDraw,
  isUnsupportedBracketCost,
  parseAbilityCost,
  parseBreakToTrash,
  parseCondition,
  parseConditionalDraw,
  parseDeckToSupport,
  parseSimpleDraw,
  parseTarget,
  stripEffectText,
} from './effect-adapter/parsing-helpers'
import { exactStarterEffects } from './effect-adapter/exact-starter-effects'
import {
  exactCookieSkillAttackRestrictions,
  exactCookieSkillCosts,
  exactCookieSkillFaintOptional,
  exactCookieSkillOnPlayCosts,
  exactCookieSkillOnPlayEffects,
  exactCookieSkillPassiveEffects,
  exactCookieSkillSourceEnergy,
  exactCookieSkillSpecialPlayCosts,
  exactCookieSkillTextOverrides,
  exactCookieSkillTriggers,
  exactCookieSkillYourTurn,
} from './effect-adapter/cookie-skill-tables'

export { convertOfficialAttackEffects } from './effect-adapter/attack-effects'
export { convertOfficialFlipAbility } from './effect-adapter/flip-abilities'
export { convertOfficialTrapAbility } from './effect-adapter/trap-abilities'

export type OfficialEffectConversion =
  | {
      status: 'supported'
      cardNumber: string
      sourceText: string
      effects: CardEffect[]
    }
  | {
      status: 'unsupported'
      cardNumber: string
      sourceText: string | null
      reason: 'no-effect-text' | 'unsupported-effect-text'
    }


export const convertOfficialCardEffects = (
  card: OfficialCardRecord,
): OfficialEffectConversion => {
  const sourceText = getEffectText(card)
  const cardKey = card.cardNumber.includes('@')
    ? card.baseCardNumber || card.cardNumber.split('@')[0]
    : card.cardNumber

  if (!sourceText) {
    return {
      status: 'unsupported',
      cardNumber: card.cardNumber,
      sourceText,
      reason: 'no-effect-text',
    }
  }

  const exactEntry =
    exactStarterEffects[card.cardNumber] ??
    exactStarterEffects[cardKey] ??
    P_EXACT_EFFECTS[card.cardNumber] ??
    P_EXACT_EFFECTS[cardKey]
  const exactEffects = typeof exactEntry === 'function' ? exactEntry(card) : exactEntry
  if (exactEffects) {
    return {
      status: 'supported',
      cardNumber: card.cardNumber,
      sourceText,
      effects: structuredClone(exactEffects),
    }
  }

  // A complete, standalone named-Cookie HP clause. The whole-text match
  // prevents trailing conditions or Then effects from being silently lost.
  const namedCookieHp = sourceText.match(/^\s*(?:【Activate】|\{mob\})\s*(?:(?:【Once Per Turn】|\{t1\})\s*)?(?:<|《)(?:\{[RYGBPKN]\})+(?:>|》)\s*Select\s+(up\s+to\s+)?1\s+of\s+your\s+\[([^\]]+)\]\.\s*That\s+Cookie\s+gains\s+\+(\d+)\s+HP\.?\s*$/i)
  if (namedCookieHp) {
    return { status: 'supported', cardNumber: card.cardNumber, sourceText,
      effects: [{ kind: 'gain-hp', amount: Number(namedCookieHp[3]),
        target: { side: 'self', min: namedCookieHp[1] ? 0 : 1, max: 1, cardName: namedCookieHp[2].trim() } }] }
  }

  // Newer exports spell the same standalone keyword as 【Blocker】. Match
  // the whole energy-paid clause so additional rules cannot be discarded.
  const standaloneEnergyBlocker = /^\s*【Blocker】\s*(?:<|《)(?:\{[RYGBPKN]\})+(?:>|》)\s*\(When one of your opponent's Cookies attacks, you can redirect the attack to this Cookie\.\)\s*$/i.test(sourceText)
  if ((/\{bl\}/i.test(sourceText) || standaloneEnergyBlocker) && /redirect\s+the\s+attack\s+to\s+this\s+Cookie/i.test(sourceText)) {
    return {
      status: 'supported',
      cardNumber: card.cardNumber,
      sourceText,
      effects: [
        {
          kind: 'redirect-attack',
          target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        },
      ],
    }
  }

  if (/opponent\s+cannot\s+activate\s+\{bl\}/i.test(sourceText)) {
    return {
      status: 'supported',
      cardNumber: card.cardNumber,
      sourceText,
      effects: [
        {
          kind: 'disable-block',
          duration: 'this-turn',
          side: 'opponent',
        },
      ],
    }
  }

  const isFaintSkill = FAINT_TRIGGER_PATTERN.test(sourceText)
  if (isFaintSkill && card.type !== 'cookie') {
    return {
      status: 'unsupported',
      cardNumber: card.cardNumber,
      sourceText,
      reason: 'unsupported-effect-text',
    }
  }

  if (isFaintSkill) {
    const target = parseTarget(sourceText)
    const condition = parseCondition(sourceText)
    const damageMatch = sourceText.match(/receives?\s+(\d+)\s+damage/i)
    if (damageMatch) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'damage',
            amount: Number(damageMatch[1]),
            target: target ?? { side: 'opponent', min: 1, max: 1 },
            condition,
          },
        ],
      }
    }
    const strippedFaintText = stripEffectText(sourceText)
    const drawMatch = parseSimpleDraw(strippedFaintText)
    if (drawMatch !== null) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          isOptionalDraw(strippedFaintText)
            ? { kind: 'draw-up-to', max: drawMatch }
            : { kind: 'draw', amount: drawMatch },
        ],
      }
    }
    const breakToTrashParsed = parseBreakToTrash(stripEffectText(sourceText))
    if (breakToTrashParsed) {
      const effect: CardEffect = {
        kind: 'break-to-trash',
        max: breakToTrashParsed.max,
        exactLevel: breakToTrashParsed.exactLevel,
      }

      if (breakToTrashParsed.conditionLevel) {
        effect.condition = {
          kind: 'break-level-at-least',
          level: breakToTrashParsed.conditionLevel,
        }
      }

      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [effect],
      }
    }
  }

  if (/\bThen\b/i.test(sourceText)) {
    return {
      status: 'unsupported',
      cardNumber: card.cardNumber,
      sourceText,
      reason: 'unsupported-effect-text',
    }
  }

  if (/If\s+(?:\d+\s+of\s+)?your opponent's Cookies?\s+attacks?\s+more than\s+\d+/i.test(sourceText)) {
    return {
      status: 'unsupported',
      cardNumber: card.cardNumber,
      sourceText,
      reason: 'unsupported-effect-text',
    }
  }

  if (isUnsupportedBracketCost(sourceText)) {
    return {
      status: 'unsupported',
      cardNumber: card.cardNumber,
      sourceText,
      reason: 'unsupported-effect-text',
    }
  }

  if (card.type === 'stage' && /Place in your stage area/i.test(sourceText)) {
    return {
      status: 'unsupported',
      cardNumber: card.cardNumber,
      sourceText,
      reason: 'unsupported-effect-text',
    }
  }

  if (card.type !== 'flip') {
    const strippedDrawText = stripEffectText(sourceText)
    const drawAmount = parseSimpleDraw(strippedDrawText)

    if (drawAmount !== null) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          isOptionalDraw(strippedDrawText)
            ? { kind: 'draw-up-to', max: drawAmount }
            : { kind: 'draw', amount: drawAmount },
        ],
      }
    }

    const conditionalDrawAmount = parseConditionalDraw(
      stripEffectText(sourceText),
    )

    // CONDITIONAL_DRAW_RE only matches "...you can draw...", so this is always optional
    if (conditionalDrawAmount !== null) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'draw-up-to',
            max: conditionalDrawAmount,
            condition: parseCondition(sourceText),
          },
        ],
      }
    }

    const deckToSupportAmount = parseDeckToSupport(stripEffectText(sourceText))

    if (deckToSupportAmount !== null) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'deck-to-support',
            amount: deckToSupportAmount,
          },
        ],
      }
    }

    const breakToTrashParsed = parseBreakToTrash(stripEffectText(sourceText))

    if (breakToTrashParsed) {
      const effect: CardEffect = {
        kind: 'break-to-trash',
        max: breakToTrashParsed.max,
        exactLevel: breakToTrashParsed.exactLevel,
      }

      if (breakToTrashParsed.conditionLevel) {
        effect.condition = {
          kind: 'break-level-at-least',
          level: breakToTrashParsed.conditionLevel,
        }
      }

      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [effect],
      }
    }

    // 通用物品/場景效果解析
    if (/flip\s+effect\s+cannot\s+be\s+activated/i.test(sourceText)) {
      const dfTarget = parseTarget(sourceText) ?? {
        side: 'opponent',
        min: 0,
        max: 1,
      }
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'disable-flip',
            duration: 'this-turn',
            target: dfTarget,
          },
        ],
      }
    }

    if (/view\s+(?:the\s+)?HP\s+cards/i.test(sourceText)) {
      const vhTarget = parseTarget(sourceText) ?? {
        side: 'opponent',
        min: 0,
        max: 1,
      }
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'view-hp',
            target: vhTarget,
            optional: true,
          },
        ],
      }
    }

    const allAttackMatch = sourceText.match(
      /all\s+(?:your\s+)?Cookies(?:\s+currently\s+in\s+your\s+battle\s+area)?\s+gain\s+\+(\d+)\s+attack\s+damage/i,
    )
    if (allAttackMatch) {
      const condition = parseCondition(sourceText)
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'modify-all-attack',
            amount: Number(allAttackMatch[1]),
            duration: /this\s+turn/i.test(sourceText)
              ? 'this-turn'
              : 'persistent',
            side: 'self',
            condition,
          },
        ],
      }
    }

    const battleToSupportMatch = sourceText.match(
      /Select\s+(?:up to\s+)?(\d+)\s+(?:of\s+)?(?:your\s+)?(?:.*\s+)?Cookie.*?\s+(?:LV\.(\d+)\s+or\s+lower\s+)?(?:and\s+)?place\s+it\s+in\s+your\s+support\s+area/i,
    )
    if (battleToSupportMatch) {
      const btsTarget: EffectTargetSelector = {
        side: 'self',
        min: Number(battleToSupportMatch[1]),
        max: Number(battleToSupportMatch[1]),
      }
      if (battleToSupportMatch[2]) {
        btsTarget.maxLevel = Number(battleToSupportMatch[2])
      }
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'battle-to-support',
            target: btsTarget,
          },
        ],
      }
    }

    const trashToBattleMatch = sourceText.match(
      /(?:Select|Play)\s+(\d+)\s+(?:LV\.(\d+)\s+)?Cookie\s+from\s+your\s+trash/i,
    )
    if (trashToBattleMatch) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'trash-to-battle',
            amount: Number(trashToBattleMatch[1]),
          },
        ],
      }
    }

    const returnToHandMatch = sourceText.match(
      /Return\s+(\d+)\s+(?:LV\.(\d+)\s+)?(?:([RYGBPKN])\s+)?Cookie\s+(?:from\s+your\s+battle\s+area\s+)?to\s+your\s+hand/i,
    )
    if (returnToHandMatch) {
      const effect: ReturnToHandEffect = {
        kind: 'return-to-hand',
        target: {
          side: /from\s+your\s+battle\s+area/i.test(sourceText) ? 'self' : 'opponent',
          min: Number(returnToHandMatch[1]),
          max: Number(returnToHandMatch[1]),
        },
      }
      if (returnToHandMatch[2]) effect.target.minLevel = Number(returnToHandMatch[2])
      const hpMatch = sourceText.match(/remaining HP is (\d+) or more/i)
      if (hpMatch) effect.target.minRemainingHp = Number(hpMatch[1])
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [effect],
      }
    }

    if (/Return\s+this\s+Cookie\s+to\s+your\s+hand/i.test(sourceText)) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'return-to-hand',
            target: {
              side: 'self',
              min: 1,
              max: 1,
              sourceOnly: true,
            },
          },
        ],
      }
    }

    const randomDiscardMatch = sourceText.match(
      /Place\s+(\d+)\s+random\s+card(?:s)?\s+from\s+your\s+opponent['']s\s+hand\s+into\s+the\s+trash/i,
    )
    if (randomDiscardMatch) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'opponent-random-discard' as const,
            count: Number(randomDiscardMatch[1]),
          },
        ],
      }
    }

    const opponentDiscardHandMatch = sourceText.match(
      /Your opponent must place (\d+) card(?:s)? from their hand into the trash/i,
    )
    if (opponentDiscardHandMatch) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'opponent-discard-hand',
            count: Number(opponentDiscardHandMatch[1]),
          },
        ],
      }
    }

    const battleToTrashMatch = sourceText.match(
      /Place\s+(\d+)\s+of\s+your\s+opponent['']s\s+(?:LV\.(\d+)(?:\s+or\s+lower)?\s+)?Cookies?\s+(?:from\s+their\s+battle\s+area\s+)?into\s+the\s+trash/i,
    )
    if (battleToTrashMatch) {
      const hpMatch = sourceText.match(/remaining HP is (\d+) or less/i)
      const lvLowerMatch = sourceText.match(/LV\.(\d+) or lower/i)
      const lvExactMatch = sourceText.match(
        /LV\.(\d+)\s+(?!or lower)/i,
      )
      const stageMatch = /or\s+\d+\s+stage\s+card/i.test(sourceText)
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'opponent-battle-to-trash' as const,
            ...(hpMatch ? { remainingHp: Number(hpMatch[1]) } : {}),
            ...(lvLowerMatch ? { maxLevel: Number(lvLowerMatch[1]) } : {}),
            ...(lvExactMatch ? { minLevel: Number(lvExactMatch[1]), maxLevel: Number(lvExactMatch[1]) } : {}),
            ...(stageMatch ? { allowStage: true } : {}),
          } satisfies CardEffect as CardEffect,
        ],
      }
    }

    const supportToHandMatch = sourceText.match(
      /Select\s+(\d+)\s+card\s+from\s+your\s+support\s+area\s+and\s+place\s+it\s+in\s+your\s+hand/i,
    )
    if (supportToHandMatch) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'support-to-hand',
            amount: Number(supportToHandMatch[1]),
          },
        ],
      }
    }

    const setSupportActiveMatch = sourceText.match(
      /set\s+(?:up to\s+)?(\d+)\s+(?:of\s+)?card\s+from\s+your\s+support\s+area\s+as\s+active/i,
    )
    if (setSupportActiveMatch) {
      return {
        status: 'supported',
        cardNumber: card.cardNumber,
        sourceText,
        effects: [
          {
            kind: 'set-active',
            supportCount: Number(setSupportActiveMatch[1]),
          },
        ],
      }
    }
  }

  const target = parseTarget(sourceText)

  if (!target) {
    return {
      status: 'unsupported',
      cardNumber: card.cardNumber,
      sourceText,
      reason: 'unsupported-effect-text',
    }
  }

  const condition = parseCondition(sourceText)
  const damageMatch = sourceText.match(/receives?\s+(\d+)\s+damage/i)

  if (damageMatch) {
    return {
      status: 'supported',
      cardNumber: card.cardNumber,
      sourceText,
      effects: [
        {
          kind: 'damage',
          amount: Number(damageMatch[1]),
          target,
          condition,
        },
      ],
    }
  }

  const increaseMatch = sourceText.match(
    /gains?\s+\+(\d+)\s+attack damage/i,
  )
  const attackDecreaseMatch = sourceText.match(
    /deals?\s+-(\d+)\s+attack damage/i,
  )
  const receivedDamageMatch = sourceText.match(
    /receives?\s+-(\d+)\s+attack damage/i,
  )

  if (increaseMatch || attackDecreaseMatch || receivedDamageMatch) {
    const amount = increaseMatch
      ? Number(increaseMatch[1])
      : -Number((attackDecreaseMatch ?? receivedDamageMatch)![1])

    return {
      status: 'supported',
      cardNumber: card.cardNumber,
      sourceText,
      effects: [
        {
          kind: receivedDamageMatch
            ? 'modify-damage-received'
            : 'modify-attack',
          amount,
          duration: /opponent's next turn/i.test(sourceText)
            ? 'opponent-next-turn'
            : 'this-turn',
          target,
          condition,
        },
      ],
    }
  }

  const gainHpMatch = sourceText.match(/gains?\s+\+(\d+)\s+HP/i)
  if (gainHpMatch && target && card.type !== 'flip') {
    return {
      status: 'supported',
      cardNumber: card.cardNumber,
      sourceText,
      effects: [
        {
          kind: 'gain-hp',
          amount: Number(gainHpMatch[1]),
          target,
          ...(condition ? { condition } : {}),
        },
      ],
    }
  }

  return {
    status: 'unsupported',
    cardNumber: card.cardNumber,
    sourceText,
    reason: 'unsupported-effect-text',
  }
}

export const convertOfficialItemAbility = (
  card: OfficialCardRecord,
): CardAbility | undefined => {
  const abilityText = card.skill.text ?? card.attackText
  if (card.type !== 'item' || !abilityText) return undefined
  const conversion = convertOfficialCardEffects(card)
  if (conversion.status !== 'supported') {
    return undefined
  }
  const parsed = parseOfficialCardText(abilityText)
  if (!parsed) return undefined
  const cardKey = card.cardNumber.includes('@')
    ? card.baseCardNumber || card.cardNumber.split('@')[0]
    : card.cardNumber
  const exactCosts: Partial<Record<string, AbilityCost>> = {
    'ST10-014': {
      energy: { purple: 1 },
      discardHand: 0,
      trashBattleCookie: { count: 1, energyColor: 'purple', level: 1 },
    },
    'ST9-013': { energy: { blue: 1 }, discardHand: 1, discardHandColor: 'blue' },
    'ST9-015': { energy: { blue: 1 }, discardHand: 0 },
    'ST8-016': { energy: { green: 1 }, discardHand: 0 },
    'ST8-015': { energy: { green: 2 }, discardHand: 0 },
    'ST8-013': { energy: { green: 1 }, discardHand: 0 },
    'ST7-013': { energy: { yellow: 2 }, discardHand: 0, trashCookieToBreakArea: { count: 1, energyColor: 'yellow' } },
    'ST6-016': {energy:{red:3},discardHand:1},
    'ST6-015': { energy: { red: 2 }, discardHand: 0, hpToTrash: { amount: 1 } },
    'ST6-014': { energy: { red: 2 }, discardHand: 0, hpToTrash: { amount: 1 } },
    'ST10-013': { energy: { purple: 1 }, discardHand: 0, trashBattleCookie: { count: 1, energyColor: 'purple', level: 1 } },
    'BS12-104': { energy: { black: 1 }, discardHand: 0 },
    'BS12-103': { energy: { black: 1 }, discardHand: 0 },
    'BS12-052': { energy: {}, discardHand: 1 },
    'BS12-050': { energy: { green: 3 }, discardHand: 0 },
    'BS12-046': { energy: { green: 1 }, discardHand: 0 },
    'BS12-031': { energy: { yellow: 2 }, discardHand: 0, trashBattleCookie: { count: 1, toBreakArea: true, energyColor: 'yellow', keyword: 'arena' } },
    'BS12-028': { energy: { yellow: 1 }, discardHand: 0, handToBreakArea: { count: 1, keyword: 'arena' } },
    'BS12-083': { energy: { purple: 1 }, discardHand: 0 },
    'BS12-085': { energy: { purple: 1 }, discardHand: 0 },
    'BS1-022': { energy: { red: 3 }, discardHand: 1 },
    'BS1-023': {
      energy: { red: 1 },
      discardHand: 0,
      hpToTrash: { untilRemainingHp: 1 },
    },
    'BS1-048': { energy: { yellow: 3 }, discardHand: 0 },
    'BS1-049': { energy: { yellow: 2 }, discardHand: 0 },
    'BS1-074': {
      energy: { green: 1 },
      discardHand: 0,
      supportToHand: 1,
    },
    'BS1-075': { energy: { green: 2 }, discardHand: 0 },
    'BS2-006': { energy: { red: 2 }, discardHand: 0 },
    'BS2-048': { energy: { blue: 1 }, discardHand: 0 },
    'BS2-077': {
      energy: { purple: 2 },
      discardHand: 0,
      trashBattleCookie: { count: 1, level: 1, energyColor: 'purple' },
    },
    'BS4-040': {
      energy: { yellow: 2 },
      discardHand: 0,
    },
    // BS5-042 Sniffly Cocoa Palm（item）：<{Y}> <Place 1 of your Cookies' HP
    // cards in the trash.> 可選任何己方餅乾的 HP 支付（非 this Cookie 措辭，
    // parseAbilityCost 抓不到，且不能 sourceOnly）。
    'BS5-042': {
      energy: { yellow: 1 },
      discardHand: 0,
      hpToTrash: { amount: 1 },
    },
    'BS5-086': {
      energy: { blue: 2 },
      discardHand: 0,
    },
    'BS5-108': {
      energy: { purple: 1 },
      discardHand: 0,
    },
    'BS5-111': {
      energy: { neutral: 1 },
      discardHand: 0,
    },
    // BS6-062 Time Rend Scissors：<{G}> 後的尖括號是額外啟動代價，
    // 回手目標限定為支援區的 Cookie；generic parseAbilityCost 目前不解析
    // 「Return ... Cookie ...」句型，必須在此保留完整代價。
    'BS6-062': {
      energy: { green: 1 },
      discardHand: 0,
      supportToHand: 1,
      supportToHandType: 'cookie',
    },
    'BS6-084': {
      energy: { blue: 1 },
      discardHand: 1,
      discardHandAtLeast: true,
    },
    'BS6-105': {
      energy: { purple: 1 },
      discardHand: 0,
      trashBattleCookie: { count: 1, level: 1, energyColor: 'purple' },
    },
    'BS8-022': {
      energy: { red: 1 },
      discardHand: 0,
      trashBattleCookie: { count: 1, faint: true },
    },
    'BS8-021': { energy: { red: 2 }, discardHand: 0 },
    'BS8-047': { energy: { yellow: 1 }, discardHand: 0 },
    'BS8-072': { energy: { green: 2 }, discardHand: 0 },
    'BS8-122': {
      energy: { purple: 1 },
      discardHand: 1,
      discardHandColor: 'purple',
      discardHandNonCookie: true,
    },
    'BS9-066': {
      energy: { green: 1 },
      discardHand: 0,
      supportToTrash: 1,
    },
    'BS9-067': {
      energy: { green: 1 },
      discardHand: 0,
      supportToTrash: 1,
    },
    'BS9-090': { energy: { blue: 1 }, discardHand: 0 },
    'BS9-091': { energy: { blue: 2 }, discardHand: 0 },
    'BS9-092': { energy: { blue: 1, neutral: 1 }, discardHand: 2 },
    'BS9-114': { energy: { purple: 1 }, discardHand: 0 },
    'BS9-115': { energy: { purple: 1 }, discardHand: 0 },
    'BS9-019': { energy: { red: 2 }, discardHand: 0 },
    'BS9-020': { energy: { red: 1 }, discardHand: 0 },
    'BS10-045': { energy: { yellow: 1 }, discardHand: 0 },
    'BS10-119': { energy: { purple: 1 }, discardHand: 0 },
    'BS11-009': { energy: { red: 3 }, discardHand: 0 },
    'BS11-012': { energy: { red: 2 }, discardHand: 0 },
    'BS11-030': { energy: { yellow: 1 }, discardHand: 0 },
    'BS11-031': { energy: { yellow: 1 }, discardHand: 0 },
    'BS11-049': { energy: { green: 1 }, discardHand: 0 },
    'BS11-047': { energy: { green: 1 }, discardHand: 0, supportToHand: 1 },
    'BS11-064': { energy: { blue: 1 }, discardHand: 1 },
    'BS11-065': { energy: { blue: 2 }, discardHand: 1 },
  // BS9-027 Vampire Cookie：技能本身沒有額外印刷代價；手牌置入 HP
  // 是效果，不是 cost，避免 generic parser 將它誤當成棄牌代價。
    'BS9-027': { energy: {}, discardHand: 0 },
  }
  const exactEquippedAttackEffects: Partial<Record<string, CardEffect[]>> = {
    'BS8-021': [
      {
        kind: 'disable-traps',
        duration: 'current-battle',
        condition: { kind: 'break-level-at-least', level: 8 },
      },
    ],
    // Soul Jam: Light of Sloth makes the equipped Eternal Sugar immune to
    // opposing Trap effects for each battle it attacks in.
    'BS10-045': [{ kind: 'disable-traps', duration: 'current-battle' }],
    // Light of Silence grants Silent Salt +1 attack damage while equipped.
    'BS10-119': [{ kind: 'modify-attack', amount: 1, duration: 'persistent', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
  }
  const parsedCost = parseAbilityCost(abilityText)
  const hasSpecialCost =
    (parsedCost.discardHand ?? 0) > 0 ||
    Boolean(parsedCost.supportToTrash) ||
    Boolean(parsedCost.supportToHand) ||
    Boolean(parsedCost.hpToTrash) ||
    Boolean(parsedCost.trashBattleCookie)
  return {
    cost: P_EXACT_SKILL_COSTS[cardKey] ?? exactCosts[cardKey] ?? (hasSpecialCost ? parsedCost : parsed.cost),
    ...(cardKey === 'BS12-046' || cardKey === 'BS12-085' || cardKey === 'ST7-014' || cardKey === 'ST7-015' || cardKey === 'ST8-014' || cardKey === 'ST8-015' || cardKey === 'ST8-016' || cardKey === 'ST10-015' || cardKey === 'ST10-016' ? { allowInactiveConditionalEffects: true } : {}),
    text: abilityText,
    effects: conversion.effects,
    ...(exactEquippedAttackEffects[cardKey]
      ? { equippedAttackEffects: exactEquippedAttackEffects[cardKey] }
      : {}),
    ...(P_EXACT_ITEM_ACTIVATION_COST_OVERRIDES[cardKey]
      ? { activationCostOverride: P_EXACT_ITEM_ACTIVATION_COST_OVERRIDES[cardKey] }
      : {}),
  }
}

export const convertOfficialStageAbility = (
  card: OfficialCardRecord,
): StageAbility | undefined => {
  if (card.type !== 'stage') return undefined
  const sourceText = [card.skill.text, card.attackText]
    .filter((text): text is string => Boolean(text?.trim()))
    .map((text) => text.replaceAll('\\"', '"').replace(/^"|"$/g, '').trim())
    .join('\n')
  if (!sourceText) return undefined
  const [placementText, activationText] = sourceText.split(
    STAGE_ACTIVATE_MARKER_PATTERN,
  )
  const endPhaseScope = getEndPhaseScope(sourceText)
  const placement = parseOfficialCardText(placementText)
  const activation = parseOfficialCardText(activationText ?? '')
  if (!placement) return undefined

  if (card.baseCardNumber === 'BS3-121') {
    if (!activation) return undefined

    return {
      placementCost: placement.cost,
      cost: activation.cost,
      text: sourceText,
      effects: [],
      restSource: RESTS_THIS_CARD_PATTERN.test(activationText ?? ''),
      specialVictory: {
        kind: 'distinct-named-keywords',
        requirements: [
          { keyword: 'ancient', cardType: 'cookie', count: 5 },
          { keyword: 'soul-jam', count: 5 },
        ],
      },
    }
  }

  // 複合效果（含 Then）仍需硬編碼；被動觸發階段（無 {mob}）也在此定義
  const exactStageEffects: Partial<Record<string, CardEffect[]>> = {
    // ST10-020 Wizard Archives: its Activate rests this Stage, then lets its
    // owner send up to one purple LV.1 Cookie from battle to trash.
    'ST10-020': [{
      kind: 'field-to-trash',
      target: {
        side: 'self',
        min: 0,
        max: 1,
        energyColor: 'purple',
        minLevel: 1,
        maxLevel: 1,
      },
    }],
    // ST9-020 Tearcrown: the owner may rest this Stage to draw up to one
    // card, but only when the hand contains three cards or fewer.
    'ST9-020': [{
      kind: 'draw-up-to', max: 1,
      condition: { kind: 'hand-count-at-most', count: 3 },
    }],
    // ST8-020 Dark Enchantress Laboratory: at its owner's turn end, move the
    // Stage to trash before optionally readying up to two rested supports.
    'ST8-020': [
      { kind: 'stage-source-to-trash' },
      { kind: 'set-active', supportCount: 2, selectable: true, optional: true },
    ],
    'ST7-020': [{kind:'draw-up-to',max:1,condition:{kind:'cookie-gained-hp-this-turn'}}],
    'ST6-020': [{kind:'draw-up-to',max:1}],
    'BS12-102': [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, keyword: 'arena', hasSpecialPlay: true }],
    'BS12-084': [{ kind: 'opponent-discard-hand', count: 1, condition: { kind: 'opponent-hand-count-at-least', count: 6 } }],
    'BS12-067': [{ kind: 'reveal-bottom-deck', requireCard: true,
      match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true }],
    'BS12-048': [{ kind: 'support-to-battle', amount: 1, optional: true, keyword: 'arena', thenEffects: [{
      kind: 'optional-cost-attack', resolution: 'ability', cost: { energy: { green: 1 }, discardHand: 0 },
      effectText: '<{G}> Select up to 1 card in your opponent\'s support area. Set that card as rested.',
      effects: [{ kind: 'rest-support', side: 'opponent', amount: 1, optional: true }],
    }] }],
    'BS12-030': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1 },
      condition: { kind: 'arena-cookie-placed-in-break-this-turn' } }],
    // Crown Stage has no Activate marker: placement costs R, readying waits
    // for its owner's end phase and may select any colour of Arena Cookie.
    'BS12-011': [{ kind: 'set-cookie-active', target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    'BS10-019': [{ kind: 'modify-attack', amount: 1, duration: 'this-turn', target: { side: 'self', min: 0, max: 1, cardName: 'Hollyberry Cookie' } }],
    'BS10-040': [{ kind: 'hp-to-trash', amount: 1, target: { side: 'self', min: 1, max: 1, energyColor: 'yellow' } }, { kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, previousEffectTargetOnly: true } }],
    // BS10-067 Mossy Silver Bridge：回合結束時只計算休息中的支援卡，
    // 並讓至多一張已休息支援恢復 active。
    'BS10-067': [{
      kind: 'set-active',
      supportCount: 1,
      selectable: true,
      optional: true,
      condition: { kind: 'support-count-at-least', count: 7, restedOnly: true },
    }],
    'BS10-089': [{ kind: 'draw-up-to', max: 1, condition: { kind: 'hand-count-at-most', count: 6 } }],
    'BS10-115': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }, { kind: 'stage-source-to-trash' }, { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 }, condition: { kind: 'refreshed-during-game' } }],
    // BS11-011 Canyon of Destruction：啟動本回合己方 Cookie 曾昏厥後，
    // 才可選至多一張對手 Cookie 造成 1 傷害；放置與啟動費用分開保留。
    'BS11-011': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: {
        kind: 'cookies-fainted-this-turn-at-least',
        side: 'self',
        count: 1,
      },
    }],
    // BS11-028 Berry Paradise：啟動後手牌至多 6 張才抽最多 1 張；
    // 場景自身休息與黃色 Cookie 的 HP 代價由 stage cost／restSource 保留。
    'BS11-028': [{
      kind: 'draw-up-to',
      max: 1,
      condition: { kind: 'hand-count-at-most', count: 6 },
    }],
    // BS11-045 Grand Dust Hotel：場景啟動後解除至多 2 張休息中的綠色
    // Cookie；放置費用、啟動費用與場景 REST 分別由 Stage adapter 保留。
    'BS11-045': [{
      kind: 'set-cookie-active',
      target: {
        side: 'self',
        min: 0,
        max: 2,
        energyColor: 'green',
        restedOnly: true,
      },
    }],
    // BS11-062 Top of the Spire of Deceit：啟動時先把來源場景送入棄牌區，
    // 再讓來源玩家查看對手整副手牌；viewAll 不建立選牌步驟。
    'BS11-062': [{
      kind: 'reveal-hand',
      amount: 0,
      side: 'opponent',
      viewAll: true,
    }],
    // BS11-083 Catacombs of Lost Solidarity：Refresh 過後，將本回合對手
    // Cookie 的 On Play 替換成支付 1N、由對手棄 1 張手牌；來源場景進棄牌
    // 是 activation cost，見 exactStageCosts。
    'BS11-083': [{
      kind: 'replace-opponent-on-play',
      duration: 'this-turn',
      condition: { kind: 'refreshed-during-game' },
      cost: { energy: { neutral: 1 }, discardHand: 0 },
      effects: [{ kind: 'opponent-discard-hand', count: 1, destination: 'trash' }],
      effectText: 'During this turn, your opponent\'s Cookies\' On Play become "<{N}> Your opponent places 1 card from their hand into their trash."',
    }],
    // BS11-108 Dark Enchantress's Castle：本回合以 Special Play 登場
    // Cookie 後，抽最多 1 張再棄 1 張；條件綁在整個 draw／discard Then 上。
    'BS11-108': [{
      kind: 'draw-up-to-then-discard',
      max: 1,
      discardCount: 1,
      condition: { kind: 'cookie-played-via-special-play-this-turn' },
    }],
    'ST3-022': [
      { kind: 'support-to-hand', amount: 1 },
      { kind: 'draw-up-to', max: 1 },
    ],
    'ST5-022': [{ kind: 'draw-up-to', max: 1 }],
    'BS1-026': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS1-052': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1 },
      },
    ],
    'BS1-078': [
      {
        kind: 'set-active',
        supportCount: 1,
        condition: { kind: 'support-area-decreased-this-turn' },
      },
    ],
    // Resolve both players' Cookies in the activating player's chosen order.
    'BS8-024': [
      { kind: 'damage-all', amount: 1, side: 'either', sequential: true,
        target: { side: 'either', min: 0, max: 4 } },
    ],
    // BS8-024@1 的錯置卡文在 normalization 修正，沿用 024 基礎效果。
    // BS8-025 自身才有昏厥代價及對手最多 1 張的傷害效果。
    'BS8-025': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS8-049 Simmering Lassi Springs：只可選「剛好」剩 1 HP 的己方 Cookie。
    'BS8-049': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, minRemainingHp: 1, maxRemainingHp: 1 },
      },
    ],
    // BS8-050 City of Eternal Gold：第一段先鎖定「本回合從 break 登場的
    // LV.3」；Then 的 HP 檢查與額外補 HP 都只能作用到同一個已選目標。
    'BS8-050': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 0,
          max: 1,
          minLevel: 3,
          maxLevel: 3,
          enteredFrom: 'break',
          enteredThisTurn: true,
        },
        thenEffects: [
          {
            kind: 'gain-hp',
            amount: 1,
            target: {
              side: 'self',
              min: 0,
              max: 1,
              previousEffectTargetOnly: true,
            },
            condition: {
              kind: 'previous-effect-target-remaining-hp',
              remainingHp: 2,
            },
          },
        ],
      },
    ],
    // BS8-099 Frozen Mountain Depths：休息 Cookie 計數橫跨雙方戰鬥區。
    'BS8-099': [
      {
        kind: 'draw-up-to',
        max: 3,
        condition: { kind: 'battle-area-rested-cookie-count-at-least', count: 3 },
      },
    ],
    // BS8-100 Snowfall Lantern Tree：棄置張數決定 Then 的強制抽牌張數；
    // 場景自身進垃圾桶是啟動代價，見 exactStageCosts。
    'BS8-100': [{ kind: 'discard-hand-then-draw-same', energyColor: 'blue' }],
    // BS9-023 Atelier of Lies：只有己方餅乾承載對手持有的 HP 卡時，
    // 啟動後可讓最多兩張己方餅乾本回合攻擊傷害 +1。
    'BS9-023': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 2 },
        condition: { kind: 'cookie-has-opponent-hp', side: 'self' },
      },
    ],
    // === BS2 場景卡 ===
    'BS2-051': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS2-081': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      // 官方文字是《Place this card in the trash.》，不是「橫置」，RESTS_THIS_CARD_PATTERN
      // 抓不到，之前完全沒實作這個代價，變成可以每回合無限重複發動。
      { kind: 'stage-source-to-trash' },
    ],
    'BS3-023': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: 'During this turn, that Cookie gains +1 attack damage.',
            effects: [
              {
                kind: 'modify-attack',
                amount: 1,
                duration: 'this-turn',
                target: { side: 'self', min: 0, max: 1 },
              },
            ],
          },
          {
            label: 'Return 1 card from the top of this Cookie\'s HP to your hand.',
            effects: [
              {
                kind: 'hp-to-hand',
                amount: 1,
                target: { side: 'self', min: 0, max: 1 },
              },
            ],
          },
        ],
      },
    ],
    // BS5-022 Pitaya Dragon Cookie's Nest：<Place 1 card from the top of your
    // LV.2 or higher Cookie's HP into the trash.> 是本技能代價（見
    // exactStageCosts），「that Cookie」以 costSelected 指到代價選中的那張
    // 餅乾；抽牌段的 [Pitaya Dragon Cookie] 條件是戰鬥區指名卡名條件。
    'BS5-022': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, costSelected: true },
      },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Pitaya Dragon Cookie',
        },
      },
    ],
    'BS3-047': [
      {
        kind: 'hand-to-break-by-level-sum',
        targetSum: 3,
        energyColor: 'yellow',
      },
      {
        kind: 'break-to-battle',
        amount: 1,
        exactLevel: 3,
        energyColor: 'yellow',
      },
    ],
    'BS3-048': [
      {
        kind: 'modify-attack-by-break-count',
        target: { side: 'self', min: 0, max: 1, minLevel: 2 },
        duration: 'this-turn',
        perCount: 1,
        exactBreakLevel: 3,
        breakEnergyColor: 'yellow',
      },
    ],
    'BS3-071': [
      {
        kind: 'disable-flip',
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 2 },
        // 官方文字「If a selected Cookie is LV.3, place this card in the
        // trash.」是依附在這次選擇結果上的場景卡自我送棄，不是看場面狀態
        // 的一般條件，見 DisableFlipEffect.trashSourceIfTargetLevel 註解。
        trashSourceIfTargetLevel: 3,
      },
    ],
    'BS3-072': [
      {
        kind: 'rest-support',
        side: 'opponent',
        amount: 1,
        activeOnly: true,
        optional: true,
        condition: { kind: 'opponent-support-count-at-least', count: 5 },
      },
    ],
    'BS3-095': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: 'View 3 cards from the top of your deck; place them back to the top of your deck in any order.',
            effects: [{ kind: 'inspect-deck', lookCount: 3, pickCount: 0, restDestination: 'top' }],
          },
          {
            label: 'Draw 1 card from your deck and place this card at the bottom of your deck.',
            effects: [
              { kind: 'draw', amount: 1 },
              { kind: 'stage-source-to-deck', destination: 'bottom' },
            ],
          },
        ],
      },
    ],
    'BS3-096': [
      {
        kind: 'draw',
        amount: 2,
        condition: { kind: 'hand-count-at-most', count: 2 },
      },
    ],
    'BS3-119': [{ kind: 'deck-to-trash', amount: 3, side: 'opponent' }],
    'BS3-120': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: 'Place up to 2 cards from the top of your deck into the trash.',
            effects: [{ kind: 'deck-to-trash', amount: 2, side: 'self' }],
          },
          {
            label: 'View 3 cards from the top of your deck. Out of the 3 cards, reveal up to 1 {P} card and add that card to your hand. Then, place the remaining cards and this card in the trash.',
            effects: [
              {
                kind: 'inspect-deck',
                lookCount: 3,
                pickCount: 1,
                filterColor: 'purple',
                optionalPick: true,
                restDestination: 'trash',
              },
              { kind: 'stage-source-to-trash' },
            ],
          },
        ],
      },
    ],
    'BS3-024': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'P-028': [
      {
        kind: 'hand-to-break',
        amount: 1,
        energyColor: 'yellow',
        minLevel: 2,
      },
      {
        kind: 'break-to-hand',
        amount: 1,
        energyColor: 'yellow',
        maxLevel: 1,
        optional: true,
      },
    ],
    'P-032': [
      {
        kind: 'modify-attack-cost',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          keyword: 'ancient',
        },
        energyCost: { neutral: 1 },
        duration: 'this-turn',
      },
    ],
    'BS4-110': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'trash-count-at-most', count: 15 },
      },
    ],
    'BS4-022': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: {
          side: 'self',
          min: 0,
          max: 1,
          minLevel: 2,
          energyColor: 'red',
        },
      },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS4-088': [
      {
        kind: 'return-to-hand',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          maxLevel: 2,
          minRemainingHp: 4,
          energyColor: 'blue',
        },
      },
    ],
    'BS4-044': [
      {
        kind: 'hand-to-hp',
        target: { side: 'self', min: 0, max: 1 },
        selectTarget: true,
        optional: true,
      },
    ],
    'BS4-066': [
      {
        kind: 'support-to-hp',
        target: { side: 'self', min: 0, max: 1 },
        energyColor: 'green',
        selectTarget: true,
        optional: true,
      },
    ],
    'BS4-111': [
      { kind: 'field-to-deck-bottom-all', maxLevel: 2 },
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, minLevel: 3, maxLevel: 3 },
      },
    ],
    // BS5-044 Ananas Dragon Cookie's Nest：【Activate】<{Y}><Rest this card.>
    // During this turn, if any of your Cookies gained HP, 選至多 1 張對手餅乾
    // 1 傷害。Then, 1 of your [Ananas Dragon Cookie] 獲得 +1 HP。gained HP
    // 條件由 cookiesGainedHpThisTurn 記錄（gain-hp 效果結算時寫入）。
    'BS5-044': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'cookie-gained-hp-this-turn' },
      },
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 0,
          max: 1,
          cardName: 'Ananas Dragon Cookie',
        },
      },
    ],
    // BS5-066 Longan Palace：<{G}> Place in your stage area. When your turn
    // ends, <discard 1 card.> Set up to 1 card from your support area as
    // active. Then, if [Longan Dragon Cookie] is in your battle area, draw up
    // to 1 card from your deck. 被動回合結束觸發（endPhase），沒有 {mob}
    // 標記所以 cannot be manually activated；棄牌是效果鏈第一個效果（由
    // pendingAbilityEffect 通道讓玩家選要棄的手牌），代價列留空。
    'BS5-066': [
      { kind: 'discard-hand', count: 1 },
      { kind: 'set-active', supportCount: 1 },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Longan Dragon Cookie',
        },
      },
    ],
    'BS5-088': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
      {
        kind: 'draw-up-to',
        max: 2,
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Lotus Dragon Cookie',
        },
      },
    ],
    'BS5-110': [
      { kind: 'deck-to-trash', amount: 2, side: 'self' },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Lychee Dragon Cookie',
        },
      },
    ],
    // BS6-043 Timecraft Garage：回合結束時先將手牌黃餅乾放進休息區，
    // 然後玩家可選最多 2 張疲勞支援卡轉為活躍，最後抽最多 1 張。
    'BS6-043': [
      { kind: 'hand-to-break', amount: 1, energyColor: 'yellow' },
      { kind: 'set-active', supportCount: 2, selectable: true, optional: true },
      { kind: 'draw-up-to', max: 1 },
    ],
    'BS6-064': [
      {
        kind: 'hand-to-support',
        amount: 1,
        rested: false,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    'BS6-086': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, energyColor: 'blue' },
      },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    // BS7-022 Scovillia Quarters：本回合己方【Arena】Cookie 造成過效果傷害
    // 後，選擇至多 1 張對手餅乾造成 1 傷害。
    'BS7-022': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'arena-cookie-dealt-effect-damage-this-turn' },
      },
    ],
    // BS7-043 Crème Knights' Quarters：啟動費用 1 黃色能量；本回合有
    // Arena Cookie 進入休息區後，選擇至多 1 張己方 Cookie +1 HP。
    'BS7-043': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1 },
        condition: { kind: 'arena-cookie-placed-in-break-this-turn' },
      },
    ],
    // BS7-065 Cookie Games Stadium：橫置場景後從支援區登場至多 1 張
    // Arena Cookie；只有真的登場才進入後續抽牌。
    'BS7-065': [
      {
        kind: 'support-to-battle',
        amount: 1,
        keyword: 'arena',
        thenEffects: [{ kind: 'draw-up-to', max: 1 }],
      },
    ],
    // BS7-086 Temple of the Sun Central Arena：啟動後抽最多 1 張；藍色
    // Arena 手牌是啟動代價，見 exactStageCosts。
    'BS7-086': [{ kind: 'draw-up-to', max: 1 }],
    // BS7-107 Parfaedia Quarters：把棄牌區最多 2 張沒有 FLIP 的 Arena
    // Cookie 依選擇順序放到牌庫底。
    'BS7-107': [
      {
        kind: 'trash-to-deck',
        max: 2,
        excludeFlip: true,
        cookieOnly: true,
        keyword: 'arena',
        destination: 'bottom',
      },
    ],
    // BS9-047 Yogurt River of Rebirth：放置的黃色能量與 Activate 的
    // 橫置自身／棄 1 手牌分屬不同時機；回收只接受實際有 FLIP 的 Cookie。
    'BS9-047': [{
      kind: 'trash-to-hand',
      max: 1,
      cookieOnly: true,
      hasFlip: true,
    }],
    // BS9-070 Puppet Theater Stage：啟動後檢查雙方支援區張數及本回合
    // 支援卡送棄數，再把牌庫頂至多一張以活躍狀態放入支援區。
    'BS9-070': [{
      kind: 'deck-to-support',
      amount: 1,
      rested: false,
      condition: {
        kind: 'all-of',
        conditions: [
          { kind: 'support-count-less-than-opponent', difference: 0 },
          { kind: 'support-cards-trashed-this-turn-at-least', count: 2 },
        ],
      },
    }],
    // BS9-095 Spire of Deceit：Shadow Milk 攻擊時，手牌至多 5 張抽最多 1。
    // 這是場景的攻擊觸發，不是可由玩家主動啟動的效果。
    'BS9-095': [{
      kind: 'draw-up-to',
      max: 1,
      condition: { kind: 'hand-count-at-most', count: 5 },
    }],
    // BS9-118 Endless Game of Chess：任一玩家皆可在自己的回合啟動，
    // 棄 1 張手牌後磨對手 Cookie 的最上方 HP。
    'BS9-118': [{
      kind: 'hp-to-trash',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }],
  }
  // 無 Activate 標記的 Stage 持續效果不能塞進 `effects`：它們沒有被玩家啟動
  // 的單一結算點，必須在每次攻擊費用查詢時由目前場面重新計算。
  const exactStaticAttackCostModifiers: Partial<
    Record<string, StageAttackCostModifier[]>
  > = {
    // BS8-075 The Ivory Pagoda：不論場景持有者是誰，任何支援區滿六張的
    // 玩家都各自增加一點中性攻擊費用。
    'BS8-075': [{
      operation: 'increase',
      energyCost: { neutral: 1 },
      appliesTo: 'all-players',
      condition: {
        kind: 'support-count-at-least',
        count: 6,
        player: 'affected-player',
      },
    }],
    // BS8-125：僅此場景持有者的 Dark Cacao Cookie，且持有者垃圾桶達
    // 十五張時，才減少一點紫色攻擊費用。
    'BS8-125': [{
      operation: 'reduce',
      energyCost: { purple: 1 },
      appliesTo: 'stage-owner',
      targetCardName: 'Dark Cacao Cookie',
      condition: {
        kind: 'trash-count-at-least',
        count: 15,
        player: 'stage-owner',
      },
    }],
  }
  const exactStageCosts: Partial<Record<string, AbilityCost>> = {
    'ST10-020': { energy: {}, discardHand: 0 },
    'ST9-020': { energy: {}, discardHand: 0 },
    'ST8-020': { energy: {}, discardHand: 0 },
    'ST7-020': {energy:{yellow:1},discardHand:0},
    'ST6-020': {energy:{},discardHand:0,hpToTrash:{amount:1}},
    'BS12-102': { energy: { black: 1 }, discardHand: 0 },
    'BS12-084': { energy: { purple: 1 }, discardHand: 0, trashToDeckBottom: { count: 2, cookieOnly: true, blockerOnly: true } },
    'BS12-067': { energy: { blue: 1 }, discardHand: 0 },
    'BS12-030': { energy: { yellow: 1 }, discardHand: 0 },
    'BS12-048': { energy: {}, discardHand: 0 },
    // BS10-019 requires both the red activation energy and one hand discard;
    // the stage itself is rested separately through `restSource`.
    'BS10-019': { energy: { red: 1 }, discardHand: 1 },
    'BS11-011': { energy: { red: 1 }, discardHand: 0 },
    'BS11-028': {
      energy: {},
      discardHand: 0,
      hpToTrash: { amount: 1, energyColor: 'yellow' },
    },
    // BS11-045：啟動費用是 2G；`<Rest this card.>` 仍由 activation text
    // 的 restSource 解析，不能把休息場景誤當成額外支付。
    'BS11-045': { energy: { green: 2 }, discardHand: 0 },
    // BS11-062：Place this card in your trash. 是場景啟動代價，並非效果鏈
    // 中的普通移動；支付後才能結算查看對手手牌。
    'BS11-062': { energy: {}, discardHand: 0, stageSourceToTrash: true },
    // BS11-083：啟動支付 1P，並將來源場景送入棄牌區；Refresh 門檻只
    // 約束 replacement effect，不得讓未 Refresh 時無法支付／移動來源。
    'BS11-083': { energy: { purple: 1 }, discardHand: 0, stageSourceToTrash: true },
    // BS11-108：啟動只休息來源場景；Special Play 是效果條件，不是付款。
    'BS11-108': { energy: {}, discardHand: 0 },
    'BS1-026': {
      energy: {},
      discardHand: 0,
      hpToTrash: { amount: 1 },
    },
    'BS1-052': { energy: { yellow: 2 }, discardHand: 0 },
    'BS1-078': { energy: {}, discardHand: 0 },
    'BS8-024': { energy: { red: 2 }, discardHand: 0 },
    'BS8-025': {
      energy: { red: 1 },
      discardHand: 0,
      trashBattleCookie: { count: 1, faint: true },
    },
    'BS8-049': { energy: { yellow: 1 }, discardHand: 0 },
    'BS8-050': { energy: {}, discardHand: 0 },
    'BS8-099': { energy: { blue: 2 }, discardHand: 0 },
    'BS8-100': {
      energy: { blue: 1 },
      discardHand: 0,
      stageSourceToTrash: true,
    },
    'BS9-023': { energy: { red: 1 }, discardHand: 0 },
    'BS9-047': { energy: {}, discardHand: 1 },
    'BS9-070': { energy: { green: 1 }, discardHand: 0 },
    'BS9-095': { energy: {}, discardHand: 0 },
    'BS9-118': { energy: {}, discardHand: 1 },
    'BS2-051': { energy: {}, discardHand: 1 },
    'BS2-081': { energy: { purple: 1 }, discardHand: 0 },
    'BS3-024': {
      energy: { red: 2 },
      trashBattleCookie: { count: 1, energyColor: 'red' },
    },
    'P-028': { energy: { yellow: 1 } },
    'P-032': { energy: { neutral: 2 } },
    'BS4-110': { energy: { purple: 1 }, discardHand: 2 },
    'BS4-022': { energy: { red: 2 }, discardHand: 0 },
    'BS4-088': { energy: { blue: 1 }, discardHand: 1 },
    'BS4-044': { energy: { yellow: 2 }, discardHand: 1 },
    'BS4-066': { energy: { green: 3 }, discardHand: 0 },
    // BS5-022 Pitaya Dragon Cookie's Nest：【Activate】<{R}><Rest this
    // card.><Place 1 card from the top of your LV.2 or higher Cookie's HP
    // into the trash.> <Rest this card.> 由 RESTS_THIS_CARD_PATTERN 抓，
    // 這裡只要補能量與 hpToTrash 的等級條件。效果見 exactStageEffects。
    'BS5-022': {
      energy: { red: 1 },
      discardHand: 0,
      hpToTrash: { minLevel: 2 },
    },
    // BS5-044 Ananas Dragon Cookie's Nest：<{Y}> Place in your stage area.
    // 【Activate】<{Y}><Rest this card.> 代價（能量 + rest）由通關解析取得，
    // 效果見 exactStageEffects。
    'BS5-044': {
      energy: { yellow: 1 },
      discardHand: 0,
    },
    // BS5-066 Longan Palace：<{G}> Place in your stage area. 被動回合結束
    // 觸發，代價為 0（棄牌在效果鏈中處理，見 exactStageEffects）。
    'BS5-066': {
      energy: {},
      discardHand: 0,
    },
    'BS5-088': {
      energy: { blue: 1 },
      discardHand: 0,
    },
    'BS5-110': {
      energy: { purple: 1 },
      discardHand: 0,
    },
    // BS6-043 的黃卡手牌進休息區，是回合結束自動效果的第一段，
    // 不是場景啟動代價；避免走尚未通用化的 AbilityCost.handToBreakArea。
    'BS6-043': { energy: {}, discardHand: 0 },
    'BS6-086': { energy: {}, discardHand: 2 },
    'BS7-022': { energy: { red: 1 }, discardHand: 0 },
    'BS7-043': { energy: { yellow: 1 }, discardHand: 0 },
    'BS7-065': { energy: {}, discardHand: 0 },
    'BS7-086': {
      energy: {},
      discardHand: 1,
      discardHandColor: 'blue',
      discardHandKeyword: 'arena',
    },
    'BS7-107': { energy: {}, discardHand: 0 },
  }
  const stageEffects =
    exactStageEffects[card.cardNumber] ??
    exactStageEffects[card.baseCardNumber] ??
    P_EXACT_EFFECTS[card.cardNumber] ??
    P_EXACT_EFFECTS[card.baseCardNumber]
  const staticAttackCostModifiers =
    exactStaticAttackCostModifiers[card.cardNumber] ??
    exactStaticAttackCostModifiers[card.baseCardNumber]
  if (stageEffects || staticAttackCostModifiers) {
    return {
      placementCost: placement.cost,
      cost:
        exactStageCosts[card.cardNumber] ??
        exactStageCosts[card.baseCardNumber] ??
        P_EXACT_SKILL_COSTS[card.cardNumber] ??
        P_EXACT_SKILL_COSTS[card.baseCardNumber] ??
        (activation?.cost ?? {}),
      text: sourceText,
      effects: stageEffects ?? [],
      ...(staticAttackCostModifiers
        ? { staticAttackCostModifiers }
        : {}),
      // BS3-095@1 這個異畫版本的官方文字缺了「<Rest this card.>」（base／@2 都有），
      // 判斷是來源網站對該版本的資料缺漏，不是規則差異，固定以 baseCardNumber 覆寫。
      restSource:
        card.cardNumber === 'ST5-022' ||
        card.baseCardNumber === 'BS3-095' ||
        RESTS_THIS_CARD_PATTERN.test(activationText ?? ''),
      ...(card.cardNumber === 'ST5-022' ? { triggered: true } : {}),
      ...(card.cardNumber === 'BS9-095' || card.baseCardNumber === 'BS9-095'
        ? {
            triggered: true,
            triggerOnAttackCardName: 'Shadow Milk Cookie',
            triggerOnAttackHandCountAtMost: 5,
          }
        : {}),
      ...(card.cardNumber === 'BS9-118' || card.baseCardNumber === 'BS9-118'
        ? { ownerIndependent: true, oncePerTurn: true }
        : {}),
      ...(card.baseCardNumber === 'ST7-020' || card.baseCardNumber === 'ST9-020' || card.baseCardNumber === 'BS11-083' || card.baseCardNumber === 'BS12-030' || card.baseCardNumber === 'BS12-084'
        ? { allowInactiveConditionalEffects: true }
        : {}),
      ...(activation?.markers.includes('t1') ? { oncePerTurn: true } : {}),
      ...(endPhaseScope ? { endPhase: true, endPhaseScope } : {}),
    }
  }

  if (!activation) return undefined

  // 通用化解析：使用 activation 部分作為效果文字
  const conversion = convertOfficialCardEffects({
    ...card,
    type: 'stage',
    attackText: activationText ?? card.attackText,
  })
  if (conversion.status !== 'supported') return undefined

  return {
    placementCost: placement.cost,
    cost: activation.cost,
    text: sourceText,
    effects: conversion.effects,
    restSource: RESTS_THIS_CARD_PATTERN.test(activationText ?? ''),
    ...(activation.markers.includes('t1') ? { oncePerTurn: true } : {}),
    ...(endPhaseScope ? { endPhase: true, endPhaseScope } : {}),
  }
}

export const convertOfficialCardEffectSet = (
  cards: OfficialCardRecord[],
): OfficialEffectConversion[] => cards.map(convertOfficialCardEffects)


export const convertOfficialCookieSkill = (
  card: OfficialCardRecord,
): CardSkill | undefined => {
  if (card.type !== 'cookie' && card.type !== 'flip') {
    return undefined
  }

  const cardKey = card.cardNumber.includes('@')
    ? card.baseCardNumber || card.cardNumber.split('@')[0]
    : card.cardNumber
  const skillText = card.skill.text ?? exactCookieSkillTextOverrides[cardKey]
  if (!skillText) return undefined
  const effectiveCard = card.skill.text
    ? card
    : { ...card, skill: { ...card.skill, text: skillText } }
  const conversion = convertOfficialCardEffects(
    effectiveCard.type === 'flip' ? { ...effectiveCard, type: 'cookie' } : effectiveCard,
  )
  const cost = P_EXACT_SKILL_COSTS[cardKey] ?? exactCookieSkillCosts[cardKey] ?? parseAbilityCost(skillText)
  const parsed = parseOfficialCardText(skillText)
  const endPhaseScope = getEndPhaseScope(skillText)

  if (
    conversion.status !== 'supported' ||
    !parsed
  ) {
    return undefined
  }

  return {
    trigger:
      P_EXACT_SKILL_TRIGGERS[cardKey] ??
      exactCookieSkillTriggers[cardKey] ??
      (/(?:when|if) this Cookie is played from the (?:trash|support|break)(?: area)?/i.test(skillText)
        ? 'on-play'
        : undefined) ??
      (parsed.markers.includes('bl') &&
      /redirect\s+the\s+attack\s+to\s+this\s+Cookie/i.test(skillText)
        ? 'block'
        : parsed.markers.includes('mob')
          ? 'activate'
          : parsed.markers.includes('ap')
            ? 'on-play'
            : 'passive'),
    oncePerTurn: parsed.markers.includes('t1'),
    ...(cardKey === 'BS12-007' ? { equippedAttackDisablesFlip: true } : {}),
    ...(cardKey === 'BS12-077' ? { equippedAttackBlockerPrevention: { hostCardName: 'Rockstar Cookie' } } : {}),
    ...(cardKey === 'BS12-089' ? { battleOpponentAttackEffectPrevention: { level: 3 } } : {}),
    ...(cardKey === 'BS12-062' ? { equippedAttackTrigger: { hostCardName: 'Popping Candy Cookie',
      effects: [{ kind: 'draw-up-to' as const, max: 2, condition: { kind: 'hand-count-at-most' as const, count: 5 } }] } } : {}),
    yourTurn: exactCookieSkillYourTurn[cardKey] ?? parsed.markers.includes('mt'),
    restSource: RESTS_THIS_CARD_PATTERN.test(skillText),
    cost,
    ...(P_EXACT_SPECIAL_PLAY_COSTS[cardKey] ?? exactCookieSkillSpecialPlayCosts[cardKey]
      ? {
          specialPlayCost:
            P_EXACT_SPECIAL_PLAY_COSTS[cardKey] ?? exactCookieSkillSpecialPlayCosts[cardKey],
        }
      : {}),
    ...(P_SOURCE_ENERGY[cardKey] ?? exactCookieSkillSourceEnergy[cardKey]
      ? { sourceEnergy: P_SOURCE_ENERGY[cardKey] ?? exactCookieSkillSourceEnergy[cardKey] }
      : {}),
    ...(exactCookieSkillFaintOptional[cardKey]
      ? { faintOptional: true }
      : {}),
    text: conversion.sourceText,
    effects: conversion.effects,
    ...(cardKey === 'BS12-088' ? {
      faintEffects: [{ kind: 'draw-up-to' as const, max: 2 }],
      faintCost: { energy: {}, discardHand: 1, discardHandKeyword: 'arena' as const },
    } : {}),
    ...(cardKey === 'BS12-090' ? {
      faintEffects: [{ kind: 'break-to-trash' as const, max: 1, exactLevel: 1,
        condition: { kind: 'break-blocker-cookie-count-at-least' as const, count: 4 } }],
      faintCost: { energy: {} },
    } : {}),
    ...(cardKey === 'BS12-091' ? {
      faintEffects: [{ kind: 'trash-to-hand' as const, max: 1, cookieOnly: true, blockerOnly: true, excludeCardName: 'Caramel Arrow Cookie' }],
      faintCost: { energy: {}, deckToTrash: { amount: 3 } },
    } : {}),
    ...(cardKey === 'BS12-055' ? { activationOriginThisTurn: 'support' as const } : {}),
    // Official Korean FAQ: HP >= 2 still permits the BS8-003 discard cost;
    // only its HP-gain effect is skipped. BS8-002 has the opposite ruling.
    // BS11-089 likewise always permits the On Play cost; its Refresh-gated
    // HP gain is checked after the automatic mill cost and any Refresh.
    ...(cardKey === 'BS8-003' || cardKey === 'BS11-089' || cardKey === 'BS12-073' || cardKey === 'BS12-075' || cardKey === 'ST10-005' || cardKey === 'P-177'
      ? { effectConditionsAtResolution: true }
      : {}),
    // ST8-012's Item condition gates only its damage clause. The printed Then
    // remains independently available when no qualifying own Item was used.
    ...(cardKey === 'ST8-012' ? { effectConditionsAtResolution: true } : {}),
    ...(exactCookieSkillPassiveEffects[cardKey]
      ? { passiveEffects: exactCookieSkillPassiveEffects[cardKey] }
      : {}),
    ...(exactCookieSkillAttackRestrictions[cardKey]
      ? { cannotAttackCondition: exactCookieSkillAttackRestrictions[cardKey] }
      : {}),
    ...(exactCookieSkillOnPlayEffects[cardKey]
      ? { onPlayEffects: exactCookieSkillOnPlayEffects[cardKey] }
      : {}),
    ...(exactCookieSkillOnPlayEffects[cardKey]
      ? {
          onPlayCost:
            exactCookieSkillOnPlayCosts[cardKey] ??
            { energy: {}, discardHand: 0 },
        }
      : {}),
    faint: FAINT_TRIGGER_PATTERN.test(skillText),
    endPhase: endPhaseScope !== undefined,
    ...(endPhaseScope ? { endPhaseScope } : {}),
    afterDamage: /(?:after|when)\s+(?:receiving|taking)\s+damage/i.test(
      skillText,
    ),
    oncePerGame: /once per game/i.test(skillText),
    // 只認「來源自己目前在休息區」這個前提句式（BS3-025），不能用寬鬆的
    // 「文字裡有提到 break area」去比對——P-016／BS3-036／BS1-035／BS1-038
    // 的文字都提到 break area，但那是效果的目標／去向（送某張卡進休息區），
    // 不是這個技能本身只能從休息區發動的前提，誤判會讓 findSkillSource 在
    // 這些卡意外流落休息區時把它們當成可發動的技能來源。
    fromBreakArea: /this Cookie is in your break area/i.test(skillText),
    onPlayFromBreakArea: /when this Cookie is played from the break area/i.test(skillText),
    fromTrashArea:
      P_FROM_TRASH.has(cardKey) ||
      /(?:when|if) this Cookie (?:is|was) played from (?:(?:your|the) )?trash/i.test(skillText),
    fromSupportArea:
      cardKey === 'BS12-052' ||
      cardKey === 'BS12-038' ||
      P_FROM_SUPPORT.has(cardKey) ||
      /when this Cookie is played from the support area/i.test(skillText),
  }
}
