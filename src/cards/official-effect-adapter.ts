import type {
  AbilityCost,
  EnergyCost,
  CardAbility,
  CardSkill,
  CardEffect,
  EndPhaseScope,
  EffectCondition,
  EffectTargetSelector,
  FlipAbility,
  TrapAbility,
  StageAbility,
  StageAttackCostModifier,
  ReturnToHandEffect,
  SkillTrigger,
} from '../game'
import { parseOfficialCardText } from './official-text-parser'
import type { OfficialCardRecord } from './types'
import { DECK_ADDITION_EFFECTS, getDeckAdditionAttackEffects, getDeckAdditionTrap } from './bs12-deck-addition-effects'
import {
  P_EXACT_ATTACK_EFFECTS,
  P_EXACT_EFFECTS,
  P_EXACT_FLIP_EFFECTS,
  P_EXACT_ITEM_ACTIVATION_COST_OVERRIDES,
  P_EXACT_SKILL_COSTS,
  P_EXACT_SPECIAL_PLAY_COSTS,
  P_EXACT_SKILL_TRIGGERS,
  P_FROM_SUPPORT,
  P_FROM_TRASH,
  P_SOURCE_ENERGY,
} from './p-card-effects'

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

// 官方文字對「Rest this card.」的措辭不一致，BS2-051 用「Card Rests.」，需一併比對
// Cookie REST is a declaration cost only when bracketed, not an optional Then effect (BS12-016).
const RESTS_THIS_CARD_PATTERN = /Rest this card|Card Rests|<\s*Rest this Cookie[.!]?\s*>/i
const STAGE_ACTIVATE_MARKER_PATTERN = /\{mob\}|【Activate】/i
// 昏厥觸發措辭不一致：多數卡是「When this Cookie faints」，P-011 用「If this Cookie has fainted」
const FAINT_TRIGGER_PATTERN = /When this Cookie faints|If this Cookie has fainted/i

const YOUR_TURN_END_PHASE_PATTERN =
  /(?:when (?:your|this) turn ends|at the end of (?:your|this) turn)/i
const OPPONENT_TURN_END_PHASE_PATTERN =
  /(?:when (?:your )?opponent[’']s turn ends|at the end of (?:your |the )?opponent[’']s turn)/i

const getEndPhaseScope = (text: string): EndPhaseScope | undefined => {
  if (OPPONENT_TURN_END_PHASE_PATTERN.test(text)) return 'opponent-turn'
  if (YOUR_TURN_END_PHASE_PATTERN.test(text)) return 'your-turn'
  return undefined
}

const getEffectText = (card: OfficialCardRecord): string | null => {
  if (card.type === 'cookie') {
    return card.skill.text
  }

  if (card.type === 'flip') {
    // 部分官方 FLIP 記錄將效果文案放在 skill.text；runtime 仍須視為 FLIP。
    return card.flipText ?? card.skill.text
  }

  return card.skill.text ?? card.attackText
}

const parseTarget = (text: string): EffectTargetSelector | null => {
  const match = text.match(
    /Select\s+(up to\s+)?(\d+)\s+of\s+(your opponent's|your)(\s+other)?(?:\s+\{[RYGBPKN]\})?\s+(?:LV\.(\d+)\s+)?Cookies/i,
  )

  if (match) {
    const target: EffectTargetSelector = {
      side: match[3].toLowerCase().includes("opponent's")
        ? 'opponent'
        : 'self',
      min: match[1] ? 0 : Number(match[2]),
      max: Number(match[2]),
    }

    if (match[4]) {
      target.excludeSource = true
    }

    if (match[5]) {
      target.maxLevel = Number(match[5])
    }

    const textAfterTarget = text.slice(match.index ?? 0)
    const remainingHpMatch = textAfterTarget.match(
      /remaining HP is (\d+)(\s+or more)?/i,
    )
    const exactHpRemainingMatch = textAfterTarget.match(/\bwith (\d+) HP remaining\b/i)
    const maximumHpRemainingMatch = textAfterTarget.match(/\bwith (\d+) or less HP remaining\b/i)
    if (maximumHpRemainingMatch) target.maxRemainingHp = Number(maximumHpRemainingMatch[1])
    const minimumLevelMatch = textAfterTarget.match(/LV\.(\d+) or higher/i)

    if (remainingHpMatch) {
      if (remainingHpMatch[2]) {
        target.minRemainingHp = Number(remainingHpMatch[1])
      } else {
        target.remainingHp = Number(remainingHpMatch[1])
      }
    }

    if (minimumLevelMatch) {
      target.minLevel = Number(minimumLevelMatch[1])
    }
    if (exactHpRemainingMatch) {
      target.minRemainingHp = Number(exactHpRemainingMatch[1])
      target.maxRemainingHp = Number(exactHpRemainingMatch[1])
    }

    return target
  }

  if (/\bthis Cookie\b/i.test(text)) {
    return {
      side: 'self',
      min: 1,
      max: 1,
      sourceOnly: true,
    }
  }

  return null
}

const parseCondition = (text: string): EffectCondition | undefined => {
  // This event includes hand/battle-to-Break placement; it is neither a
  // present Break-area count nor a Cookie-fainted-only condition.
  if (/(?:during\s+this\s+turn,\s*)if\s+an?\s+【Arena】\s+Cookie\s+has\s+been\s+placed\s+in\s+your\s+break\s+area\b/i.test(text)) {
    return { kind: 'arena-cookie-placed-in-break-this-turn' }
  }
  const breakLevelMatch = text.match(/break area is LV\.(\d+) or higher/i)
    ?? text.match(/\byour break area is LV\.(\d+) or above/i)
  if (breakLevelMatch) {
    return {
      kind: 'break-level-at-least',
      level: Number(breakLevelMatch[1]),
    }
  }

  // 官方文字用詞順序不一致：「contains N or more cards」與「contains N cards or more」都有。
  const supportCountMatch = text.match(
    /support area contains?\s+(\d+)\s+(?:cards?\s+or\s+more|or\s+more\s+cards?)/i,
  ) ?? text.match(/\bif there are\s+(\d+)\s+cards?\s+or\s+more\s+in your support area\b/i)
  if (supportCountMatch) {
    return {
      kind: 'support-count-at-least',
      count: Number(supportCountMatch[1]),
    }
  }

  const handCountAtMostMatch = text.match(/(\d+) cards? or less in your hand/i)
  if (handCountAtMostMatch) {
    return {
      kind: 'hand-count-at-most',
      count: Number(handCountAtMostMatch[1]),
    }
  }

  // BS9-002（以及同系列的 EXTRA／物品條件）檢查「對手上一回合」中
  // 特定顏色與等級的己方餅乾是否昏厥。這和本回合計數器是不同時間窗，
  // 不能降級成 cookies-fainted-this-turn-at-least。
  const previousOpponentTurnFaintMatch = text.match(
    /if\s+your\s+(?:\{([RYGBPKN])\}\s+)?LV\.(\d+)\s+Cookies?\s+fainted\s+during\s+your\s+opponent['’]s\s+previous\s+turn/i,
  )
  if (previousOpponentTurnFaintMatch) {
    const colorToken = previousOpponentTurnFaintMatch[1]?.toUpperCase()
    const energyColor = colorToken === 'R'
      ? 'red'
      : colorToken === 'Y'
        ? 'yellow'
        : colorToken === 'G'
          ? 'green'
          : colorToken === 'B'
            ? 'blue'
            : colorToken === 'P'
              ? 'purple'
              : colorToken === 'K'
                ? 'black'
                : undefined
    return {
      kind: 'cookies-fainted-during-opponent-previous-turn-at-least',
      side: 'self',
      count: 1,
      ...(energyColor ? { energyColor } : {}),
      minLevel: Number(previousOpponentTurnFaintMatch[2]),
      maxLevel: Number(previousOpponentTurnFaintMatch[2]),
    }
  }

  // 官方卡文會把「本回合曾昏厥」寫在效果句前（例如 BS8-010：
  // "During this turn, if your Cookie fainted, ..."），也可能省略
  // "During this turn" 而只保留 "if ... fainted this turn"。這是規則層
  // 已有明確計數器的共用條件，必須在 generic parser 保留，不能因未命中
  // 其他牌卡的 exact map 就降級成無條件效果。
  const cookiesFaintedThisTurnMatch = text.match(
    /(?:during\s+this\s+turn,\s*)?if\s+(?:(\d+)\s+or\s+more\s+of\s+)?(your\s+opponent['’]s|your)\s+Cookies?\s+(?:has\s+)?fainted(?:\s+(?:during\s+)?this\s+turn)?/i,
  )
  if (cookiesFaintedThisTurnMatch) {
    return {
      kind: 'cookies-fainted-this-turn-at-least',
      side: /^your\s+opponent/i.test(cookiesFaintedThisTurnMatch[2])
        ? 'opponent'
        : 'self',
      count: cookiesFaintedThisTurnMatch[1]
        ? Number(cookiesFaintedThisTurnMatch[1])
        : 1,
    }
  }

  // BS4-083「if your hand contains 5 cards or more」。
  const handCountAtLeastMatch = text.match(
    /your hand contains?\s+(\d+)\s+cards?\s+or\s+more/i,
  )
  return handCountAtLeastMatch
    ? { kind: 'hand-count-at-least', count: Number(handCountAtLeastMatch[1]) }
    : undefined
}

const isUnsupportedBracketCost = (text: string): boolean => {
  const brackets = text.match(BRACKET_COST_RE) ?? []

  for (const bracket of brackets) {
    const inner = bracket.slice(1, -1).trim()

    if (/^(?:\{[A-Z]\})+$/.test(inner)) {
      continue
    }

    if (/^Discard\s+\d+\s+card(?:s)?\.?$/i.test(inner)) {
      continue
    }

    if (
      /^Place\s+\d+\s+card(?:s)?\s+from\s+your\s+support\s+area\s+into\s+the\s+trash\.?$/i.test(
        inner,
      )
    ) {
      continue
    }

    if (
      /Place\s+.+Cookie\s+from\s+your\s+battle\s+area\s+into\s+the\s+trash/i.test(
        inner,
      )
    ) {
      continue
    }

    if (
      /^Place\s+\d+\s+(?:\{[A-Z]\}\s+)?Cookie\s+from\s+your\s+hand\s+into\s+your\s+break\s+area\.?$/i.test(
        inner,
      )
    ) {
      continue
    }

    if (/(?:Place|Take|Discard)/i.test(inner)) {
      return true
    }
  }

  return false
}

const COST_OR_MARKER_RE = /\{[A-Za-z0-9_]+\}/g
const BRACKET_COST_RE = /(?:<|《)[^>》]*(?:>|》)/g
const DRAW_ONLY_RE = /^(?:You can\s+)?Draw\s+(up to\s+)?(\d+)\s+card(?:s)?\s+from\s+your\s+deck\.?$/i
const DECK_TO_SUPPORT_RE = /^Take\s+(\d+)\s+card(?:s)?\s+from\s+the\s+top(?:\s+of)?\s+your\s+deck\s+and\s+place\s+(?:it|them)\s+in\s+your\s+support\s+area\s+as\s+active\.?$/i
const BREAK_TO_TRASH_RE = /^(?:If\s+your\s+break\s+area\s+is\s+LV\.(\d+)\s+or\s+higher,\s+)?Select\s+up\s+to\s+(\d+)\s+LV\.(\d+)\s+(?:card|Cookie)\s+(?:in|from)\s+your\s+break\s+area(?:\s+and|\.)\s+place\s+(?:it|that Cookie)\s+in\s+the\s+trash\.?$/i

const stripEffectText = (text: string): string =>
  text.replace(COST_OR_MARKER_RE, '').replace(BRACKET_COST_RE, '').replace(/\s+/g, ' ').trim()

const parseAbilityCost = (text: string): AbilityCost => {
  const parsed = parseOfficialCardText(text)
  const discardMatch = text.match(
    /(?:<|《)\s*Discard\s+(\d+)\s+(?:\{([RYGBPK])\}\s+)?(?:(item|trap|cookie)\s+)?card(?:s)?\.\s*(?:>|》)/i,
  )
  const supportToTrashMatch = text.match(
    /(?:<|《)\s*Place\s+(\d+)\s+card(?:s)?\s+from\s+your\s+support\s+area\s+(?:in|into)\s+the\s+trash\.?\s*(?:>|》)/i,
  )
  const battleCookieToHandMatch = text.match(
    /(?:<|《)\s*Return\s+(\d+)\s+Cookie(?:\s+that\s+is\s+LV\.(\d+)\s+or\s+lower)?\s+from\s+your\s+battle\s+area\s+to\s+your\s+hand\.?\s*(?:>|》)/i,
  )
  const trashBattleMatch = text.match(
    /(?:<|《)\s*Place\s+(\d+)\s+(?:\{([RYGBPK])\}\s+)?LV\.(\d+)\s+Cookie\s+from\s+your\s+battle\s+area\s+into\s+the\s+trash\.?\s*(?:>|》)/i,
  )
  const makeFaintMatch = text.match(
    /(?:<|《)\s*Make\s+(\d+)\s+of\s+your\s+(?:\{([RYGBPK])\}\s+)?Cookies?\s+faint\.?\s*(?:>|》)/i,
  )
  const handToBreakMatch = text.match(
    /(?:<|《)\s*Place\s+(\d+)\s+(?:\{([RYGBPK])\}\s+)?Cookie\s+from\s+your\s+hand\s+into\s+your\s+break\s+area\.?\s*(?:>|》)/i,
  )
  // BS4-004／005／007 這類辣椒系卡的代價：從自己這張卡的 HP 頂端棄 N 張。
  // 官方文字用詞不一致：「this Cookie's HP」與「this Cookie's HP card」都有
  // （BS4-096），故「card」字尾為選用。
  const hpToTrashMatch = text.match(
    /(?:<|《)\s*Place\s+(\d+)\s+cards?\s+from\s+the\s+top\s+of\s+this\s+Cookie's\s+HP(?:\s+cards?)?\s+into\s+the\s+trash\.?\s*(?:>|》)/i,
  )
  const costColors = {
    R: 'red',
    Y: 'yellow',
    G: 'green',
    B: 'blue',
    P: 'purple',
    K: 'black',
  } as const

  return {
    energy: parsed?.cost ?? {},
    discardHand: discardMatch ? Number(discardMatch[1]) : 0,
    discardHandColor: discardMatch?.[2]
      ? costColors[discardMatch[2].toUpperCase() as keyof typeof costColors]
      : undefined,
    discardHandType: discardMatch?.[3]?.toLowerCase() as AbilityCost['discardHandType'],
    supportToTrash: supportToTrashMatch
      ? Number(supportToTrashMatch[1])
      : undefined,
    ...(battleCookieToHandMatch
      ? {
          battleCookieToHand: {
            count: Number(battleCookieToHandMatch[1]),
            ...(battleCookieToHandMatch[2]
              ? { maxLevel: Number(battleCookieToHandMatch[2]) }
              : {}),
          },
        }
      : {}),
    ...(hpToTrashMatch
      ? {
          hpToTrash: {
            amount: Number(hpToTrashMatch[1]),
            // 卡面明定 this Cookie，不能讓玩家改由另一張己方餅乾支付。
            sourceOnly: true,
          },
        }
      : {}),
    ...(handToBreakMatch ? {
      handToBreakArea: {
        count: Number(handToBreakMatch[1]),
        ...(handToBreakMatch[2]
          ? {
              energyColor:
                costColors[
                  handToBreakMatch[2].toUpperCase() as keyof typeof costColors
                ],
            }
          : {}),
      },
    } : {}),
    ...(trashBattleMatch ? {
      trashBattleCookie: {
        count: Number(trashBattleMatch[1]),
        level: Number(trashBattleMatch[3]),
        ...(trashBattleMatch[2]
          ? {
              energyColor:
                costColors[
                  trashBattleMatch[2].toUpperCase() as keyof typeof costColors
                ],
            }
          : {}),
      },
    } : makeFaintMatch ? {
      trashBattleCookie: {
        count: Number(makeFaintMatch[1]),
        ...(makeFaintMatch[2]
          ? {
              energyColor:
                costColors[
                  makeFaintMatch[2].toUpperCase() as keyof typeof costColors
                ],
            }
          : {}),
      },
    } : {}),
  }
}

const parseSimpleDraw = (stripped: string): number | null => {
  const match = stripped.match(DRAW_ONLY_RE)
  return match ? Number(match[2]) : null
}

const isOptionalDraw = (stripped: string): boolean =>
  /^\s*You can\s+draw\b/i.test(stripped) || /\bDraw\s+up to\b/i.test(stripped)

const CONDITIONAL_DRAW_RE =
  /^If\s+.+?,\s*you\s+can\s+draw\s+(?:up\s+to\s+)?(\d+)\s+card(?:s)?\s+from\s+your\s+deck\.?$/i

const parseConditionalDraw = (stripped: string): number | null => {
  const match = stripped.match(CONDITIONAL_DRAW_RE)
  return match ? Number(match[1]) : null
}

const parseDeckToSupport = (stripped: string): number | null => {
  const match = stripped.match(DECK_TO_SUPPORT_RE)
  return match ? Number(match[1]) : null
}

interface ParsedBreakToTrash {
  max: number
  exactLevel: number
  conditionLevel?: number
}

const parseBreakToTrash = (stripped: string): ParsedBreakToTrash | null => {
  const normalized = stripped.replace(/^When this Cookie faints,\s*/i, '')
  const match = normalized.match(BREAK_TO_TRASH_RE)
  return match
    ? {
        max: Number(match[2]),
        exactLevel: Number(match[3]),
        conditionLevel: match[1] ? Number(match[1]) : undefined,
      }
    : null
}

const exactStarterEffects: Partial<Record<string, CardEffect[] | ((card: OfficialCardRecord) => CardEffect[])>> = {
    // BS7-092: the printed faint damage requires seven Arena cards in the owner's trash.
    'BS7-092': [{
      kind: 'damage', amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 7 },
    }],
    // ST10-014 Lunar Compendium: pay P and the printed purple LV1 battle Cookie
    // cost before selecting an optional opposing Cookie for one effect damage.
    'ST10-014': [{
      kind: 'damage', amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }],
    // ST10-015 removes up to one HP card from each selected opposing Cookie.
    // “Up to” keeps the selection optional; Moonlight in either own public zone
    // gates the effect after the printed PP payment has been paid.
    'ST10-015': [{
      kind: 'hp-to-trash', amount: 1,
      target: { side: 'opponent', min: 0, max: 4 },
      condition: { kind: 'any-of', conditions: [
        { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Moonlight Cookie' },
        { kind: 'trash-area-has-named-cookie', side: 'self', name: 'Moonlight Cookie' },
      ] },
    }],
    // ST10-016 pays P even below the printed 15-card trash threshold; below
    // that threshold its optional one-Cookie effect has no effect.
    'ST10-016': [{
      kind: 'damage', amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'trash-count-at-least', count: 15 },
    }],
    // ST10-005 Dreamcatcher: pay the printed discard-one On Play cost first;
    // the optional opposing damage only resolves with Moonlight Cookie in battle.
    'ST10-005': [{
      kind: 'damage', amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Moonlight Cookie' },
    }],
    // ST10-009 Space Doughnut draws up to one after direct battle-to-trash movement.
    'ST10-009': [{ kind: 'draw-up-to', max: 1 }],
    // ST9-009 Wave Drop has no standalone activated effect; its printed passive
    // is attached to the converted skill below and listens for Sea Fairy.
    'ST9-009': [],
    // ST9-012 White Pearl Cookie: On Play draw up to two only at hand size four
    // or less. The attack's optional blue payment is modeled separately below.
    'ST9-012': [{ kind: 'draw-up-to', max: 2,
      condition: { kind: 'hand-count-at-most', count: 4 } }],
    // ST9-013 Shimmering Moonlit Coral draws up to two after its separate
    // blue-energy and blue-hand-card costs are paid by the Item path below.
    'ST9-013': [{ kind: 'draw-up-to', max: 2 }],
    // ST9-015 Essence of the Ocean: hand size gates only its draw; the
    // following Then independently heals an optional own Sea Fairy at <=5 HP.
    'ST9-015': [
      { kind: 'draw-up-to', max: 1,
        condition: { kind: 'hand-count-at-most', count: 5 } },
      { kind: 'gain-hp', amount: 1,
        target: { side: 'self', min: 0, max: 1, cardName: 'Sea Fairy Cookie', maxRemainingHp: 5 } },
    ],
    // ST9-007 Peppermint Cookie: a free once-per-turn Activate draws only
    // while its controller has three or fewer cards in hand.
    'ST9-007': [{ kind: 'draw-up-to', max: 1,
      condition: { kind: 'hand-count-at-most', count: 3 } }],
    // ST9-008 Crimson Coral Cookie: return cost is paid before this Cookie
    // gains its printed HP; its LV3 source cannot pay the LV2-or-lower cost.
    'ST9-008': [{ kind: 'gain-hp', amount: 1,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    // ST9-006 Sea Fairy Cookie can activate its free Once Per Turn draw only
    // while its owner's hand has five or fewer cards.
    'ST9-006': [{ kind: 'draw-up-to', max: 1,
      condition: { kind: 'hand-count-at-most', count: 5 } }],
    // ST8-016 Wind's Grace Earrings: one G is paid even when either printed
    // witness is absent; support count includes every card in the area.
    'ST8-016': [{
      kind: 'damage-all', amount: 1, side: 'opponent',
      condition: { kind: 'all-of', conditions: [
        { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Wind Archer Cookie' },
        { kind: 'support-count-at-least', count: 5 },
      ] },
    }],
    // ST8-015 Essence of the Tempest: the Wind Archer witness gates the
    // optional deck-to-support choice; the printed Then remains a separate,
    // independently optional return from support to hand.
    'ST8-015': [
      { kind: 'choose-one',
        condition: { kind: 'any-of', conditions: [
          { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Wind Archer Cookie' },
          { kind: 'support-area-has-named-cookie', side: 'self', name: 'Wind Archer Cookie' },
        ] },
        modes: [
          { label: '將牌庫頂1張卡以疲勞狀態放入支援區', effects: [{ kind: 'deck-to-support', amount: 1, rested: true }] },
          { label: '不放置卡牌', effects: [{ kind: 'deck-to-support', amount: 0, rested: true }] },
        ],
      },
      { kind: 'support-to-hand', amount: 1, optional: true },
    ],
    // ST8-014 Cape of the Vanquisher: both the support threshold and the
    // printed green/remaining-HP target filters must survive conversion.
    'ST8-014': [{ kind: 'gain-hp', amount: 1,
      target: { side: 'self', min: 0, max: 1, energyColor: 'green', maxRemainingHp: 3 },
      condition: { kind: 'support-count-at-least', count: 5 },
    }],
    // ST8-013 Windgrass resolves the optional opposing support REST first,
    // then independently readies up to one own support while Wind Archer is
    // present. The condition belongs to the second ordered effect.
    'ST8-013': [
      { kind: 'rest-support', side: 'opponent', amount: 1, optional: true },
      { kind: 'set-active', supportCount: 1, selectable: true, optional: true, restedOnly: false,
        condition: { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Wind Archer Cookie' } },
    ],
    // ST8-012 Windcatcher: only the opponent damage checks for an Item
    // activated this turn; the optional G Then remains independently usable.
    'ST8-012': [
      { kind: 'damage', amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'item-activated-this-turn' } },
      { kind: 'optional-cost-attack', resolution: 'ability',
        cost: { energy: { green: 1 }, discardHand: 0 },
        effectText: 'Then, <can be used as {G}.> Select up to 1 of your [Wind Archer Cookie]. That Cookie gains +1 HP.',
        effects: [{ kind: 'gain-hp', amount: 1,
          target: { side: 'self', min: 0, max: 1, cardName: 'Wind Archer Cookie' } }] },
    ],
    'ST8-010': [{ kind: 'choose-one', modes: [
      { label: '將牌庫頂1張卡以疲勞狀態放入支援區', effects: [{ kind: 'deck-to-support', amount: 1, rested: true }] },
      { label: '不放置卡牌', effects: [{ kind: 'deck-to-support', amount: 0, rested: true }] },
    ] }],
    'ST8-008': [{ kind: 'choose-one',
      condition: { kind: 'support-count-less-than-opponent', difference: 0 },
      modes: [
        { label: '將牌庫頂1張卡以疲勞狀態放入支援區', effects: [{ kind: 'deck-to-support', amount: 1, rested: true }] },
        { label: '不放置卡牌', effects: [{ kind: 'deck-to-support', amount: 0, rested: true }] },
      ],
    }],
    'ST8-005': [{"kind":"draw","amount":1,"condition":{"kind":"all-of","conditions":[{"kind":"hand-count-at-most","count":5},{"kind":"item-activated-this-turn"}]}}],
    ...DECK_ADDITION_EFFECTS,
    'ST7-008': [{kind:'break-to-trash',max:1,energyColor:'yellow',exactLevel:1,condition:{kind:'any-of',conditions:[{kind:'battle-area-has-named-cookie',side:'self',name:'Millennial Tree Cookie',minLevel:3,maxLevel:3},{kind:'break-area-has-card',side:'self',name:'Millennial Tree Cookie',minLevel:3,maxLevel:3}]}}],
    'ST7-014': [{kind:'gain-hp',amount:1,target:{side:'self',min:0,max:1},condition:{kind:'any-of',conditions:[{kind:'battle-area-has-named-cookie',side:'self',name:'Millennial Tree Cookie',minLevel:3,maxLevel:3},{kind:'break-area-has-card',side:'self',name:'Millennial Tree Cookie',minLevel:3,maxLevel:3}]}}],
    'ST7-015': [{kind:'modify-all-attack',amount:1,duration:'this-turn',side:'self',condition:{kind:'any-of',conditions:[{kind:'battle-area-has-named-cookie',side:'self',name:'Millennial Tree Cookie',minLevel:3,maxLevel:3},{kind:'break-area-has-card',side:'self',name:'Millennial Tree Cookie',minLevel:3,maxLevel:3}]}}],
    'ST7-016': [{kind:'prevent-cookie-active-next-phase',target:{side:'opponent',min:0,max:1,maxRemainingHp:2}}],
    'ST7-018': [{kind:'gain-hp',amount:1,target:{side:'self',min:0,max:2,allMatching:true}}],
    'ST7-017': [{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1},thenEffects:[{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1,previousEffectTargetOnly:true},condition:{kind:'break-level-at-least',level:4}}]}],
    'ST7-013': [{ kind: 'damage', amount: 2, target: { side: 'opponent', min: 0, max: 1 } }],
    'ST6-020': [{kind:'draw-up-to',max:1}],
    'ST6-019': [{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1}},{kind:'draw-up-to',max:1,condition:{kind:'battle-area-remaining-hp-count-at-least',side:'self',remainingHp:1,count:1}}],
    'ST6-018': [{kind:'modify-damage-received',amount:-1,duration:'this-turn',damageType:'attack',target:{side:'self',min:0,max:1}}],
    'ST6-017': [{kind:'modify-attack',amount:-2,duration:'this-turn',target:{side:'opponent',min:0,max:1},thenEffects:[{kind:'modify-attack',amount:-1,duration:'this-turn',target:{side:'opponent',min:0,max:1,previousEffectTargetOnly:true},condition:{kind:'battle-area-remaining-hp-count-at-least',side:'self',remainingHp:1,count:1}}]}],
    'ST6-016': [{kind:'split-damage',primaryAmount:2,secondaryAmount:1,target:{side:'opponent',min:0,max:2}}],
    'ST6-015': [{ kind: 'modify-attack', amount: 2, duration: 'this-turn',
      target: { side: 'self', min: 0, max: 1 } }],
    'ST6-014': [
      { kind: 'damage-all', amount: 1, side: 'opponent' },
      { kind: 'modify-attack', amount: 1, duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, cardName: 'Fire Spirit Cookie' } },
    ],
    'ST6-013': [
      { kind: 'draw-up-to', max: 1 },
      { kind: 'modify-attack', amount: 1, duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, maxRemainingHp: 2 } },
    ],
    'ST6-001': [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
    'BS12-110': [{ kind: 'draw-up-to', max: 1, condition: { kind: 'support-count-at-least', count: 3, energyColor: 'black' } }],
    'BS12-112': [],
    'BS12-106': (card) => ([{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
      { kind: 'optional-cost-attack', resolution: 'ability', cost: { energy: {}, discardHand: 1 }, effectText: card.skill.text ?? '',
        effects: [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, keyword: 'arena', hasSpecialPlay: true }] }]),
    'BS12-108': [{ kind: 'draw-up-to', max: 1, condition: { kind: 'all-of', conditions: [
      { kind: 'hand-count-at-most', count: 5 },
      { kind: 'battle-area-has-color', side: 'self', color: 'black', keyword: 'arena', excludeSource: true },
    ] } }],
    'BS12-105': [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-has-color', side: 'self', color: 'black', keyword: 'arena' } }],
    // Special Play is a deployment cost; the FLIP is a separate printed ability.
    'BS12-100': (card) => (card.type === 'cookie' ? [] : [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, keyword: 'arena', hasSpecialPlay: true }]),
    'BS12-095': (card) => (card.type === 'cookie' ? [] : [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }]),
    'BS12-096': (card) => (card.type === 'cookie' ? [] : [{ kind: 'draw-up-to', max: 2, condition: {
      kind: 'all-of', conditions: [{ kind: 'hand-count-at-most', count: 5 },
        { kind: 'battle-area-has-color', side: 'self', color: 'black', keyword: 'arena' }],
    } }]),
    'BS12-099': [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, energyColor: 'black', keyword: 'arena' }],
    'BS12-098': (card) => (card.type === 'cookie' ? [] : [{ kind: 'gain-hp', amount: 1,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true, minLevel: 2 },
      condition: { kind: 'battle-area-has-color', side: 'self', color: 'black', keyword: 'arena' } }]),
    'BS12-055': [{ kind: 'choose-one', modes: [
      { label: '將牌庫頂 1 張卡以疲勞狀態放入支援區', effects: [{ kind: 'deck-to-support', amount: 1, rested: true }] },
      { label: '不放置卡牌', effects: [{ kind: 'deck-to-support', amount: 0, rested: true }] },
    ] }],
    'BS12-057': [{ kind: 'field-to-deck-bottom', target: { side: 'opponent', min: 0, max: 1, maxLevel: 2 } }],
    'BS12-054': [{ kind: 'trash-to-support', amount: 1, cookieOnly: true, rested: true, optional: true }],
    'BS12-053': [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } }],
    'BS12-052': [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
    'BS12-050': [{ kind: 'trash-to-support', amount: 1, cookieOnly: true, keyword: 'arena', rested: true, optional: true }],
    'BS12-046': [{ kind: 'draw-up-to', max: 2, condition: { kind: 'cookie-played-from-support-this-turn' } }],
    'BS12-045': [{ kind: 'draw-up-to', max: 1, condition: { kind: 'support-count-at-least', count: 5 } }],
    'BS12-044': [{ kind: 'support-to-battle', amount: 1, optional: true, keyword: 'arena', thenEffects: [
      { kind: 'set-active', supportCount: 1, selectable: true, optional: true, restedOnly: false,
        condition: { kind: 'previous-effect-target-card-name', cardName: 'Herb Cookie' } },
    ] }],
    'BS12-040': [{ kind: 'hand-to-support', amount: 1, keyword: 'arena', rested: true, optional: true }],
    'BS12-038': [{ kind: 'deck-to-support', amount: 1, rested: true, condition: { kind: 'support-count-less-than-opponent', difference: 1 } }],
    'BS12-037': [{ kind: 'damage-by-break-count', perCount: 1, groupSize: 4, keyword: 'arena', target: { side: 'opponent', min: 0, max: 1 } }],
    'BS12-035': [{ kind: 'damage', amount: 2, target: { side: 'opponent', min: 0, max: 1 } }],
    'BS12-034': [{ kind: 'modify-attack', amount: 1, duration: 'persistent', target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'break-area-card-count-at-least', side: 'self', count: 4, keyword: 'arena' } }],
    'BS12-033': [{ kind: 'draw-up-to', max: 1 }],
    'BS12-032': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1 } }],
    'BS12-031': [{ kind: 'draw-up-to', max: 1 }, { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
    'BS12-028': [{ kind: 'draw-up-to', max: 3 }],
    'BS12-083': [{ kind: 'trash-to-battle', amount: 1, optional: true, blockerOnly: true }],
    'BS12-085': [{ kind: 'trash-to-deck-all', side: 'self', condition: { kind: 'trash-blocker-cookie-count-at-least', count: 5 } }],
    'BS12-086': [{ kind: 'modify-attack', amount: 2, duration: 'own-next-turn', target: { side: 'self', min: 0, max: 1, blockerOnly: true } }],
    'BS12-087': [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 },
      thenEffects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true },
        condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 10 } }] }],
    'BS12-017': [{ kind: 'set-cookie-active', target: { side: 'self', min: 0, max: 1, keyword: 'arena', excludeSource: true } }],
    // BS12-016: the optional source REST is a second effect, not an activation cost.
    'BS12-016': [
      { kind: 'set-cookie-active', target: { side: 'self', min: 0, max: 1, keyword: 'arena', excludeSource: true } },
      { kind: 'rest-cookie', target: { side: 'self', min: 0, max: 1, sourceOnly: true } },
    ],
    'BS12-015': [{ kind: 'prevent-source-active-phase', condition: {
      kind: 'battle-area-cookie-count', side: 'self', count: 0, keyword: 'arena', excludeSource: true,
    } }],
    'BS12-014': [{ kind: 'prevent-source-active-phase', condition: {
      kind: 'battle-area-cookie-count', side: 'self', count: 0, keyword: 'arena', excludeSource: true,
    } }],
    'BS12-013': [{ kind: 'modify-attack', amount: 1, duration: 'this-turn',
      target: { side: 'self', min: 0, max: 1, energyColor: 'red', keyword: 'arena' },
      thenEffects: [{ kind: 'set-cookie-active', target: { side: 'self', min: 0, max: 1, energyColor: 'red', keyword: 'arena', previousEffectTargetOnly: true } }],
    }],
    'BS12-012': [{ kind: 'set-cookie-active', target: { side: 'self', min: 0, max: 2, energyColor: 'red', keyword: 'arena' } }],
    'BS12-008': [{ kind: 'set-cookie-active', target: { side: 'self', min: 0, max: 1 },
      condition: { kind: 'support-count-at-least', count: 4, energyColor: 'red', keyword: 'arena' } }],
    'BS12-007': [{ kind: 'equip-source', sourceZone: 'battle',
      // User ruling, 2026-09-30: source HP goes to trash; no replacement.
      battleSourceDisposition: { hp: 'trash', replacement: 'none' },
      target: { side: 'self', min: 1, max: 1, cardName: 'Shining Glitter Cookie' } }],
    'BS12-005': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1 },
      condition: { kind: 'source-set-active-by-effect-this-turn' } }],
    // BS12-002: independent card-image transcription; optional Arena target.
    'BS12-002': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    'BS12-022': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    'BS12-042': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    'BS12-062': [{ kind: 'equip-source', sourceZone: 'battle',
      // R007: original source HP goes to trash without replacement.
      battleSourceDisposition: { hp: 'trash', replacement: 'none' },
      target: { side: 'self', min: 1, max: 1, cardName: 'Popping Candy Cookie' } }],
    'BS12-077': [{ kind: 'equip-source', sourceZone: 'battle',
      // R007: original source HP goes to trash without replacement.
      battleSourceDisposition: { hp: 'trash', replacement: 'none' },
      target: { side: 'self', min: 1, max: 1, cardName: 'Rockstar Cookie' } }],
    'BS12-063': [{ kind: 'modify-damage-received', amount: 0, duration: 'persistent', damageType: 'all',
      minimumDamage: 2, setDamageTo: 1, target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Popping Candy Cookie' } }],
    'BS12-064': [{ kind: 'reveal-bottom-deck', requireCard: true,
      match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true,
      effects: [{ kind: 'draw-up-to', max: 2 }] }],
    'BS12-065': [
      { kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
      { kind: 'optional-cost-attack', resolution: 'ability',
        cost: { energy: {}, discardHand: 1, discardHandType: 'cookie', discardHandLevel: 2,
          discardHandKeyword: 'arena', handCostDestination: 'deck-bottom' },
        effectText: 'Then, <reveal 1 LV.2 【Arena】 Cookie from your hand and place it on the bottom of your deck.> Draw up to 1 card from your deck.',
        effects: [{ kind: 'draw-up-to', max: 1 }] },
    ],
    'BS12-071': [{ kind: 'reveal-bottom-deck',
      match: { type: 'cookie', level: 2, keyword: 'arena' }, playMatchedAfterSourceTrash: true }],
    'BS12-072': [{ kind: 'field-to-deck-bottom',
      target: { side: 'self', min: 0, max: 1, maxLevel: 2, keyword: 'arena', excludeSource: true } }],
    'BS12-073': [
      { kind: 'reveal-bottom-deck', requireCard: true,
        match: { type: 'cookie', level: 2, keyword: 'arena', excludeCardName: 'DJ Miya' }, addMatchedToHand: true },
      { kind: 'opponent-discard-hand', count: 1, condition: { kind: 'opponent-hand-count-at-least', count: 6 } },
    ],
    'BS12-075': [{ kind: 'opponent-discard-hand', count: 1,
      condition: { kind: 'opponent-hand-count-at-least', count: 5 } }],
    'BS12-081': [{ kind: 'redirect-attack', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    'BS12-088': [{ kind: 'redirect-attack', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    'BS12-089': [{ kind: 'redirect-attack', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    'BS12-090': [{ kind: 'redirect-attack', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    'BS12-091': [{ kind: 'redirect-attack', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    'BS12-093': [{ kind: 'redirect-attack', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    'BS12-082': [{ kind: 'require-item-activate-discard-hand', count: 1 }],
    'BS12-069': [{ kind: 'reveal-bottom-deck', requireCard: true,
      match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true,
      effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }] }],
    'BS12-068': [{ kind: 'draw-up-to', max: 1 }, {
      kind: 'support-to-hand', side: 'opponent', amount: 2, optional: true,
      condition: { kind: 'support-count-less-than-opponent', difference: 2 },
    }],
    'BS12-067': [{ kind: 'reveal-bottom-deck', requireCard: true,
      match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true }],
    'BS12-066': [{ kind: 'reveal-bottom-deck', requireCard: true,
      match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true,
      effects: [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } }] }],
    'BS12-060': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    'BS12-043': [{ kind: 'rest-support', side: 'opponent', amount: 1, optional: true,
      condition: { kind: 'support-count-at-least', count: 5, energyColor: 'green', keyword: 'arena' } }],
    'BS12-020': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 2 },
      condition: { kind: 'break-area-card-count-at-least', side: 'self', count: 4, keyword: 'arena' } }],
    'BS12-021': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'arena-cookie-placed-in-break-this-turn' } }],
    'BS12-023': [{ kind: 'gain-hp', amount: 1, perBreakCard: { keyword: 'arena', divisor: 3 },
      target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    'BS12-025': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, cardName: 'Caramel Choux Cookie' } }],
    'BS12-004': [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-cookie-count', side: 'self', count: 2, energyColor: 'red', keyword: 'arena' } }],
    // 複合效果（含 Then）仍需硬編碼，因通用解析器不處理 Then
    'ST1-002': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'break-level-at-least', level: 6 },
      },
    ],
    'ST1-017': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, remainingHp: 1, minLevel: 2 },
      },
    ],
    'ST2-018': [
      { kind: 'draw', amount: 1 },
      {
        kind: 'view-hp',
        target: { side: 'self', min: 0, max: 1 },
        optional: true,
      },
    ],
    'ST3-004': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'ST3-017': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 2 },
      },
      { kind: 'support-to-trash', amount: 1 },
    ],
    'ST4-004': [
      { kind: 'set-active' as const, supportCount: 1 } satisfies CardEffect as CardEffect,
    ],
    'ST4-013': [
      { kind: 'inspect-deck', lookCount: 3, pickCount: 1, restDestination: 'bottom' },
    ],
    'ST4-016': [
      {
        kind: 'return-to-hand',
        target: {
          side: 'self',
          min: 1,
          max: 1,
          energyColor: 'blue',
          minRemainingHp: 3,
        },
      },
    ],
    'ST4-017': [
      {
        kind: 'return-to-hand',
        target: { side: 'self', min: 1, max: 1, maxLevel: 1 },
      },
    ],
    'ST4-018': [{ kind: 'draw-up-to', max: 2 }],
    'ST4-019': [{ kind: 'hand-to-deck-and-draw' }],
    'ST5-019': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'opponent-trash-count-at-least', count: 20 },
      },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'opponent-trash-count-at-least', count: 20 },
      },
    ],
    'ST5-001': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 1, max: 1, maxLevel: 1 },
        allowStage: true,
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-006': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 1, max: 1, maxLevel: 2 },
        allowStage: true,
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-007': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 1, max: 1, maxLevel: 1 },
        allowStage: true,
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-010': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 1, max: 1, remainingHp: 2 },
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-013': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-015': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 1, max: 1 },
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-016': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'opponent-trash-count-at-least', count: 30 },
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-018': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 1, max: 1, remainingHp: 4 },
      } satisfies CardEffect as CardEffect,
    ],
    'ST5-021': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 1, max: 1, remainingHp: 2 },
      } satisfies CardEffect as CardEffect,
    ],
    'BS1-029': [
      {
        kind: 'draw',
        amount: 1,
        condition: { kind: 'break-level-at-least', level: 3 },
      },
      {
        kind: 'discard-hand',
        count: 1,
        condition: { kind: 'break-level-at-least', level: 3 },
      },
    ],
    'BS1-053': [
      {
        kind: 'support-to-hand',
        amount: 1,
        condition: { kind: 'hand-count-at-most', count: 6 },
      },
      {
        kind: 'deck-to-support',
        amount: 1,
        rested: true,
        condition: { kind: 'hand-count-at-most', count: 6 },
      },
    ],
    'BS1-022': [
      {
        kind: 'damage',
        amount: 3,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS1-023': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS1-048': [
      {
        kind: 'modify-attack-by-break-count',
        perCount: 1,
        groupSize: 2,
        exactBreakLevel: 1,
        breakEnergyColor: 'yellow',
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS1-049': [
      {
        kind: 'damage-by-break-count',
        perCount: 1,
        minBreakLevel: 2,
        breakEnergyColor: 'yellow',
        target: { side: 'opponent', min: 1, max: 1 },
      },
    ],
    'BS1-074': [{ kind: 'draw-up-to', max: 1 }],
    'BS1-075': [{ kind: 'place-source-to-support', rested: true }],
    'BS1-001': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS1-003': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS1-004': [
      {
        kind: 'return-to-hand',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS1-008': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, excludeSource: true },
      },
    ],
    'BS1-012': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'break-level-at-least', level: 9 },
      },
    ],
    'BS1-014': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS1-016': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'hand-count-at-most', count: 4 },
      },
    ],
    'BS1-017': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, excludeSource: true },
      },
    ],
    'BS2-002': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-003': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS2-006': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      {
        kind: 'hp-to-trash',
        amount: 2,
        target: { side: 'self', min: 1, max: 1 },
      },
    ],
    // === BS1/BS2 黃色餅乾卡技能 ===
    'BS1-028': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, excludeSource: true },
      },
    ],
    'BS1-034': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, excludeSource: true },
      },
    ],
    'BS1-035': [
      {
        kind: 'break-to-trash',
        max: 1,
        exactLevel: 1,
      },
    ],
    'BS1-044': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        // 官方繁中卡面文字為「HP 3 或以下」（含 3），英文資料庫的 "less than 3"
        // 對應到嚴格小於 4，故此處用 amount: 4 表示 HP <= 3。
        condition: { kind: 'source-hp-less-than', amount: 4 },
      },
    ],
    // === BS1/BS2 綠色餅乾卡技能 ===
    'BS1-054': [
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
      },
    ],
    'BS1-063': [
      {
        kind: 'deck-to-support',
        amount: 1,
      },
    ],
    'BS1-066': [
      {
        kind: 'set-active',
        supportCount: 1,
      },
    ],
    'BS1-068': [
      { kind: 'draw', amount: 1 },
    ],
    'BS1-071': [
      {
        kind: 'trash-to-support',
        amount: 1,
      },
    ],
    'BS1-073': [
      {
        kind: 'set-active',
        supportCount: 1,
      },
    ],
    // === BS1/BS2 藍色餅乾卡技能 ===
    'BS2-022': [
      {
        kind: 'prevent-effect-damage',
        duration: 'until-source-next-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS2-025': [
      {
        kind: 'draw-up-to-then-discard',
        max: 1,
        discardCount: 1,
      },
    ],
    'BS2-027': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 2 },
      },
    ],
    'BS2-033': [
      {
        kind: 'set-active',
        supportCount: 0,
      },
    ],
    'BS2-029': [
      {
        kind: 'return-to-hand',
        target: { side: 'self', min: 0, max: 1, maxLevel: 2 },
      },
    ],
    'BS2-031': [
      {
        kind: 'split-damage',
        primaryAmount: 2,
        secondaryAmount: 1,
        target: { side: 'opponent', min: 0, max: 2 },
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-047': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 2 },
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-039': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 2 },
      },
    ],
    'BS2-040': [
      { kind: 'inspect-deck', lookCount: 3, pickCount: 1, restDestination: 'bottom', filterColor: 'blue' },
    ],
    'BS2-043': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 2 },
      },
    ],
    'BS2-046': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-036': [
      {
        kind: 'return-to-deck-bottom',
        target: { side: 'self', min: 1, max: 1, maxLevel: 1 },
      } satisfies CardEffect as CardEffect,
      { kind: 'draw-up-to', max: 1 },
    ],
    // === BS1/BS2 紫色餅乾卡技能 ===
    'BS2-057': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-058': [
      {
        kind: 'opponent-battle-to-trash',
        maxLevel: 3,
        minLevel: 3,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-064': [
      {
        kind: 'opponent-battle-to-trash',
        remainingHp: 2,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-065': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-069': [
      {
        kind: 'opponent-battle-to-trash',
        maxLevel: 1,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-048': [
      {
        kind: 'draw-up-to-opponent-fainted-this-turn',
        amountPerFainted: 1,
      },
    ],
    'BS2-074': [
      {
        kind: 'opponent-battle-to-trash',
        maxLevel: 1,
      } satisfies CardEffect as CardEffect,
    ],
    // === 補齊尚未實作的餅乾／物品卡效果 ===
    'ST4-010': [{ kind: 'draw-up-to', max: 1 }],
    'BS1-056': [
      {
        kind: 'battle-to-support',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          maxLevel: 2,
        },
      } satisfies CardEffect as CardEffect,
    ],
    'BS1-058': [
      { kind: 'support-to-trash', amount: 1 },
      { kind: 'damage-all', amount: 1, side: 'self' },
      { kind: 'damage-all', amount: 1, side: 'opponent' },
    ],
    'BS2-015': [
      { kind: 'damage', amount: 2, target: { side: 'opponent', min: 0, max: 1 } },
      { kind: 'deck-to-support', amount: 1, rested: true },
    ],
    'BS2-018': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-055': [
      { kind: 'field-to-trash-all', maxLevel: 2 } satisfies CardEffect as CardEffect,
    ],
    'BS2-060': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'opponent-trash-count-at-least', count: 20 },
      },
    ],
    'BS2-061': [
      { kind: 'trash-to-deck', max: 3, excludeFlip: true } satisfies CardEffect as CardEffect,
    ],
    'BS2-062': [
      {
        kind: 'field-to-trash',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          energyColor: 'purple',
          maxLevel: 2,
        },
      } satisfies CardEffect as CardEffect,
      {
        kind: 'opponent-battle-to-trash',
        maxLevel: 2,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-068': [
      { kind: 'trash-to-hand', max: 1, energyColor: 'purple' } satisfies CardEffect as CardEffect,
    ],
    'BS2-071': [
      { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
    ],
    'BS2-073': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    'BS1-036': [
      {
        kind: 'break-to-battle',
        amount: 1,
        exactLevel: 1,
        energyColor: 'yellow',
      } satisfies CardEffect as CardEffect,
    ],
    'BS1-037': [
      { kind: 'break-to-trash', max: 1, maxLevel: 2 },
    ],
    'BS1-038': [
      { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
    ],
    'BS2-011': [
      {
        kind: 'break-to-hand-by-level-sum',
        targetSum: 3,
        energyColor: 'yellow',
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-012': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-020': [
      {
        kind: 'hp-to-support',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, energyColor: 'green' },
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-077': [
      { kind: 'damage', amount: 2, target: { side: 'opponent', min: 0, max: 1 } },
    ],
    'BS2-078': [
      {
        kind: 'field-to-trash',
        target: { side: 'self', min: 1, max: 1, maxLevel: 2 },
      } satisfies CardEffect as CardEffect,
    ],
    'BS3-008': [
      {
        kind: 'opponent-battle-to-trash',
        min: 0,
        maxLevel: 1,
        destination: 'break',
      },
    ],
    'BS3-016': [
      {
        kind: 'set-active',
        supportCount: 0,
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      },
    ],
    'BS3-017': [
      {
        kind: 'modify-damage-received',
        amount: 0,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        minimumDamage: 3,
        setDamageTo: 2,
      },
    ],
    'BS3-010': [
      {
        kind: 'opponent-battle-to-trash',
        min: 0,
        maxLevel: 1,
        destination: 'break',
      },
    ],
    'BS3-019': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      {
        kind: 'equip-source',
        target: { side: 'self', min: 0, max: 1 },
        requiredCookieId: 'BS3-017',
        attackBonus: 1,
      },
    ],
    'BS3-020': [
      {
        kind: 'hp-to-hand',
        amount: 3,
        target: { side: 'self', min: 0, max: 1, energyColor: 'red' },
      },
    ],
    'BS3-026': [
      {
        kind: 'reorder-hp',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS3-030': [
      {
        kind: 'hand-to-hp',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        optional: true,
      },
    ],
    'BS3-036': [
      {
        kind: 'battle-to-break',
        target: {
          side: 'self',
          min: 1,
          max: 1,
          excludeSource: true,
          energyColor: 'yellow',
        },
      },
      { kind: 'draw-up-to', max: 2 },
    ],
    'BS3-042': [
      {
        kind: 'battle-to-break',
        target: { side: 'self', min: 1, max: 1, energyColor: 'yellow' },
      },
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS3-044': [
      { kind: 'hand-to-break', amount: 1, minLevel: 2 },
      {
        kind: 'break-to-hand',
        amount: 1,
        energyColor: 'yellow',
        maxLevel: 2,
        optional: true,
      },
    ],
    'BS3-043': [
      { kind: 'damage-all', amount: 1, side: 'opponent' },
      {
        kind: 'equip-source',
        target: { side: 'self', min: 0, max: 1 },
        requiredCookieId: 'BS3-025',
        gainHp: 2,
      },
    ],
    'BS3-038': [
      { kind: 'hand-to-break', amount: 1, minLevel: 2 },
      {
        kind: 'break-to-hand',
        amount: 1,
        energyColor: 'yellow',
        maxLevel: 2,
        optional: true,
      },
    ],
    'BS3-054': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'active-support-count-at-least', count: 2 },
      },
    ],
    'BS3-075': [
      {
        kind: 'battle-to-deck-top',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS3-081': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      {
        kind: 'battle-to-deck-top',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS3-082': [
      {
        kind: 'prevent-effect-damage',
        duration: 'until-source-next-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS3-055': [
      {
        kind: 'support-to-hp',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        energyColor: 'green',
        optional: true,
      },
    ],
    'BS3-060': [
      {
        kind: 'rest-support',
        side: 'opponent',
        amount: 1,
        activeOnly: true,
        optional: true,
      },
    ],
    'BS3-061': [
      // 「place 1 card from your support area into the trash」是這個昏厥觸發
      // 技能的代價，但 resolveFaintEffect 只讀 hand-to-battle 的 energyCost，
      // 完全不會去看 CardSkill.cost（同一類問題見 BS3-029 修正）；跟 BS3-064
      // 一樣，把代價改成陣列最前面一個非 optional 的效果，讓玩家選擇發動後
      // 確實支付犧牲，且讓後面「支援區至少 5 張」的條件用犧牲後張數判定。
      // 整組技能是否發動則由 convertOfficialCookieSkill 的 faintOptional 標記處理。
      { kind: 'support-to-trash', amount: 1 },
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
        condition: { kind: 'support-count-at-least', count: 5 },
      },
    ],
    'BS3-062': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          energyColor: 'green',
        },
        condition: { kind: 'support-count-at-least', count: 5 },
      },
    ],
    'BS3-063': [
      { kind: 'support-to-hand', amount: 1 },
      { kind: 'hand-to-support', amount: 1, rested: true, optional: true },
    ],
    'BS3-064': [
      { kind: 'support-to-hand', amount: 1 },
      { kind: 'draw-up-to', max: 1 },
    ],
    'BS3-065': [
      { kind: 'hand-to-support', amount: 1, rested: true, optional: true },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'support-count-at-least', count: 8 },
      },
    ],
    'BS3-066': [
      { kind: 'support-to-hand', amount: 1 },
      { kind: 'deck-to-support', amount: 1, rested: false },
      {
        kind: 'equip-source',
        target: { side: 'self', min: 0, max: 1 },
        requiredCookieId: 'BS3-055',
      },
    ],
    'BS3-067': [
      { kind: 'draw-up-to', max: 2 },
      {
        kind: 'set-active',
        supportCount: 1,
        selectable: true,
        condition: { kind: 'support-count-at-most', count: 6 },
      },
    ],
    'BS3-072': [
      {
        kind: 'rest-support',
        side: 'opponent',
        amount: 1,
        activeOnly: true,
        optional: true,
      },
    ],
    'BS3-077': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      { kind: 'set-active', supportCount: 0 },
    ],
    'BS3-097': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      { kind: 'deck-to-trash', amount: 1, side: 'opponent' },
    ],
    'BS3-100': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 2 },
      },
    ],
    'BS3-091': [
      { kind: 'inspect-deck', lookCount: 3, pickCount: 2, restDestination: 'top' },
      {
        kind: 'equip-source',
        target: { side: 'self', min: 0, max: 1 },
        requiredCookieId: 'BS3-088',
      },
    ],
    'BS3-104': [
      { kind: 'opponent-random-discard', count: 2 },
      { kind: 'draw', amount: 2, side: 'opponent' },
    ],
    'BS3-105': [
      { kind: 'deck-to-trash', amount: 2, side: 'self' },
      { kind: 'deck-to-trash', amount: 2, side: 'opponent' },
    ],
    'BS3-115': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 2, maxLevel: 2 },
      },
      {
        kind: 'equip-source',
        target: { side: 'self', min: 0, max: 1 },
        requiredCookieId: 'BS3-100',
      },
    ],
    'BS3-119': [{ kind: 'deck-to-trash', amount: 3, side: 'opponent' }],
    'BS3-028': [
      {
        kind: 'opponent-trash-to-break',
        max: 1,
        exactLevel: 1,
        condition: { kind: 'opponent-break-level-at-most', level: 6 },
      },
    ],
    'BS3-029': [
      {
        kind: 'hand-to-battle',
        amount: 1,
        energyColor: 'yellow',
        energyCost: { yellow: 1 },
        optional: true,
        gainHp: 1,
      },
    ],
    'BS3-073': [
      {
        kind: 'reveal-bottom-deck',
        cookieDestination: 'deck-top',
        otherwiseDestination: 'hand',
      },
    ],
    'BS3-087': [
      {
        kind: 'reveal-top-deck',
        match: { type: 'cookie', energyColor: 'blue', level: 2 },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
      },
    ],
    'BS3-088': [
      {
        kind: 'draw-up-to-then-discard',
        max: 3,
        discardCount: 1,
        handDestination: 'deck-top',
      },
    ],
    'BS3-083': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 0,
        restDestination: 'top',
      },
    ],
    'BS3-112': [
      { kind: 'trash-to-hand', max: 1, energyColor: 'purple', cookieOnly: true },
    ],
    'BS3-068': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: '將這張卡以休息狀態放入支援區',
            effects: [{ kind: 'place-source-to-support', rested: true }],
          },
          {
            label: '對手全體受到 1 傷害，然後棄 2 張支援區卡',
            effects: [
              { kind: 'damage-all', amount: 1, side: 'opponent' },
              { kind: 'support-to-trash', amount: 2 },
            ],
          },
        ],
      },
    ],
    'BS3-114': [
      {
        kind: 'inspect-deck',
        lookCount: 5,
        pickCount: 1,
        restDestination: 'trash',
        pickDestination: 'battle',
        filterColor: 'purple',
        filterType: 'cookie',
        optionalPick: true,
      },
    ],
    'BS3-040': [
      {
        kind: 'battle-to-break',
        target: { side: 'either', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    'BS3-076': [
      {
        kind: 'battle-to-deck-top',
        target: { side: 'either', min: 0, max: 1, maxLevel: 2 },
      },
    ],
    'BS3-031': [
      {
        kind: 'transfer-hp',
        amount: 1,
        direction: 'to-source',
        target: { side: 'self', min: 0, max: 1, excludeSource: true },
      },
    ],
    'BS3-053': [
      {
        kind: 'set-cookie-active',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          energyColor: 'green',
          restedOnly: true,
        },
      },
    ],
    'BS3-052': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 0,
          max: 1,
          remainingHp: 2,
          excludeSource: true,
        },
      },
    ],
    'BS3-089': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      {
        kind: 'transfer-hp',
        amount: 1,
        direction: 'from-source',
        target: { side: 'self', min: 0, max: 1, excludeSource: true },
      },
    ],
    'BS3-092': [
      {
        kind: 'draw-up-to-battle-cookie-count',
        level: 2,
        amountPerCookie: 1,
      },
    ],
    'BS3-113': [
      {
        kind: 'trash-to-deck-all',
        condition: {
          kind: 'trash-color-count-at-least',
          color: 'purple',
          count: 15,
        },
        // 洗回牌庫會清空棄牌區，傷害必須內嵌才不會被條件重判時跳過。
        // 全體傷害仍須讓玩家指定每個目標的結算順序，逐張處理 FLIP。
        thenEffects: [
          {
            kind: 'damage-all',
            amount: 2,
            side: 'opponent',
            sequential: true,
            target: { side: 'opponent', min: 1, max: 2 },
          },
        ],
      },
    ],
    'BS2-013': [
      {
        kind: 'battle-to-break',
        target: { side: 'self', min: 1, max: 1 },
      } satisfies CardEffect as CardEffect,
      {
        kind: 'break-to-battle',
        amount: 1,
        exactLevel: 1,
      } satisfies CardEffect as CardEffect,
    ],
    'BS3-006': [
      {
        kind: 'modify-all-attack',
        amount: 1,
        duration: 'persistent',
        side: 'self',
        energyColor: 'red',
        minLevel: 2,
      },
    ],
    'BS3-007': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'break-level-at-least', level: 7 },
      },
    ],
    'BS3-014': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'any-battle-area-has-blocker' },
      },
    ],
    'BS3-098': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS3-103': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'trash-count-at-least', count: 10 },
      },
    ],
    'BS3-051': [
      {
        kind: 'modify-attack',
        amount: -1,
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'support-count-at-least', count: 5 },
      },
    ],
    'BS3-001': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'attack-target-remaining-hp-at-least', amount: 4 },
      },
    ],
    'BS3-018': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: 'During this turn, your opponent cannot activate Blocker.',
            effects: [{ kind: 'disable-block', duration: 'this-turn', side: 'opponent' }],
          },
          {
            label:
              'If there are no Cookies that have Blocker in your opponent\'s battle area, select up to 1 of your opponent\'s Cookies. That Cookie receives 1 damage.',
            effects: [{
              kind: 'damage',
              amount: 1,
              target: { side: 'opponent', min: 0, max: 1 },
              condition: { kind: 'opponent-battle-area-has-no-blocker' },
            }],
          },
        ],
      },
    ],
    'BS3-090': [
      {
        kind: 'reveal-top-deck',
        match: { type: 'cookie', energyColor: 'blue', level: 2 },
        effects: [
          {
            kind: 'modify-attack',
            amount: 2,
            duration: 'this-turn',
            target: { side: 'self', min: 0, max: 1 },
          },
        ],
      },
    ],
    'BS3-116': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: 'Place 1 card from the top of 1 opponent Cookie HP in the trash.',
            effects: [{ kind: 'hp-to-trash', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
          },
          {
            label: 'Place 1 random card from opponent hand into the trash.',
            effects: [{ kind: 'opponent-random-discard' as const, count: 1 }],
          },
        ],
      },
    ],
    'BS3-025': [
      {
        kind: 'break-source-to-battle',
        hpCount: 1,
      },
    ],
    // === P-0XX 促銷卡 ===
    'P-001': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    'P-002': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    'P-003': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    'P-013': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    'P-014': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    'P-007': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'P-008': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, minRemainingHp: 4 },
      },
    ],
    'P-010': [
      {
        kind: 'disable-attack',
        duration: 'opponent-next-turn',
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    'P-011': [
      { kind: 'support-to-hand', amount: 1 },
      { kind: 'hand-to-support', amount: 1, rested: true },
    ],
    'P-012': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      { kind: 'place-source-to-support', rested: true },
    ],
    'P-016': [
      {
        kind: 'trash-to-break',
        amount: 1,
        energyColor: 'yellow',
        exactLevel: 2,
      },
      {
        kind: 'break-to-trash',
        max: 2,
        energyColor: 'yellow',
        exactLevel: 1,
      },
    ],
    'P-018': [
      { kind: 'damage-all', amount: 1, side: 'opponent' },
      { kind: 'damage-all', amount: 1, side: 'self', excludeSource: true },
    ],
    'P-030': [
      { kind: 'damage-all', amount: 1, side: 'opponent' },
    ],
    'P-017': [
      {
        kind: 'deck-to-support',
        amount: 1,
        rested: true,
        condition: { kind: 'support-area-decreased-this-turn' },
      },
    ],
    'P-025': [
      {
        kind: 'multiply-attack-damage',
        multiplier: 2,
        condition: {
          kind: 'distinct-named-family-count',
          family: 'marzipan-cookie',
          battleAreaCount: 2,
          supportAreaCount: 4,
        },
      },
    ],
    'P-026': [
      {
        kind: 'multiply-attack-damage',
        multiplier: 2,
        condition: {
          kind: 'distinct-named-family-count',
          family: 'marzipan-cookie',
          battleAreaCount: 2,
          supportAreaCount: 4,
        },
      },
    ],
    'P-027': [
      {
        kind: 'multiply-attack-damage',
        multiplier: 2,
        condition: {
          kind: 'distinct-named-family-count',
          family: 'marzipan-cookie',
          battleAreaCount: 2,
          supportAreaCount: 4,
        },
      },
    ],
    // BS4-070「When this Cookie faints」的棄牌代價由 parseAbilityCost 自動解析，
    // 這裡只需要補上昏厥後的抽牌效果本身。
    'BS4-070': [{ kind: 'draw-up-to', max: 3 }],
    'BS4-082': [
      { kind: 'draw-up-to-then-discard', max: 3, discardCount: 2 },
    ],
    // 跟 BS3-083「View 3 cards from the top of your deck; place them on the
    // top of your deck in any order.」是同一種機制：pickCount 0、
    // restDestination 'top' 時，檢視到的卡全部照玩家決定的順序放回牌頂。
    'BS4-072': [
      { kind: 'inspect-deck', lookCount: 3, pickCount: 0, restDestination: 'top' },
    ],
    // === BS4 紅色餅乾卡技能 ===
    // 代價「Place 1 card from the top of this Cookie's HP into the trash」
    // 由 parseAbilityCost 的 hpToTrash 規則自動解析。
    'BS4-004': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS4-005': [
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
        sequential: true,
        target: { side: 'opponent', min: 1, max: 2 },
      },
    ],
    'BS4-007': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          energyColor: 'red',
        },
      },
    ],
    // BS4-011：被動觸發，官方文字沒有 {ap}/{mob} 標記，兩個子效果都要各自帶上
    // 同一個「本次戰鬥擊倒對方餅乾」條件，因為 CardEffect 是逐一判定，不是整個
    // 陣列共用一個條件。
    'BS4-011': [
      {
        kind: 'draw',
        amount: 1,
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      },
      {
        kind: 'discard-hand',
        count: 1,
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      },
    ],
    'BS4-012': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    'BS4-014': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
      {
        kind: 'modify-damage-received',
        amount: -1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'attacker-level-at-most', level: 1 },
      },
    ],
    // Captain Ice 的三個正式版本都是 Blocker，且同時具有對 LV.1
    // 攻擊減傷。不能讓一般 Blocker parser 提前 return 而遺失第二段，
    // 也不能讓全形標記版本只留下減傷而失去 redirect-attack。
    'BS4-080': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
      {
        kind: 'modify-damage-received',
        amount: -1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'attacker-level-at-most', level: 1 },
      },
    ],
    // === BS4 黃色餅乾卡技能 ===
    'BS4-038': [
      { kind: 'break-to-battle', amount: 1, maxLevel: 2, energyColor: 'yellow' },
    ],
    'BS4-026': [
      {
        kind: 'battle-to-break',
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 2 },
        condition: { kind: 'opponent-break-level-at-most', level: 5 },
      },
    ],
    'BS4-028': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'break-level-at-least', level: 5 },
      },
      {
        kind: 'discard-hand',
        count: 1,
        condition: { kind: 'break-level-at-least', level: 5 },
      },
    ],
    // === BS4 綠色餅乾卡技能 ===
    // 代價「Place 1 card from your support area into the trash」由
    // parseAbilityCost 的 supportToTrash 規則自動解析。
    'BS4-051': [
      {
        kind: 'set-cookie-active',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS4-059': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'support-count-at-most', count: 3 },
      },
    ],
    'BS4-048': [
      {
        kind: 'set-active',
        supportCount: 1,
        condition: {
          kind: 'support-color-count-at-least',
          color: 'green',
          count: 7,
        },
      },
    ],
    'BS4-053': [
      {
        kind: 'battle-to-support',
        target: { side: 'self', min: 0, max: 1, maxLevel: 2, energyColor: 'green' },
      },
    ],
    // BS4-077：代價「Place this Cookie on the bottom of your deck」透過
    // exactCookieSkillCosts 的 selfToDeckBottom 硬編碼（官方文字沒有固定句式
    // 可泛用解析，跟 selfToBreakArea 一樣走per-card覆寫）。
    'BS4-077': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'hand-count-at-most', count: 5 },
            { kind: 'battle-area-has-color', side: 'self', color: 'blue' },
          ],
        },
      },
    ],
    // 中文卡面另一段用「或更多」明確標示「至少」，這段沒有那個字尾，
    // 確認「對手戰鬥區有2個餅乾」是剛好等於 2，不是至少 2。
    'BS4-089': [
      {
        kind: 'deck-to-trash',
        amount: 5,
        side: 'opponent',
      },
      {
        kind: 'opponent-battle-to-trash',
        min: 0,
        condition: { kind: 'opponent-battle-area-cookie-count', count: 2 },
      },
    ],
    // 中文卡面用「且」明確連接顏色與等級，是同一張卡要同時滿足紫色跟LV.3，
    // 不是分開各自判定存在（battle-area-has-color 已加上可選的 level 欄位）。
    'BS4-094': [
      {
        kind: 'deck-to-trash',
        amount: 3,
        side: 'self',
        condition: {
          kind: 'battle-area-has-color',
          side: 'self',
          color: 'purple',
          level: 3,
        },
      },
      {
        kind: 'deck-to-trash',
        amount: 3,
        side: 'opponent',
        condition: {
          kind: 'battle-area-has-color',
          side: 'self',
          color: 'purple',
          level: 3,
        },
      },
    ],
    // 中文卡面「從自己或對手的牌庫頂」確認是發動者自選要磨誰的牌庫，用既有的
    // choose-one 表達，不需要新的「可選邊」機制。
    'BS4-099': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: '磨自己牌庫',
            effects: [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
          },
          {
            label: '磨對方牌庫',
            effects: [{ kind: 'deck-to-trash', amount: 3, side: 'opponent' }],
          },
        ],
      },
    ],
    // 中文卡面確認是兩段各自獨立的目標選擇：先選自己一隻紅色餅乾動它的 HP，
    // 再另外選對手一隻造成傷害，跟 BS3-115（hp-to-trash + equip-source 各自
    // 獨立目標）是同一種「陣列裡每個效果各自選目標」模式。
    'BS4-019': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, energyColor: 'red' },
      },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS4-058': [
      { kind: 'support-to-battle', amount: 1, energyColor: 'green' },
    ],
    'BS4-102': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: '磨自己牌庫',
            effects: [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
          },
          {
            label: '磨對方牌庫',
            effects: [{ kind: 'deck-to-trash', amount: 3, side: 'opponent' }],
          },
        ],
      },
    ],
    'BS4-049': [
      {
        kind: 'battle-to-support',
        target: { side: 'opponent', min: 0, max: 1 },
        rested: true,
      },
    ],
    // === BS4 紫色卡技能／道具／場景 ===
    'BS4-095': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
      },
    ],
    // 代價「Place 1 card from the top of this Cookie's HP card into the
    // trash」由 parseAbilityCost 的 hpToTrash 規則（已放寬「HP card」用詞）自動解析。
    'BS4-096': [{ kind: 'draw-up-to', max: 1 }],
    'BS4-106': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 2 },
        condition: { kind: 'opponent-trash-count-at-least', count: 10 },
      },
    ],
    'BS4-107': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'opponent-trash-count-at-least', count: 15 },
      },
      {
        kind: 'choose-one',
        modes: [
          {
            label: '將牌庫頂 3 張牌放入自己的棄牌區',
            effects: [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
          },
          {
            label: '將牌庫頂 2 張牌放入自己的棄牌區',
            effects: [{ kind: 'deck-to-trash', amount: 2, side: 'self' }],
          },
          {
            label: '將牌庫頂 1 張牌放入自己的棄牌區',
            effects: [{ kind: 'deck-to-trash', amount: 1, side: 'self' }],
          },
          {
            label: '不將牌庫頂的牌放入棄牌區',
            effects: [],
          },
        ],
        condition: { kind: 'opponent-trash-count-at-least', count: 15 },
      },
    ],
    'BS4-108': [
      { kind: 'trash-to-hand', max: 1, energyColor: 'purple' },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS4-081': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: '選對方 1 隻 LV.1 餅乾放到對方牌庫底',
            effects: [
              {
                kind: 'return-to-deck-bottom',
                target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
              },
            ],
          },
          {
            label: '抽 2 張',
            effects: [{ kind: 'draw-up-to', max: 2 }],
          },
        ],
      },
    ],
    // BS4-085 是複合效果（含 Then），通用解析器不處理 Then，需硬編碼；
    // 棄 4 張的代價一樣交給 parseAbilityCost 自動解析。
    'BS4-085': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 2 },
      },
      { kind: 'draw-up-to', max: 4 },
    ],
    // === BS4 效果稽核：可由既有 CardEffect 精確表達的能力 ===
    // BS4-001 Cherry Cookie：【Activate】選至多 1 張其他 {R} Cookie。
    // 代價本身由 exactCookieSkillCosts 處理；這裡補齊目標的顏色與
    // excludeSource binding，避免 UI 列出來源卡或非紅色餅乾。
    'BS4-001': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          energyColor: 'red',
          excludeSource: true,
        },
      },
    ],
    'BS4-020': [
      {
        kind: 'modify-attack',
        amount: 3,
        duration: 'this-turn',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          minLevel: 3,
          maxLevel: 3,
          energyColor: 'red',
        },
        condition: { kind: 'break-level-at-least', level: 6 },
      },
    ],
    'BS4-024': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'battle-area-has-color',
          side: 'self',
          color: 'yellow',
          level: 3,
        },
      },
    ],
    'BS4-052': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'support-color-count-at-least',
          color: 'green',
          count: 5,
        },
      },
    ],
    'BS4-025': [
      { kind: 'hand-to-break', amount: 1, energyColor: 'yellow', minLevel: 2 },
      {
        kind: 'break-to-battle',
        amount: 1,
        exactLevel: 2,
        energyColor: 'yellow',
      },
    ],
    'BS4-030': [
      {
        kind: 'cycle-hp',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          energyColor: 'yellow',
        },
      },
    ],
    'BS4-055': [
      { kind: 'deck-to-support', amount: 1, rested: true },
    ],
    'BS4-035': [
      {
        kind: 'break-to-battle',
        amount: 1,
        exactLevel: 1,
        energyColor: 'yellow',
      },
    ],
    'BS4-040': [
      {
        kind: 'battle-to-break',
        target: {
          side: 'self',
          min: 1,
          max: 1,
          minLevel: 2,
          energyColor: 'yellow',
        },
      },
      {
        kind: 'break-to-battle',
        amount: 1,
        exactLevel: 3,
        energyColor: 'yellow',
      },
    ],
    'BS4-041': [
      {
        kind: 'gain-hp',
        amount: 1,
        perBreakCard: { exactLevel: 3, energyColor: 'yellow' },
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS4-062': [
      {
        kind: 'rest-support-and-damage',
        supportSide: 'self',
        supportAmount: 4,
        supportEnergyColor: 'green',
        activeOnly: true,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS4-063': [
      { kind: 'deck-to-support', amount: 2, rested: true },
      { kind: 'support-to-trash', amount: 1 },
    ],
    'BS4-092': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    'BS4-093': [
      { kind: 'opponent-battle-to-trash', min: 0, maxLevel: 2 },
    ],
    'BS4-098': [
      {
        kind: 'disable-flip',
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
      },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS4-073': [
      {
        kind: 'return-to-deck-bottom',
        target: { side: 'self', min: 1, max: 1, maxLevel: 2 },
      },
      { kind: 'damage-all', amount: 1, side: 'opponent' },
    ],
    'BS4-073@2': [
      {
        kind: 'field-to-deck-bottom',
        target: { side: 'either', min: 1, max: 1, maxLevel: 1 },
        allowStage: true,
        battleSide: 'opponent',
      },
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS4-074': [
      { kind: 'discard-hand-all' },
      { kind: 'draw-up-to', max: 4 },
    ],
    'BS4-075': [
      {
        kind: 'field-to-deck-bottom',
        target: { side: 'either', min: 1, max: 1, maxLevel: 1 },
        allowStage: true,
        battleSide: 'opponent',
      },
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS4-084': [
      { kind: 'draw-until-hand-equals-opponent' },
    ],
    // === BS5 RED ===
    // BS5-005 Mala Sauce Cookie：【Activate】【Once Per Turn】<{R}>
    // <Place 1 card from the top of your {R} LV.2 or higher Cookie's HP
    // into the trash.> 對手下 1 傷害。代價的顏色／等級條件見 exactCookieSkillCosts。
    'BS5-005': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS5-007 Fire Spirit Cookie：只選對手餅乾，不能把「this Cookie faints」
    // 誤判成來源自己的傷害目標。
    'BS5-007': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS5-011 Starfruit Cookie：<can be used as {R}.> Select up to 1 LV.1
    // opponent Cookie. 1 damage. 這個句式不是「of ... Cookies」，因此要
    // 明確覆寫目標，避免 parseTarget 把來源 faint 句誤讀成 self。
    'BS5-011': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    // BS5-010 Starch Noodle Cookie：【On Play】對手休息中 LV.2 以下餅乾 2 傷害。
    'BS5-010': [
      {
        kind: 'damage',
        amount: 2,
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 2,
          restedOnly: true,
        },
      },
    ],
    // BS5-013 Pitaya Dragon Cookie：【On Play】<Discard 1 {R} Cookie from your
    // hand.> 對手下 1 傷害。代價見 exactCookieSkillCosts。
    'BS5-013': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS5-014 Knight Cookie：【Activate】【Once Per Turn】指名對手
    // [Pitaya Dragon Cookie] 2 傷害（異畫變體同名，selector 以卡名篩選）。
    'BS5-014': [
      {
        kind: 'damage',
        amount: 2,
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          cardName: 'Pitaya Dragon Cookie',
        },
      },
    ],
    // BS5-015 Carol Cookie：【On Play】<Place 1 card from the top of your other
    // Cookie's HP into the trash.> 對手下 1 傷害。代價見 exactCookieSkillCosts。
    'BS5-015': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS5-016 Tiramisu Cookie：【Activate】【Once Per Turn】<Place 1 card from
    // the top of this Cookie's HP into the trash.> If that card is a non-Cookie
    // card, 對手下 1 傷害。磨掉的卡類型由 payAbilityCost 寫入 costRecord。
    'BS5-016': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'last-hp-trash-card-non-cookie' },
      },
    ],
    // BS5-018 Flat Tofu Cookie：【On Play】<Discard 1 {R} trap card from your
    // hand.> 對手下 1 傷害。代價見 exactCookieSkillCosts。
    'BS5-018': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS5-019 Pudding Cookie：【Activate】【Once Per Turn】<{R}> <Discard 1 {R}
    // Cookie from your hand.> 本回合這張卡攻擊 +1。代價見 exactCookieSkillCosts。
    'BS5-019': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    // BS11-002 Macaron Cookie：支付 1R 與 1 張紅色 Item 後，先抽 1 張，
    // 再指定恰好 1 張對手 Cookie 造成 1 傷害。通用 parser 目前不會把
    // 「Draw 1 ... and select ...」的兩段結算保留下來，因此使用 exact map；
    // 紅色能量與紅色 Item 代價由 parser 搭配下方 exact cost override 保留。
    'BS11-002': [
      { kind: 'draw', amount: 1 },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1 },
      },
    ],
    // BS11-006 Castanets：有 Macaron Cookie 在己方戰鬥區時，對手所有
    // Cookies 各受 1 傷害；登場代價見 exactCookieSkillCosts。
    'BS11-006': [{
      kind: 'damage-all',
      amount: 1,
      side: 'opponent',
      condition: {
        kind: 'battle-area-has-named-cookie',
        side: 'self',
        name: 'Macaron Cookie',
      },
    }],
    // BS11-007 Flat Tofu Cookie：支付 RR 後對手所有 Cookies 各受 1 傷害。
    'BS11-007': [{ kind: 'damage-all', amount: 1, side: 'opponent' }],
    // BS11-008 Raspberry Cookie：支付 R 後，對手至多 1 張 Cookie 受 1 傷害。
    'BS11-008': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }],
    // BS11-009 Orb of Eternal Flame：LV.2 以上與剩餘 HP 1 必須由同一張
    // 己方戰鬥區 Cookie 同時滿足，不能拆成兩個可由不同 Cookie 拼成的條件。
    'BS11-009': [{
      kind: 'damage',
      amount: 3,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: {
        kind: 'battle-area-has-cookie-with-level-and-remaining-hp',
        side: 'self',
        minLevel: 2,
        remainingHp: 1,
      },
    }],
    // BS11-012 Avatar of Ruin Turmeric Statue：本回合己方至少兩張 Cookie
    // 昏厥後才建立對手至多一張的 2 傷害目標。
    'BS11-012': [{
      kind: 'damage',
      amount: 2,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: {
        kind: 'cookies-fainted-this-turn-at-least',
        side: 'self',
        count: 2,
      },
    }],
    // BS11-016 Fire Spirit Cookie：支付所有紅色 Cookie 合計 2 張 HP，
    // 再讓對手所有 Cookie 各受 1 傷害；跨 Cookie 的分攤由規則層支付器處理。
    'BS11-016': [{ kind: 'damage-all', amount: 1, side: 'opponent' }],
    // BS11-017 Hollyberry：HP 條件下的攻擊費用被動修正另由
    // exactCookieSkillPassiveEffects 保存；這裡只標示技能已支援，避免
    // 將持續被動效果誤放進一次性技能效果佇列。
    'BS11-017': [],
    // BS11-018 Burning Spice：先支付 1 張紅色 Cookie 昏厥，再於手牌
    // 至多 5 張時抽至多 2 張；代價由 exactCookieSkillCosts 保留。
    'BS11-018': [{
      kind: 'draw-up-to',
      max: 2,
      condition: { kind: 'hand-count-at-most', count: 5 },
    }],
    // BS11-019 Potato Salad Cookie：FLIP 的附著 +1 HP 由 exactFlipEffects
    // 承載；空效果陣列仍需標記主效果已安全轉接。
    'BS11-019': [],
    // BS11-020 Royal Margarine Cookie：FLIP 抽最多 1 張。
    'BS11-020': [{ kind: 'draw-up-to', max: 1 }],
    // BS11-021 Book of Wizdom：只有己方戰鬥區有 Wizard Cookie 時，
    // 才能從己方棄牌區回手最多 1 張同時是 Cookie 且具有 runtime FLIP 的卡。
    'BS11-021': [{
      kind: 'trash-to-hand',
      max: 1,
      cookieOnly: true,
      hasFlip: true,
      condition: {
        kind: 'battle-area-has-named-cookie',
        side: 'self',
        name: 'Wizard Cookie',
      },
    }],
    // BS11-024 Smoked Cheese Cookie：昏厥時從手牌至多登場 1 張 LV.3
    // Cookie；Then 的 +1 HP 綁在 hand-to-battle 的 gainHp，確保只套用到
    // 實際登場的那張 Cookie，而不是重新開放任意己方目標。
    'BS11-024': [{
      kind: 'hand-to-battle',
      amount: 1,
      minLevel: 3,
      maxLevel: 3,
      optional: true,
      gainHp: 1,
    }],
    // BS11-026 Wizard Cookie：先支付 Y1 與手牌中恰好 1 張具有 FLIP 的
    // Cookie，再選至多 1 張對手 Cookie 造成 1 傷害。
    'BS11-026': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }],
    // BS11-029 Life's Protection：先讓至多一張對手 Cookie 本回合攻擊傷害
    // -1，再保留 Then 的可選 1N ability payment。付款後才檢查己方戰鬥區的
    // Millennial Tree／Ancient 條件，並另選至多一張己方 Cookie +1 HP。
    'BS11-029': [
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
    // BS11-030 Life-Sprouting Jar：Break 區達 LV.3 後，才可選擇剩餘 HP
    // 至多 3 的己方 Cookie 補 1 HP；門檻與目標上限都留在 CardEffect。
    'BS11-030': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 0, max: 1, maxRemainingHp: 3 },
      condition: { kind: 'break-level-at-least', level: 3 },
    }],
    // BS11-031 Winged Tree：Break 區至少 4 張 Cookie 時，標記對手至多
    // 一張 Cookie 的 Activate 技能在對手下一回合前需要額外棄牌；不是
    // Active Phase readiness，也不是 disable-attack。
    'BS11-031': [{
      kind: 'require-cookie-activate-discard-hand',
      target: { side: 'opponent', min: 0, max: 1 },
      condition: {
        kind: 'break-area-card-count-at-least',
        side: 'self',
        count: 4,
      },
      count: 2,
    }],
    // BS11-032 Burnt Cheese：回合結束時，只有本回合曾從休息區登場
    // LV.3 以上 Cookie 才把來源送入棄牌區；等級來源由 runtime 另行保留。
    'BS11-032': [{
      kind: 'field-to-trash',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: {
        kind: 'cookie-played-from-break-this-turn',
        exactLevel: 3,
      },
    }],
    // BS11-034 Golden Cheese：展示手牌中等級合計 3 的 Cookie 作為代價，
    // 來源從休息區登場並固定以 5 張 HP 結算，最後把展示卡全部放回休息區。
    'BS11-034': [
      {
        kind: 'reveal-hand',
        amount: 3,
        minAmount: 1,
        maxAmount: 3,
        levelSum: 3,
        asCost: true,
        selectCard: true,
        cookieOnly: true,
      },
      { kind: 'break-source-to-battle', hpCount: 5 },
      { kind: 'hand-to-break', amount: 3, optional: true, revealedCardOnly: true },
    ],
    // BS11-035 Millennial Tree 的兩段登場效果由 On Play 專用 map 承載；
    // 這裡保留空 Activate effects，讓候選卡被標記為已轉接。
    'BS11-035': [],
    // BS11-036 Eternal Sugar Cookie：沒有另一張同名餅乾時，選對手至多
    // 一張 Cookie，直到對手下回合結束增加 1N 攻擊費用。
    'BS11-036': [{
      kind: 'modify-attack-cost',
      target: { side: 'opponent', min: 0, max: 1 },
      energyCost: { neutral: 1 },
      operation: 'increase',
      duration: 'opponent-next-turn',
      condition: {
        kind: 'battle-area-has-named-cookie',
        side: 'self',
        name: 'Eternal Sugar Cookie',
        excludeSource: true,
        negate: true,
      },
    }],
    // BS11-038 Director Q：只有己方戰鬥區有 Shine Muscat Cookie 時，
    // 將己方支援區至多一張支援卡恢復活動。
    'BS11-038': [{
      kind: 'set-active',
      supportCount: 1,
      selectable: true,
      optional: true,
      condition: {
        kind: 'battle-area-has-named-cookie',
        side: 'self',
        name: 'Shine Muscat Cookie',
      },
    }],
    // BS11-041 Peach Blossom Cookie：回手綠色支援卡是啟動代價；效果為
    // 讓己方目前所有 Cookie 各增加 1 HP，不能縮成單一目標選擇。
    'BS11-041': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 1, max: 2, allMatching: true },
    }],
    // BS11-042 Shine Muscat Cookie：On Play 時將己方支援區至多一張設為
    // active；支援區選擇與 optional up-to 語意沿用共用 set-active 管線。
    'BS11-042': [{
      kind: 'set-active',
      supportCount: 1,
      selectable: true,
      optional: true,
    }],
    // BS11-044 Silverbell 的能力是持續被動，實際效果由
    // exactCookieSkillPassiveEffects 承載；空陣列仍標記主能力已精確接管。
    'BS11-044': [],
    // BS11-045 Grand Dust Hotel：啟動後只解除休息中的綠色 Cookie，
    // 場景自身 REST 由 exactStageAbility 的 restSource 保留。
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
    // BS11-046 Awakened Apathy：第二段 Then 只能重用第一段選中的
    // 對手 Cookie，且支援區差距是「己方至少少 2 張」的條件。
    'BS11-046': [{
      kind: 'modify-attack',
      amount: -2,
      duration: 'this-turn',
      target: { side: 'opponent', min: 0, max: 1 },
      thenEffects: [{
        kind: 'modify-attack',
        amount: -1,
        duration: 'this-turn',
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          previousEffectTargetOnly: true,
        },
        condition: { kind: 'support-count-less-than-opponent', difference: 2 },
      }],
    }],
    // BS11-048 Wind's Protection：第二段先支付可選的 1N，付款後才
    // 檢查 Wind Archer／Ancient 條件；休息支援卡由對手選擇。
    'BS11-048': [{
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
              {
                kind: 'battle-area-has-named-cookie',
                side: 'self',
                name: 'Wind Archer Cookie',
              },
              {
                kind: 'battle-area-has-keyword',
                side: 'self',
                keyword: 'ancient',
              },
            ],
          },
        }],
    }],
    // BS11-049 Emerald of the Wind：只允許指定名稱的 Cookie 從己方
    // 棄牌區登場；On Play 是否存在由實際登場的 Cookie 自身決定。
    'BS11-049': [{
      kind: 'trash-to-battle',
      amount: 1,
      optional: true,
      cardName: 'Wind Archer Cookie',
    }],
    // BS11-053 Mystic Flour Cookie：只處理對手剩餘 HP 至少 5 的 Cookie；
    // hp-to-trash-all 的 target 是候選篩選，不會把全體效果降成任選目標。
    'BS11-053': [{
      kind: 'hp-to-trash-all',
      amount: 1,
      side: 'opponent',
      target: { side: 'opponent', min: 0, max: 4, minRemainingHp: 5 },
    }],
    // BS11-054 Net Cookie：選定的對手 Cookie 在期限內每次攻擊前都要
    // 由其控制者棄 2 張手牌；目標與期限由 runtime requirement 保存。
    'BS11-054': [{
      kind: 'require-cookie-attack-discard-hand',
      target: { side: 'opponent', min: 0, max: 1 },
      count: 2,
    }],
    // BS11-056 Soda Dollop：指定名稱的 Cream Soda Cookie 必須在己方
    // 戰鬥區；Activate／Once Per Turn 由官方時機標記轉接。
    'BS11-056': [{
      kind: 'draw-up-to',
      max: 1,
      condition: {
        kind: 'battle-area-has-named-cookie',
        side: 'self',
        name: 'Cream Soda Cookie',
      },
    }],
    // BS11-058 Cream Soda Cookie：對手攻擊反應支付棄 2 張手牌後，
    // 選自己的 Cookie 至多 1 張補 1 HP。
    'BS11-058': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 0, max: 1 },
    }],
    // BS11-061 Candy Apple Cookie：支付 2B 後，將對手至多一張 Cookie
    // 的最上方 HP 放到對手牌庫底；沒有目標時整段可略過。
    'BS11-061': [{
      kind: 'field-to-deck-bottom',
      target: { side: 'opponent', min: 0, max: 1 },
      hpOnly: true,
    }],
    // BS11-064 The Breath of the Depths：本回合對手 Cookie 的 On Play
    // 改為支付 1N 抽最多 1 張；這不是禁止 On Play，而是替代原效果。
    'BS11-064': [{
      kind: 'replace-opponent-on-play',
      duration: 'this-turn',
      cost: { energy: { neutral: 1 }, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
      effectText: 'During this turn, your opponent\'s Cookies\' On Play become "<{N}> Draw up to 1 card from your deck."',
    }],
    // BS11-047 Dumpling Censer：本回合對手 Cookie 的 On Play
    // 改為由該 Cookie 的控制者支付 1N，並從自己的支援區回手 1 張卡。
    // 這是替代效果，不是禁止 On Play；啟動 Dumpling Censer 自身的
    // {G}＋支援區回手代價另由 exact item cost 保留。
    'BS11-047': [{
      kind: 'replace-opponent-on-play',
      duration: 'this-turn',
      cost: { energy: { neutral: 1 }, discardHand: 0 },
      effects: [{ kind: 'support-to-hand', amount: 1 }],
      effectText: 'During this turn, your opponent\'s Cookies\' On Play become "<{N}> Return 1 card from your support area to your hand."',
    }],
    // BS11-065 Mirror of Destiny：選任一方 LV.2 以下 Cookie 整張放入
    // 該 Cookie 所有人的牌庫底；不能縮成只移除 HP 卡。
    'BS11-065': [{
      kind: 'field-to-deck-bottom',
      target: { side: 'either', min: 0, max: 1, maxLevel: 2 },
    }],
    // BS11-066 Milk Lake of Truth：先降低至多一張對手 Cookie 的攻擊傷害，
    // 再揭示對手牌庫頂牌並讓其選擇放回頂或底。
    'BS11-066': [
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
    // BS11-068 Black Sapphire Cookie：昏厥觸發只移除目標 Cookie 的最上方
    // HP 卡；Cookie 本身、其餘 HP 與裝備都留在場上。
    'BS11-068': [{
      kind: 'field-to-deck-bottom',
      target: { side: 'opponent', min: 0, max: 1 },
      hpOnly: true,
    }],
    // BS11-069 Sea Fairy Cookie：對手攻擊回應時，手牌至多 5 張才抽最多
    // 2 張，接著把 1 張手牌放牌庫頂；條件必須在抽牌／棄牌整段上保留。
    'BS11-069': [{
      kind: 'draw-up-to-then-discard',
      max: 2,
      discardCount: 1,
      handDestination: 'deck-top',
      condition: { kind: 'hand-count-at-most', count: 5 },
    }],
    // BS11-070 Pure Vanilla Cookie：On Play 的抽牌效果，Ancient 棄牌
    // 限制由 exactCookieSkillCosts 保留。
    'BS11-070': [{ kind: 'draw-up-to', max: 2 }],
    // BS11-072 Dark Choco Cookie：自己的棄牌區達 15 張後，對手至多一張
    // Cookie 受 1 傷害；門檻屬於來源玩家的 trash。
    'BS11-072': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'trash-count-at-least', count: 15 },
    }],
    // BS11-077 Dark Spirit Helmet：卡圖補足候選 API 遺漏的 Skill 文字；
    // 實際持續效果放在 exactCookieSkillPassiveEffects，Activate effects 保持空陣列。
    'BS11-077': [],
    // BS11-079 Espresso Cookie：On Play 棄 2 張手牌後，從自己的棄牌區
    // 選擇至多 1 張紫色 Cookie 登場；棄牌代價由 exactCookieSkillCosts 保留。
    'BS11-079': [{
      kind: 'trash-to-battle',
      amount: 1,
      optional: true,
      energyColor: 'purple',
    }],
    // BS11-080 Banner of the Solitary Oath：只有本局完成至少兩次 Refresh
    // 才抽 1 張並選至多 1 張對手 Cookie 造成 2 傷害；兩段共用同一門檻。
    'BS11-080': [
      {
        kind: 'draw',
        amount: 1,
        condition: { kind: 'refresh-count-during-game-at-least', count: 2 },
      },
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'refresh-count-during-game-at-least', count: 2 },
      },
    ],
    // BS11-081 Dream Traveler's Hourglass：雙方棄牌區的所有卡牌各自洗回
    // 所屬牌庫；side: both 不能縮成只處理來源玩家。
    'BS11-081': [{ kind: 'trash-to-deck-all', side: 'both' }],
    // BS11-085 Salt Cellar Cookie：支付 1P 與來源自我送入棄牌區後，
    // 將己方至多 1 張紫色 LV.2 以下 Cookie 從戰鬥區送入棄牌區。
    'BS11-085': [{
      kind: 'field-to-trash',
      target: {
        side: 'self',
        min: 0,
        max: 1,
        maxLevel: 2,
        energyColor: 'purple',
      },
    }],
    // BS11-087 Dark Cacao Cookie：只有從棄牌區登場的 On Play 才補 2 張 HP；
    // fromTrashArea 來源限制在 convertOfficialCookieSkill 統一套用。
    'BS11-087': [{
      kind: 'gain-hp',
      amount: 2,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
    }],
    // BS11-088 Moonlight Cookie：紫色 LV.1 Cookie 的移動在尖括號內，
    // 已由 exactCookieSkillCosts 的 trashBattleCookie 表示；效果本身只
    // 回收棄牌區的紫色 LV.2 以上 Cookie。
    'BS11-088': [{
      kind: 'trash-to-hand',
      max: 1,
      minLevel: 2,
      energyColor: 'purple',
      cookieOnly: true,
    }],
    // BS11-089 Silent Salt Cookie：On Play 的尖括號是自動磨自己牌庫頂
    // 3 張的技能代價；抽最多 2 張後必須棄 1 張，Refresh 後才補 1 HP。
    // 牌庫代價由 exactCookieSkillCosts 支付，不能重複放進效果佇列。
    'BS11-089': [
      { kind: 'draw-up-to-then-discard', max: 2, discardCount: 1 },
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'refreshed-during-game' },
      },
    ],
    // BS11-090 White Lily Cookie：昏厥自己後，無視 Avatar of Destiny 的
    // EXTRA 登場條件直接建立登場選擇；+3 HP 綁在同一張實際登場卡上。
    'BS11-090': [{
      kind: 'play-extra-deck-cookie',
      cardName: 'Avatar of Destiny',
      ignorePlayRequirements: true,
      gainHp: 3,
    }],
    // BS11-094 Jam Skelecake Grunt：Blocker 只把攻擊導向來源自身；
    // 官方候選文字使用「【Blocker】」而非 `{bl}`，因此由 exact map
    // 明確保留 redirect effect，trigger 另在 exactCookieSkillTriggers 指定。
    'BS11-094': [{
      kind: 'redirect-attack',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
    }],
    // BS11-092 Licorice Cookie：本回合來源 Cookie 在戰鬥區的有效 LV 變為 1；
    // levelOverride 保留卡面原始 LV，離場或回合結束時不會污染其他區域。
    'BS11-092': [{
      kind: 'set-cookie-level',
      level: 1,
      duration: 'this-turn',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
    }],
    // BS11-108 Dark Enchantress's Castle：以 Special Play 登場 Cookie 後，
    // 抽最多 1 張再棄 1 張；Stage adapter 另保留放置／啟動費用與 REST。
    'BS11-108': [{
      kind: 'draw-up-to-then-discard',
      max: 1,
      discardCount: 1,
      condition: { kind: 'cookie-played-via-special-play-this-turn' },
    }],
    // BS11-097 Cream Jelly Worm：場上有具 Special Play 的 Cookie 時，
    // 對手至多一張無技能 LV.1 Cookie 昏厥；黑色能量與棄牌代價另列。
    'BS11-097': [{
      kind: 'make-faint',
      target: {
        side: 'opponent',
        min: 0,
        max: 1,
        minLevel: 1,
        maxLevel: 1,
        noSkillOnly: true,
      },
      condition: { kind: 'battle-area-has-special-play-cookie', side: 'self' },
    }],
    // BS11-098 Cream Skelecake Archer：同一 Special Play 門檻下造成至多 1 傷害。
    'BS11-098': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-has-special-play-cookie', side: 'self' },
    }],
    // BS11-099 Cream Roll Hog Rider：條件成立時將來源從戰鬥區送入棄牌區。
    'BS11-099': [{
      kind: 'field-to-trash',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'battle-area-has-special-play-cookie', side: 'self' },
    }],
    // BS11-107 Oven of Burning Fate：黑色 2 能量後，只有己方戰鬥區 Cookie
    // 的 LV. 總和達 5 才能選對手 Cookie 造成 2 傷害。
    'BS11-107': [{
      kind: 'damage',
      amount: 2,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-cookie-level-sum-at-least', side: 'self', level: 5 },
    }],
    // BS11-103 Skelecake Bomber：手牌至多 5 張時，從棄牌區回收具有
    // Special Play 的 Cookie；hasSpecialPlay 是選牌限制，不是額外代價。
    'BS11-103': [{
      kind: 'trash-to-hand',
      max: 1,
      cookieOnly: true,
      hasSpecialPlay: true,
      condition: { kind: 'hand-count-at-most', count: 5 },
    }],
    // BS11-104 Cake Witch：昏厥時檢視牌頂 3 張，至多選 1 張黑色卡加入手牌。
    'BS11-104': [{
      kind: 'inspect-deck',
      lookCount: 3,
      pickCount: 1,
      restDestination: 'trash',
      filterColor: 'black',
      optionalPick: true,
    }],
    // BS11-109 Emblem of Darkness：支付 1K 後，檢視牌頂 5 張，至多選 1 張
    // 具有 Special Play 的 Cookie 加入手牌，其餘進棄牌區。
    'BS11-109': [{
      kind: 'inspect-deck',
      lookCount: 5,
      pickCount: 1,
      restDestination: 'trash',
      filterType: 'cookie',
      filterHasSpecialPlay: true,
      optionalPick: true,
    }],
    // BS12-104：抽0～1後獨立選0～1己方具有印刷Special Play的Cookie；不限顏色或Arena。
    'BS12-104': [
      { kind: 'draw-up-to', max: 1 },
      { kind: 'modify-attack', amount: 1, duration: 'this-turn', target: { side: 'self', min: 0, max: 1, hasSpecialPlay: true } },
    ],
    // BS12-103：K1，檢視四張，展示0～1黑色且Arena的任意卡入手，其餘棄置。
    'BS12-103': [{
      kind: 'inspect-deck', lookCount: 4, pickCount: 1, restDestination: 'trash',
      filterColor: 'black', filterKeyword: 'arena', optionalPick: true, revealPicked: true,
    }],
    // BS11-110 Draining Magic Circle：陷阱的 Then 需保留第一段選定目標，
    // 並在條件成立時對同一目標再套用 -1。
    'BS11-110': [{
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
    // BS11-111 Mold Dough Cookie：Special Play 的黑色 LV.1 犧牲由
    // specialPlayCost 支付；On Play 的棄牌與 1 傷害則留在這張技能效果。
    'BS11-111': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }],
    // BS11-112 Pom-pom Dough Cookie：手牌至多 5 張時，回收棄牌區一張
    // 黑色 Cookie；「up to」保留可選 0 張路徑。
    'BS11-112': [{
      kind: 'trash-to-hand',
      max: 1,
      energyColor: 'black',
      cookieOnly: true,
      condition: { kind: 'hand-count-at-most', count: 5 },
    }],
    // BS11-113 Venom Dough Cookie：手牌至多 5 張時抽最多 2 張。
    'BS11-113': [{
      kind: 'draw-up-to',
      max: 2,
      condition: { kind: 'hand-count-at-most', count: 5 },
    }],
    // BS11-114 Pomegranate Cookie：棄黑色手牌後，在手牌至多 5 張時抽最多 2 張。
    'BS11-114': [{
      kind: 'draw-up-to',
      max: 2,
      condition: { kind: 'hand-count-at-most', count: 5 },
    }],
    // BS11-115 Dark Enchantress Cookie：對手支援區至少 4 張時，對手所有
    // Cookie 各受 1 傷害；逐張結算以保留 FLIP／昏厥處理。
    'BS11-115': [{
      kind: 'damage-all',
      amount: 1,
      side: 'opponent',
      sequential: true,
      target: { side: 'opponent', min: 0, max: 4 },
      condition: { kind: 'opponent-support-count-at-least', count: 4 },
    }],
    // BS10-009 Cranberry Cookie：支付己方任一 LV.2 以上 Cookie 的最上方
    // 1 張 HP 後，本回合僅降低這張來源 Cookie 的 1R 攻擊費用；HP 代價
    // 由 exactCookieSkillCosts 提供，不能把來源限定誤套到支付目標。
    'BS10-009': [
      {
        kind: 'modify-attack-cost',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        energyCost: { red: 1 },
        operation: 'reduce',
        duration: 'this-turn',
      },
    ],
    'BS10-013': [
      { kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
      { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1, minRemainingHp: 2 } },
    ],
    'BS10-015': [
      { kind: 'modify-attack', amount: -3, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 } },
      { kind: 'discard-hand', count: 1 },
      { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
    ],
    'BS10-016': [{ kind: 'modify-attack', amount: 1, duration: 'this-turn', target: { side: 'self', min: 0, max: 2, maxRemainingHp: 3 } }],
    'BS10-017': [
      { kind: 'draw-up-to', max: 1 },
      { kind: 'hp-to-trash', amount: 2, target: { side: 'self', min: 0, max: 1 } },
    ],
    'BS10-018': [
      { kind: 'hp-to-trash', amount: 1, target: { side: 'self', min: 1, max: 1, sourceOnly: true } },
      { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
    ],
    'BS10-037': [{ kind: 'damage', amount: 2, target: { side: 'opponent', min: 0, max: 1 }, condition: { kind: 'cookie-gained-hp-this-turn' } }],
    'BS10-041': [{ kind: 'draw-up-to', max: 2, condition: { kind: 'cookie-gained-hp-this-turn' } }],
    'BS10-042': [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'draw-up-to', max: 1, condition: { kind: 'break-level-at-least', level: 5 } }] }],
    'BS10-038': [{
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
    'BS10-062': [{ kind: 'support-to-hp', target: { side: 'self', min: 0, max: 1 }, energyColor: 'green', selectTarget: true, optional: true }],
    'BS10-063': [
      { kind: 'support-to-trash', amount: 1, side: 'self', condition: { kind: 'opponent-support-count-at-least', count: 7 } },
      { kind: 'support-to-trash', amount: 1, side: 'opponent', condition: { kind: 'opponent-support-count-at-least', count: 7 } },
    ],
    'BS10-064': [{ kind: 'damage', amount: 2, target: { side: 'opponent', min: 0, max: 1, minRemainingHp: 3 }, condition: { kind: 'support-count-at-least', count: 7 } }],
    'BS10-065': [
      { kind: 'support-to-hand', amount: 1 },
      { kind: 'hand-to-support', amount: 1, energyColor: 'green', rested: false, optional: true },
    ],
    'BS10-066': [{ kind: 'draw-up-to-then-discard', max: 3, discardCount: 1, condition: { kind: 'support-count-at-least', count: 7 } }],
    // BS10-068 A Single Lily：指定 White Lily 可從手牌或棄牌區擇一，
    // 橫置放入支援區後再抽最多 1；不能把任意綠色卡誤當成合法目標。
    'BS10-068': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: 'Place White Lily Cookie from your hand in your support area as rested.',
            effects: [{ kind: 'hand-to-support', amount: 1, cardName: 'White Lily Cookie', rested: true }],
          },
          {
            label: 'Place White Lily Cookie from your trash in your support area as rested.',
            effects: [{ kind: 'trash-to-support', amount: 1, cardName: 'White Lily Cookie', rested: true }],
          },
        ],
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    'BS10-086': [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true }, condition: { kind: 'hand-count-at-least', count: 7 } }] }],
    'BS10-087': [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true }, condition: { kind: 'hand-count-at-least', count: 7 } }] }],
    'BS10-090': [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'draw-up-to', max: 1, condition: { kind: 'hand-count-at-most', count: 2 } }] }],
    'BS10-111': [{ kind: 'modify-attack', amount: 1, duration: 'this-turn', target: { side: 'self', min: 0, max: 2 }, condition: { kind: 'refreshed-during-game' } }],
    'BS10-112': [{ kind: 'deck-to-trash', amount: 5, side: 'self' }, { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
    'BS10-113': [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'modify-attack', amount: -1, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1, previousEffectTargetOnly: true }, condition: { kind: 'refreshed-during-game' } }] }],
    'BS10-114': [{ kind: 'modify-attack', amount: -3, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'deck-to-trash', amount: 3, side: 'opponent' }] }],
    'BS10-116': [{ kind: 'modify-attack', amount: -2, duration: 'this-turn', target: { side: 'opponent', min: 0, max: 1 }, thenEffects: [{ kind: 'field-to-trash', target: { side: 'opponent', min: 0, max: 1, keyword: 'beast' } }] }],
    // BS10-120 的「磨 5」位於昏厥效果最前段。以效果佇列表達可讓
    // 牌庫耗盡時沿用既有 Refresh 續接；不能掛在 CardSkill.cost，因為
    // 直接技能代價支付器不會處理牌庫磨牌的 Refresh。
    'BS10-120': [
      { kind: 'deck-to-trash', amount: 5, side: 'self' },
      { kind: 'draw', amount: 1 },
      { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
    ],
    'BS10-123': [],
    'BS10-030': [{ kind: 'modify-attack', amount: 1, duration: 'this-turn', target: { side: 'self', min: 1, max: 1, sourceOnly: true }, condition: { kind: 'cookie-gained-hp-this-turn' } }],
    'BS10-035': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 1, max: 1, sourceOnly: true }, condition: { kind: 'break-level-higher-than-opponent' } }],
    'BS10-043': [{ kind: 'modify-attack', amount: 2, duration: 'this-turn', target: { side: 'self', min: 1, max: 1, sourceOnly: true }, condition: { kind: 'cookie-gained-hp-this-turn' } }],
    'BS10-054': [{ kind: 'modify-attack', amount: 1, duration: 'persistent', target: { side: 'self', min: 1, max: 1, sourceOnly: true }, condition: { kind: 'support-count-at-least', count: 7 } }],
    'BS10-060': [{ kind: 'modify-attack', amount: 1, duration: 'this-turn', target: { side: 'self', min: 1, max: 1, sourceOnly: true }, condition: { kind: 'support-count-at-least', count: 5 } }],
    'BS10-105': [{ kind: 'modify-attack', amount: 1, duration: 'persistent', target: { side: 'self', min: 1, max: 1, sourceOnly: true }, condition: { kind: 'refreshed-during-game' } }],
    'BS10-121': [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 }, condition: { kind: 'refreshed-during-game' } }],
    // BS10-088 必須先讓玩家看到牌庫頂牌，再決定放回牌庫頂或牌庫底；
    // `top-or-bottom` 讓 inspect-deck modal 保留這張牌並在檢視後收取放置決定。
    'BS10-088': [
      { kind: 'inspect-deck', lookCount: 1, pickCount: 0, restDestination: 'top-or-bottom' },
      { kind: 'draw-up-to', max: 1 },
    ],
    'BS10-091': [{ kind: 'return-to-deck-bottom', target: { side: 'self', min: 1, max: 1, maxLevel: 2 } }, { kind: 'draw-up-to', max: 2 }],
    'BS10-092': [{ kind: 'draw-up-to', max: 1 }, { kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, energyColor: 'blue' } }],
    // BS10-011 Royal Berry Cookie：本回合對手曾有餅乾昏厥時，啟動後
    // 對手至多一張餅乾受到1傷害；條件沿用BS10-007的公開回合旗標。
    'BS10-011': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: {
        kind: 'cookies-fainted-this-turn-at-least',
        side: 'opponent',
        count: 1,
      },
    }],
    // BS10-012 Devil Cookie：來源昏厥後，對手至多一張餅乾受到1傷害。
    'BS10-012': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }],
    // BS10-025 Carrot Cookie：登場時若己方Break區有至少3張黃色餅乾，
    // 抽最多2張；以Break card count與yellow keyword保留條件邊界。
    'BS10-025': [{
      kind: 'draw-up-to',
      max: 2,
      condition: {
        kind: 'break-area-card-count-at-least',
        side: 'self',
        count: 3,
        color: 'yellow',
      },
    }],
    // BS10-079 Eggnog Cookie：昏厥後抽最多 3 張，無額外門檻。
    'BS10-079': [{ kind: 'draw-up-to', max: 3 }],
    // BS10-084 Plum Cookie：登場時只能把己方戰鬥區 LV.1 餅乾回手，
    // 不可誤放寬成任意等級或對手目標。
    'BS10-084': [{
      kind: 'return-to-hand',
      target: { side: 'self', min: 0, max: 1, maxLevel: 1 },
    }],
    // BS10-093 Orange Cookie：昏厥時僅在手牌至多 7 張才抽最多 2 張。
    'BS10-093': [{
      kind: 'draw-up-to',
      max: 2,
      condition: { kind: 'hand-count-at-most', count: 7 },
    }],
    // BS10-095 Lime Cookie：先抽最多 1 張，再以抽牌後手牌張數判定
    // 是否可再抽最多 1 張；陣列順序保留 Then 的結算順序。
    'BS10-095': [
      { kind: 'draw-up-to', max: 1 },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'hand-count-at-most', count: 6 },
      },
    ],
    // BS10-102 Alchemist：支付自己進棄牌後，磨自己牌庫頂 3 張。
    'BS10-102': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
    // BS10-108 Black Garlic：棄 1 張手牌後，從自己的棄牌區回收紫色 LV.1
    // Cookie；目標限制不能被泛化成任意卡牌。
    'BS10-108': [{
      kind: 'trash-to-hand',
      max: 1,
      energyColor: 'purple',
      cookieOnly: true,
      maxLevel: 1,
    }],
    // BS10-118 Pastry：支付自己進棄牌，只有己方棄牌區至少 15 張才抽 1 張。
    'BS10-118': [{
      kind: 'draw-up-to',
      max: 1,
      condition: { kind: 'trash-count-at-least', count: 15 },
    }],
    // BS10-058 Clover：先回手 1 張支援，再可把手牌中的綠色卡放入
    // 支援區並橫置；保留前後效果順序與可選性。
    'BS10-058': [
      { kind: 'support-to-hand', amount: 1 },
      { kind: 'hand-to-support', amount: 1, energyColor: 'green', rested: true, optional: true },
    ],
    // BS10-059 Yeast Spores：支付綠色能量與 1 張支援後，來源進支援區橫置。
    'BS10-059': [{ kind: 'place-source-to-support', rested: true }],
    // BS10-061 Carameleon：己方支援比對手少 1 張時，手牌至多放 1 張進
    // 支援區並橫置；這是每回合一次的主動效果。
    'BS10-061': [{
      kind: 'hand-to-support',
      amount: 1,
      rested: true,
      optional: true,
      condition: { kind: 'support-count-less-than-opponent', difference: 1 },
    }],
    // BS10-069 White Lily：對手支援區至少 6 張時，從牌庫頂放 1 張支援
    // 並橫置；登場能量由 exactCookieSkillCosts 保留。
    'BS10-069': [{
      kind: 'deck-to-support',
      amount: 1,
      rested: true,
      condition: { kind: 'opponent-support-count-at-least', count: 6 },
    }],
    // BS10-074 Candy Diver：把來源放牌庫底後，手牌至多 7 張才抽最多 1 張。
    'BS10-074': [{
      kind: 'draw-up-to',
      max: 1,
      condition: { kind: 'hand-count-at-most', count: 7 },
    }],
    // BS10-044 Angel：支付來源自己的 1 張 HP 後，選其他黃色 Cookie +1 HP。
    'BS10-044': [{
      kind: 'gain-hp',
      amount: 1,
      target: {
        side: 'self',
        min: 0,
        max: 1,
        excludeSource: true,
        energyColor: 'yellow',
      },
    }],
    // BS10-046 Sugarfly：手牌至多 6 張且本回合己方餅乾曾補 HP 時抽 1。
    'BS10-046': [{
      kind: 'draw-up-to',
      max: 1,
      condition: {
        kind: 'all-of',
        conditions: [
          { kind: 'hand-count-at-most', count: 6 },
          { kind: 'cookie-gained-hp-this-turn' },
        ],
      },
    }],
    // BS10-050 Gim：己方支援區至少 7 張時，選至多 1 張支援轉為 active。
    'BS10-050': [{
      kind: 'set-active',
      supportCount: 1,
      selectable: true,
      optional: true,
      condition: { kind: 'support-count-at-least', count: 7 },
    }],
    // BS10-071 Mercurial Knight：主技能只處理回收綠色 Cookie 與來源進
    // 支援區；攻擊 Then 的綠色能量與牌庫支援另由 attack-Then 盤點保留。
    'BS10-071': [{ kind: 'place-source-to-support', rested: true }],
    // BS10-072 Elder Faerie：對手支援至少 6 張時橫置 1 張。
    'BS10-072': [{
      kind: 'rest-support',
      side: 'opponent',
      amount: 1,
      activeOnly: true,
      condition: { kind: 'opponent-support-count-at-least', count: 6 },
    }],
    // BS10-097 Manju：棄 1 張手牌後，對手手牌至少 6 張才棄 1 張。
    'BS10-097': [{
      kind: 'opponent-discard-hand',
      count: 1,
      condition: { kind: 'opponent-hand-count-at-least', count: 6 },
    }],
    // BS10-117 Seaweed：支付紫色 LV.2 以下其他 Cookie 進棄牌後磨 3 張。
    'BS10-117': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
    // BS10-023 Wildberry：支付紅色能量後，選至多 1 張對手場景送棄；
    // 攻擊 Then 的棄牌／補 HP 另列待轉接。
    'BS10-023': [{
      kind: 'field-to-trash',
      target: { side: 'opponent', min: 0, max: 1 },
      stageOnly: true,
      allowStage: true,
    }],
    // BS10-021 Hollyberry：動態攻擊限制由 CardSkill 的條件欄位保存；
    // 不把它折成一次性 disable-attack，否則 HP 回復後仍會錯誤封鎖攻擊。
    'BS10-021': [],
    // BS10-045 Light of Sloth：先選黃色 LV.3 餅乾補 1 HP；Then 可另付
    // 1Y 裝備到 Eternal Sugar，裝備後的陷阱免疫由 item 的 equipped effects
    // 保存，不能把第二段能量誤併入第一段啟動費用。
    'BS10-045': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 0,
          max: 1,
          energyColor: 'yellow',
          minLevel: 3,
          maxLevel: 3,
        },
      },
      {
        kind: 'optional-cost-attack',
        resolution: 'ability',
        cost: { energy: { yellow: 1 }, discardHand: 0 },
        effectText: 'Then, <{Y}> You can Equip this card to your [Eternal Sugar Cookie].',
        effects: [{
          kind: 'equip-source',
          target: { side: 'self', min: 0, max: 1 },
          requiredCookieId: 'BS10-049',
        }],
      },
    ],
    // BS10-049 的全場被動攻擊費用與攻擊 Then 分開保存。
    'BS10-049': [],
    // BS10-070 的移動封鎖必須隨支援區張數即時重算。
    'BS10-070': [{
      kind: 'prevent-opponent-battle-movement',
      sourceOnly: true,
      condition: { kind: 'support-count-at-most', count: 4 },
    }],
    // BS10-094：On Play 先把另一張己方藍色 LV.1 Cookie 放牌庫底，
    // 再抽最多 1；場上移動效果順序會保留這個先後。
    'BS10-094': [
      {
        kind: 'field-to-deck-bottom',
        target: { side: 'self', min: 1, max: 1, energyColor: 'blue', maxLevel: 1, excludeSource: true },
        battleSide: 'self',
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS10-107 White Ghost：Refresh 歷史成立才抽牌，然後由對手選 1 張手牌棄置。
    'BS10-107': [
      { kind: 'draw-up-to', max: 2, condition: { kind: 'refreshed-during-game' } },
      { kind: 'opponent-discard-hand', count: 1 },
    ],
    // BS10-110 Candlelight：只在來源玩家曾 Refresh 時抽最多 1 張。
    'BS10-110': [{ kind: 'draw-up-to', max: 1, condition: { kind: 'refreshed-during-game' } }],
    // BS10-119 Light of Silence：Refresh 後才造成 1 傷；Then 可另付 1P
    // 裝備到 Silent Salt，裝備攻擊加成由 item metadata 保存。
    'BS10-119': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'refreshed-during-game' },
      },
      {
        kind: 'optional-cost-attack',
        resolution: 'ability',
        cost: { energy: { purple: 1 }, discardHand: 0 },
        effectText: 'Then, <{P}> You can Equip this card to [Silent Salt Cookie].',
        effects: [{
          kind: 'equip-source',
          target: { side: 'self', min: 0, max: 1 },
          requiredCookieId: 'BS10-122',
        }],
      },
    ],
    // BS10-122 On Play 的尖括號是固定磨牌步驟，接著抽最多 2 張；同樣
    // 放入效果佇列以保留牌庫耗盡時的 Refresh 續接。
    'BS10-122': [
      { kind: 'deck-to-trash', amount: 5, side: 'self' },
      { kind: 'draw-up-to', max: 2 },
    ],
    // BS10-109 Licorice：從戰鬥區直接進棄牌區時磨自己牌庫頂 3 張；
    // 觸發時機由 exactCookieSkillTriggers 分離保存，避免被誤判成 passive。
    'BS10-109': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
    // BS5-020 Crimson Dragon Mask（item）：<{R}{R}> If there are 2 Cookies
    // whose remaining HP is 1 in your battle area, 對所有對手餅乾 2 傷害。
    'BS5-020': [
      {
        kind: 'damage-all',
        amount: 2,
        side: 'opponent',
        condition: {
          kind: 'battle-area-remaining-hp-count-at-least',
          side: 'self',
          remainingHp: 1,
          count: 2,
        },
      },
    ],
    // BS5-021 Draconic Aura（trap）：<{R}> If there is a LV.3 Cookie in your
    // battle area, 選至多 2 張對手餅乾本回合攻擊 -1；Then 自 1 張己方餅乾的
    // HP 頂端回手至多 1 張卡。這裡只放效果（主效果狀態判定用）；發動門檻
    // （LV.3 Cookie 存在）與完整陷阱能力由 exactTrapEffects 的
    // TrapCondition 承載。
    'BS5-021': [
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
    // BS5-022 Pitaya Dragon Cookie's Nest（stage）：<{R}> Place in your stage
    // area. 【Activate】<{R}><Rest this card.><Place 1 card from the top of
    // your LV.2 or higher Cookie's HP into the trash.> During this turn, that
    // Cookie gains +1 attack damage. Then, if [Pitaya Dragon Cookie] is in
    // your battle area, draw up to 1 card。「that Cookie」用 costSelected
    // 指到剛付出 hpToTrash 代價的那張餅乾；代價見 exactStageCosts。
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
    // BS5-004 Lollipop Cookie／BS5-009 Butterbear Cookie（flip）：主效果欄位
    // === BS5 YELLOW ===
    // BS5-023 Dino-Sour Cookie：【Activate】【Once Per Turn】<Place 3 cards
    // from the top of this Cookie's HP into the trash.> 本回合這張卡攻擊 +2。
    // 代價由 parseAbilityCost 自動解析（this Cookie's HP，sourceOnly）。
    'BS5-023': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    // BS5-026 DJ Cookie：faint 技能「<place 1 {Y} LV.2 or lower Cookie from
    // your hand into your break area.> Return this Cookie to your hand.」。
    // faint 技能的代價由離場本身支付，方括號內的「放 1 張黃色 LV.2 以下餅乾
    // 進休息區」以第一個效果呈現（比照 BS3-061 寫法）；第二個效果把這張卡
    // 返回手牌。
    'BS5-026': [
      {
        kind: 'hand-to-break',
        amount: 1,
        energyColor: 'yellow',
        maxLevel: 2,
      },
      {
        kind: 'return-to-hand',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    // BS5-047 Cotton Cookie：【When this Cookie faints】<Place 1 card from
    // support area into the trash.> Set 1 support card active. 代價動作必須
    // 先進入效果佇列，才能在 UI 中支付後再選擇要恢復的支援卡。
    'BS5-047': [
      { kind: 'support-to-trash', amount: 1 },
      {
        kind: 'set-active',
        supportCount: 1,
        selectable: true,
        optional: false,
      },
    ],
    // BS5-028 Mango Cookie：【On Play】<{Y}> If your break area is LV.3 or
    // higher, 選至多 1 張對手的休息中 LV.2 以下餅乾，2 傷害。
    'BS5-028': [
      {
        kind: 'damage',
        amount: 2,
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 2,
          restedOnly: true,
        },
        condition: { kind: 'break-level-at-least', level: 3 },
      },
    ],
    // BS5-029 Mustard Cookie：【On Play】If there is a {Y} LV.3 Cookie in your
    // break area, 抽至多 1 張牌。
    'BS5-029': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'break-area-has-card',
          side: 'self',
          color: 'yellow',
          minLevel: 3,
          maxLevel: 3,
        },
      },
    ],
    // BS5-031 Peach Cookie：【On Play】If your break area LV. is higher than
    // your opponent's break area LV., 抽至多 1 張牌。
    'BS5-031': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'break-level-higher-than-opponent' },
      },
    ],
    // BS5-036 Milk Cookie：【Activate】<{Y}><Rest this card.><Discard 1 card.>
    // 選至多 1 張對手戰鬥區中沒有技能、LV.1 的餅乾，使其昏厥。昏厥走與傷害
    // 相同的流程：餅乾進休息區、HP 進棄牌區、觸發目標的 faint 技能。
    'BS5-036': [
      {
        kind: 'make-faint',
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 1,
          noSkillOnly: true,
        },
      },
    ],
    // BS5-037 Plum Cookie：【On Play】條件成立後選至多 1 張自己的其他
    // {Y} Cookie。通用 parser 能辨識 side／optional，但顏色與排除來源是
    // 目標 binding 的必要部分，明確保留在 runtime selector。
    'BS5-037': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          energyColor: 'yellow',
          excludeSource: true,
        },
        condition: { kind: 'break-level-higher-than-opponent' },
      },
    ],
    // BS5-039 Cheesecake Cookie：【On Play】選至多 1 張對手的 LV.2 以下、
    // 剩餘 HP 3 以上的餅乾，1 傷害。
    'BS5-039': [
      {
        kind: 'damage',
        amount: 1,
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 2,
          minRemainingHp: 3,
        },
      },
    ],
    // BS5-040 Ananas Dragon Cookie：【Activate】【Once Per Turn】<Place 1 card
    // from the top of this Cookie's HP into the trash.> 選至多 1 張對手餅乾，
    // 1 傷害。代價自動解析。
    'BS5-040': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS5-042 Sniffly Cocoa Palm（item）：<{Y}> <Place 1 of your Cookies' HP
    // cards in the trash.> If your break area is LV.5 or higher, draw up to 2
    // cards from your deck. 文字沒有「Select」目標句式，主效果要手動給；
    // HP 代價見 convertOfficialItemAbility 的 exactCosts。
    'BS5-042': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'break-level-at-least', level: 5 },
      },
    ],
    // BS5-044 Ananas Dragon Cookie's Nest（stage）：<{Y}> Place in your stage
    // area. 【Activate】<{Y}><Rest this card.> During this turn, if any of
    // your Cookies gained HP, select up to 1 of your opponent's Cookies. That
    // Cookie receives 1 damage. Then, <can be used as {Y}.> 1 of your
    // [Ananas Dragon Cookie] gains +1 HP。效果與 exactStageEffects 相同，
    // 提供 convertOfficialCardEffects 的主效果盤點（比照 BS5-022）。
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
    // BS5-045 Potato Cookie：【On Play】<Return 1 card from your support area
    // to your hand.> Draw up to 1 card from your deck.
    'BS5-045': [
      {
        kind: 'support-to-hand',
        amount: 1,
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS5-048 Bellflower Cookie：【Activate】<{G}><Rest this card.>
    // <Discard 1 card.> 選至多 1 張對手戰鬥區中沒有技能、LV.1 的餅乾，使其
    // 昏厥。效果與代價寫法同 BS5-036（YELLOW）。
    'BS5-048': [
      {
        kind: 'make-faint',
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 1,
          noSkillOnly: true,
        },
      },
    ],
    // BS5-051 Beet Cookie：When your turn ends, if there are 2 active cards or
    // more in your support area, <can be used as {G}.> Place this Cookie on the
    // bottom of your deck.「can be used as {G}」是能量補充說明，不建效果；
    // 回合結束觸發由技能 endPhase 承載。
    'BS5-051': [
      {
        kind: 'return-to-deck-bottom',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'active-support-count-at-least', count: 2 },
      },
    ],
    // BS5-053 Shine Muscat Cookie：【On Play】<{G}{G}> Place up to 1 card from
    // the top of your deck into your support area as rested. 代價自動解析。
    'BS5-053': [{ kind: 'deck-to-support', amount: 1, rested: true }],
    // BS5-056 Longan Dragon Cookie：When your turn ends, if there are 3 active
    // cards or more in your support area, <can be used as {G}.> Select up to 1
    // of your opponent's Cookies. That Cookie receives 2 damage. 被動回合結束
    // 觸發（技能 endPhase）；攻擊的 Then 回合結束延遲見 exactAttackEffects。
    'BS5-056': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'active-support-count-at-least', count: 3 },
      },
    ],
    // BS5-058 Ginseng Cookie：When your turn ends, if there are 3 cards or less
    // in your support area, <can be used as {G}.> Draw up to 1 card from your
    // deck。
    'BS5-058': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'support-count-at-most', count: 3 },
      },
    ],
    // BS5-059 Purple Yam Cookie：【On Play】選至多 1 張對手的休息中 LV.2 以下
    // 餅乾，2 傷害。與 BS5-028 相同但沒有 break 條件。
    'BS5-059': [
      {
        kind: 'damage',
        amount: 2,
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 2,
          restedOnly: true,
        },
      },
    ],
    // BS5-063 Hero Cookie：When your turn ends, if there are 2 active cards or
    // more in your support area, draw up to 2 cards from your deck.
    'BS5-063': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'active-support-count-at-least', count: 2 },
      },
    ],
    // BS5-064 Dragon Orb（item）：<{G}{G}{G}> Place up to 1 card from the top
    // of your deck into your support area as rested. Then, if there are 7 cards
    // or more in your support area, draw up to 1 card from your deck. 效果與
    // item 能力相同，提供主效果盤點（比照 BS5-042）。
    'BS5-064': [
      { kind: 'deck-to-support', amount: 1, rested: true },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'support-count-at-least', count: 7 },
      },
    ],
    // BS5-065 Petrification（trap）：<{G}{G}{G}> 對手餅乾本回合攻擊 -2。
    // Then, if there are 7 cards or more in your support area, your opponent
    // selects 1 active card from their support area. Rest that card. 完整陷阱
    // 能力見 exactTrapEffects；這裡只做主效果盤點。
    'BS5-065': [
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
    // BS5-087 Dino Greetings：陷阱主效果與 Then 條件分開建模；LV.6 條件
    // 只影響後續抽牌，不是陷阱的發動門檻。
    'BS5-087': [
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
    // BS5-109 Charmed Miners：第二個攻擊下降效果只鎖定對手 LV.1，且
    // 15 張棄牌條件是 Then 子句，不是陷阱的發動門檻。
    'BS5-109': [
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
    // BS5-066 Longan Palace（stage）：<{G}> Place in your stage area. When
    // your turn ends, <discard 1 card.> Set up to 1 card from your support area
    // as active. Then, if [Longan Dragon Cookie] is in your battle area, draw
    // up to 1 card from your deck. 效果與 stageAbility 相同（棄牌為鏈中第一
    // 個效果），提供主效果盤點（比照 BS5-044）。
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
    // 是 flipText。BS5-004 的附著 +1 HP 由 FlipAbility.attachedHpBonus
    // 承載（見 exactFlipEffects），這裡空效果陣列只為讓主效果狀態判定為
    // supported；BS5-009 就是一般的抽 1。代價<Discard 1 card.>由 flip 轉接
    // 層的 parseAbilityCost 解析。
    // === BS5 BLUE ability conversions ===
    'BS5-068': [{ kind: 'draw-up-to', max: 1 }],
    'BS5-070': [
      {
        kind: 'return-to-hand',
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS5-071': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'break-level-at-least', level: 2 },
      },
    ],
    'BS5-072': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'break-level-at-least', level: 6 },
      },
    ],
    'BS5-074': [{ kind: 'draw-up-to', max: 2 }],
    'BS5-075': [
      {
        kind: 'damage',
        amount: 2,
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 2,
          restedOnly: true,
        },
        condition: { kind: 'hand-count-at-least', count: 5 },
      },
    ],
    'BS5-076': [
      {
        kind: 'make-faint',
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 1,
          noSkillOnly: true,
        },
      },
    ],
    'BS5-078': [{ kind: 'draw-up-to', max: 1 }],
    'BS5-081': [
      {
        kind: 'prevent-knockout',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS5-083': [
      {
        kind: 'gain-hp',
        amount: 2,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    'BS5-084': [
      {
        kind: 'set-cookie-active',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          energyColor: 'blue',
        },
      },
    ],
    'BS5-086': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 1,
        restDestination: 'bottom',
        pickDestination: 'battle',
        filterColor: 'blue',
        filterType: 'cookie',
        optionalPick: true,
        extraHp: 1,
        condition: { kind: 'battle-area-count-at-most', count: 1 },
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
    // === BS5 PURPLE ability conversions ===
    'BS5-091': [
      {
        kind: 'damage',
        amount: 2,
        target: {
          side: 'opponent',
          min: 0,
          max: 1,
          maxLevel: 2,
          restedOnly: true,
        },
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    'BS5-098': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, sourceOnly: true },
      },
    ],
    'BS5-100': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 1,
        restDestination: 'trash',
        filterColor: 'purple',
        optionalPick: true,
      },
    ],
    'BS5-101': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'trash-count-at-least', count: 10 },
      },
    ],
    'BS5-102': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
    'BS5-104': [
      { kind: 'deck-to-trash', amount: 2, side: 'self' },
      { kind: 'deck-to-trash', amount: 2, side: 'opponent' },
    ],
    'BS5-107': [
      { kind: 'deck-to-trash', amount: 2, side: 'self' },
      { kind: 'deck-to-trash', amount: 2, side: 'opponent' },
    ],
    'BS5-108': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 1,
        restDestination: 'trash',
        filterColor: 'purple',
        filterType: 'cookie',
        optionalPick: true,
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
    // BS5-111 can equip any Dragon Cookie; the HP clause only gates its bonuses.
    'BS5-111': [
      {
        kind: 'equip-source',
        target: { side: 'self', min: 1, max: 1, keyword: 'dragon' },
        requiredKeyword: 'dragon',
        bonusMaxRemainingHp: 3,
        attackBonus: 1,
        damageReceivedReduction: 1,
      },
    ],
    'BS5-004': [],
    'BS5-009': [{ kind: 'draw-up-to', max: 1 }],
    'BS5-038': [{ kind: 'draw-up-to', max: 1 }],
    'BS5-046': [],
    // 其他四色的同款 flip：附著 +1 HP（041/082/095）與一般抽 1（049/090）。
    // 主效果只做狀態判定，能力實作各自在 exactFlipEffects。
    'BS5-041': [],
    'BS5-082': [],
    'BS5-095': [],
    'BS5-049': [{ kind: 'draw-up-to', max: 1 }],
    'BS5-090': [{ kind: 'draw-up-to', max: 1 }],
    // BS6 basic FLIP cards: attached +1 HP or draw up to 1 card.
    // The attachment bonus is represented by convertOfficialFlipAbility below.
    'BS6-006': [],
    'BS6-009': [{ kind: 'draw-up-to', max: 1 }],
    'BS6-027': [{ kind: 'draw-up-to', max: 1 }],
    'BS6-037': [],
    'BS6-046': [],
    'BS6-056': [{ kind: 'draw-up-to', max: 1 }],
    'BS6-067': [{ kind: 'draw-up-to', max: 1 }],
    'BS6-069': [],
    // BS7-002／BS7-025 的主效果為條件式 FLIP；實際 runtime 效果在 exactFlipEffects。
    'BS7-002': [],
    'BS7-025': [],
    // BS7-030 Rainbow Sherbet Cookie：黃色 Arena 與手牌上限雙條件 FLIP，
    // 具體效果由 exactFlipEffects 綁定。
    'BS7-030': [],
    // BS7-027 Lemon Cookie：若本回合己方有【Arena】餅乾進入休息區，
    // 可選至多 1 張己方 Cookie，本回合攻擊傷害 +2。事件旗標由 break
    // 解析流程累積，條件保留在 runtime effect 以供 UI／AI 共用。
    'BS7-027': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
        condition: { kind: 'arena-cookie-placed-in-break-this-turn' },
      },
    ],
    // BS7-028 Lemon Zest Cookie：本回合有 Arena 餅乾進入休息區時，抽最多 1 張。
    'BS7-028': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'arena-cookie-placed-in-break-this-turn' },
      },
    ],
    // BS7-029 Madeleine Cookie：同一事件條件成立時，選對手餅乾造成 2 傷害。
    'BS7-029': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'arena-cookie-placed-in-break-this-turn' },
      },
    ],
    // BS7-031 Vanilla Sugar Cookie：登場支付黃色能量與棄 1 張手牌，
    // 再選己方戰鬥區 Arena Cookie 增加 1 HP。
    'BS7-031': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, keyword: 'arena' },
      },
    ],
    // BS7-032 Onyx Cream Cookie：本回合事件條件成立時將來源設為 active。
    'BS7-032': [
      {
        kind: 'set-cookie-active',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'arena-cookie-placed-in-break-this-turn' },
      },
    ],
    // BS7-033 Candy Drop Cookie：登場時先將另一張己方 Arena Cookie
    // 放入休息區作為代價，再選對手餅乾造成 2 傷害。
    'BS7-033': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS7-044 Licorice Cookie：從支援區登場時，只在自己的回合橫置對手
    // 支援區最多 2 張卡。來源區與 Your Turn 時機由 skill 欄位保留。
    'BS7-044': [
      { kind: 'rest-support', side: 'opponent', amount: 2, optional: true },
    ],
    // BS7-045 Kumiho Cookie：從支援區登場時，再讓 1 張 Arena Cookie 登場。
    'BS7-045': [
      { kind: 'support-to-battle', amount: 1, keyword: 'arena' },
    ],
    // BS7-046 Green Tea Mousse Cookie：支援區登場先把牌庫頂 1 張放入
    // 支援區（active），攻擊 Then 再從支援區登場 1 張 Arena Cookie；攻擊
    // 的第二段另由 exactAttackEffects 綁定，避免把兩個時機混在一起。
    'BS7-046': [
      { kind: 'deck-to-support', amount: 1, rested: false },
    ],
    // BS7-034 Serious Paladin Trainee 沒有技能；不放入 exact map，讓
    // vanilla card-check 仍以正式攻擊支付路徑驗證。
    // BS7-035 的 On Play 子句由 exactCookieSkillOnPlayEffects 承載，
    // Activate 傷害則沿用 generic conversion 的效果。
    'BS7-036': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 0,
          max: 1,
          keyword: 'arena',
          noSkillOnly: true,
        },
      },
    ],
    'BS7-037': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-color',
          side: 'self',
          color: 'yellow',
          keyword: 'arena',
          excludeSource: true,
        },
      },
    ],
    // BS7-040 Whipped Cream Cookie：昏厥時可支付自身提供的黃色能量，
    // 選擇至多 1 張己方 Arena Cookie 增加 1 HP。sourceEnergy 由技能表承載，
    // faint queue 會在實際結算時要求同一筆支付。
    'BS7-040': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, keyword: 'arena' },
      },
    ],
    // BS7-041 The Key to Unbreakable Faith：休息區事件只限制攻擊加成；
    // Then 抽牌不再重複掛同一條件，保持官方句子中的先後語意。
    'BS7-041': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
        condition: { kind: 'arena-cookie-placed-in-break-this-turn' },
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS7-048 Poison Mushroom Cookie：昏厥時支付自身提供的綠色能量，
    // 將手牌中的 1 張 Arena 卡放入支援區並保持 active。
    'BS7-048': [
      {
        kind: 'hand-to-support',
        amount: 1,
        rested: false,
        keyword: 'arena',
        optional: true,
      },
    ],
    // BS7-053 Red Velvet Cookie：支援區至少 5 張 Arena 卡時解除自身休息狀態。
    'BS7-053': [
      {
        kind: 'set-cookie-active',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'support-count-at-least',
          count: 5,
          keyword: 'arena',
        },
      },
    ],
    // BS7-054 Black Lemonade Cookie：On Play 的回手是技能代價，然後把
    // 手牌至多 1 張以疲勞狀態放入支援區。
    'BS7-054': [
      { kind: 'hand-to-support', amount: 1, rested: true, optional: true },
    ],
    // BS7-055 Shining Glitter Cookie：從支援區登場至多 1 張 Cookie。
    'BS7-055': [{ kind: 'support-to-battle', amount: 1 }],
    // BS7-060 Custard Cookie III：從支援區登場時抽最多 1 張。
    'BS7-060': [{ kind: 'draw-up-to', max: 1 }],
    // BS7-061 Pancake Cookie：On Play 先支付 1 張 Arena 支援卡，再抽最多 2 張。
    'BS7-061': [{ kind: 'draw-up-to', max: 2 }],
    // BS7-063 Grand Cookie Games Trophy：檢視牌庫頂 3 張，至多挑 1 張
    // Arena 放入休息支援，其餘牌直接進棄牌區。
    'BS7-063': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 1,
        restDestination: 'trash',
        pickDestination: 'support',
        filterKeyword: 'arena',
        optionalPick: true,
      },
    ],
    // BS7-067 Dark Choco Cookie：手牌至多 5 張時解除自身休息狀態。
    'BS7-067': [
      {
        kind: 'set-cookie-active',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    // BS7-069 Leek Cookie：棄 2 張手牌後，讓另一張己方 Arena Cookie
    // 本回合造成的攻擊傷害 +1。
    'BS7-069': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          keyword: 'arena',
          excludeSource: true,
        },
      },
    ],
    // BS7-074 Laurel Cookie：手牌至多 3 張時，登場抽最多 2 張。
    'BS7-074': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    // BS7-075 Rose Cookie：昏厥效果支付 Arena 手牌後抽最多 2 張。
    'BS7-075': [{ kind: 'draw-up-to', max: 2 }],
    // BS7-076 Cherry Cola Cookie：將來源放到牌庫底後，若仍有另一張
    // 藍色 Arena Cookie，抽最多 1 張。
    'BS7-076': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'battle-area-has-color',
          side: 'self',
          color: 'blue',
          keyword: 'arena',
          excludeSource: true,
        },
      },
    ],
    // BS7-077 Chili Pepper Cookie：只要來源仍在戰鬥區，己方紅色 LV.2+
    // Arena Cookie 造成的效果傷害 +1。
    'BS7-077': [
      {
        kind: 'modify-all-effect-damage',
        amount: 1,
        duration: 'persistent',
        side: 'self',
        energyColor: 'red',
        keyword: 'arena',
        minLevel: 2,
      },
    ],
    // BS7-068 General Jujube Cookie：回合結束時抽牌直到手牌有 4 張。
    'BS7-068': [{ kind: 'draw-up-to', max: 4, untilHandSize: 4 }],
    // BS7-083 White Choco Cookie：回合結束時，手牌至多 5 張且有另一張
    // Arena Cookie 時抽最多 1 張。
    'BS7-083': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'hand-count-at-most', count: 5 },
            {
              kind: 'battle-area-has-keyword',
              side: 'self',
              keyword: 'arena',
              excludeSource: true,
            },
          ],
        },
      },
    ],
    // BS7-090 Black Sapphire Cookie：昏厥時棄 2 張，再檢視牌庫頂 5 張，
    // 至多把 Arena 卡加入手牌，其餘進棄牌區。
    'BS7-090': [
      {
        kind: 'inspect-deck',
        lookCount: 5,
        pickCount: 2,
        pickDestination: 'hand',
        restDestination: 'trash',
        filterKeyword: 'arena',
        optionalPick: true,
      },
    ],
    // BS7-093 Cream Puff Cookie：支付紫能量並將自身置入棄牌，再抽最多 2
    // 張後棄 2 張；支付自我移動由 exactCookieSkillCosts 綁定。
    'BS7-093': [{ kind: 'draw-up-to-then-discard', max: 2, discardCount: 2 }],
    // BS7-105 Golem Core：從棄牌區登場至多 1 張 Arena Cookie，成功登場
    // 後只讓剛登場的那張 Cookie 增加 1 HP。
    'BS7-105': [
      {
        kind: 'trash-to-battle',
        amount: 1,
        optional: true,
        keyword: 'arena',
        thenEffects: [
          {
            kind: 'gain-hp',
            amount: 1,
            target: {
              side: 'self',
              min: 1,
              max: 1,
              previousEffectTargetOnly: true,
            },
          },
        ],
      },
    ],
    // BS7-057 Pudding à la Mode Cookie：先把來源卡疲勞放入支援區，
    // 再從支援區登場 1 張 LV.2 以上 Arena Cookie。
    'BS7-057': [
      { kind: 'place-source-to-support', rested: true },
      {
        kind: 'support-to-battle',
        amount: 1,
        optional: false,
        minLevel: 2,
        keyword: 'arena',
      },
    ],
    // BS7-058 Schwarzwälder：5 張 Arena 支援卡以上時，持續獲得 +2 攻擊。
    // 這是 passive skill 的條件式光環，不能套用「this turn」的一次性修正。
    'BS7-058': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'support-count-at-least',
          count: 5,
          keyword: 'arena',
        },
      },
    ],
    // BS7-049 Strawberry Crepe Cookie：啟動時先將 Arena 支援卡送入棄牌，
    // 手牌不超過 6 張才抽 1 張並把牌庫頂放入休息支援區。
    'BS7-049': [
      {
        kind: 'draw',
        amount: 1,
        condition: { kind: 'hand-count-at-most', count: 6 },
      },
      {
        kind: 'deck-to-support',
        amount: 1,
        rested: true,
        condition: { kind: 'hand-count-at-most', count: 6 },
      },
    ],
    // BS7-050 Rockstar Cookie：昏厥時先支付「將 1 張支援卡返回手牌」的
    // 觸發代價，再讓對手 1 張已橫置餅乾受到 1 傷害。
    'BS7-050': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, restedOnly: true },
      },
    ],
    // BS7-051 Mint Choco Cookie：支付 1 張 Arena 支援卡後檢視牌庫頂 3
    // 張，至多挑 1 張 Arena 放入休息支援區，其餘進棄牌區。
    'BS7-051': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 1,
        restDestination: 'trash',
        pickDestination: 'support',
        filterKeyword: 'arena',
        optionalPick: true,
      },
    ],
    // BS7-003 Raspberry Cookie：登場時若己方有另一張【Arena】Cookie，
    // 本回合對手不能發動 Blocker。關鍵字條件不應被誤縮成顏色條件，
    // 因此使用獨立的 battle-area-has-keyword selector 並排除來源卡。
    'BS7-003': [
      {
        kind: 'disable-block',
        duration: 'this-turn',
        side: 'opponent',
        condition: {
          kind: 'battle-area-has-keyword',
          side: 'self',
          keyword: 'arena',
          excludeSource: true,
        },
      },
    ],
    // BS7-004 Mala Sauce Cookie：只有本回合己方 Arena Cookie 已造成效果傷害
    // 時，才可支付紅色能量對對手餅乾造成 1 傷害。
    'BS7-004': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'arena-cookie-dealt-effect-damage-this-turn' },
      },
    ],
    // BS7-006 Basil Pesto Cookie：登場時支付自身 1 張 HP，接著抽至多 1 張。
    'BS7-006': [{ kind: 'draw-up-to', max: 1 }],
    // BS7-007 Street Urchin Cookie：登場時可從任一方戰鬥區選擇【Arena】Cookie，
    // 讓該 Cookie 受到 1 點傷害；`either` 必須保留，不能誤縮成對手側。
    'BS7-007': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'either', min: 0, max: 1, keyword: 'arena' },
      },
    ],
    // BS7-008 Earl Grey Cookie：先由己方【Arena】Cookie 支付 1 張 HP，
    // 再讓己方至多 1 張 Cookie 增加 1 HP；代價限制放在 exactCookieSkillCosts。
    'BS7-008': [
      { kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1 } },
    ],
    // BS7-010 Olive Cookie：昏厥時只有己方戰鬥區仍有【Arena】Cookie，
    // 才能選擇對手餅乾造成 1 點傷害；條件必須保留在 faint pending queue。
    'BS7-010': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-keyword',
          side: 'self',
          keyword: 'arena',
        },
      },
    ],
    // BS7-012 Sachertorte Cookie：先從己方任一【Arena】Cookie 支付 1 張 HP，
    // 再讓同一張已支付 HP 的 Cookie 本回合攻擊傷害 +1；`costSelected`
    // 透過 costRecord 把「that Cookie」鎖回 HP 代價目標。
    'BS7-012': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, costSelected: true },
      },
    ],
    // BS7-013 Chili Pepper Cookie：只要本卡仍在戰鬥區，己方紅色、
    // LV.2 以上【Arena】餅乾造成的效果傷害 +1。
    'BS7-013': [
      {
        kind: 'modify-all-effect-damage',
        amount: 1,
        duration: 'persistent',
        side: 'self',
        energyColor: 'red',
        keyword: 'arena',
        minLevel: 2,
      },
    ],
    // BS7-016 Cream Unicorn Cookie：本回合己方 Arena Cookie 已造成效果傷害
    // 時，登場後最多抽 1 張；條件沿用回合旗標，不把效果傷害誤當普通攻擊。
    'BS7-016': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'arena-cookie-dealt-effect-damage-this-turn' },
      },
    ],
    // BS7-017 Tarte Tatin Cookie：己方戰鬥區有剩餘 HP 2 以下的 Arena
    // Cookie 時，抽至多 2 張再棄 1 張；HP 門檻是同一張關鍵字餅乾的條件。
    'BS7-017': [
      {
        kind: 'draw-up-to-then-discard',
        max: 2,
        discardCount: 1,
        condition: {
          kind: 'battle-area-has-keyword',
          side: 'self',
          keyword: 'arena',
          maxRemainingHp: 2,
        },
      },
    ],
    // BS7-020 Scovilsky Manuscript：只有己方休息區等級總和至少高出對手 2
    // 級時，才可選對手 LV.1 餅乾造成 3 傷害。
    'BS7-020': [
      {
        kind: 'damage',
        amount: 3,
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
        condition: {
          kind: 'break-level-higher-than-opponent',
          minDifference: 2,
        },
      },
    ],
    'BS6-103': [],
    'BS6-104': [{ kind: 'draw-up-to', max: 1 }],
    // BS6 RED: the first runtime batch uses existing target, HP, end-phase and
    // FLIP prevention primitives; these cards remain unavailable in the pool
    // until the full BS6 candidate is promotion-ready.
    'BS6-002': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-less-than', amount: 3 },
      },
    ],
    'BS6-001': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS6-004': [{ kind: 'draw-up-to', max: 2 }],
    'BS6-008': [
      {
        kind: 'disable-traps',
        duration: 'current-battle',
        condition: { kind: 'source-hp-at-most', amount: 4 },
      },
    ],
    'BS6-010': [{ kind: 'prevent-opponent-battle-movement' }],
    'BS6-011': [
      {
        kind: 'hp-to-hand',
        amount: 1,
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    'BS6-012': [
      {
        kind: 'hp-to-hand',
        amount: 1,
        target: { side: 'self', min: 0, max: 1 },
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS6-014': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS6-021': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          minLevel: 2,
          maxRemainingHp: 3,
        },
        thenDrawUpToIfTargetRemainingHp: { remainingHp: 1, max: 1 },
      },
    ],
    'BS6-017': [
      {
        kind: 'disable-flip',
        duration: 'this-turn',
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS6-019：先將自己餅乾最上方的 HP 回手，再橫置對手最多 2 張支援卡。
    // 兩段都各自選擇目標，沿用既有 effect queue 逐段處理。
    'BS6-019': [
      {
        kind: 'hp-to-hand',
        amount: 1,
        target: { side: 'self', min: 1, max: 1 },
      },
      {
        kind: 'rest-support',
        side: 'opponent',
        amount: 2,
        activeOnly: true,
        optional: true,
      },
    ],
    'BS6-020': [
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
    // BS6 YELLOW：本批只接入既有 effect primitive 可完整表示的效果。
    // 「從手牌放入休息區」保留為第一段 effect，確保先選牌並更新休息區後才進入後段。
    // 全體傷害仍須逐一選擇對手餅乾，完成每張餅乾的傷害、FLIP 與昏厥處理後，
    // 才能繼續下一個目標；因此不能使用無目標的普通 damage-all。
    'BS6-023': [
      { kind: 'hand-to-break', amount: 1 },
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
        sequential: true,
        target: { side: 'opponent', min: 1, max: 2 },
      },
    ],
    'BS6-025': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'break-level-at-most', level: 2 },
            { kind: 'hand-count-at-most', count: 6 },
          ],
        },
      },
    ],
    // 官方資料將 BS6-028~030 標為 NPC；匯入器已依其 Cookie 的等級、HP 與
    // 攻擊欄位正規化。這裡保留各自的登場技能結算。
    'BS6-028': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'break-area-card-count-at-least',
          side: 'self',
          count: 3,
        },
      },
    ],
    'BS6-030': [
      {
        kind: 'draw-up-to-break-cookie-count',
        minLevel: 2,
        amountPerCookie: 1,
      },
    ],
    'BS6-032': [
      { kind: 'hand-to-break', amount: 1 },
      { kind: 'draw-up-to', max: 2 },
    ],
    'BS6-033': [
      {
        kind: 'draw-up-to-then-discard',
        max: 2,
        discardCount: 2,
        condition: { kind: 'break-level-at-least', level: 4 },
      },
    ],
    'BS6-034': [
      { kind: 'reorder-hp', target: { side: 'self', min: 0, max: 1 } },
    ],
    'BS6-039': [
      {
        kind: 'opponent-break-to-trash-then-battle-to-break',
        condition: { kind: 'opponent-break-level-at-most', level: 6 },
      },
    ],
    'BS6-035': [
      {
        kind: 'set-active',
        supportCount: 1,
        selectable: true,
        optional: true,
        condition: {
          kind: 'break-area-card-count-at-least',
          side: 'self',
          count: 2,
        },
      },
    ],
    'BS6-041': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'break-area-card-count-at-least',
          side: 'self',
          count: 3,
        },
      },
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'break-area-card-count-at-least',
          side: 'self',
          count: 3,
        },
      },
    ],
    'BS6-043': [
      { kind: 'hand-to-break', amount: 1, energyColor: 'yellow' },
      { kind: 'set-active', supportCount: 2, selectable: true, optional: true },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS6 GREEN：僅採用既有支援區張數條件與可表達的卡牌移動效果。
    'BS6-045': [
      {
        kind: 'draw',
        amount: 1,
        condition: { kind: 'support-count-less-than-opponent', difference: 4 },
      },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'support-count-less-than-opponent', difference: 4 },
      },
    ],
    'BS6-048': [
      {
        kind: 'draw',
        amount: 1,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
      {
        kind: 'opponent-discard-hand',
        count: 1,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    // BS6-050 Butter Pretzel Cookie："any number" 不是固定張數；僅列出
    // 綠色支援卡並保留 0 張選擇，確認後才一併返回手牌。
    'BS6-050': [
      {
        kind: 'support-to-hand',
        amount: 0,
        anyNumber: true,
        optional: true,
        energyColor: 'green',
      },
    ],
    'BS6-051': [
      {
        kind: 'support-to-hand',
        amount: 0,
        keepCount: 5,
        condition: { kind: 'support-count-at-least', count: 6 },
      },
    ],
    'BS6-052': [
      {
        kind: 'make-faint',
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    'BS6-055': [
      {
        kind: 'modify-damage-received',
        amount: 0,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        minimumDamage: 0,
        setDamageTo: 0,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    'BS6-058': [
      {
        kind: 'damage-all',
        amount: 2,
        side: 'opponent',
        // All opponent Cookies are damaged one at a time so the player can
        // choose the resolution order and complete each Cookie's FLIP/faint
        // handling before moving to the next target.
        sequential: true,
        target: { side: 'opponent', min: 1, max: 2 },
        condition: { kind: 'support-count-less-than-opponent', difference: 2 },
      },
    ],
    'BS6-064': [
      {
        kind: 'hand-to-support',
        amount: 1,
        rested: false,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    // BS6-062 Time Rend Scissors：第二個尖括號「Return 1 Cookie from your
    // support area to your hand.」是物品啟動代價，另由 exactCosts 限定為
    // 支援區餅乾回手；效果本身是最多 1 張對手餅乾受到 1 點傷害。
    'BS6-062': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS6-063 的「最多 1 張」必須讓玩家可以明確略過，不能在條件成立時
    // 一律把牌庫頂放進支援區；以既有 choose-one 呈現放置／不放置兩條路徑。
    'BS6-063': [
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
    // BS6-057 Coffee Candy Cookie：自身進棄牌區與支援區餅乾回手皆為
    // 括號代價；兩項代價都在 skill cost 支付，效果只剩最後抽最多 1 張。
    'BS6-057': [{ kind: 'draw-up-to', max: 1 }],
    'BS6-071': [{ kind: 'draw-up-to', max: 2 }],
    'BS6-072': [{ kind: 'draw-up-to', max: 3 }],
    // BS6-073 Schneeball Cookie：這是 On Play 技能效果，不是攻擊後效果。
    // 回手藍色 LV.1 餅乾本身由 exactCookieSkillCosts 支付。
    'BS6-073': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS6-066 Maple Taffy Cookie：登場代價先將己方藍色 LV.1 餅乾回手，
    // 再抽最多 1 張。
    'BS6-066': [
      {
        kind: 'return-to-hand',
        target: {
          side: 'self',
          min: 1,
          max: 1,
          maxLevel: 1,
          energyColor: 'blue',
        },
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS6-079 Croissant Cookie：登場代價先將己方藍色 LV.2 以下餅乾
    // 放到牌庫底，再抽最多 2 張。
    'BS6-079': [
      {
        kind: 'field-to-deck-bottom',
        target: {
          side: 'self',
          min: 1,
          max: 1,
          maxLevel: 2,
          energyColor: 'blue',
        },
      },
      { kind: 'draw-up-to', max: 2 },
    ],
    'BS6-080': [
      {
        kind: 'return-to-hand',
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    // BS6-081 Truffle Cookie：對手 LV.1 餅乾或任一方場景回到其擁有者
    // 牌庫底；後段的棄 1 張牌只在手牌至少 5 張時才執行。
    'BS6-081': [
      {
        kind: 'field-to-deck-bottom',
        target: { side: 'either', min: 0, max: 1, maxLevel: 1 },
        allowStage: true,
        battleSide: 'opponent',
      },
      {
        kind: 'discard-hand',
        count: 1,
        condition: { kind: 'hand-count-at-least', count: 5 },
      },
    ],
    'BS6-082': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS6-083': [{ kind: 'draw-up-to-then-discard', max: 2, discardCount: 1 }],
    'BS6-084': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS6-085': [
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
    'BS6-089': [{ kind: 'trash-to-hand', max: 1 }],
    'BS6-090': [{ kind: 'deck-to-trash', amount: 2, side: 'self' }],
    // BS6-091 官方資料只有異圖，且 adapter 會先把合併在 attackText 的技能
    // 拆回 skill.text。從棄牌區登場時可選己方另一張紫色 LV.1 休息區餅乾
    // 放入棄牌區。
    'BS6-091': [
      {
        kind: 'break-to-trash',
        max: 1,
        energyColor: 'purple',
        exactLevel: 1,
        excludeCardId: 'BS6-091',
      },
    ],
    'BS6-093': [
      {
        kind: 'field-to-trash',
        target: { side: 'self', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    'BS6-094': [
      {
        kind: 'field-to-trash',
        target: { side: 'self', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    // BS6-101 的「最多 1 張」必須保留 0 張選擇；「can be used as {P}」
    // 是這個昏厥效果本身的可選能量代價，必須先從支援區支付，才能
    // 繼續選擇棄牌區的紫色餅乾登場。
    'BS6-101': [
      {
        kind: 'trash-to-battle',
        amount: 1,
        optional: true,
        energyColor: 'purple',
        energyCost: { purple: 1 },
      },
    ],
    'BS6-105': [{ kind: 'draw-up-to-then-discard', max: 2, discardCount: 1 }],
    'BS6-106': [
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
    // BS6-087／098／099 只在「從棄牌區登場」時才觸發；觸發來源限制由
    // fromTrashArea 統一處理，以下只保留卡面指定的實際結算順序。
    'BS6-087': [{ kind: 'trash-to-hand', max: 1, energyColor: 'purple' }],
    'BS6-098': [{ kind: 'deck-to-trash', amount: 5, side: 'opponent' }],
    'BS6-099': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, minRemainingHp: 2 },
      },
    ],
    // BS6-107 TBD Machine Room：只有本回合已從棄牌區登場過餅乾時，才對
    // 對手全體造成效果傷害；旗標由 trash-to-battle 在實際登場後記錄。
    'BS6-107': [
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
        condition: { kind: 'cookie-played-from-trash-this-turn' },
      },
    ],
    // BS8-002 Cilantro Cobra Swordsman：Activate／每回合一次。來源剩餘
    // HP 恰為 1 時，先讓來源補 1 HP；Then 是玩家可選的技能後續，必須
    // 先支付 1 點紅色能量，再抽 1 並對至多一張對手餅乾造成 1 傷害。
    // 沿用 optional-cost-attack 的付款管道，但標記為 `ability`，避免被
    // 攻擊後效果的 battle resolver 誤處理。
    'BS8-002': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
      {
        kind: 'optional-cost-attack',
        resolution: 'ability',
        cost: { energy: { red: 1 }, discardHand: 0 },
        effectText:
          'Then, <can be used as {R}.> Draw 1 card from your deck and select up to 1 of your opponent\'s Cookies. That Cookie receives 1 damage.',
        effects: [
          { kind: 'draw', amount: 1 },
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
      },
    ],
    // BS8-003 Cilantro Cobra Fighter：不是「選 1 張」；來源剩餘 HP 恰為
    // 1 時，所有目前剩餘 HP 為 4 以下的己方戰鬥區餅乾都各自獲得 1 HP。
    // 戰鬥區上限為兩張，`allMatching` 會在規則層強制結算每一張合法目標。
    'BS8-003': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 1,
          max: 2,
          maxRemainingHp: 4,
          allMatching: true,
        },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    // The printed HP check belongs to the source, not the damage target.
    'BS8-004': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 1, max: 1 },
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'source-hp-at-least', amount: 1 },
            { kind: 'source-hp-at-most', amount: 1 },
          ],
        },
      },
    ],
    // BS8-018 Cake Wolf：可選擇先支付 1 紅色支援能量，再將休息區來源
    // 送至棄牌區作為代價，最後對至多一張對手餅乾造成傷害。
    'BS8-018': [
      { kind: 'break-source-to-trash', asCost: true },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS8-028／029 的官方異畫資料將技能與攻擊合併；正規化後保留的技能
    // 皆只在本回合確實有餅乾從休息區登場時才能結算。
    'BS8-028': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'cookie-played-from-break-this-turn' },
      },
    ],
    'BS8-029': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'cookie-played-from-break-this-turn' },
      },
    ],
    // BS8-043 Fettuccine Cookie：啟動來源本身必須留在兩格戰鬥區，故唯一
    // 可受益的「that Cookie」就是另一格本回合從 break 登場的 LV.3。此處
    // 不加入玩家任選或全體語意；selector 只接受這一張實際場上實體。
    'BS8-043': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 1,
          max: 1,
          minLevel: 3,
          maxLevel: 3,
          enteredFrom: 'break',
          enteredThisTurn: true,
        },
      },
    ],
    // BS8-086 Cream Puff Cookie：On Play 的「Draw up to 1」不帶付款、目標
    // 或後續條件；保留 optional draw，讓牌庫不足時沿用通用的安全抽牌流程。
    'BS8-086': [{ kind: 'draw-up-to', max: 1 }],
    // BS8-053 Gim Cookie：只可選最多一張綠色、已休息的支援卡恢復活動。
    'BS8-053': [
      {
        kind: 'set-active',
        supportCount: 1,
        energyColor: 'green',
        selectable: true,
        optional: true,
      },
    ],
    // BS8-064 Snake Fruit Cookie：和 BS8-053 相同流程但不限顏色、最多兩張。
    'BS8-064': [
      {
        kind: 'set-active',
        supportCount: 2,
        selectable: true,
        optional: true,
      },
    ],
    // BS8-065 Spinach Cookie：僅在己方支援區張數較少時，玩家可選至多
    // 一張自己的休息支援卡恢復活動；不可在條件不成立時自動恢復第一張。
    'BS8-065': [
      {
        kind: 'set-active',
        supportCount: 1,
        selectable: true,
        optional: true,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    // BS8-057 Vagabond Cookie：支援區落後時，每回合一次抽至多一張。
    'BS8-057': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    // BS8-061 Chives Dumpling King：這是持續被動，不可只靠文字解析的
    // modify-attack 預設值；少兩張以上支援卡的門檻必須留在規則層，否則
    // 在雙方支援區同數時仍會錯誤加攻。
    'BS8-061': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'persistent',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'support-count-less-than-opponent', difference: 2 },
      },
    ],
    // BS8-071 Peach Baos：支援區張數落後時，只可補至多一張剩餘 HP 不超過 3
    // 的己方餅乾，不能把條件或 HP 上限交給 UI 自行判斷。
    'BS8-071': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, maxRemainingHp: 3 },
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    'BS8-096': [
      {
        kind: 'draw-up-to',
        max: 4,
        condition: { kind: 'hand-count-at-most', count: 2 },
      },
    ],
    'BS8-097': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, maxLevel: 2 },
        condition: { kind: 'hand-count-at-most', count: 2 },
      },
    ],
    // BS8-062 Shrimp Dumpling King：同一張數落後條件下，將至多一張手牌
    // 以休息狀態放入支援區。
    'BS8-062': [
      {
        kind: 'hand-to-support',
        amount: 1,
        rested: true,
        optional: true,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    // BS8-088 Milk Cookie：支付一點藍色能量後，手牌五張以下才可恢復自身。
    'BS8-088': [
      {
        kind: 'set-cookie-active',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    // BS8-113 Knight Cookie：棄牌區達十五張時恢復來源本身。
    'BS8-113': [
      {
        kind: 'set-cookie-active',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    // BS8-117 Healer Cookie 1：登場時若棄牌區達十五張，可抽至多一張。
    'BS8-117': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    // BS8-115 Young Milk Villager Cookie：棄牌區五張以下才加 1 HP；
    // 條件不成立時整組不發動，不能無條件回血。
    'BS8-115': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'trash-count-at-most', count: 5 },
      },
    ],
    // BS8-118 Healer Cookie 2：棄牌區達十五張才可補 1 HP。
    'BS8-118': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1 },
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    // BS8-009 Burning Spice Cookie：雙方其他餅乾由玩家一次決定傷害順序，
    // 排除來源。後段的加傷以
    // 休息區總 LV.（不是卡片張數）每完成一組 3 點計算一次（Math.floor）；Then 的尖括號是
    // 玩家可選的支援區紅色能量支付，不是來源餅乾自動供能。
    'BS8-009': [
      {
        kind: 'damage-all',
        amount: 1,
        side: 'either',
        sequential: true,
        target: { side: 'either', min: 0, max: 4 },
        excludeSource: true,
        condition: { kind: 'battle-area-has-another-cookie', side: 'self' },
      },
      {
        kind: 'optional-cost-attack',
        resolution: 'ability',
        cost: { energy: { red: 1 }, discardHand: 0 },
        effectText:
          '接著，你可以支付 1 點紅色支援能量；若支付，自己的休息區總等級每達到 3 級，此餅乾在本回合的攻擊傷害就增加 1 點。',
        effects: [
          {
            kind: 'modify-attack-by-break-count',
            perCount: 1,
            groupSize: 3,
            countMode: 'break-level',
            duration: 'this-turn',
            target: { side: 'self', min: 1, max: 1, sourceOnly: true },
          },
        ],
      },
    ],
    // BS8-084 Sherbet Cookie：這是休息時的攻擊宣告門檻，不是攻擊 Then。
    // `battle.ts` 會先要求攻擊方棄 1 張手牌，成功後才建立 pendingBattle。
    'BS8-084': [
      {
        kind: 'require-opponent-attack-discard-hand',
        count: 1,
        whileSourceRested: true,
      },
    ],
    // BS8 各色 Blocker：付款解析保留卡面指定顏色，效果則一律把本卡設為
    // 當次攻擊目標；不可退化為一般的可選戰鬥區目標。
    'BS8-008': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS8-044': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS8-056': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS8-081': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS8-116': [
      {
        kind: 'redirect-attack',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    // BS8-051 Meat Dumpling King：昏厥後可從己方支援區登場至多一張餅乾。
    'BS8-051': [{ kind: 'support-to-battle', amount: 1, optional: true }],
    // BS8-077 Kumiho Cookie：登場時將對手至多一張 LV.1 餅乾置於其牌庫底。
    'BS8-077': [
      {
        kind: 'return-to-deck-bottom',
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    // BS8-085 Pinecone Cookie：棄兩張手牌後，使對手至多一張剩 1 HP 的餅乾昏厥。
    'BS8-085': [
      {
        kind: 'make-faint',
        target: { side: 'opponent', min: 0, max: 1, remainingHp: 1 },
      },
    ],
    // BS8-107 Wizard Cookie：棄一張紫色物品後，移除對手至多一張餅乾的一張 HP。
    'BS8-107': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS8-111 Onion Cookie：登場時棄一張手牌，將牌庫頂至多四張放入棄牌區。
    'BS8-111': [{
      kind: 'choose-one',
      modes: [0, 1, 2, 3, 4].map((amount) => ({
        label: amount === 0 ? '不放入棄牌區' : `將牌庫頂 ${amount} 張放入棄牌區`,
        effects: [{ kind: 'deck-to-trash', amount, side: 'self' }],
      })),
    }],
    // BS8-020 Pepper Pangolin Cookie：僅在自身剩 1 HP 時，將來源自戰場放入棄牌區。
    'BS8-020': [
      {
        kind: 'field-to-trash',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    // BS8-022 Cake Hound's Crown：先使自己一張 Cookie 昏厥作為成本，再從
    // 棄牌區回收至多兩張紅色 LV.1 Cookie。成本不能降成效果，否則無合法
    // 昏厥目標時仍會違反卡面文字地回收卡牌。
    'BS8-022': [
      {
        kind: 'trash-to-hand',
        max: 2,
        energyColor: 'red',
        cookieOnly: true,
        maxLevel: 1,
      },
    ],
    // BS8-072 Soul Jam: Light of Apathy：先選展示 0～2 張；至多一張
    // 直立進支援區，其餘橫置進支援區，之後才可裝備到 Mystic Flour。
    'BS8-072': [
      {
        kind: 'choose-one',
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
        modes: [0, 1, 2].map((lookCount) => ({
          label: lookCount === 0 ? '不展示卡牌' : `展示牌庫頂 ${lookCount} 張`,
          effects: lookCount === 0 ? [] : [{
            kind: 'inspect-deck',
            lookCount,
            pickCount: 1,
            restDestination: 'support-rested',
            pickDestination: 'support',
            pickSupportRested: false,
            optionalPick: true,
            condition: { kind: 'support-count-less-than-opponent', difference: 1 },
          }],
        })),
      },
      {
        kind: 'equip-source',
        target: { side: 'self', min: 0, max: 1 },
        requiredCookieId: 'BS8-059',
        gainHp: 1,
      },
    ],
    // BS8-122 Milk Cart：紫色非 Cookie 手牌是啟動代價（見 item exactCosts），
    // 成本付清後才抽至多兩張；不能把棄牌誤建模成抽牌效果的選擇目標。
    'BS8-122': [{ kind: 'draw-up-to', max: 2 }],
    'BS8-121': [{
      kind: 'choose-one',
      modes: [0, 1, 2, 3].map((amount) => ({
        label: amount === 0 ? '不放入棄牌區' : `將牌庫頂 ${amount} 張放入棄牌區`,
        effects: [
          { kind: 'deck-to-trash', side: 'self', amount },
          { kind: 'gain-hp', amount: 1, target: {side: 'self', min: 0, max: 1},
            condition: {kind: 'last-deck-trash-has-card', energyColor: 'purple', cardType: 'item'} },
        ],
      })),
    }],
    // BS8-092 Angel Cookie：手牌一張以下時，將來源自身置於牌庫底。
    'BS8-092': [
      {
        kind: 'return-to-deck-bottom',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'hand-count-at-most', count: 1 },
      },
    ],
    // BS8-017 Cake Monster Army：從棄牌區登場的餅乾必須是紅色且印刷 HP 為 1；
    // 後續 1 點傷害只在實際登場成功後才進入效果佇列。
    'BS8-017': [
      {
        kind: 'trash-to-battle',
        amount: 1,
        optional: true,
        energyColor: 'red',
        maxHp: 1,
        thenEffects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'either', min: 0, max: 1 },
          },
        ],
      },
    ],
    // BS8-013 Pomegranate Cake Shaman：你的回合昏厥時，先移除剛進休息區的
    // 來源，再讓至多一張紅色 LV.1、非同名 Cookie 從棄牌區登場。
    'BS8-013': [
      { kind: 'break-source-to-trash', asCost: true },
      {
        kind: 'trash-to-battle',
        amount: 1,
        optional: true,
        energyColor: 'red',
        exactLevel: 1,
        excludeCardName: 'Pomegranate Cake Shaman',
      },
    ],
    // BS8-019@1 Cake Hound：昏厥觸發的棄牌成本後，來源自休息區進棄牌區，
    // 再選至多一張非同名紅色 LV.1 Cookie 回手。
    'BS8-019': [
      { kind: 'break-source-to-trash', asCost: true },
      {
        kind: 'trash-to-hand',
        max: 1,
        energyColor: 'red',
        cookieOnly: true,
        maxLevel: 1,
        excludeCardName: 'Cake Hound',
      },
    ],
    // BS8-052 Cloud Haetae Cookie：支援區比對手少至少兩張時，將來源送入
    // 棄牌區後，至多兩張綠色手牌以休息狀態進支援區。
    'BS8-052': [
      {
        kind: 'hand-to-support',
        amount: 2,
        rested: true,
        energyColor: 'green',
        optional: true,
        condition: { kind: 'support-count-less-than-opponent', difference: 2 },
      },
    ],
    // BS8-059 Mystic Flour Cookie：支付一點綠色能量、把兩張綠色支援卡回手
    // 後，只有自己戰鬥區沒有「另一張」Mystic Flour 時，才對每張對手
    // Cookie 各自選擇移除 0～2 張 HP 卡。數量由 UI 逐隻選擇，不再把所有
    // 組合硬編成六個 choose-one 模式。
    'BS8-059': [
      {
        kind: 'hp-to-trash',
        amount: 2,
        selectableAmount: { min: 1, max: 2 },
        target: { side: 'opponent', min: 0, max: 2 },
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Mystic Flour Cookie',
          excludeSource: true,
          negate: true,
        },
      },
    ],
    // BS8-060 Peach Blossom Cookie：回手一張綠色支援卡後二選一；兩個模式
    // 的目標陣營不同，必須保留成 choose-one，不能把傷害誤套到己方目標。
    'BS8-060': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: 'Select up to 1 of your Cookies. That Cookie gains +1 HP.',
            effects: [
              {
                kind: 'gain-hp',
                amount: 1,
                target: { side: 'self', min: 0, max: 1 },
              },
            ],
          },
          {
            label: "Select up to 1 of your opponent's Cookies. That Cookie receives 1 damage.",
            effects: [
              {
                kind: 'damage',
                amount: 1,
                target: { side: 'opponent', min: 0, max: 1 },
              },
            ],
          },
        ],
      },
    ],
    // BS8-038 Olive Cookie：登場時必須先把一張 LV.3 Cookie 自手牌放進
    // 休息區，之後才可把至多兩張 LV.1 Cookie 從休息區送入棄牌區。
    'BS8-038': [
      { kind: 'break-to-trash', max: 2, exactLevel: 1 },
    ],
    // BS8-039 Shelly：每回合一次的 LV.2 手牌休息成本完成後，才可讓至多
    // 一張 LV.2 以下的休息區 Cookie 登場。
    'BS8-039': [
      { kind: 'break-to-battle', amount: 1, maxLevel: 2 },
    ],
    // BS8-047 Puny Strength：展示並不是「任選一張」的提示，而是後段 Then
    // 必須移動的同一張手牌實體；`revealedCardOnly` 由規則層鎖定該 ID。
    'BS8-047': [
      {
        kind: 'reveal-hand',
        amount: 1,
        asCost: true,
        selectCard: true,
        cookieOnly: true,
        minLevel: 3,
        maxLevel: 3,
      },
      {
        kind: 'break-to-battle',
        amount: 1,
        optional: true,
        exactLevel: 3,
        energyColor: 'yellow',
      },
      {
        kind: 'hand-to-break',
        amount: 1,
        minLevel: 3,
        maxLevel: 3,
        revealedCardOnly: true,
      },
    ],
    // BS8-021 Soul Jam: Light of Destruction：傷害要排除所有同名的
    // Burning Spice Cookie；Then另付R支援能量才能裝備。攻擊時的陷阱
    // 封鎖保存在 equippedAttackEffects，避免攻擊時重複執行全體傷害。
    'BS8-021': [
      {
        kind: 'damage-all',
        amount: 1,
        side: 'either',
        sequential: true,
        target: { side: 'either', min: 0, max: 4 },
        excludeCardName: 'Burning Spice Cookie',
      },
      {
        kind: 'optional-cost-attack',
        resolution: 'ability',
        cost: { energy: { red: 1 }, discardHand: 0 },
        effectText: 'Then, <can be used as {R}.> You can 【Equip】 this card to your [Burning Spice Cookie].',
        effects: [{
          kind: 'equip-source',
          target: { side: 'self', min: 0, max: 1 },
          requiredCookieId: 'BS8-009',
        }],
      },
    ],
    // BS8-032／034 Cheese Cookie：兩者均先把來源與一張手牌送入休息區；
    // 僅能讓指名的 Golden Cheese Cookie 從休息區登場。BS8-034 另覆寫為 6 HP。
    'BS8-032': [
      { kind: 'draw-up-to', max: 2, condition: { kind: 'break-area-has-card', side: 'self' } },
      { kind: 'break-to-battle', amount: 1, cardName: 'Golden Cheese Cookie' },
    ],
    'BS8-034': [
      {
        kind: 'break-to-battle',
        amount: 1,
        cardName: 'Golden Cheese Cookie',
        hpCount: 6,
        condition: { kind: 'break-area-has-card', side: 'self' },
      },
    ],
    // BS8-035 Cinnamon Cookie：先把一張棄牌區 Cookie 放進休息區，接著只能
    // 將與該張卡同等級的休息區 Cookie 送進棄牌區。
    'BS8-035': [
      {
        kind: 'break-to-trash',
        max: 1,
        sameLevelAsPreviousEffectTarget: true,
      },
    ],
    // BS8-042 Adventurer Cookie：僅從休息區登場時，才可令對手至多一張支援卡
    // 在下一個 Active Phase 維持原狀，不被設為活躍。
    'BS8-042': [
      {
        kind: 'prevent-support-active-next-phase',
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS8-031 的 LV.3 棄牌區→休息區在 skill.cost 支付，之後才選兩張回手。
    'BS8-031': [
      {
        kind: 'break-to-hand-by-level-sum',
        targetSum: 3,
        targetSumMode: 'at-most',
        cardCount: 2,
      },
    ],
    // BS8-011：兩個目標都屬於選擇代價，在傷害與任何昏厥效果前一起鎖定。
    'BS8-011': [
      { kind: 'damage', amount: 1, selectionAsCost: true,
        target: { side: 'either', min: 2, max: 2, countPerPlayer: 1 } },
    ],
    // BS8-079 Snowflake Cookie：對手下一個 Active Phase 不得把指定 LV.1
    // Cookie 轉為活躍；標記由回合引擎在該玩家的下一個 Active Phase 消耗。
    'BS8-079': [
      {
        kind: 'prevent-cookie-active-next-phase',
        target: { side: 'opponent', min: 0, max: 1, minLevel: 1, maxLevel: 1 },
      },
    ],
    // BS8-083 Frost Queen Cookie：登場時可讓任一對手 Cookie 略過下一個
    // Active Phase 的活躍處理；攻擊的抽至三張手牌由一般 attack 解析處理。
    'BS8-083': [
      {
        kind: 'prevent-cookie-active-next-phase',
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS8-078 Snow Sugar Cookie：手牌三張以下時，先讓來源到牌庫底，再讓
    // 至多一張藍色 LV.2+ 餅乾登場並獲得 1 HP。gainHp 必須屬於實際登場卡。
    'BS8-078': [
      {
        kind: 'hand-to-battle',
        amount: 1,
        energyColor: 'blue',
        minLevel: 2,
        optional: true,
        gainHp: 1,
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    // BS8-082 Cotton Cookie：兩張手牌與來源牌庫底成本完成後，至多一張
    // 己方藍色 LV.2 以下 Cookie 獲得 1 HP。
    'BS8-082': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: {
          side: 'self',
          min: 0,
          max: 1,
          energyColor: 'blue',
          maxLevel: 2,
        },
      },
    ],
    // BS8-087 Starfruit Cookie：登場成本要求退回另一張藍色 LV.1 Cookie；
    // 之後才把對手至多一張 LV.1 Cookie 放到牌庫底。
    'BS8-087': [
      {
        kind: 'return-to-deck-bottom',
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      },
    ],
    // BS8-119 Crunchy Chip Cookie：只可從己方棄牌區登場指定的
    // Dark Cacao Cookie；名稱限制放在 selector，而不是 UI 特判。
    'BS8-119': [
      {
        kind: 'trash-to-battle',
        amount: 1,
        optional: true,
        cardName: 'Dark Cacao Cookie',
      },
    ],
    // BS8-120 Caramel Arrow Cookie：棄牌區達十五張後才可讓至多一張
    // LV.2 以上 Cookie 從棄牌區登場。
    'BS8-120': [
      {
        kind: 'trash-to-battle',
        amount: 1,
        optional: true,
        minLevel: 2,
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    // BS8-068 Yugwa Cookie：昏厥後僅在己方支援區少於對手時，讓對手從自己
    // 的活躍支援區選一張休息。選擇權屬對手，不能誤用一般 rest-support。
    'BS8-068': [
      {
        kind: 'opponent-rests-support',
        amount: 1,
        activeOnly: true,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    // BS8-012 Pomegranate Cake Hound：你的回合中本卡昏厥時，先把剛進休息區的
    // 來源送進棄牌區，再抽至多一張。這個來源移動是尖括號代價，不能漏掉或
    // 與抽牌交換順序。
    'BS8-012': [
      { kind: 'break-source-to-trash', asCost: true },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS8-016 Choco Cake Hound：同一種昏厥來源代價後，僅能讓剩餘 HP 至多 5
    // 的己方餅乾獲得 1 HP；目標可選 0，因此保留 min: 0。
    'BS8-016': [
      { kind: 'break-source-to-trash', asCost: true },
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, maxRemainingHp: 5 },
      },
    ],
    // BS8-114 Old Milk Villager Cookie：棄牌區至少 30 張時才把整個棄牌區
    // 洗回牌庫；+1 HP 是 Then，因此必須內嵌，避免門檻不成立仍讓來源回血。
    'BS8-114': [
      {
        kind: 'trash-to-deck-all',
        condition: { kind: 'trash-count-at-least', count: 30 },
        thenEffects: [
          {
            kind: 'gain-hp',
            amount: 1,
            target: { side: 'self', min: 1, max: 1, sourceOnly: true },
          },
        ],
      },
    ],
    // Selecting a subset preserves the independent "up to 1 HP" choice for
    // each opponent Cookie; the optional On Play payment uses support cards.
    'BS8-103': [{
      kind: 'hp-to-trash',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 2 },
    }],
    // BS7-001 Nutmeg Tiger Cookie：Activate／每回合一次，將自身 1 張 HP
    // 放進棄牌區後，可選至多 1 張己方 LV.3 Cookie，本回合攻擊傷害 +1。
    // HP 代價由 parseAbilityCost 的 sourceOnly 規則保留，目標須限於 LV.3。
    'BS7-001': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, minLevel: 3, maxLevel: 3 },
      },
    ],
    // BS9-002 Princess Cookie：只有己方紅色 LV.1 餅乾在對手上一回合昏厥時，
    // 才能在本回合讓這張來源卡攻擊傷害 +1。
    'BS9-002': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'cookies-fainted-during-opponent-previous-turn-at-least',
          side: 'self',
          count: 1,
          energyColor: 'red',
          minLevel: 1,
          maxLevel: 1,
        },
      },
    ],
    // BS9-003 Strawberry Cookie：登場後可選己方餅乾，讓其本回合攻擊傷害 +1。
    'BS9-003': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
      },
    ],
    // BS9-006 Melted Choco Cookie：「takes -3 damage」未限定攻擊或效果傷害，
    // 因此明確標記 all，避免沿用舊版未指定時的 attack-only 相容預設。
    'BS9-006': [
      {
        kind: 'modify-damage-received',
        amount: -3,
        duration: 'this-turn',
        damageType: 'all',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'cookies-fainted-this-turn-at-least',
          side: 'self',
          count: 2,
        },
      },
    ],
    // BS9-009 Birthday Cake Cookie：本回合曾有對手餅乾昏厥時抽至多一張。
    'BS9-009': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'cookies-fainted-this-turn-at-least',
          side: 'opponent',
          count: 1,
        },
      },
    ],
    // BS10-007 Jungleberry Cookie：Activate／Once Per Turn；本回合對手
    // 餅乾昏厥後抽至多一張。條件與 BS9-009 相同，保留在 CardEffect。
    'BS10-007': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: {
          kind: 'cookies-fainted-this-turn-at-least',
          side: 'opponent',
          count: 1,
        },
      },
    ],
    // BS9-011 Devil Cookie：本回合己方至少兩張紅色 LV.1 餅乾昏厥後，
    // 登場時可對對手一張餅乾造成 1 傷害。
    'BS9-011': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'cookies-fainted-this-turn-at-least',
          side: 'self',
          count: 2,
          energyColor: 'red',
          minLevel: 1,
          maxLevel: 1,
        },
      },
    ],
    // BS9-012 Knight Cookie：對手回合結束時，若我方戰鬥區恰有兩張餅乾，
    // 來源自己受到 3 傷害。
    'BS9-012': [
      {
        kind: 'damage',
        amount: 3,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'battle-area-cookie-count', side: 'self', count: 2 },
      },
    ],
    // BS9-014 Candy Apple Cookie：支付自身以外餅乾的 2 張 HP 後，
    // 將對手餅乾最上方 1 張 HP 搬到來源卡底部。
    'BS9-014': [
      {
        kind: 'transfer-hp',
        amount: 1,
        direction: 'to-source',
        hpPlacement: 'bottom',
        faceUp: true,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS9-015 Parfait Cookie：昏厥時從手牌登場至多一張，若實際登場，
    // 再把該張餅乾最上方 HP 回到手牌。
    'BS9-015': [
      {
        kind: 'hand-to-battle',
        amount: 1,
        optional: true,
        thenEffects: [
          {
            kind: 'hp-to-hand',
            amount: 1,
            target: {
              side: 'self',
              min: 1,
              max: 1,
              previousEffectTargetOnly: true,
            },
          },
        ],
      },
    ],
    // BS9-016 Pizza Cookie：登場時若已有另一張 Pizza Cookie，自己本回合
    // 攻擊傷害 +1。
    'BS9-016': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Pizza Cookie',
          excludeSource: true,
        },
      },
    ],
    // BS9-017 Hollyberry Cookie：Activate 的 +2 只在另一張 Ancient
    // Cookie 仍位於己方戰鬥區時成立；來源自身的 Ancient 關鍵字不能滿足
    // 「another」條件。
    'BS9-017': [
      {
        kind: 'modify-attack',
        amount: 2,
        duration: 'this-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'battle-area-has-keyword',
          side: 'self',
          keyword: 'ancient',
          excludeSource: true,
        },
      },
    ],
    // BS9-018 Hero Cookie：你的回合中，對手造成的所有傷害均被防止。
    'BS9-018': [{ kind: 'prevent-opponent-damage' }],
    // BS9-019 Juicy Stamina Jellies：同一張己方餅乾先加攻擊，再加 1 HP。
    'BS9-019': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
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
          },
        ],
      },
    ],
    // BS9-020 Fateful Cookie Cutter：對手上一回合昏厥過己方紅色 LV.1
    // 餅乾後，抽最多兩張，再棄一張。
    'BS9-020': [
      {
        kind: 'draw-up-to-then-discard',
        max: 2,
        discardCount: 1,
        condition: {
          kind: 'cookies-fainted-during-opponent-previous-turn-at-least',
          side: 'self',
          count: 1,
          energyColor: 'red',
          minLevel: 1,
          maxLevel: 1,
        },
      },
    ],
    // BS9-024 Golden Cheese Cookie：來源剩餘 HP 至多 4，且己方戰鬥區有
    // 另一張 Ancient Cookie 時，來源補 1 HP。兩個條件必須同時成立，不能
    // 讓通用 parser 只保留其中一個。
    'BS9-024': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'source-hp-at-most', amount: 4 },
            {
              kind: 'battle-area-has-keyword',
              side: 'self',
              keyword: 'ancient',
              excludeSource: true,
            },
          ],
        },
      },
    ],
    // BS9-027 Vampire Cookie：先把至多一張手牌放到來源 HP 頂端，再讓
    // 來源受到 1 點傷害。這裡保留兩個效果的順序，讓前段可選 0 張時仍
    // 正確進入後段傷害。
    'BS9-027': [
      {
        kind: 'hand-to-hp',
        target: { side: 'self', min: 0, max: 1, sourceOnly: true },
        optional: true,
      },
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    // BS9-040 Cauliflower Cookie：展示牌庫頂不會移動牌；只有該牌同時是
    // Cookie 且具有 runtime FLIP 時，才在確認展示後提供 0～1 抽牌決策。
    // 不能只檢查 type: cookie，否則會把沒有 FLIP 的 Cookie 誤判為匹配。
    'BS9-040': [
      {
        kind: 'reveal-top-deck',
        match: { type: 'cookie', hasFlip: true },
        effects: [{ kind: 'draw-up-to', max: 1 }],
      },
    ],
    // BS9-033 GingerBrave：支付黃色能量並從手牌棄置一張具有 FLIP 的卡後，
    // 以支付後的手牌張數檢查「6 張以下」，再由玩家選擇抽 0～2 張。
    // 發動與每回合一次標記由共用 skill parser 保留；精確支付限制見
    // exactCookieSkillCosts。
    'BS9-033': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 6 },
      },
    ],
    // BS9-034 Fortune Teller Cookie：支付登場能量後，可選擇對手至多一張
    // Cookie，檢視並完整重排該張卡目前的 HP。
    'BS9-034': [
      {
        kind: 'reorder-hp',
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // BS9-035 Truthless Recluse：本回合阻止對手透過卡牌效果增加 HP。
    'BS9-035': [{ kind: 'prevent-opponent-hp-gain' }],
    // BS9-036 Bookseller：回合結束時必須從當下可執行的分支中選一項；
    // 兩項都是效果，不是括號內的啟動代價。
    'BS9-036': [
      {
        kind: 'choose-one',
        modes: [
          {
            label: '從手牌棄置 1 張具有 FLIP 的 Cookie',
            effects: [{
              kind: 'discard-hand',
              count: 1,
              cookieOnly: true,
              hasFlip: true,
            }],
          },
          {
            label: '將這張 Cookie 最上方 1 張 HP 放入棄牌區',
            effects: [{
              kind: 'hp-to-trash',
              amount: 1,
              target: { side: 'self', min: 1, max: 1, sourceOnly: true },
            }],
          },
        ],
      },
    ],
    // BS9-037 Apple Faerie Cookie：昏厥後可從自己的棄牌區回收至多兩張
    // 同時符合黃色、Cookie 與 runtime FLIP 的卡牌。
    'BS9-037': [{
      kind: 'trash-to-hand',
      max: 2,
      energyColor: 'yellow',
      cookieOnly: true,
      hasFlip: true,
    }],
    // BS9-038 Chess Choco Cookie：另一張同名 Cookie 已在己方戰鬥區時，
    // 登場後讓己方當下全部 Cookie 各增加 1 HP。
    'BS9-038': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 1, max: 2, allMatching: true },
      condition: {
        kind: 'battle-area-has-named-cookie',
        side: 'self',
        name: 'Chess Choco Cookie',
        excludeSource: true,
      },
    }],
    // BS9-043 Heart Stained With Lies：僅在自己的休息區已達 LV.4 時，
    // 才能把對手已裝備的 [Soul Jam] 放回原裝備餅乾 HP 的最上方；
    // 裝備卡原本可見，因此依卡面維持正面朝上。
    'BS9-043': [{
      kind: 'equipped-to-hp',
      side: 'opponent',
      max: 1,
      keyword: 'soul-jam',
      faceUp: true,
      condition: { kind: 'break-level-at-least', level: 4 },
    }],
    // BS9-044 Shadow Milk Cookie Doll：回收數量、顏色、Cookie 與 runtime
    // FLIP 限制都必須同時保留，不能以卡名或候選資料簡化。
    'BS9-044': [{
      kind: 'trash-to-hand',
      max: 3,
      energyColor: 'yellow',
      cookieOnly: true,
      hasFlip: true,
    }],
    // BS9-049 Fig Cookie：昏厥時讓對手至多一張 LV.1 Cookie 進入其
    // 自己的支援區並橫置；目標擁有者不是來源玩家。
    'BS9-049': [{
      kind: 'battle-to-support',
      target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      rested: true,
    }],
    // BS9-050 Wind Archer Cookie：Crow Storm 只有在本回合己方至少有
    // 兩張支援區卡進入棄牌區後才可啟動；滿足條件時由玩家選擇最多一張
    // 休息中的支援卡重置。這是 Activate 的技能效果，不是靜態被動。
    'BS9-050': [{
      kind: 'set-active',
      supportCount: 1,
      selectable: true,
      optional: true,
      condition: {
        kind: 'support-cards-trashed-this-turn-at-least',
        count: 2,
      },
    }],
    // BS9-052 Ring Candy Cookie：支援區至少七張時，來源 Cookie 本回合
    // 攻擊傷害 +1。條件屬於技能效果，不能只留下通用的 modify-attack。
    'BS9-052': [{
      kind: 'modify-attack',
      amount: 1,
      duration: 'persistent',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'support-count-at-least', count: 7 },
    }],
    // BS9-054 Mercurial Knight Cookie：支付兩張支援卡後，讓己方至多
    // 一張 Cookie 本回合攻擊傷害 +1。
    'BS9-054': [{
      kind: 'modify-attack',
      amount: 1,
      duration: 'this-turn',
      target: { side: 'self', min: 0, max: 1 },
    }],
    // BS9-060 Elder Faerie Cookie：支付兩張支援卡，將至多兩張支援卡
    // 設為活躍；選擇 0 張仍是合法的 up to 效果。
    'BS9-060': [{
      kind: 'set-active',
      supportCount: 2,
      selectable: true,
      optional: true,
    }],
    // BS9-061 Silverbell Cookie：本回合至少有兩張支援卡進入棄牌區後，
    // 將牌庫頂至多一張以休息狀態放入支援區。
    'BS9-061': [{
      kind: 'deck-to-support',
      amount: 1,
      rested: true,
      condition: { kind: 'support-cards-trashed-this-turn-at-least', count: 2 },
    }],
    // BS9-063 Cookiemals：條件成立後以自身進棄牌區為代價，抽最多兩張
    // 再棄一張；兩段效果必須保留順序。
    'BS9-063': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'support-cards-trashed-this-turn-at-least', count: 2 },
      },
      {
        kind: 'discard-hand',
        count: 1,
        condition: { kind: 'support-cards-trashed-this-turn-at-least', count: 2 },
      },
    ],
    // BS9-065 Pure Vanilla Cookie：另一張 Ancient 在己方戰鬥區時，將
    // 至多一張支援卡設為活躍。
    'BS9-065': [{
      kind: 'set-active',
      supportCount: 1,
      selectable: true,
      optional: true,
      condition: {
        kind: 'battle-area-has-keyword',
        side: 'self',
        keyword: 'ancient',
        excludeSource: true,
      },
    }],
    // BS9-077 Black Raisin Cookie：On Play 先抽 1，再從手牌選 1 張放牌庫頂。
    // draw-up-to-then-discard preserves the draw decision and the subsequent
    // hand-to-deck-top selection in one ordered effect.
    'BS9-077': [{
      kind: 'draw-up-to-then-discard',
      max: 1,
      discardCount: 1,
      handDestination: 'deck-top',
    }],
    // BS9-078 White Lily Cookie：另一張 Ancient 在場時，對手 LV.1 Cookie
    // 可選擇 0～1 張送牌庫底。
    'BS9-078': [{
      kind: 'field-to-deck-bottom',
      target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      condition: {
        kind: 'battle-area-has-keyword',
        side: 'self',
        keyword: 'ancient',
        excludeSource: true,
      },
    }],
    // BS9-080 Cinnamon Cookie：支付自我牌庫底代價後，牌頂 1 張可放頂或底。
    'BS9-080': [{
      kind: 'choose-one',
      condition: { kind: 'support-color-count-at-least', color: 'blue', count: 3 },
      modes: [
        { label: 'Place the viewed card on the top of your deck.', effects: [{ kind: 'inspect-deck', lookCount: 1, pickCount: 0, restDestination: 'top' }] },
        { label: 'Place the viewed card on the bottom of your deck.', effects: [{ kind: 'inspect-deck', lookCount: 1, pickCount: 0, restDestination: 'bottom' }] },
      ],
    }],
    // BS9-081 Grapefruit Cookie：來源 Cookie 送牌庫頂。
    'BS9-081': [{
      kind: 'battle-to-deck-top',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
    }],
    // BS9-082 Animatronic of Deceit：Shadow Milk 在己方場上時，所有攻擊
    // 強制改向此 Cookie；battle.ts 讀取 passive redirect-attack。
    'BS9-082': [{
      kind: 'redirect-attack',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Shadow Milk Cookie' },
    }],
    // BS9-083 Choco Cup Cookie：本回合曾把己方 Cookie 從戰鬥區放到牌庫
    // 頂／底後，才可抽最多 1 張。
    'BS9-083': [{
      kind: 'draw-up-to',
      max: 1,
      condition: { kind: 'cookie-placed-from-battle-to-deck-this-turn', side: 'self' },
    }],
    // BS9-086 Towerkeeper Cookie：On/Activate 的共同順序是抽 1 再把 1 張
    // 手牌放牌庫頂。
    'BS9-086': [{
      kind: 'draw-up-to-then-discard',
      max: 1,
      discardCount: 1,
      handDestination: 'deck-top',
    }],
    // BS9-087 Popcorn Cookie：目標限定藍色且剩餘 HP 不超過 2。
    'BS9-087': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 0, max: 1, energyColor: 'blue', maxRemainingHp: 2 },
    }],
    // BS9-089 Pure Vanilla Cookie：牌頂藍色 LV.2 Cookie 才對手全場 1 傷害。
    'BS9-089': [{
      kind: 'reveal-top-deck',
      match: { type: 'cookie', energyColor: 'blue', level: 2 },
      effects: [{ kind: 'damage-all', amount: 1, side: 'opponent', sequential: true, target: { side: 'opponent', min: 0, max: 4 } }],
    }],
    // BS9-096 Nosy Wizard：Refresh 時不需把 Cookie 放入 Break。
    'BS9-096': [{ kind: 'prevent-refresh-cookie-break' }],
    // BS9-097 Dark Cacao Cookie：另一張 Ancient 存在時磨對手一張 Cookie 的
    // 最上方 HP；其能量／棄牌費用見 exactCookieSkillCosts。
    'BS9-097': [{
      kind: 'hp-to-trash',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-has-keyword', side: 'self', keyword: 'ancient', excludeSource: true },
    }],
    // BS9-098 Latte Cookie：三張紫色支援卡後自我進棄牌，磨對手牌庫頂 3 張。
    'BS9-098': [{
      kind: 'deck-to-trash',
      amount: 3,
      side: 'opponent',
      condition: { kind: 'support-color-count-at-least', color: 'purple', count: 3 },
    }],
    // BS9-099 Wizard Cookie：先磨自己牌庫頂 5，再本回合攻擊 +1。
    'BS9-099': [
      { kind: 'deck-to-trash', amount: 5, side: 'self' },
      { kind: 'modify-attack', amount: 1, duration: 'this-turn', target: { side: 'self', min: 1, max: 1, sourceOnly: true } },
    ],
    // BS9-100 Black Sapphire Cookie On Play：雙方各磨牌庫頂 5。
    'BS9-100': [
      { kind: 'deck-to-trash', amount: 5, side: 'self' },
      { kind: 'deck-to-trash', amount: 5, side: 'opponent' },
    ],
    // BS9-101 Blueberry Pie Cookie：自我進棄牌後檢視牌頂 3，選紫色入手，
    // 其餘牌進棄牌。
    'BS9-101': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 1,
        filterColor: 'purple',
        optionalPick: true,
        restDestination: 'trash',
      },
    ],
    // BS9-090 Storybook of Lies：檢視牌頂 3 張並由玩家重排回牌頂。
    'BS9-090': [{ kind: 'inspect-deck', lookCount: 3, pickCount: 0, restDestination: 'top' }],
    // BS9-091 Light of Deceit：展示手牌中的 Shadow Milk 作為代價，
    // 再回收己方藍色 LV.2 以下 Cookie，最後從手牌登場 Shadow Milk。
    'BS9-091': [
      {
        kind: 'reveal-hand',
        amount: 1,
        asCost: true,
        selectCard: true,
        cookieOnly: true,
        cardName: 'Shadow Milk Cookie',
      },
      {
        kind: 'return-to-hand',
        target: { side: 'self', min: 1, max: 1, energyColor: 'blue', maxLevel: 2 },
      },
      {
        kind: 'hand-to-battle',
        amount: 1,
        cardName: 'Shadow Milk Cookie',
      },
    ],
    // BS9-092 Soul Jam: Light of Deceit：先傷害對手 Cookie，再可裝備
    // 到 Shadow Milk；裝備的 -3 傷害只在持有者自己回合且手牌至多 5 張時啟用。
    'BS9-092': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
      {
        kind: 'equip-source',
        target: { side: 'self', min: 0, max: 1, cardName: 'Shadow Milk Cookie' },
        damageReceivedReduction: 3,
        bonusCondition: {
          kind: 'all-of',
          conditions: [
            { kind: 'hand-count-at-most', count: 5 },
            { kind: 'activated-during-your-turn' },
          ],
        },
      },
    ],
    // BS9-106～108 use the same provenance-aware hand-to-trash trigger as ST9-009.
    'BS9-106': [{ kind: 'hand-to-trash-trigger', sourceCardName: 'Shadow Milk Cookie', effects: [{ kind: 'draw-up-to', max: 2 }] }],
    'BS9-107': [{ kind: 'hand-to-trash-trigger', sourceCardName: 'Shadow Milk Cookie', effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, energyColor: 'purple' } }] }],
    'BS9-108': [{ kind: 'hand-to-trash-trigger', sourceCardName: 'Shadow Milk Cookie', effects: [{ kind: 'hp-to-trash', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }] }],
    // BS9-111 Everything Pie Cookie：對手 Refresh 必須把兩張 Cookie 放入 Break。
    'BS9-111': [{ kind: 'refresh-cookie-break-count', count: 2 }],
    // BS9-112 Pumpkin Pie Cookie：己方棄牌區至少 15 張時持續攻擊 +1。
    'BS9-112': [{
      kind: 'modify-attack',
      amount: 1,
      duration: 'persistent',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'trash-count-at-least', count: 15 },
    }],
    // BS9-114 Flipped Coin：依己方棄牌張數選擇磨自己或對手牌庫。
    'BS9-114': [{
      kind: 'choose-one',
      modes: [
        {
          label: 'If there are 14 cards or less in your trash, place 5 cards from the top of your deck into your trash.',
          effects: [{ kind: 'deck-to-trash', amount: 5, side: 'self', condition: { kind: 'trash-count-at-most', count: 14 } }],
        },
        {
          label: 'If there are 15 cards or more in your trash, place 3 cards from the top of your opponent\'s deck into their trash.',
          effects: [{ kind: 'deck-to-trash', amount: 3, side: 'opponent', condition: { kind: 'trash-count-at-least', count: 15 } }],
        },
      ],
    }],
    // BS9-115 Wolf in Sheep's Clothing：抽牌後，僅在對手棄牌不超過 15
    // 張時磨對手牌庫頂 3 張。
    'BS9-115': [
      { kind: 'draw-up-to', max: 1 },
      { kind: 'deck-to-trash', amount: 3, side: 'opponent', condition: { kind: 'opponent-trash-count-at-most', count: 15 } },
    ],
    // BS9-066 Meat Jelly：支援卡送棄是物品的額外支付，效果本身只留下
    // 己方至多一張 Cookie +1 HP。
    'BS9-066': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 0, max: 1 },
    }],
    // BS9-067 Concealer of Truth：支付一張支援卡後抽最多兩張。
    'BS9-067': [{ kind: 'draw-up-to', max: 2 }],
    // BS9-064 Clover Cookie：昏厥時由對手選擇一張自己的支援卡送入
    // 棄牌區；side: opponent 讓目標玩家與操作玩家分離。
    'BS9-064': [{ kind: 'support-to-trash', amount: 1, side: 'opponent' }],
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

export const convertOfficialAttackEffects = (
  card: OfficialCardRecord,
): CardEffect[] | undefined => {
  const deckAddition = getDeckAdditionAttackEffects(card)
  if (deckAddition) return deckAddition
  if (
    (card.type !== 'cookie' && card.type !== 'flip' && card.type !== 'extra') ||
    !card.attackText
  ) {
    return undefined
  }

  const cardKey = card.cardNumber.includes('@')
    ? card.baseCardNumber || card.cardNumber.split('@')[0]
    : card.cardNumber
  // BS9-079@3 is a distinct printed variant without the Extra Deck Then clause.
  if (card.cardNumber === 'BS9-079@3') return undefined
  // R003: the user confirms revival from the owner's Break area.
  const exactAttackEffects: Partial<Record<string, CardEffect[]>> = {
    // ST9-006 Sea Fairy Cookie: after its BBB/3 attack, the optional Then
    // discards two hand cards before resolving one damage to every opponent
    // Cookie in sequence.
    'ST9-006': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 2 },
      // Official ruling provided by the user: this Then cost counts as part of
      // Sea Fairy Cookie's effect for ST9-009's hand-to-trash passive.
      discardedHandCardsTriggerPassives: true,
      effectText:
        "<{B}{B}{B}> Blue Wave Surge {da} 3 Then, <discard 2 cards.> All of your opponent's Cookies receive 1 damage.",
      effects: [{
        kind: 'damage-all', amount: 1, side: 'opponent', sequential: true,
        target: { side: 'opponent', min: 1, max: 2 },
      }],
    }],
    'ST8-008': [
      { kind: 'draw', amount: 1, condition: { kind: 'support-area-has-named-cookie', side: 'self', name: 'Wind Archer Cookie' } },
      { kind: 'discard-hand', count: 1, condition: { kind: 'support-area-has-named-cookie', side: 'self', name: 'Wind Archer Cookie' } },
    ],
    'ST8-005': [{"kind":"rest-support-and-damage","supportSide":"self","supportAmount":2,"activeOnly":true,"target":{"side":"opponent","min":0,"max":1}}],
    'ST8-004': [{
      kind: 'set-active', supportCount: 1, selectable: true, optional: true,
      restedOnly: false, condition: { kind: 'support-count-at-least', count: 5 },
    }],
    'ST7-010': [{kind:'optional-cost-attack',cost:{energy:{},discardHand:1,discardHandType:'cookie',discardHandHasFlip:true},effects:[{kind:'draw-up-to',max:2}],effectText:'Then, <discard 1 Cookie that has FLIP from your hand.> Draw up to 2 cards from your deck.'}],
    'ST7-008': [{kind:'damage',amount:1,target:{side:'opponent',min:1,max:1,attackTargetOnly:true},condition:{kind:'break-level-at-least',level:4}}],
    'ST7-011': [{ kind: 'gain-hp', amount: 1,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'all-of', conditions: [
        { kind: 'source-hp-at-most', amount: 2 },
        { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Millennial Tree Cookie', minLevel: 3, maxLevel: 3 },
      ] },
    }],
    'ST6-004': [{ kind: 'optional-cost-attack', effectText: card.attackText,
      cost: { energy: { red: 1 } },
      effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
    }],
    'ST6-002': [{ kind: 'optional-cost-attack', effectText: card.attackText,
      cost: { energy: {}, hpToTrash: { amount: 1, sourceOnly: true } },
      effects: [{ kind: 'damage', amount: 2,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true } }],
    }],
    // User rulings 2026-10-05: 035 selects an opponent; 072 keeps the original defender.
    'BS12-035': [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'break-area-card-count-at-least', side: 'self', count: 4, keyword: 'arena' } }],
    'BS12-072': [{ kind: 'optional-cost-attack', cost: { energy: {}, discardHand: 1 }, effectText: card.attackText,
      effects: [{ kind: 'reveal-bottom-deck', requireCard: true, match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true,
        effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true } }] }] }],
    'BS12-074': [{ kind: 'optional-cost-attack', cost: { energy: {} }, effectText: card.attackText,
      effects: [{ kind: 'reveal-bottom-deck', requireCard: true, match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true,
        effects: [{ kind: 'field-to-deck-bottom', hpOnly: true, target: { side: 'opponent', min: 0, max: 1 } }] }],
    }],
    'BS12-073': [{ kind: 'optional-cost-attack', cost: { energy: {}, discardHand: 1 }, effectText: card.attackText,
      effects: [{ kind: 'field-to-deck-bottom',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true } }],
    }],
    'BS12-070': [{ kind: 'optional-cost-attack', cost: { energy: {} }, effectText: card.attackText,
      effects: [{ kind: 'reveal-bottom-deck', requireCard: true, match: { type: 'cookie', level: 2, keyword: 'arena' }, addMatchedToHand: true,
        effects: [{ kind: 'damage-all', amount: 1, side: 'opponent', sequential: true, target: { side: 'opponent', min: 1, max: 2 } }] }],
    }],
    'BS12-056': [{ kind: 'optional-cost-attack', cost: { energy: {}, discardHand: 1 }, effectText: card.attackText,
      effects: [{ kind: 'set-active', supportCount: 1, selectable: true, optional: true, restedOnly: false, condition: { kind: 'player-started-second' } }],
    }],
    'BS12-037': [{ kind: 'optional-cost-attack', cost: { energy: { neutral: 1 } }, effectText: card.attackText,
      effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
    }],
    'BS12-036': [{ kind: 'optional-cost-attack', cost: { energy: {}, cookieToBreakArea: { count: 1, zones: ['battle'], keyword: 'arena', excludeSource: true } },
      payBeforeCondition: true, effectText: card.attackText,
      effects: [{ kind: 'break-to-battle', amount: 1, optional: true, exactLevel: 1, keyword: 'arena', excludeBreakPaymentCardNumber: true }],
    }],
    'BS12-034': [{ kind: 'optional-cost-attack', cost: { energy: {}, cookieToBreakArea: { count: 1, zones: ['hand', 'battle'], keyword: 'arena' } },
      payBeforeCondition: true, effectText: card.attackText,
      effects: [{ kind: 'gain-hp', amount: 2, target: { side: 'self', min: 0, max: 1, minLevel: 1, maxLevel: 1 } }],
    }],
    // English paper TOP versus Chinese feed BOTTOM remains unresolved; isolate the entire Then.
    'BS12-109': [{ kind: 'hand-to-hp', condition: { kind: 'opponent-support-count-at-least', count: 3 },
      target: { side: 'self', min: 0, max: 1 }, selectTarget: true, optional: true,
      handHasSpecialPlay: true, handPlacementRequired: true, faceUp: true, hpPlacement: 'top' }],
    'BS12-111': [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 1, max: 1, sourceOnly: true }, condition: { kind: 'player-started-second' } }],
    'BS12-112': [{ kind: 'optional-cost-attack', cost: { energy: {}, discardHand: 0, selfToTrash: true }, effectText: card.attackText,
      effects: [{ kind: 'trash-to-hand', max: 2, cookieOnly: true, keyword: 'arena', minLevel: 1, maxLevel: 1 }] }],
    'BS12-107': [{ kind: 'optional-cost-attack', cost: { energy: {}, discardHand: 1 }, effectText: card.attackText,
      effects: [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, keyword: 'arena' }] }],
    'BS12-101': [{ kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 1, discardHandType: 'cookie', discardHandKeyword: 'arena' },
      effectText: card.attackText,
      effects: [{ kind: 'draw-up-to', max: 1 }],
    }],
    // User ruling 2026-10-01: the one damage remains on the original defender.
    'BS12-026': [{ kind: 'optional-cost-attack', cost: { energy: {}, discardHand: 1 }, payBeforeCondition: true,
      effectText: card.attackText,
      effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'any-of', conditions: [
          { kind: 'break-area-card-count-at-least', side: 'self', count: 4, keyword: 'arena' },
          { kind: 'arena-cookie-placed-in-break-this-turn' },
        ] },
      }],
    }],
    'BS12-053': [{ kind: 'damage-all', amount: 1, side: 'opponent', sequential: true, target: { side: 'opponent', min: 1, max: 2 }, condition: { kind: 'all-support-rested', side: 'self' } }],
    'BS12-051': [{ kind: 'support-to-battle', amount: 1, optional: true, keyword: 'arena' }],
    'BS12-092': [{ kind: 'opponent-discard-hand', count: 1, condition: { kind: 'player-started-second' } }],
    'BS12-093': [{ kind: 'optional-cost-attack',
      cost: { energy: {}, trashToDeckBottom: { count: 2, cookieOnly: true, blockerOnly: true } },
      effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
      effectText: '將 2 張己方棄牌區 Blocker 餅乾依選定順序放到牌庫底，再選擇最多 1 張對手餅乾造成 1 傷害。',
    }],
    'BS12-018': [{ kind: 'damage', amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'player-started-second' },
    }],
    'BS12-017': [{ kind: 'damage', amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-has-named-cookie', side: 'self', name: 'Apple Faerie Cookie' },
    }],
    // User ruling 2026-10-01: BS12-016 also damages the original defender.
    'BS12-016': [{ kind: 'damage', amount: 2,
      target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
      condition: { kind: 'source-set-active-by-effect-this-turn' },
    }],
    // User ruling 2026-10-01: the extra point is dealt to the original defender.
    'BS12-015': [{ kind: 'damage', amount: 1,
      target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
      condition: { kind: 'battle-area-has-keyword', side: 'self', keyword: 'arena', excludeSource: true },
    }],
    // BS8 EXTRA cards remain outside the main-deck GameCard pool, but after
    // materialization their attacks use the same attack-effect pipeline.  Keep
    // these mappings here so the effect is derived from the official card
    // number rather than reimplemented by the EXTRA command or UI.
    'BS8-005': [
      { kind: 'damage-all', amount: 1, side: 'either', sequential: true,
        target: { side: 'either', min: 0, max: 4 }, excludeSource: true },
    ],
    'BS8-027': [{
      kind: 'damage-all', amount: 1, side: 'opponent', sequential: true,
      target: { side: 'opponent', min: 0, max: 2 },
    }],
    'BS8-090': [{ kind: 'draw-up-to', max: 2 }],
    'BS8-104': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    // v1.8 §8-2／10-2-4-2：Then 的選擇代價可整段放棄；支付時必須
    // 在任何傷害前一次選齊雙方各一張，不能分成兩次獨立選擇。
    'BS8-006': [
      {
        kind: 'damage', amount: 1, selectionAsCost: true,
        target: { side: 'either', min: 0, max: 2, countPerPlayer: 1 },
      },
    ],
    // BS8-106 Lilac：棄牌是 Then 的第一步，來源移入棄牌區必須在其後。
    'BS8-106': [
      { kind: 'discard-hand', count: 1 },
      {
        kind: 'field-to-trash',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    // BS8-112 Espresso：棄牌完成後才可從棄牌區登場一張 LV.2 以上 Cookie。
    'BS8-112': [
      { kind: 'discard-hand', count: 1 },
      { kind: 'trash-to-battle', amount: 1, optional: true, minLevel: 2 },
    ],
    // BS8 attack Then：以下卡片只使用既有的攻擊後效果模型；條件與目標均保留
    // 在 CardEffect，避免 UI／AI 以卡號或攻擊文字重複判定。
    'BS8-010': [
      { kind: 'make-faint', target: { side: 'self', min: 0, max: 1 } },
    ],
    // BS9-010 Shadow Milk Cookie：攻擊後可將對手餅乾最上方 1 張 HP
    // 正面朝上放到來源 EXTRA 餅乾 HP 最下方；另付支援區 1 任意能量。
    'BS9-010': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { neutral: 1 }, discardHand: 0 },
        effects: [
          {
            kind: 'transfer-hp',
            amount: 1,
            direction: 'to-source',
            hpPlacement: 'bottom',
            faceUp: true,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
        effectText:
          'Then, <can be used as {N}.> Select up to 1 of your opponent\'s Cookies. Add 1 card from the top of that Cookie\'s HP face-up to the bottom of this Cookie\'s HP.',
      },
    ],
    // BS10-122 Silent Salt：Refresh 後才把對手每張餅乾最上方 1 張 HP
    // 送入棄牌區；`hp-to-trash-all` 逐張處理 FLIP／昏厥與續接。
    'BS10-122': [{
      kind: 'hp-to-trash-all',
      amount: 1,
      side: 'opponent',
      condition: { kind: 'refreshed-during-game' },
    }],
    // BS10-049 Eternal Sugar：攻擊後可棄 1 張手牌，選己方至多 1 張
    // 剩餘 HP 不超過 5 的 Cookie 補 1 HP。
    'BS10-049': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 1 },
      effects: [{
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1, maxRemainingHp: 5 },
      }],
      effectText: "Then, <discard 1 card.> Select up to 1 of your Cookies with 5 or less HP. That Cookie gains +1 HP.",
    }],
    // BS10-048 Warden of the Heart：攻擊後直到對手回合結束，己方所有
    // Cookie 所受的效果傷害各減 1。
    'BS10-048': [{
      kind: 'modify-damage-received',
      amount: -1,
      duration: 'opponent-next-turn',
      damageType: 'effect',
      target: { side: 'self', min: 0, max: 4, allMatching: true },
    }],
    // BS10-098 Jagae：攻擊後選對手至多 1 張 Cookie 造成 1 傷害。
    'BS10-098': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
    }],
    // BS10-123 Spectral Warmaster：攻擊後將來源自己送入棄牌區。
    'BS10-123': [{
      kind: 'field-to-trash',
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
    }],
    // BS11-025 Fettuccine Cookie：攻擊後先抽最多 2 張，再將攻擊來源
    // 自身放入休息區；順序與 source-only 限定都保留在 attack effects。
    'BS11-025': [
      { kind: 'draw-up-to', max: 2 },
      {
        kind: 'battle-to-break',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    // BS11-086 Crunchy Chip Cookie：攻擊後可從自己的棄牌區登場至多 1 張
    // 指定名稱的 Dark Cacao Cookie；登場後的 On Play 另依 BS11-087 自身卡文
    // 判斷是否從棄牌區補 2 張 HP。
    'BS11-086': [{
      kind: 'trash-to-battle',
      amount: 1,
      optional: true,
      cardName: 'Dark Cacao Cookie',
    }],
    // BS11-087 Dark Cacao Cookie：另一張 Ancient Cookie 或自己的棄牌區達
    // 15 張時，將對手手牌隨機 1 張送入棄牌區。
    'BS11-087': [{
      kind: 'opponent-random-discard',
      count: 1,
      condition: {
        kind: 'any-of',
        conditions: [
          {
            kind: 'battle-area-has-keyword',
            side: 'self',
            keyword: 'ancient',
            excludeSource: true,
          },
          { kind: 'trash-count-at-least', count: 15 },
        ],
      },
    }],
    // BS11-088 Moonlight Cookie：對手棄牌區至少 15 張時，攻擊 Then
    // 可選對手至多 1 張 Cookie 造成 1 傷害；@1 共用同一份印刷效果。
    'BS11-088': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'opponent-trash-count-at-least', count: 15 },
    }],
    // BS11-105 Red Velvet Dragon：己方戰鬥區有具 Special Play 的 Cookie
    // 時，攻擊 Then 可選對手至多 1 張 Cookie 造成 1 傷害。
    'BS11-105': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'battle-area-has-special-play-cookie', side: 'self' },
    }],
    // BS11-089 Silent Salt Cookie：Refresh 過後才讓對手所有 Cookie 各受 1
    // 傷害；沿用 sequential 逐一處理每張 Cookie 的 HP／FLIP／昏厥。
    'BS11-089': [{
      kind: 'damage-all',
      amount: 1,
      side: 'opponent',
      sequential: true,
      target: { side: 'opponent', min: 0, max: 4 },
      condition: { kind: 'refreshed-during-game' },
    }],
    // BS11-112 Pom-pom Dough Cookie：攻擊 Then 可棄 1 張手牌，
    // 封鎖對手本回合 LV.2 以上 Cookie 的 On Play。
    'BS11-112': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 1 },
      effects: [{
        kind: 'prevent-opponent-on-play',
        duration: 'this-turn',
        minLevel: 2,
      }],
      effectText: 'Then, <discard 1 card.> During this turn, your opponent cannot activate On Play for Cookies that are LV.2 or higher.',
    }],
    // BS11-113 Venom Dough Cookie：攻擊 Then 可棄 1 張手牌使來源 +1 HP。
    'BS11-113': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 1 },
      effects: [{
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      }],
      effectText: 'Then, <discard 1 card.> This Cookie gains +1 HP.',
    }],
    // BS11-114 Pomegranate Cookie：棄 1 張手牌後回收指定 Dark Enchantress Cookie。
    'BS11-114': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 1 },
      effects: [{
        kind: 'trash-to-hand',
        max: 1,
        cookieOnly: true,
        cardName: 'Dark Enchantress Cookie',
      }],
      effectText: 'Then, <discard 1 card.> Return up to 1 [Dark Enchantress Cookie] from your trash to your hand.',
    }],
    // BS11-115 Dark Enchantress Cookie：支付 2 黑色能量後，對手至多一張
    // Cookie 受到 2 傷害。
    'BS11-115': [{
      kind: 'optional-cost-attack',
      cost: { energy: { black: 2 }, discardHand: 0 },
      effects: [{
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      }],
      effectText: 'Then, <{K}{K}> select up to 1 of your opponent\'s Cookies. That Cookie receives 2 damage.',
    }],
    // BS11-032 Burnt Cheese：先將另一張黃色 Cookie 置入休息區，再抽最多 1 張。
    'BS11-032': [
      {
        kind: 'battle-to-break',
        target: {
          side: 'self',
          min: 0,
          max: 1,
          excludeSource: true,
          energyColor: 'yellow',
        },
        thenEffects: [{ kind: 'draw-up-to', max: 1 }],
      },
    ],
    // BS11-033 Pavlova：本回合有己方 Cookie 增加 HP 時才把來源送入
    // 棄牌區；Then 後的抽牌不帶條件。
    'BS11-033': [
      {
        kind: 'field-to-trash',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'cookie-gained-hp-this-turn' },
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS11-034 Golden Cheese：另付 1N，依休息區中 LV.2 以上 Ancient
    // Cookie 張數造成傷害；keyword 與等級條件交由 break count 共用。
    'BS11-034': [{
      kind: 'optional-cost-attack',
      cost: { energy: { neutral: 1 }, discardHand: 0 },
      effects: [{
        kind: 'damage-by-break-count',
        perCount: 1,
        minBreakLevel: 2,
        keyword: 'ancient',
        target: { side: 'opponent', min: 0, max: 1 },
      }],
      effectText: 'Then, <{N}> deals 1 damage for each LV.2 or higher Ancient Cookie in your break area.',
    }],
    // BS11-035 Millennial Tree：另付 1Y 與一張手牌中的 FLIP Cookie，
    // 再對攻擊目標造成 2 傷害；target min 0 保留無目標安全路徑。
    'BS11-035': [{
      kind: 'optional-cost-attack',
      cost: {
        energy: { yellow: 1 },
        discardHand: 1,
        discardHandType: 'cookie',
        discardHandHasFlip: true,
      },
      effects: [{
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1, attackTargetOnly: true },
      }],
      effectText: 'Then, <{Y}> <discard 1 Cookie that has FLIP from your hand.> Deals 2 damage.',
    }],
    // BS11-036 Eternal Sugar Cookie：攻擊後若來源剩餘 HP 不超過 3，
    // 來源自己補 1 張 HP；source-hp-at-most 保留「this Cookie」門檻。
    'BS11-036': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'source-hp-at-most', amount: 3 },
    }],
    // BS11-050 Cloud Haetae：支援區落後時可支付 1G 與來源自我送 trash；
    // 自我移動是 Then 代價，不是另一個可選目標效果，之後才將牌庫頂牌
    // 以休息狀態放入支援區。
    'BS11-050': [{
      kind: 'optional-cost-attack',
      cost: { energy: { green: 1 }, discardHand: 0, selfToTrash: true },
      effects: [{
        kind: 'deck-to-support',
        amount: 1,
        rested: true,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      }],
      effectText: 'Then, if there are less cards in your support area than your opponent\'s support area, <{G}> <place this Cookie in your trash.> Place up to 1 card from the top of your deck in your support area as rested.',
    }],
    // BS11-051 Mercurial Knight：支援區至少 7 張且本次攻擊造成昏厥時，
    // 由玩家至多選 2 張支援恢復活動。
    'BS11-051': [{
      kind: 'set-active',
      supportCount: 2,
      selectable: true,
      optional: true,
      condition: {
        kind: 'all-of',
        conditions: [
          { kind: 'support-count-at-least', count: 7 },
          { kind: 'opponent-cookie-fainted-in-current-battle' },
        ],
      },
    }],
    // BS11-052 Wind Archer：可棄 1 張綠色 Item；傷害目標可選 0，
    // 結算後才依手牌至多 5 張抽最多 2 張。
    'BS11-052': [{
      kind: 'optional-cost-attack',
      cost: {
        energy: {},
        discardHand: 1,
        discardHandColor: 'green',
        discardHandType: 'item',
      },
      effects: [
        { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
        { kind: 'draw-up-to', max: 2, condition: { kind: 'hand-count-at-most', count: 5 } },
      ],
      effectText: "Then, <discard 1 {G} Item card from your hand.> Select up to 1 of your opponent's Cookies. That Cookie receives 1 damage. Then, if there are 5 cards or less in your hand, draw up to 2 cards from your deck.",
    }],
    // BS11-053 Mystic Flour：攻擊後若支援區落後，可略過或支付來源自我
    // 送 trash 的 Then 代價；支付後再將牌庫頂牌以休息狀態放入支援區。
    'BS11-053': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 0, selfToTrash: true },
      effects: [{
        kind: 'deck-to-support',
        amount: 1,
        rested: true,
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      }],
      effectText: 'Then, if there are less cards in your support area than your opponent\'s support area, <place this Cookie in your trash.> Place 1 card from the top of your deck into your support area as rested.',
    }],
    // BS10-020 Tiger Lily：對手餅乾因本次攻擊昏厥後，抽 1 再棄 1。
    'BS10-020': [
      { kind: 'draw', amount: 1, condition: { kind: 'opponent-cookie-fainted-in-current-battle' } },
      { kind: 'discard-hand', count: 1, condition: { kind: 'opponent-cookie-fainted-in-current-battle' } },
    ],
    // BS10-022 Raspberry：可支付其他己方餅乾 1 張 HP，支付後來源進棄牌區。
    'BS10-022': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 0, hpToTrash: { amount: 1, excludeSource: true } },
      effects: [{
        kind: 'field-to-trash',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      }],
      effectText: "Then, <place 1 card from the top of one of your other Cookies' HP into your trash.> Place this Cookie in the trash.",
    }],
    // BS10-023 Wildberry：棄 1 張手牌後，只有本次攻擊造成昏厥才補來源 HP。
    'BS10-023': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 1 },
      effects: [{
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      }],
      effectText: "Then, <discard 1 card.> If your opponent's Cookie faints from this Cookie's attack, this Cookie gains +1 HP.",
    }],
    // BS11-014 Nutmeg Tiger Cookie：攻擊後選至多 1 張己方 Cookie，
    // 將該 Cookie 最上方 1 張 HP 置入棄牌區。
    'BS11-014': [{
      kind: 'hp-to-trash',
      amount: 1,
      target: { side: 'self', min: 0, max: 1 },
    }],
    // BS11-015 Wildberry Cookie：只有本次攻擊使對手 Cookie 昏厥時，
    // 對手本回合不能發動 On Play。
    'BS11-015': [{
      kind: 'prevent-opponent-on-play',
      duration: 'this-turn',
      condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
    }],
    // BS11-017 Hollyberry：another Ancient 必須排除攻擊來源自身，
    // 並在 Then 中對手至多一張 Cookie 造成 2 傷害。
    'BS11-017': [{
      kind: 'damage',
      amount: 2,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: {
        kind: 'battle-area-has-keyword',
        side: 'self',
        keyword: 'ancient',
        excludeSource: true,
      },
    }],
    // BS11-018 Burning Spice：Then 先讓己方至多一張 Cookie 昏厥，
    // 再對手至多一張 Cookie 造成 1 傷害；陣列順序即結算順序。
    'BS11-018': [
      { kind: 'make-faint', target: { side: 'self', min: 0, max: 1 } },
      { kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } },
    ],
    // BS10-024 Hollyberry EXTRA：攻擊後可支付 2R，選對手至多一張餅乾
    // 造成 2 傷害；這段付款沿用 optional-cost-attack 的支援區支付管道。
    'BS10-024': [{
      kind: 'optional-cost-attack',
      cost: { energy: { red: 2 }, discardHand: 0 },
      effects: [{
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      }],
      effectText: "Then, <{R}{R}> Select up to 1 of your opponent's Cookies. That Cookie receives 2 damage.",
    }],
    // BS10-034 Overjoyed：本回合己方任一餅乾補 HP 後抽最多 1 張。
    'BS10-034': [{
      kind: 'draw-up-to',
      max: 1,
      condition: { kind: 'cookie-gained-hp-this-turn' },
    }],
    // BS10-036 Adventurer：選己方戰鬥區至多一張 LV.1 餅乾補 1 HP。
    'BS10-036': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 0, max: 1, maxLevel: 1 },
    }],
    // BS10-046 Sugarfly：來源剩餘 HP 至多 3 時補 1 HP。
    'BS10-046': [{
      kind: 'gain-hp',
      amount: 1,
      target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      condition: { kind: 'source-hp-at-most', amount: 3 },
    }],
    // BS10-047 Pavlova：可支付任一己方餅乾 1 張 HP，再選己方餅乾補 1 HP。
    'BS10-047': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 0, hpToTrash: { amount: 1 } },
      effects: [{
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 0, max: 1 },
      }],
      effectText: "Then, <place 1 card from the top of your Cookie's HP into the trash.> Select up to 1 of your Cookies. That Cookie gains +1 HP.",
    }],
    // BS10-052 Beet：對手支援區至少 7 張時，雙方各棄 1 張支援卡。
    'BS10-052': [
      {
        kind: 'support-to-trash',
        amount: 1,
        side: 'self',
        condition: { kind: 'opponent-support-count-at-least', count: 7 },
      },
      {
        kind: 'support-to-trash',
        amount: 1,
        side: 'opponent',
        condition: { kind: 'opponent-support-count-at-least', count: 7 },
      },
    ],
    // BS10-071 Mercurial Knight：可支付 2G；己方支援至多 5 張時磨 1 張進休息支援。
    'BS10-071': [{
      kind: 'optional-cost-attack',
      cost: { energy: { green: 2 }, discardHand: 0 },
      effects: [{
        kind: 'deck-to-support',
        amount: 1,
        rested: true,
        condition: { kind: 'support-count-at-most', count: 5 },
      }],
      effectText: "Then, <{G}{G}> If your support area contains 5 cards or less, place up to 1 card from the top of your deck in your support area as rested.",
    }],
    // BS10-073 White Lily EXTRA：返回一張支援區 Cookie 作為可略過的
    // Then 代價，再將牌庫頂牌以休息狀態放入支援區。
    'BS10-073': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, supportToHand: 1, supportToHandType: 'cookie' },
      effects: [{ kind: 'deck-to-support', amount: 1, rested: true }],
      effectText: 'Then, <return 1 Cookie from your support area to your hand.> Place up to 1 card from the top of your deck in your support area as rested.',
    }],
    // BS10-072 Elder Faerie：對手支援區全部休息時造成 1 傷害。
    'BS10-072': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'all-support-rested', side: 'opponent' },
    }],
    // BS10-075 Peppermint：己方手牌至少 7 張時選對手餅乾造成 1 傷害。
    'BS10-075': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'hand-count-at-least', count: 7 },
    }],
    // BS10-096 Grapefruit：可支付 1B 並將來源放牌庫底；手牌至多 7 張時抽最多 2。
    'BS10-096': [{
      kind: 'optional-cost-attack',
      cost: { energy: { blue: 1 }, discardHand: 0, selfToDeckBottom: true },
      effects: [{
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 7 },
      }],
      effectText: "Then, <{B}> <Place this Cookie on the bottom of your deck.> If there are 7 cards or less in your hand, draw up to 2 cards from your deck.",
    }],
    // BS10-097 Manju：手牌至多 4 張時抽最多 2 張。
    'BS10-097': [{
      kind: 'draw-up-to',
      max: 2,
      condition: { kind: 'hand-count-at-most', count: 4 },
    }],
    // BS10-106 Pumpkin Pie：攻擊後固定磨自己牌庫頂 5 張。
    'BS10-106': [{ kind: 'deck-to-trash', amount: 5, side: 'self' }],
    // BS10-121 Charcoal：可支付磨牌代價後造成 1 傷害。牌庫代價是
    // `AbilityCost.deckToTrash`，不是把磨牌誤當成支付後的固定效果，
    // 這樣付款、Refresh 與後續傷害會保留正確順序。
    'BS10-121': [{
      kind: 'optional-cost-attack',
      cost: { energy: {}, discardHand: 0, deckToTrash: { amount: 5 } },
      effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 } }],
      effectText: 'Then, <place 5 cards from the top of your deck into the trash.> Deals 1 damage.',
    }],
    // BS9-024 Golden Cheese Cookie：攻擊後可支付「將自身最上方 1 張 HP
    // 回手」的代價，再對原本被攻擊的 Cookie 造成 1 傷害。HP 回手是可略過
    // 的 Then 代價，不能降成沒有代價的固定傷害。
    'BS9-024': [
      {
        kind: 'optional-cost-attack',
        cost: { hpToHand: { amount: 1, sourceOnly: true } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
          },
        ],
        effectText:
          "Then, <return 1 card from the top of this Cookie's HP to your hand.> Deals 1 damage.",
      },
    ],
    // BS9-030 Shadow Milk Cookie：攻擊後可棄置 1 張手牌中的 FLIP Cookie，
    // 再立即開啟該張卡的 FLIP 效果。來源卡已離開手牌後仍以獨立的攻擊後
    // 決策保存，不能把它誤當成一般 HP 翻牌。
    'BS9-030': [
      {
        kind: 'optional-cost-attack',
        cost: {
          energy: {},
          discardHand: 1,
          discardHandType: 'cookie',
          discardHandHasFlip: true,
        },
        effects: [{ kind: 'activate-discarded-flip' }],
        effectText:
          'Then, <discard 1 Cookie that has FLIP from your hand.> Activate the discarded card\'s FLIP effect.',
        mandatory: false,
      },
    ],
    // BS9-035 Truthless Recluse：攻擊後可棄一張具有 FLIP 的 Cookie；
    // 支付後才檢查己方休息區是否至少有兩張 Cookie，再選擇至多一個目標。
    'BS9-035': [
      {
        kind: 'optional-cost-attack',
        payBeforeCondition: true,
        cost: {
          energy: {},
          discardHand: 1,
          discardHandType: 'cookie',
          discardHandHasFlip: true,
        },
        effects: [{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
          condition: {
            kind: 'break-area-card-count-at-least',
            side: 'self',
            count: 2,
          },
        }],
        effectText:
          'Then, <discard 1 Cookie that has FLIP from your hand.> If there are 2 Cookies or more in your break area, select up to 1 of your opponent\'s Cookies. That Cookie receives 1 damage.',
      },
    ],
    // BS9-017 Hollyberry Cookie：攻擊後直到對手回合結束，己方 Ancient
    // 餅乾原本會受 3 點以上傷害時改為 2 點。
    'BS9-017': [
      {
        kind: 'modify-damage-received',
        amount: 0,
        duration: 'opponent-next-turn',
        damageType: 'all',
        target: {
          side: 'self',
          min: 0,
          max: 4,
          keyword: 'ancient',
          allMatching: true,
        },
        minimumDamage: 3,
        setDamageTo: 2,
      },
    ],
    'BS8-026': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-at-most', amount: 4 },
      },
    ],
    'BS8-040': [
      { kind: 'draw', amount: 1, condition: { kind: 'break-level-at-least', level: 3 } },
      { kind: 'discard-hand', count: 1, condition: { kind: 'break-level-at-least', level: 3 } },
    ],
    'BS8-045': [
      {
        kind: 'battle-to-break',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'break-level-at-most', level: 6 },
      },
    ],
    'BS8-054': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
      },
    ],
    'BS8-067': [
      {
        kind: 'choose-one',
        condition: { kind: 'support-count-less-than-opponent', difference: 1 },
        modes: [0, 1].map((amount) => ({
          label: amount === 0 ? '不放入支援區' : '將牌庫頂 1 張以活躍狀態放入支援區',
          effects: [{
            kind: 'deck-to-support', amount, rested: false,
            condition: { kind: 'support-count-less-than-opponent', difference: 1 },
          }],
        })),
      },
    ],
    // BS8-076 Icicle Yeti Cookie：Then 的尖括號是可略過的攻擊後代價，
    // 來源先進牌庫底才抽牌；所選對手 Cookie 到對手下一個 Active Phase
    // 才可決定是否恰好棄 2 張換取 active，不能改成一般必定保持 rested。
    'BS8-076': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 0, selfToDeckBottom: true },
        effects: [
          { kind: 'draw', amount: 1 },
          {
            kind: 'prevent-cookie-active-next-phase',
            target: { side: 'opponent', min: 0, max: 1 },
            discardHandToSetActive: 2,
          },
        ],
        effectText:
          'Place this Cookie on the bottom of your deck. Draw 1 card from your deck and select up to 1 of your opponent\'s Cookies. During your opponent\'s next Active Phase, that Cookie is not set as active unless your opponent discards 2 cards from their hand.',
      },
    ],
    // BS8-083 Frost Queen Cookie：攻擊後只補足到三張手牌，不是固定抽三張。
    // DrawUpToEffect 的 untilHandSize 讓引擎以實際手牌數決定抽牌上限。
    'BS8-083': [{ kind: 'draw-up-to', max: 3, untilHandSize: 3 }],
    'BS8-084': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    'BS8-108': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 2 },
      },
    ],
    'BS8-109': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, minLevel: 3, maxLevel: 3 },
      },
    ],
    // 已確認的 BS3 攻擊後續效果皆由既有 attack-effect pipeline 依序處理。
    // Soul Jam 僅可作為支援區 keyword 條件；附著仍待完整規則與 runtime 區域模型。
    'BS3-009': [
      {
        kind: 'damage',
        amount: 1,
        target: {
          side: 'opponent',
          min: 1,
          max: 1,
          attackTargetOnly: true,
        },
        condition: {
          kind: 'support-keyword-at-least',
          keyword: 'soul-jam',
          count: 1,
        },
      },
    ],
    'BS3-016': [
      {
        kind: 'set-active',
        supportCount: 0,
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      },
    ],
    'BS3-002': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: {
              side: 'opponent',
              min: 1,
              max: 1,
              attackTargetOnly: true,
            },
          },
        ],
        effectText:
          'Use this Cookie as {R} to deal 1 damage to the attacked Cookie.',
      },
    ],
    'BS3-010': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 1, max: 1 },
          },
        ],
        effectText:
          'Use this Cookie as {R} to deal 1 damage to 1 opponent Cookie.',
      },
    ],
    'BS3-011': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 2 } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
        effectText:
          'Use this Cookie as {R}{R} to deal 1 damage to 1 opponent Cookie.',
      },
    ],
    'BS3-013': [
      {
        kind: 'modify-damage-received',
        amount: 0,
        duration: 'opponent-next-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        minimumDamage: 2,
        setDamageTo: 1,
      },
    ],
    'BS3-017': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1, excludeSource: true },
      },
    ],
    'BS3-028': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-less-than', amount: 6 },
      },
    ],
    'BS3-032': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'break-to-battle',
            amount: 1,
            exactLevel: 1,
            energyColor: 'yellow',
          },
        ],
        effectText:
          'Use this Cookie as {Y} to play up to 1 {Y} LV.1 Cookie from your break area.',
      },
    ],
    'BS3-037': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'gain-hp',
            amount: 1,
            target: { side: 'self', min: 1, max: 1, sourceOnly: true },
            condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
          },
        ],
        effectText:
          "When your opponent's Cookie faints from this Cookie's attack, use this Cookie as {Y} to gain +1 HP.",
      },
    ],
    'BS3-033': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'opponent-battle-to-trash',
            min: 0,
            remainingHp: 1,
            minRemainingHp: 1,
            destination: 'break',
          },
        ],
        effectText:
          'Use this Cookie as {Y} to place up to 1 opponent Cookie with 1 remaining HP in its break area.',
      },
    ],
    'BS3-041': [
      {
        kind: 'battle-to-break',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS3-055': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { green: 1 } },
        effects: [
          {
            kind: 'support-to-trash',
            amount: 1,
            side: 'opponent',
            activeOnly: true,
            optional: true,
            condition: { kind: 'source-hp-at-least', amount: 5 },
          },
        ],
        effectText:
          "Use this Cookie as {G}; if it has 5 or more HP, place up to 1 active opponent support card in the trash.",
      },
    ],
    'BS3-060': [
      {
        kind: 'hp-to-trash',
        amount: 2,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
      {
        kind: 'set-active',
        supportCount: 2,
        selectable: true,
        condition: { kind: 'source-in-break-area' },
      },
    ],
    'BS3-076': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { blue: 1 } },
        effects: [
          {
            kind: 'reveal-top-deck',
            match: { type: 'cookie', energyColor: 'blue', level: 2 },
            effects: [
              {
                kind: 'damage',
                amount: 2,
                target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
              },
            ],
          },
        ],
        effectText:
          'Use this Cookie as {B}; reveal the top card of your deck. If it is a {B} LV.2 Cookie, deal 2 damage to the attacked Cookie.',
      },
    ],
    'BS3-080': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { blue: 1 } },
        effects: [
          {
            kind: 'reveal-top-deck',
            match: { type: 'cookie', energyColor: 'blue', level: 2 },
            effects: [{ kind: 'draw-up-to', max: 2 }],
          },
        ],
        effectText:
          'Use this Cookie as {B}; reveal the top card of your deck. If it is a {B} LV.2 Cookie, draw up to 2 cards.',
      },
    ],
    'BS3-086': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 1 },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: {
              side: 'opponent',
              min: 1,
              max: 1,
              attackTargetOnly: true,
            },
            condition: {
              kind: 'battle-area-has-cookie-with-level',
              side: 'self',
              level: 3,
            },
          },
        ],
        effectText:
          'If you have a LV.3 Cookie in your battle area, discard 1 card to deal 1 damage to the attacked Cookie.',
      },
    ],
    'BS3-087': [
      {
        kind: 'damage',
        amount: 1,
        target: {
          side: 'opponent',
          min: 1,
          max: 1,
          maxLevel: 1,
          attackTargetOnly: true,
        },
        condition: {
          kind: 'support-keyword-at-least',
          keyword: 'soul-jam',
          count: 1,
        },
      },
    ],
    'BS3-088': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 1 },
        effects: [
          {
            kind: 'gain-hp',
            amount: 1,
            target: { side: 'self', min: 0, max: 1 },
          },
        ],
        effectText:
          'Discard 1 card to give up to 1 Cookie in your battle area +1 HP.',
      },
    ],
    'BS3-099': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    'BS3-100': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS3-101': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { purple: 1 } },
        effects: [
          {
            kind: 'opponent-battle-to-trash',
            min: 0,
            remainingHp: 2,
          },
        ],
        effectText:
          'Use this Cookie as {P} to place up to 1 opponent Cookie with 2 or less remaining HP in the trash.',
      },
    ],
    'BS3-102': [
      { kind: 'deck-to-trash', amount: 2, side: 'self' },
      { kind: 'deck-to-trash', amount: 2, side: 'opponent' },
    ],
    'BS3-105': [{ kind: 'deck-to-trash', amount: 1, side: 'opponent' }],
    'BS3-109': [
      {
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
      },
    ],
    'BS3-111': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'support-keyword-at-least',
          keyword: 'soul-jam',
          count: 1,
        },
      },
    ],
    'BS3-113': [{ kind: 'deck-to-trash', amount: 1, side: 'self' }],
    'ST2-003': [{ kind: 'break-to-trash', max: 1, exactLevel: 1 }],
    'ST2-015': [
      {
        kind: 'damage',
        amount: 3,
        target: { side: 'opponent', min: 1, max: 1 },
      },
      {
        kind: 'disable-attack',
        duration: 'opponent-next-turn',
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
      } satisfies CardEffect as CardEffect,
    ],
    'ST4-013': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 2 },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
        effectText:
          'Discard 2 cards from your hand to deal 1 damage to 1 opponent cookie.',
      },
    ],
    'ST4-015': [{ kind: 'draw-up-to', max: 1 }],
    'BS1-005': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS1-013': [{ kind: 'discard-hand', count: 1 }],
    'BS1-028': [
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
        condition: { kind: 'break-level-at-least', level: 5 },
      },
    ],
    'BS1-033': [
      {
        kind: 'damage-by-break-count',
        perCount: 1,
        minBreakLevel: 2,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS1-039': [
      {
        kind: 'modify-attack',
        amount: -1,
        duration: 'opponent-next-turn',
        target: { side: 'opponent', min: 0, max: 2 },
      },
    ],
    'BS1-044': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 2 }, discardHand: 0 },
        effects: [
          {
            kind: 'damage',
            amount: 3,
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
          },
        ],
        effectText:
          'You can pay {Y}{Y} more to deal an additional 3 damage to the same Cookie.',
      },
    ],
    'BS1-064': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, excludeSource: true },
        condition: { kind: 'support-count-at-least', count: 7 },
      },
    ],
    'BS1-070': [
      { kind: 'support-to-hand', amount: 1, maxLevel: 1 },
    ],
    'BS2-004': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 3,
            target: { side: 'opponent', min: 1, max: 1, maxLevel: 1, attackTargetOnly: true },
            condition: { kind: 'opponent-has-cookie-with-level', level: 1 },
          },
        ],
        effectText: 'You can use this Cookie as {R} to deal 3 damage to 1 of your opponent\'s LV.1 Cookies.',
      } satisfies CardEffect as CardEffect,
    ],
    // === BS1/BS2 黃綠藍紫攻擊 Then 效果 ===
    'BS1-037': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'opponent-battle-to-trash',
            maxLevel: 1,
            destination: 'break',
          },
        ],
        effectText: 'You can use this Cookie as {Y} to select up to 1 of your opponent\'s LV.1 Cookies and place that Cookie in the break area.',
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-010': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 3,
            target: { side: 'opponent', min: 1, max: 1, maxLevel: 1, attackTargetOnly: true },
            condition: { kind: 'opponent-has-cookie-with-level', level: 1 },
          },
        ],
        effectText: 'You can use this Cookie as {Y} to deal 3 damage to 1 of your opponent\'s LV.1 Cookies.',
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-017': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { green: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 3,
            target: { side: 'opponent', min: 1, max: 1, maxLevel: 1, attackTargetOnly: true },
            condition: { kind: 'opponent-has-cookie-with-level', level: 1 },
          },
        ],
        effectText: 'You can use this Cookie as {G} to deal 3 damage to 1 of your opponent\'s LV.1 Cookies.',
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-044': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { blue: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 3,
            target: { side: 'opponent', min: 1, max: 1, maxLevel: 1, attackTargetOnly: true },
            condition: { kind: 'opponent-has-cookie-with-level', level: 1 },
          },
        ],
        effectText: 'You can use this Cookie as {B} to deal 3 damage to 1 of your opponent\'s LV.1 Cookies.',
      } satisfies CardEffect as CardEffect,
    ],
    'BS2-045': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'hand-count-at-most', count: 6 },
      },
    ],
    'BS2-058': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'trash-count-at-least', count: 15 },
      },
    ],
    'BS2-075': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { purple: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 3,
            target: { side: 'opponent', min: 1, max: 1, maxLevel: 1, attackTargetOnly: true },
            condition: { kind: 'opponent-has-cookie-with-level', level: 1 },
          },
        ],
        effectText: 'You can use this Cookie as {P} to deal 3 damage to 1 of your opponent\'s LV.1 Cookies.',
      } satisfies CardEffect as CardEffect,
    ],
    // === P-0XX 促銷卡 ===
    'P-009': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'break-level-higher-than-opponent' },
      },
    ],
    'P-015': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          },
          {
            kind: 'hp-to-trash',
            amount: 2,
            target: { side: 'self', min: 0, max: 1 },
          },
        ],
        effectText:
          'Use this Cookie as {R} to deal 1 damage to 1 of your opponent\'s Cookies, then place 2 cards from the top of 1 of your Cookie\'s HP into the trash.',
      },
    ],
    'P-019': [
      { kind: 'trash-to-deck', max: 3, excludeFlip: true },
    ],
    'P-030': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 1 },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
        effectText:
          'You can discard 1 card to deal 1 damage to 1 of your opponent\'s Cookies.',
      },
    ],
    // === BS4 藍色餅乾卡攻擊 Then ===
    // BS4-080@1／@2 異圖的攻擊文字帶有基礎版沒有的 Then 段：
    // 「Then, if there are 5 cards or less in your hand, draw up to 2 cards.」
    'BS4-080@1': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS4-080@2': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS4-076': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS4-083': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'hand-count-at-least', count: 5 },
      },
    ],
    // === BS4 紅色餅乾卡攻擊 Then ===
    'BS4-004': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 2 },
        // BS4-004@1 的官方異圖文字是「remaining HP is 1」；攻擊結算時
        // 以「來源 HP 小於 2」表達同一個可觀察條件。
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    'BS4-003': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-color',
          side: 'self',
          color: 'red',
          excludeSource: true,
        },
      },
    ],
    'BS4-009': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'attack-target-level-at-most', level: 2 },
      },
    ],
    'BS4-013': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
          },
        ],
        effectText:
          'Use this Cookie as {R} to deal 1 damage to the attacked Cookie.',
      },
    ],
    'BS4-016': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1, remainingHp: 1 },
      },
    ],
    // === BS4 黃色餅乾卡攻擊 Then ===
    'BS4-038': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-color',
          side: 'self',
          color: 'yellow',
          excludeSource: true,
        },
      },
    ],
    'BS4-026': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 0, max: 1 },
            condition: { kind: 'break-level-at-least', level: 3 },
          },
        ],
        effectText:
          "If your break area is LV.3 or higher, use this Cookie as {Y} to deal 2 damage to 1 of your opponent's Cookies.",
      },
    ],
    'BS4-039': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
        condition: { kind: 'source-hp-at-least', amount: 2 },
      },
    ],
    // === BS4 綠色餅乾卡攻擊 Then ===
    'BS4-053': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { green: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
            condition: { kind: 'support-count-at-least', count: 7 },
          },
        ],
        effectText:
          "If your support area contains 7 cards or more, use this Cookie as {G} to deal 1 damage to 1 of your opponent's Cookies.",
      },
    ],
    'BS4-049': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { green: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 0, max: 1 },
            condition: { kind: 'opponent-support-count-at-least', count: 7 },
          },
        ],
        effectText:
          "If your opponent's support area contains 7 cards or more, use this Cookie as {G} to deal 2 damage to 1 of your opponent's Cookies.",
      },
    ],
    'BS4-054': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'support-count-at-least', count: 5 },
      },
    ],
    'BS4-061': [
      {
        kind: 'set-active',
        supportCount: 1,
        condition: { kind: 'support-count-at-least', count: 7 },
      },
    ],
    // === BS4 紫色卡攻擊 Then ===
    'BS4-103': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
    'BS4-023': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'break-area-has-card',
          side: 'self',
          color: 'yellow',
          minLevel: 3,
          maxLevel: 3,
        },
      },
    ],
    'BS4-029': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'battle-to-break',
            target: { side: 'self', min: 1, max: 1, sourceOnly: true },
          },
          {
            kind: 'break-to-battle',
            amount: 1,
            exactLevel: 3,
            energyColor: 'yellow',
          },
        ],
        effectText:
          'Use this Cookie as {Y} to place this Cookie in your break area and play up to 1 {Y} LV.3 Cookie from your break area.',
      },
    ],
    'BS4-069': [
      {
        kind: 'opponent-discard-hand',
        count: 1,
        destination: 'deck-bottom',
      },
    ],
    'BS4-090': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'trash-flip-count-at-least', count: 3 },
      },
    ],
    'BS4-091': [
      {
        kind: 'trash-to-deck',
        max: 3,
        excludeFlip: true,
        destination: 'bottom',
      },
    ],
    'BS4-098': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { purple: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            // "Deals 2 damage" names no new target, so it follows the normal attack target.
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
            condition: {
              kind: 'trash-color-count-at-least',
              color: 'purple',
              count: 15,
            },
          },
        ],
        effectText:
          "If your trash contains 15 {P} cards or more, use this Cookie as {P} to deal 2 damage to 1 of your opponent's Cookies.",
      },
    ],
    'BS4-089': [
      {
        kind: 'draw-up-to-then-discard',
        max: 2,
        discardCount: 1,
        condition: { kind: 'opponent-trash-count-at-least', count: 15 },
      },
    ],
    'BS4-073': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { blue: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
            condition: { kind: 'hand-count-at-least', count: 5 },
          },
        ],
        effectText:
          'If your hand contains 5 cards or more, use this Cookie as {B} to deal 2 additional damage to the attacked Cookie.',
      },
    ],
    'BS4-073@2': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 2 },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
        effectText: 'Discard 2 cards from your hand to deal 2 damage to up to 1 opponent Cookie.',
      },
    ],
    // BS4-075：攻擊後 Then 的尖括號是可選代價；玩家可略過棄 2 張手牌，
    // 或先在攻擊後代價 UI 選牌並支付，再選擇最多 1 張對手餅乾造成 2 傷害。
    'BS4-075': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 2 },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
        effectText: 'Discard 2 cards from your hand to deal 2 damage to up to 1 opponent Cookie.',
      },
    ],
    // === BS5 RED 攻擊 Then ===
    // BS5-003 Strawberry Cream Cookie：Then, <discard 1 card.> Deals 1 damage.
    // 尖括號是攻擊後的可選代價；玩家可以略過棄牌與後續傷害。
    'BS5-003': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 1 },
        effects: [{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        }],
        effectText: 'Discard 1 card to deal 1 damage to the attacked Cookie.',
      },
    ],
    // BS5-006 Marshmallow Cookie：Then, if your break area is LV.6 or higher,
    // select up to 1 of your opponent's Cookies. 1 damage。
    'BS5-006': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'break-level-at-least', level: 6 },
      },
    ],
    // BS5-008 Chestnut Cookie：Then, if the attacked Cookie's remaining HP is
    // 3 or more, that Cookie receives 1 damage.
    'BS5-008': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'attack-target-remaining-hp-at-least', amount: 3 },
      },
    ],
    // BS5-010 Starch Noodle Cookie：Then, <place 1 card from the top of this
    // Cookie's HP into the trash.> Draw up to 1 card from your deck.
    'BS5-010': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, hpToTrash: { amount: 1, sourceOnly: true } },
        effects: [{ kind: 'draw-up-to', max: 1 }],
        effectText: "Trash 1 HP card from this Cookie to draw up to 1 card.",
      },
    ],
    // BS5-012 Eggnog Cookie：Then, if the attacked Cookie is LV.3, that Cookie
    // receives 1 damage.
    'BS5-012': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'attack-target-level-equals', level: 3 },
      },
    ],
    // BS5-013 Pitaya Dragon Cookie：Then, <can be used as {R}.> 是攻擊後
    // 可選的來源能量代價；未支付時不結算後續傷害。
    'BS5-013': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 1 } },
        effects: [{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 2 },
          condition: { kind: 'source-hp-less-than', amount: 5 },
        }],
        effectText:
          'Use this Cookie as {R}. If its remaining HP is 4 or less, deal 1 damage to up to 2 opponent Cookies.',
      },
    ],
    // === BS5 YELLOW 攻擊 Then ===
    // BS5-023 Dino-Sour Cookie：Then, if this Cookie's remaining HP is 3 or
    // less, this Cookie gains +1 HP。「3 or less」比照 BS3-028 慣例用
    // source-hp-less-than 4。
    'BS5-023': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-less-than', amount: 4 },
      },
    ],
    // BS5-024 Dr. Wasabi Cookie：Then, if the attacked Cookie's remaining HP
    // is 2 or less, that Cookie receives 1 damage。
    'BS5-024': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: { kind: 'attack-target-remaining-hp-at-most', amount: 2 },
      },
    ],
    // BS5-025 Leek Cookie：Then, if this Cookie's remaining HP is 1, you can
    // return this Cookie to your hand。「you can」為可選，但攻擊後條件效果在
    // 本引擎一律自動結算（條件成立即執行），與 BS5-035 等卡一致。
    'BS5-025': [
      {
        kind: 'return-to-hand',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    // BS5-030 Buttercream Choco Cookie：Then, <place this Cookie in your break
    // area.> Select up to 1 {Y} LV.1 Cookie from your break area. Play that
    // Cookie。
    'BS5-030': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, selfToBreakArea: true },
        effects: [{
          kind: 'break-to-battle',
          amount: 1,
          exactLevel: 1,
          energyColor: 'yellow',
        }],
        effectText:
          'Place this Cookie in your break area to play up to 1 {Y} LV.1 Cookie from your break area.',
      },
    ],
    // BS5-032 Birthday Cake Cookie：Then, if your break area LV. is higher
    // than your opponent's break area LV., 選至多 1 張對手餅乾 1 傷害。
    'BS5-032': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'break-level-higher-than-opponent' },
      },
    ],
    // BS5-035 Artichoke Cookie：Then, if this Cookie's remaining HP is 1,
    // 選至多 1 張對手餅乾 1 傷害。
    'BS5-035': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    // BS5-040 Ananas Dragon Cookie：Then, <can be used as {Y}.> 是可選代價。
    'BS5-040': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [{
          kind: 'gain-hp',
          amount: 1,
          target: { side: 'self', min: 1, max: 1, sourceOnly: true },
          condition: { kind: 'source-hp-less-than', amount: 5 },
        }],
        effectText:
          'Use this Cookie as {Y}. If its remaining HP is 4 or less, it gains +1 HP.',
      },
    ],
    // === BS5 GREEN 攻擊 Then ===
    // BS5-056 Longan Dragon Cookie：Then, when your turn ends, set up to 1
    // card from your support area as active. 回合結束延遲效果：攻擊結算時只
    // 排隊（deferred-end-of-turn），由 end 階段的 processEndPhaseEffects
    // 依序結算。
    'BS5-056': [
      {
        kind: 'deferred-end-of-turn',
        effects: [{ kind: 'set-active', supportCount: 1 }],
      },
    ],
    // BS5-059 Purple Yam Cookie：Then, <return 1 card from your support area
    // to your hand.> 是可選支援區回手代價。
    'BS5-059': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, supportToHand: 1 },
        effects: [{ kind: 'draw-up-to', max: 1 }],
        effectText:
          'Return 1 card from your support area to your hand to draw up to 1 card.',
      },
    ],
    // BS5-060 Croissant Cookie：Then, when your turn ends, set up to 3 cards
    // from your support area as active.
    'BS5-060': [
      {
        kind: 'deferred-end-of-turn',
        effects: [{ kind: 'set-active', supportCount: 3 }],
      },
    ],
    // === BS5 BLUE／PURPLE 攻擊 Then ===
    'BS5-067': [
      {
        kind: 'inspect-deck',
        lookCount: 3,
        pickCount: 0,
        restDestination: 'top',
      },
    ],
    'BS5-071': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 3 },
      },
    ],
    'BS5-080': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 2 },
        effects: [{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }],
        effectText: 'Discard 2 cards to deal 1 damage to up to 1 opponent Cookie.',
      },
    ],
    'BS5-085': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    'BS5-089': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
    'BS5-094': [
      {
        kind: 'optional-cost-attack',
        cost: {
          energy: {},
          trashToDeck: {
            count: 5,
            excludeFlip: true,
            energyColor: 'purple',
            cookieOnly: true,
          },
        },
        effects: [{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }],
        effectText:
          'Return 5 {P} Cookies without FLIP from your trash to your deck to deal 1 damage to up to 1 opponent Cookie.',
      },
    ],
    'BS5-097': [
      {
        kind: 'draw-up-to-then-discard',
        max: 2,
        discardCount: 2,
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      },
    ],
    'BS5-098': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, hpToTrash: { amount: 1, sourceOnly: true } },
        effects: [{
          kind: 'field-to-trash',
          target: {
            side: 'opponent',
            min: 1,
            max: 1,
            maxLevel: 1,
            attackTargetOnly: true,
          },
        }],
        effectText:
          "Trash 1 HP card from this Cookie to place the attacked LV.1 Cookie in the trash.",
      },
    ],
    'BS5-099': [
      { kind: 'deck-to-trash', amount: 2, side: 'self' },
      { kind: 'deck-to-trash', amount: 2, side: 'opponent' },
    ],
    'BS5-106': [
      { kind: 'draw', amount: 1 },
      { kind: 'deck-to-trash', amount: 3, side: 'self' },
    ],
    // === BS6 RED attack Then ===
    // BS6-003 Strawberry Stick Cookie：HP 是攻擊後可選代價。
    'BS6-003': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, hpToTrash: { amount: 1, energyColor: 'red' } },
        effects: [{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }],
        effectText:
          'Place 1 card from the top of your red Cookie HP into the trash to deal 1 damage to up to 1 opponent Cookie.',
      },
    ],
    'BS6-007': [
      {
        kind: 'rest-support',
        side: 'opponent',
        amount: 2,
        activeOnly: true,
        optional: true,
        condition: { kind: 'opponent-cookie-fainted-in-current-battle' },
      },
    ],
    'BS6-038': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'break-area-has-card',
          side: 'self',
          color: 'yellow',
          minLevel: 2,
        },
      },
    ],
    'BS6-060': [{ kind: 'support-to-hand', amount: 1 }],
    'BS6-013': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Chess Choco Cookie',
          excludeSource: true,
        },
      },
    ],
    'BS6-016': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    'BS6-018': [
      {
        kind: 'modify-attack',
        amount: 1,
        duration: 'this-turn',
        target: { side: 'self', min: 0, max: 1 },
        condition: { kind: 'source-hp-less-than', amount: 2 },
      },
    ],
    // === BS6 YELLOW attack Then ===
    'BS6-022': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'return-to-hand',
            target: { side: 'self', min: 1, max: 1, sourceOnly: true },
            condition: { kind: 'break-level-at-least', level: 3 },
          },
        ],
        effectText:
          'Use this Cookie as {Y}. If your break area is LV.3 or higher, return this Cookie to your hand.',
      },
    ],
    'BS6-024': [
      {
        kind: 'damage-by-break-count',
        perCount: 1,
        exactBreakLevel: 3,
        target: { side: 'opponent', min: 0, max: 1 },
      },
    ],
    'BS6-031': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 0, max: 1 },
            condition: { kind: 'break-level-at-least', level: 4 },
          },
        ],
        effectText:
          'Use this Cookie as {Y}. If your break area is LV.4 or higher, deal 2 damage to up to 1 opponent Cookie.',
      },
    ],
    // === BS6 GREEN attack Then ===
    'BS6-053': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'support-count-at-least', count: 5 },
            { kind: 'support-count-at-most', count: 5 },
          ],
        },
      },
    ],
    'BS6-059': [
      {
        kind: 'return-to-hand',
        target: { side: 'self', min: 0, max: 1, sourceOnly: true },
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'support-count-at-least', count: 5 },
            { kind: 'support-count-at-most', count: 5 },
          ],
        },
      },
    ],
    'BS6-044': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, supportToHand: 1, supportToHandType: 'cookie' },
        effects: [{
          kind: 'damage',
          amount: 2,
          target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        }],
        effectText:
          'Return 1 Cookie from your support area to your hand to deal 2 damage to the attacked Cookie.',
      },
    ],
    'BS6-061': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, supportToHand: 1, supportToHandType: 'cookie' },
        effects: [
          {
            kind: 'gain-hp',
            amount: 1,
            target: { side: 'self', min: 0, max: 1, maxRemainingHp: 5 },
          },
        ],
        effectText:
          'Return 1 Cookie from your support area to your hand to gain 1 HP.',
      },
    ],
    'BS6-036': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { yellow: 1 } },
        effects: [
          {
            kind: 'gain-hp',
            amount: 1,
            perBreakCard: { exactLevel: 3 },
            target: { side: 'self', min: 1, max: 1, sourceOnly: true },
          },
        ],
        effectText:
          'Use this Cookie as {Y}. This Cookie gains +1 HP for each LV.3 Cookie in your break area.',
      },
    ],
    'BS6-051': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { green: 1 } },
        effects: [
          {
            kind: 'hand-to-support',
            amount: 2,
            rested: false,
            optional: true,
            energyColor: 'green',
            condition: {
              kind: 'opponent-support-count-at-least',
              count: 3,
            },
          },
        ],
        effectText:
          'Use this Cookie as {G}. If your opponent has 3 or more support cards, place up to 2 {G} cards from your hand into your support area as active.',
      },
    ],
    'BS6-096': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { purple: 1 }, selfToTrash: true },
        effects: [
          {
            kind: 'trash-to-battle',
            amount: 1,
            exactLevel: 1,
            energyColor: 'purple',
            condition: {
              kind: 'battle-area-has-cookie-with-level',
              side: 'self',
              level: 3,
            },
          },
        ],
        effectText:
          'Use this Cookie as {P}. Place this Cookie in the trash, then play 1 {P} LV.1 Cookie from your trash.',
      },
    ],
    'BS6-065': [
      {
        kind: 'discard-hand',
        count: 1,
        condition: { kind: 'hand-count-at-least', count: 6 },
      },
    ],
    'BS6-072': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 2 },
        effects: [{ kind: 'draw-up-to', max: 2 }],
        effectText: 'Discard 2 cards to draw up to 2 cards.',
      },
    ],
    'BS6-074': [
      {
        kind: 'draw-up-to',
        max: 2,
        condition: { kind: 'hand-count-at-most', count: 5 },
      },
    ],
    'BS6-076': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 1 },
        effects: [{ kind: 'draw-up-to', max: 1 }],
        effectText: 'Discard 1 card to draw up to 1 card.',
      },
    ],
    // BS6-068／077 的「can be used as {B}」是攻擊後可選來源能量代價。
    'BS6-068': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { blue: 1 } },
        effects: [{
          kind: 'field-to-deck-bottom',
          target: { side: 'opponent', min: 0, max: 1, maxLevel: 1 },
          condition: { kind: 'hand-count-at-most', count: 5 },
        }],
        effectText:
          'Use this Cookie as {B}. If your hand has 5 or fewer cards, place up to 1 opponent LV.1 Cookie on the bottom of its deck.',
      },
    ],
    'BS6-077': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { blue: 1 } },
        effects: [{
          kind: 'gain-hp',
          amount: 1,
          target: { side: 'self', min: 1, max: 1, sourceOnly: true },
          condition: { kind: 'hand-count-at-most', count: 5 },
        }],
        effectText:
          'Use this Cookie as {B}. If your hand has 5 or fewer cards, it gains +1 HP.',
      },
    ],
    'BS6-079': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 1 },
        effects: [
          {
            kind: 'rest-support',
            side: 'opponent',
            amount: 3,
            activeOnly: true,
            optional: true,
          },
        ],
        effectText:
          "Discard 1 card. Select up to 3 cards in your opponent's support area. Rest those cards.",
      },
    ],
    'BS6-093': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { purple: 1 } },
        effects: [
          {
            kind: 'trash-to-battle',
            amount: 1,
            optional: true,
            energyColor: 'purple',
            maxHp: 2,
          },
        ],
        effectText:
          'Use this Cookie as {P}. Play up to 1 {P} Cookie with 2 or less HP from your trash.',
      },
    ],
    'BS6-095': [
      {
        kind: 'trash-to-battle',
        amount: 1,
        optional: true,
        energyColor: 'purple',
        maxHp: 2,
      },
    ],
    'BS6-102': [
      { kind: 'deck-to-trash', amount: 3, side: 'self' },
      { kind: 'deck-to-trash', amount: 3, side: 'opponent' },
    ],
    // BS7-015 Crushed Pepper Cookie：Then, if there is another 【Arena】
    // Cookie in your battle area, the attacked Cookie receives 2 damage.
    // 「another」必須排除攻擊來源；傷害沒有另行指定目標，因此鎖定本次
    // 攻擊的對象，沿用 attackTargetOnly 的攻擊後效果語意。
    'BS7-015': [
      {
        kind: 'damage',
        amount: 2,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: {
          kind: 'battle-area-has-keyword',
          side: 'self',
          keyword: 'arena',
          excludeSource: true,
        },
      },
    ],
    // BS7-018 Jalapeño Cookie：Then, if there is another 【Arena】 Cookie in
    // your battle area, select up to 1 opponent Cookie and deal 1 damage.
    'BS7-018': [
      {
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-keyword',
          side: 'self',
          keyword: 'arena',
          excludeSource: true,
        },
      },
    ],
    // BS7-019 Rye Cookie：Then, optionally use this Cookie as 1 red energy;
    // if another Arena Cookie exists, deal 1 damage to the attacked Cookie.
    'BS7-019': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { red: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
            condition: {
              kind: 'battle-area-has-keyword',
              side: 'self',
              keyword: 'arena',
              excludeSource: true,
            },
          },
        ],
        effectText:
          'Use this Cookie as {R}. If there is another Arena Cookie in your battle area, deal 1 damage to the attacked Cookie.',
      },
    ],
    // BS7-024 Ice Juggler Cookie：Then, <return 1 card from the top of your
    // Arena Cookie's HP to your hand.> deals 1 damage to the attacked Cookie.
    // The HP movement is an optional attack cost, not a generic HP effect;
    // keep the Arena selector on AbilityCost so the UI, AI and strict ledger
    // all enforce the same candidate boundary.
    'BS7-024': [
      {
        kind: 'optional-cost-attack',
        cost: { hpToHand: { amount: 1, keyword: 'arena' } },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
          },
        ],
        effectText:
          "Return 1 card from the top of your Arena Cookie's HP to your hand to deal 1 damage to the attacked Cookie.",
      },
    ],
    // BS7-026 Twisted Donut Cookie：Then, <place this Cookie in your break
    // area.> select up to 1 other Arena Cookie and give it +1 HP.
    'BS7-026': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, selfToBreakArea: true },
        effects: [
          {
            kind: 'gain-hp',
            amount: 1,
            target: { side: 'self', min: 0, max: 1, keyword: 'arena', excludeSource: true },
            condition: {
              kind: 'battle-area-has-keyword',
              side: 'self',
              keyword: 'arena',
              excludeSource: true,
            },
          },
        ],
        effectText:
          'Place this Cookie in your break area to give up to 1 other Arena Cookie +1 HP.',
      },
    ],
    // BS7-038 Clotted Cream Cookie：Then, 先將手牌 1 張 Cookie 放入休息區，
    // 再選擇至多 1 張 LV.1 黃色 Arena Cookie 返回手牌；第二段不得選回剛放入
    // 休息區的同一張卡。兩段拆成可互動的 attackEffects，讓 Browser 與 AI
    // 都能在第一段後重新取得正確的休息區候選。
    'BS7-038': [
      {
        kind: 'hand-to-break',
        amount: 1,
        thenEffects: [
          {
            kind: 'break-to-hand',
            amount: 1,
            energyColor: 'yellow',
            keyword: 'arena',
            minLevel: 1,
            maxLevel: 1,
            optional: true,
            excludePreviousHandToBreak: true,
          },
        ],
      },
    ],
    // BS7-039 Financier Cookie：攻擊後只在本回合有 Arena Cookie 進入休息區
    // 時，對手全體餅乾各受 1 點傷害。
    'BS7-039': [
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
        // 全體傷害仍需逐張選取；每張 Cookie 的 HP／FLIP／昏厥流程
        // 完成後，才進入下一個對手目標。
        sequential: true,
        target: { side: 'opponent', min: 1, max: 2 },
        condition: { kind: 'arena-cookie-placed-in-break-this-turn' },
      },
    ],
    // BS7-046 Green Tea Mousse Cookie：Then，從支援區登場至多 1 張 Arena
    // Cookie；支援區登場本身會開啟該卡的 On Play pending（若有）。
    'BS7-046': [
      { kind: 'support-to-battle', amount: 1, keyword: 'arena' },
    ],
    // BS7-059 Choco Drizzle Cookie：Then 的尖括號是可選攻擊代價；支付
    // 1 張支援卡後，將己方至多 1 張綠色 LV.2 以下餅乾以 active 放入支援區。
    'BS7-059': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, supportToTrash: 1 },
        effects: [
          {
            kind: 'battle-to-support',
            target: {
              side: 'self',
              min: 0,
              max: 1,
              energyColor: 'green',
              maxLevel: 2,
            },
            rested: false,
          },
        ],
        effectText:
          'Place 1 card from your support area into the trash to place up to 1 {G} LV.2 or lower Cookie from your battle area into your support area as active.',
      },
    ],
    // BS7-066 Princess Cookie：攻擊後可棄 2 張 Arena 手牌，對攻擊目標
    // 造成 1 點效果傷害。
    'BS7-066': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 2, discardHandKeyword: 'arena' },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
          },
        ],
        effectText: 'Discard 2 Arena cards to deal 1 damage to the attacked Cookie.',
      },
    ],
    // BS7-067 Dark Choco Cookie：攻擊後可棄 1 張 Arena 手牌，選對手
    // LV.2 以上餅乾造成 2 點效果傷害。
    'BS7-067': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, discardHand: 1, discardHandKeyword: 'arena' },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 0, max: 1, minLevel: 2 },
          },
        ],
        effectText: 'Discard 1 Arena card to deal 2 damage to up to 1 opponent LV.2 or higher Cookie.',
      },
    ],
    // BS7-073 Knight Cookie：只有手牌至多 3 張且攻擊目標為 LV.1 時，
    // 才對該攻擊目標造成 3 點效果傷害。
    'BS7-073': [
      {
        kind: 'damage',
        amount: 3,
        target: { side: 'opponent', min: 1, max: 1, attackTargetOnly: true },
        condition: {
          kind: 'all-of',
          conditions: [
            { kind: 'hand-count-at-most', count: 3 },
            { kind: 'attack-target-level-equals', level: 1 },
          ],
        },
      },
    ],
    // BS7-070 Raspberry Mousse Cookie：將己方另一張藍色 LV.2 以下
    // Arena Cookie 放到牌庫底，再抽最多 1 張。
    'BS7-070': [
      {
        kind: 'field-to-deck-bottom',
        target: {
          side: 'self',
          min: 1,
          max: 1,
          maxLevel: 2,
          energyColor: 'blue',
          keyword: 'arena',
          excludeSource: true,
        },
      },
      { kind: 'draw-up-to', max: 1 },
    ],
    // BS7-082 Red Pepper Cookie：至少棄 1 張手牌；若棄完後手牌只剩
    // 1 張以下，對手戰鬥區所有餅乾各受 1 傷害。
    'BS7-082': [
      { kind: 'discard-hand', count: 1, atLeast: true },
      {
        kind: 'damage-all',
        amount: 1,
        side: 'opponent',
        // 官方「all of your opponent's Cookies」仍按目標逐張結算，
        // 不可把兩張餅乾合併成一次批次傷害。
        sequential: true,
        target: { side: 'opponent', min: 1, max: 2 },
        condition: { kind: 'hand-count-at-most', count: 1 },
      },
    ],
    // BS7-088 Camellia Cookie：可支付 1 紫色能量後，若棄牌區有至少
    // 7 張 Arena 卡，對手至多 1 張餅乾受 2 傷害。
    'BS7-088': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: { purple: 1 } },
        effects: [
          {
            kind: 'damage',
            amount: 2,
            target: { side: 'opponent', min: 0, max: 1 },
            condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 7 },
          },
        ],
        effectText:
          'Use this Cookie as {P}. If there are 7 Arena cards or more in your trash, deal 2 damage to up to 1 opponent Cookie.',
      },
    ],
    // BS7-089 Latte Cookie：對手手牌至少 6 張時，隨機棄置對手 2 張手牌。
    'BS7-089': [
      {
        kind: 'opponent-random-discard',
        count: 2,
        condition: { kind: 'opponent-hand-count-at-least', count: 6 },
      },
    ],
    // BS7-091 Gelato Trio Cookie：將牌庫頂最多 3 張直接置入棄牌區。
    'BS7-091': [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
    // BS7-095 Almond Cookie：自己的棄牌區有至少 7 張 Arena 卡時抽最多 1 張。
    'BS7-095': [
      {
        kind: 'draw-up-to',
        max: 1,
        condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 7 },
      },
    ],
    // BS7-097 Eclair Cookie：自己的棄牌區有至少 7 張 Arena 卡時，
    // 本餅乾直到對手回合結束「受到的」攻擊傷害 -1。英文官方勘誤已將
    // 舊版 deals -1 修正為 receives -1，不能誤接成降低自身攻擊力。
    'BS7-097': [
      {
        kind: 'modify-damage-received',
        amount: -1,
        duration: 'opponent-next-turn',
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 7 },
      },
    ],
    // BS7-098 Milk Cookie：自己的棄牌區有至少 7 張 Arena 卡時自身 +1 HP。
    'BS7-098': [
      {
        kind: 'gain-hp',
        amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 7 },
      },
    ],
    // BS7-101 Purple Yam Cookie：自己的棄牌區有至少 7 張 Arena 卡時，
    // 將對手至多 1 張場景卡置入棄牌區。
    'BS7-101': [
      {
        kind: 'field-to-trash',
        target: { side: 'opponent', min: 0, max: 1 },
        stageOnly: true,
        allowStage: true,
        condition: { kind: 'trash-keyword-count-at-least', keyword: 'arena', count: 7 },
      } satisfies CardEffect as CardEffect,
    ],
    // BS7-102 Kohlrabi Cookie：支付 1 紫色能量並將 5 張未 FLIP 的
    // Arena 棄牌洗回牌庫後，對手至多 1 張餅乾受 1 傷害。
    'BS7-102': [
      {
        kind: 'optional-cost-attack',
        cost: {
          energy: { purple: 1 },
          trashToDeck: { count: 5, keyword: 'arena', excludeFlip: true },
        },
        effects: [
          {
            kind: 'damage',
            amount: 1,
            target: { side: 'opponent', min: 0, max: 1 },
          },
        ],
        effectText:
          'Use this Cookie as {P}. Return 5 Arena cards without FLIP from your trash to your deck to deal 1 damage to up to 1 opponent Cookie.',
      },
    ],
    // BS7-103 Parfaedia Principal：將自己的棄牌區最多 1 張 LV.1
    // Arena Cookie 返回手牌。
    'BS7-103': [
      {
        kind: 'trash-to-hand',
        max: 1,
        maxLevel: 1,
        keyword: 'arena',
      },
    ],
    // BS9-050 Wind Archer Cookie：Arrow of Darkness 的 Then 可支付兩張
    // 自己支援區卡進入棄牌區，支付後讓所有對手餅乾各受 1 傷害。
    // damage-all 保留 sequential，讓正式 UI／AI 逐一確認每個對手目標。
    'BS9-050': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, supportToTrash: 2 },
        effects: [{
          kind: 'damage-all',
          amount: 1,
          side: 'opponent',
          sequential: true,
          target: { side: 'opponent', min: 1, max: 2 },
        }],
        effectText:
          "Then, <place 2 cards from your support area into your trash.> All of your opponent's Cookies receive 1 damage.",
      },
    ],
    // BS9-055 Shadow Milk Cookie EXTRA：攻擊後可返回一張支援卡支付代價，
    // 再讓對手至多一張 Cookie 受 1 傷害。
    'BS9-055': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, supportToHand: 1 },
        effects: [{
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
        }],
        effectText:
          "Then, <return 1 card from your support area to your hand.> Select up to 1 of your opponent's Cookies. That Cookie receives 1 damage.",
      },
    ],
    // BS9-059 Fairy Cookie：攻擊後以自身及兩張支援卡進棄牌區為可略過
    // 的代價，支付後抽最多兩張牌。
    'BS9-059': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, selfToTrash: true, supportToTrash: 2 },
        effects: [{ kind: 'draw-up-to', max: 2 }],
        effectText:
          'Then, <place this Cookie and 2 cards from your support area into your trash.> Draw up to 2 cards from your deck.',
      },
    ],
    // BS9-060 Elder Faerie Cookie：支援區至少六張時，攻擊後可使對手一張
    // Cookie 受 1 傷害。
    'BS9-060': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: { kind: 'opponent-support-count-at-least', count: 6 },
    }],
    // BS10-006 Blueberry Cookie：主攻擊結算後，若對手本回合曾有 Cookie
    // 昏厥，選至多 1 張對手 Cookie 追加 1 傷害。
    'BS10-006': [{
      kind: 'damage',
      amount: 1,
      target: { side: 'opponent', min: 0, max: 1 },
      condition: {
        kind: 'cookies-fainted-this-turn-at-least',
        side: 'opponent',
        count: 1,
      },
    }],
    // BS11-067 Black Raisin Cookie：攻擊後支付 1B，先把來源 Cookie
    // 放牌庫底，再抽 1 張並把 1 張手牌放牌庫頂；兩個後續動作保留在
    // 同一個 Then 佇列，確保抽牌先於手牌置頂。
    'BS11-067': [{
      kind: 'optional-cost-attack',
      cost: { energy: { blue: 1 }, discardHand: 0, selfToDeckBottom: true },
      effects: [
        { kind: 'draw', amount: 1 },
        { kind: 'discard-hand', count: 1, destination: 'deck-top' },
      ],
      effectText:
        'Then, <{B}> <place this Cookie on the bottom of your deck.> Draw 1 card from your deck and place 1 card from your hand on the top of your deck.',
    }],
    // BS11-070 Pure Vanilla Cookie：攻擊後以 1N 二選一，將另一張 LV.2
    // 以下己方 Cookie 放牌庫頂或底；來源攻擊 Cookie 不能被當成「other」。
    'BS11-070': [{
      kind: 'optional-cost-attack',
      resolution: 'attack',
      cost: { energy: { neutral: 1 }, discardHand: 0 },
      effects: [{
        kind: 'choose-one',
        modes: [
          {
            label: 'Place up to 1 other Cookie that is LV.2 or lower on the top of your deck.',
            effects: [{
              kind: 'battle-to-deck-top',
              target: {
                side: 'self',
                min: 0,
                max: 1,
                maxLevel: 2,
                excludeSource: true,
              },
            }],
          },
          {
            label: 'Place up to 1 other Cookie that is LV.2 or lower on the bottom of your deck.',
            effects: [{
              kind: 'field-to-deck-bottom',
              target: {
                side: 'self',
                min: 0,
                max: 1,
                maxLevel: 2,
                excludeSource: true,
              },
              battleSide: 'self',
            }],
          },
        ],
      }],
      effectText: 'Then, <{N}> place up to 1 other Cookie that is LV.2 or lower from your battle area on the top or bottom of your deck.',
    }],
    // BS11-071 Shadow Milk Cookie：支付 1N 與 1 張手牌後，必須從 EXTRA
    // Deck 選 1 張同名卡放入棄牌區，再選擇發動其 On Play 或 Activate。
    // 外層 Then 仍可整段略過；一旦付款，EXTRA 選擇本身不可略過。
    'BS11-071': [{
      kind: 'optional-cost-attack',
      resolution: 'attack',
      cost: { energy: { neutral: 1 }, discardHand: 1 },
      effects: [{
        kind: 'choose-one',
        modes: [
          {
            label: 'Activate the Shadow Milk Cookie Extra Deck Cookie On Play skill.',
            effects: [{
              kind: 'activate-extra-deck-skill',
              cardName: 'Shadow Milk Cookie',
              skillTrigger: 'on-play',
              optional: false,
            }],
          },
          {
            label: 'Activate the Shadow Milk Cookie Extra Deck Cookie Activate skill.',
            effects: [{
              kind: 'activate-extra-deck-skill',
              cardName: 'Shadow Milk Cookie',
              skillTrigger: 'activate',
              optional: false,
            }],
          },
        ],
      }],
      effectText: "Then, <{N}> <discard 1 card.> Place 1 [Shadow Milk Cookie] from your Extra Deck into your trash. Activate that Cookie's 【On Play】 or 【Activate】.",
    }],
    // BS11-078 Caramel Arrow Cookie：棄牌區至少 15 張後才可支付 1P，
    // 再將所選對手 Cookie 最上方 1 張 HP 放入該玩家的棄牌區。
    'BS11-078': [{
      kind: 'optional-cost-attack',
      cost: { energy: { purple: 1 }, discardHand: 0 },
      effects: [{
        kind: 'hp-to-trash',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'trash-count-at-least', count: 15 },
      }],
      effectText: "Then, if there are 15 cards or more in your trash, <{P}> select up to 1 of your opponent's Cookies. Place 1 card from the top of that Cookie's HP into your opponent's trash.",
    }],
    // BS9-062 Carameleon Cookie：攻擊後必須將兩張支援卡送入棄牌區。
    'BS9-062': [{ kind: 'support-to-trash', amount: 2 }],
    // BS9-065 Pure Vanilla Cookie：攻擊後支付兩張支援卡，再讓己方至多
    // 一張 Cookie 增加 1 HP。
    'BS9-065': [
      {
        kind: 'optional-cost-attack',
        cost: { energy: {}, supportToTrash: 2 },
        effects: [{
          kind: 'gain-hp',
          amount: 1,
          target: { side: 'self', min: 0, max: 1 },
        }],
        effectText:
          'Then, <place 2 cards from your support area into your trash.> Select up to 1 of your Cookies. That Cookie gains +1 HP.',
      },
    ],
    // BS9-075 Ice Juggler Cookie：攻擊後可將己方 LV.2 以下 Cookie 放牌庫頂
    // 或底；兩個模式共用同一個精確目標 selector。
    'BS9-075': [{
      kind: 'choose-one',
      modes: [
        { label: 'Place up to 1 LV.2 or lower Cookie on the top of your deck.', effects: [{ kind: 'battle-to-deck-top', target: { side: 'self', min: 0, max: 1, maxLevel: 2 } }] },
        { label: 'Place up to 1 LV.2 or lower Cookie on the bottom of your deck.', effects: [{ kind: 'field-to-deck-bottom', target: { side: 'self', min: 0, max: 1, maxLevel: 2 }, battleSide: 'self' }] },
      ],
    }],
    // BS9-076 Banana Cookie：手牌不超過 2 張時可將自身放牌庫底。
    'BS9-076': [{
      kind: 'field-to-deck-bottom',
      target: { side: 'self', min: 0, max: 1, sourceOnly: true },
      battleSide: 'self',
      condition: { kind: 'hand-count-at-most', count: 2 },
    }],
    // BS9-077 Black Raisin Cookie：攻擊後自身牌庫頂／底二選一。
    'BS9-077': [{
      kind: 'choose-one',
      modes: [
        { label: 'Place this Cookie on the top of your deck.', effects: [{ kind: 'battle-to-deck-top', target: { side: 'self', min: 1, max: 1, sourceOnly: true } }] },
        { label: 'Place this Cookie on the bottom of your deck.', effects: [{ kind: 'field-to-deck-bottom', target: { side: 'self', min: 1, max: 1, sourceOnly: true }, battleSide: 'self' }] },
      ],
    }],
    // BS9-078 Pure Vanilla Cookie：手牌至多 5 張時抽 2。
    'BS9-078': [{ kind: 'draw-up-to', max: 2, condition: { kind: 'hand-count-at-most', count: 5 } }],
    // BS9-079 Shadow Milk Cookie：揭示 Extra Deck 同名卡並啟動其攻擊效果；
    // @3 的卡文沒有 Then，依 cardNumber 逐卡保留無攻擊後效果。
    'BS9-079': [{ kind: 'activate-extra-deck-attack', cardName: 'Shadow Milk Cookie', optional: true }],
    // BS9-088 Pure Vanilla Cookie EXTRA：攻擊後可由支援區支付 1 藍色能量，
    // 再選至多 1 張己方 Cookie 增加 1 HP。
    'BS9-088': [{
      kind: 'optional-cost-attack',
      cost: { energy: { blue: 1 }, discardHand: 0 },
      effectText: 'Then, <can be used as {B}.> Select up to 1 of your Cookies. That Cookie gains +1 HP.',
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1 } }],
    }],
    // ST9-012 White Pearl Cookie: the printed Then is an optional 1B Support
    // Area payment; the following opponent damage clause only applies when a
    // Sea Fairy Cookie is in its controller's battle area.
    'ST9-012': [{
      kind: 'optional-cost-attack',
      resolution: 'ability',
      cost: { energy: { blue: 1 }, discardHand: 0 },
      effectText: "Then, <can be used as {B}.> If [Sea Fairy Cookie] is in your battle area, select up to 1 of your opponent's Cookies. That Cookie receives 1 damage.",
      effects: [{
        kind: 'damage',
        amount: 1,
        target: { side: 'opponent', min: 0, max: 1 },
        condition: {
          kind: 'battle-area-has-named-cookie',
          side: 'self',
          name: 'Sea Fairy Cookie',
        },
      }],
    }],
    // BS9-089 Pure Vanilla Cookie：先把己方 LV.1 Cookie 放牌庫底，再由來源
    // Cookie 補 1 HP；若無可選目標，整段 up-to 略過。
    'BS9-089': [
      { kind: 'field-to-deck-bottom', target: { side: 'self', min: 0, max: 1, maxLevel: 1 }, battleSide: 'self' },
      { kind: 'gain-hp', amount: 1, target: { side: 'self', min: 1, max: 1, sourceOnly: true } },
    ],
    // BS9-097 Dark Cacao Cookie：對手棄牌至少 20 張時追加 1 傷害。
    'BS9-097': [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 }, condition: { kind: 'opponent-trash-count-at-least', count: 20 } }],
    // BS9-100 Black Sapphire Cookie：攻擊後雙方各磨牌庫頂 3。
    'BS9-100': [
      { kind: 'deck-to-trash', amount: 3, side: 'self' },
      { kind: 'deck-to-trash', amount: 3, side: 'opponent' },
    ],
    // BS9-102 Shadow Milk Cookie EXTRA：對手棄牌至少 20 張時追加 1 傷害。
    'BS9-102': [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 }, condition: { kind: 'opponent-trash-count-at-least', count: 20 } }],
    // BS9-115 的 Then 屬 Item，不會落入攻擊效果；BS9-117 的額外攻擊力
    // 也由 Trap map 綁定同一目標。
  }

  if (exactAttackEffects[card.cardNumber]) {
    return exactAttackEffects[card.cardNumber]
  }

  if (exactAttackEffects[cardKey]) {
    return exactAttackEffects[cardKey]
  }

  if (P_EXACT_ATTACK_EFFECTS[card.cardNumber]) {
    return P_EXACT_ATTACK_EFFECTS[card.cardNumber]
  }

  if (P_EXACT_ATTACK_EFFECTS[cardKey]) {
    return P_EXACT_ATTACK_EFFECTS[cardKey]
  }

  if (!/\bThen\b/i.test(card.attackText)) {
    return undefined
  }

  return exactAttackEffects[cardKey]
}

export const convertOfficialFlipAbility = (
  card: OfficialCardRecord,
): FlipAbility | undefined => {
  const flipText = card.flipText ?? card.skill.text
  // 官方資料也會把帶有 FLIP 能力的餅乾記成 COOKIE（例如 BS5-073/074）。
  // 是否能翻面應以 FLIP 文案判斷，不能只看 card.type。
  const hasFlipRecord =
    card.type === 'flip' ||
    (card.type === 'cookie' && Boolean(card.flipText?.trim()))
  if (!hasFlipRecord || !flipText) {
    return undefined
  }

  const cardKey = card.cardNumber.includes('@')
    ? card.baseCardNumber || card.cardNumber.split('@')[0]
    : card.cardNumber

  // 官方 BS4-032@1 異圖的 card_flip 欄位只重複攻擊名稱；依官方卡圖補回
  // 與同卡基礎版本一致的抽牌效果。
  if (
    card.cardNumber === 'BS4-032@1' &&
    /^<\{Y\}\{Y\}>\s*Creamcraft Magic!\s*$/i.test(flipText.trim())
  ) {
    return {
      text: 'Draw up to 1 card from your deck.',
      cost: parseAbilityCost(flipText),
      effects: [{ kind: 'draw-up-to', max: 1 }],
    }
  }

  if (/^Return this Cookie to your hand\.$/i.test(flipText.trim())) return {
    text: flipText, cost: { energy: {}, discardHand: 0 }, effects: [{ kind: 'flip-to-hand' }],
  }

  const exactFlipEffects: Partial<Record<string, {
    effects: CardEffect[]
    cost?: AbilityCost
    handCostDestination?: 'deck-bottom'
    attachedHpBonus?: number
    attachedHpAlternateTarget?: EffectTargetSelector
  }>> = {
    'BS12-100': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, keyword: 'arena', hasSpecialPlay: true }],
    },
    'BS12-078': {
      cost: { energy: {}, discardHand: 1, discardHandColor: 'purple', discardHandKeyword: 'arena' },
      effects: [{ kind: 'opponent-discard-hand', count: 2,
        condition: { kind: 'opponent-hand-count-at-least', count: 5 } }],
    },
    'BS12-095': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    },
    'BS12-096': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 2, condition: { kind: 'all-of', conditions: [
        { kind: 'hand-count-at-most', count: 5 },
        { kind: 'battle-area-has-color', side: 'self', color: 'black', keyword: 'arena' },
      ] } }],
    },
    'BS12-098': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'gain-hp', amount: 1,
        target: { side: 'self', min: 1, max: 1, sourceOnly: true, minLevel: 2 },
        condition: { kind: 'battle-area-has-color', side: 'self', color: 'black', keyword: 'arena' } }],
    },
    'BS12-060': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    },
    'BS12-058': {
      cost: { energy: {}, discardHand: 1, discardHandKeyword: 'arena' },
      handCostDestination: 'deck-bottom',
      effects: [{ kind: 'draw-up-to', max: 2 }],
    },
    'BS12-002': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    },
    'BS12-022': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    },
    'BS12-042': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    },
    'BS12-080': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 1, keyword: 'arena' } }],
    },
    'BS12-043': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'rest-support', side: 'opponent', amount: 1, optional: true,
        condition: { kind: 'support-count-at-least', count: 5, energyColor: 'green', keyword: 'arena' } }],
    },
    'BS12-020': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'gain-hp', amount: 1, target: { side: 'self', min: 0, max: 2 },
        condition: { kind: 'break-area-card-count-at-least', side: 'self', count: 4, keyword: 'arena' } }],
    },
    'BS12-004': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'damage', amount: 1, target: { side: 'opponent', min: 0, max: 1 },
        condition: { kind: 'battle-area-cookie-count', side: 'self', count: 2, energyColor: 'red', keyword: 'arena' } }],
    },
    // BS9-001 Icicle Yeti Cookie: the selected Cookie receives less effect
    // damage for the rest of this turn.  Keep this separate from the attack
    // damage modifiers used by cards such as BS7-097.
    'BS9-001': {
      effects: [
        {
          kind: 'modify-damage-received',
          amount: -2,
          duration: 'this-turn',
          damageType: 'effect',
          target: { side: 'self', min: 0, max: 1 },
        },
      ],
    },
    // BS9-029 Caramel Choux Cookie：FLIP 卡本身只提供效果文字，實際搬移
    // 必須由玩家依序選「供牌」再選「接收牌」。兩個 target selector 都是
    // 己方 Cookie，且各要求一張，resolver 會拒絕同一張重複選取。
    'BS9-029': {
      cost: { energy: {}, discardHand: 0 },
      effects: [
        {
          kind: 'transfer-hp',
          amount: 1,
          direction: 'to-source',
          // 「最多 1 張」可以整段略過；供牌與接收牌必須成對選取，
          // 因此每個 selector 都允許 0～1，resolver 再禁止只提交其中一張。
          target: { side: 'self', min: 0, max: 1 },
          receiverTarget: { side: 'self', min: 0, max: 1 },
        },
      ],
    },
    // BS9-031 Alchemist Cookie：FLIP 發動時先支付棄 1 張手牌，
    // 再選擇己方 LV.3 餅乾補 1 張 HP。Then 的抽牌只在該 FLIP 由來源玩家
    // 自己回合啟動時成立；它不是附著餅乾的 sourceOnly HP 增益，也不能在
    // 對手回合把抽牌條件降級成無條件效果。
    'BS9-031': {
      cost: { energy: {}, discardHand: 1 },
      effects: [
        {
          kind: 'gain-hp',
          amount: 1,
          target: { side: 'self', min: 1, max: 1, minLevel: 3 },
        },
        {
          kind: 'draw-up-to',
          max: 1,
          condition: { kind: 'activated-during-your-turn' },
        },
      ],
    },
    // BS9-032 Yoga Cookie：先抽最多 1 張牌；只有這張 FLIP 在其持有者
    // 自己的回合被發動時，才可將己方至多 1 張休息中的 Cookie 設為活躍。
    // 兩段必須保留原印刷順序，抽牌選 0 仍可接續 Then 的選填目標。
    'BS9-032': {
      cost: { energy: {}, discardHand: 0 },
      effects: [
        { kind: 'draw-up-to', max: 1 },
        {
          kind: 'set-cookie-active',
          target: { side: 'self', min: 0, max: 1, restedOnly: true },
          condition: { kind: 'activated-during-your-turn' },
        },
      ],
    },
    // BS9-041 Pistachio Cookie：先抽最多 1 張牌；只有這張 FLIP 在其
    // 持有者自己的回合被發動時，才接續選對手 0～1 張 Cookie 造成 1 傷害。
    // 兩段保留在同一個 effects 陣列，resolveFlip 會在抽牌決策後以
    // pendingDrawUpTo.afterEffects 續接第二段，並於續接時重新檢查回合條件。
    'BS9-041': {
      cost: { energy: {}, discardHand: 0 },
      effects: [
        { kind: 'draw-up-to', max: 1 },
        {
          kind: 'damage',
          amount: 1,
          target: { side: 'opponent', min: 0, max: 1 },
          condition: { kind: 'activated-during-your-turn' },
        },
      ],
    },
    // BS9-042 Financier Cookie：支付 1 張手牌後，僅在這張 FLIP 實際翻開時
    // 讓原附著 Cookie 補 1 張 HP。
    'BS9-042': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS9-005 Macaron Cookie：支付一張手牌後，讓附著餅乾增加一張 HP。
    // 附著對象由 FLIP 結算器依實際 HP 堆處理，不能把來源卡自身當成目標。
    'BS9-005': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS9-025 Mala Sauce Cookie：在持有者自己的回合，這次附著 HP 的
    // +1 可改給「另一隻自己的 Cookie」；玩家不選時仍由原附著餅乾取得。
    // 這是專案採用的效果語義，選擇器只描述受益者，不會移動或重新附著
    // 翻開的 FLIP 卡本身。
    'BS9-025': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
      attachedHpAlternateTarget: {
        side: 'self',
        min: 0,
        max: 1,
        excludeSource: true,
      },
    },
    // BS9-007 Cherry Blossom Cookie：沒有額外代價，翻開後抽至多一張。
    'BS9-007': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS9-071 Candy Diver Cookie：FLIP 抽最多 1 張。
    'BS9-071': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS9-084 Capsaicin Cookie：棄 1 後，原附著餅乾補 1 HP。
    'BS9-084': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS9-085 Captain Caviar Cookie：抽 2，再選 2 張手牌放牌庫頂（保留
    // 任意順序的牌庫頂／底分流 UI；每張選定手牌都必須明確指定去向。
    'BS9-085': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to-then-discard', max: 2, discardCount: 2, handDestination: 'deck-top-or-bottom' }],
    },
    // BS9-104 Prophet Cookie：FLIP 抽最多 1 張。
    'BS9-104': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS9-110 Crunchy Chip Cookie：與 BS9-084 相同的附著 +1 HP 效果。
    'BS9-110': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS9-113 Prune Juice Cookie：棄牌至少 15 張才可棄 1 並回收 Cookie。
    'BS9-113': {
      cost: { energy: {}, discardHand: 1 },
      effects: [{ kind: 'trash-to-hand', max: 1, cookieOnly: true, condition: { kind: 'trash-count-at-least', count: 15 } }],
    },
    'P-024': {
      cost: { energy: {}, discardHand: 1 },
      effects: [
        {
          kind: 'gain-hp',
          amount: 1,
          target: { side: 'self', min: 1, max: 1, sourceOnly: true },
        },
      ],
    },
    // BS5-004 Lollipop Cookie／BS5-041 Firecracker Cookie／BS5-082 Ion Cookie
    // Robot／BS5-095 Mint Wafer Cookie：「The Cookie with this card attached
    // for HP gains +1 HP.」由 resolveFlip 在翻開並支付代價後，替原附著餅乾
    // 補入1張HP卡。保留 attachedHpBonus 欄位相容既有資料；未翻開時不加HP。
    // 代價 <Discard 1 card.> 由 parseAbilityCost 解析。
    'BS5-004': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS5-046': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS5-009': {
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    'BS5-041': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS5-082': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS5-095': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS6-006': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS6-009': {
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    'BS6-027': {
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    'BS6-037': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS6-046': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS6-056': {
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    'BS6-067': {
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    'BS6-069': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS6-103': {
      effects: [],
      attachedHpBonus: 1,
    },
    'BS6-104': {
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS11-019 Potato Salad Cookie：棄 1 張手牌後，讓原附著餅乾補 1 張 HP。
    'BS11-019': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS11-039 Rosemary Cookie：FLIP 支付棄 1 張手牌，讓原附著餅乾
    // 增加 1 張 HP。
    'BS11-039': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS11-040 Melon Bun Cookie：GREEN FLIP 無額外代價，抽最多 1 張牌。
    'BS11-040': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS11-093／096／101：棄 1 張手牌後，原附著 Cookie 增加 1 張 HP。
    'BS11-093': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    'BS11-096': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    'BS11-101': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS11-100 Agar Agar Cookie：FLIP 無額外代價，抽最多 1 張牌。
    'BS11-100': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS11-095 Matcha Cookie：與 BS11-100 共用無額外代價、抽最多 1 張牌。
    'BS11-095': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS11-020 Royal Margarine Cookie：無額外代價，抽最多 1 張牌。
    'BS11-020': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS11-057 Custard Cookie III：FLIP 無額外代價，抽最多 1 張。
    'BS11-057': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{ kind: 'draw-up-to', max: 1 }],
    },
    // BS11-059 Seltzer Cookie：FLIP 棄 1 張手牌後，由翻開的 FLIP
    // 讓原附著 Cookie 增加 1 張 HP。
    'BS11-059': {
      cost: { energy: {}, discardHand: 1 },
      effects: [],
      attachedHpBonus: 1,
    },
    // BS7-002 Red Osmanthus Cookie：只有己方戰鬥區存在紅色【Arena】Cookie
    // 時，且這張 FLIP 所附著的受傷餅乾為 LV.2 以上，才從牌庫補 1 張 HP。
    // 這是翻開時的一次性條件式 gain-hp，不是 attachedHpBonus 的持續加成。
    'BS7-002': {
      effects: [
        {
          kind: 'gain-hp',
          amount: 1,
          target: {
            side: 'self',
            min: 1,
            max: 1,
            sourceOnly: true,
            minLevel: 2,
          },
          condition: {
            kind: 'battle-area-has-color',
            side: 'self',
            color: 'red',
            keyword: 'arena',
          },
        },
      ],
    },
    // BS7-025 Golden Osmanthus Cookie：與 BS7-002 同樣是附著卡翻開時的
    // 一次性 +1 HP，但條件改為己方戰鬥區存在黃色【Arena】Cookie。
    'BS7-025': {
      effects: [
        {
          kind: 'gain-hp',
          amount: 1,
          target: {
            side: 'self',
            min: 1,
            max: 1,
            sourceOnly: true,
            minLevel: 2,
          },
          condition: {
            kind: 'battle-area-has-color',
            side: 'self',
            color: 'yellow',
            keyword: 'arena',
          },
        },
      ],
    },
    // BS7-030 Rainbow Sherbet Cookie：手牌至多 5 張且己方有黃色【Arena】
    // Cookie 時，FLIP 翻開後從牌庫抽最多 2 張。
    'BS7-030': {
      effects: [
        {
          kind: 'draw-up-to',
          max: 2,
          condition: {
            kind: 'all-of',
            conditions: [
              { kind: 'hand-count-at-most', count: 5 },
              {
                kind: 'battle-area-has-color',
                side: 'self',
                color: 'yellow',
                keyword: 'arena',
              },
            ],
          },
        },
      ],
    },
    // BS7-056 Sting Durian Cookie：有綠色 Arena Cookie 時，附著目標若為
    // LV.2 以上，翻開效果使其增加 1 HP。
    'BS7-056': {
      effects: [
        {
          kind: 'gain-hp',
          amount: 1,
          target: {
            side: 'self',
            min: 1,
            max: 1,
            sourceOnly: true,
            minLevel: 2,
          },
          condition: {
            kind: 'battle-area-has-color',
            side: 'self',
            color: 'green',
            keyword: 'arena',
          },
        },
      ],
    },
    // BS7-062 Plantain Cookie：手牌至多 5 張且有綠色 Arena Cookie 時抽最多 2 張。
    'BS7-062': {
      effects: [
        {
          kind: 'draw-up-to',
          max: 2,
          condition: {
            kind: 'all-of',
            conditions: [
              { kind: 'hand-count-at-most', count: 5 },
              {
                kind: 'battle-area-has-color',
                side: 'self',
                color: 'green',
                keyword: 'arena',
              },
            ],
          },
        },
      ],
    },
    // BS7-072 Ice Mint Cookie：手牌至多 5 張且有藍色 Arena Cookie 時抽最多 2 張。
    'BS7-072': {
      effects: [
        {
          kind: 'draw-up-to',
          max: 2,
          condition: {
            kind: 'all-of',
            conditions: [
              { kind: 'hand-count-at-most', count: 5 },
              {
                kind: 'battle-area-has-color',
                side: 'self',
                color: 'blue',
                keyword: 'arena',
              },
            ],
          },
        },
      ],
    },
    // BS7-078 Frostrock Cookie：有藍色 Arena Cookie 時，LV.2 以上的
    // 附著目標增加 1 HP。
    'BS7-078': {
      effects: [
        {
          kind: 'gain-hp',
          amount: 1,
          target: {
            side: 'self',
            min: 1,
            max: 1,
            sourceOnly: true,
            minLevel: 2,
          },
          condition: {
            kind: 'battle-area-has-color',
            side: 'self',
            color: 'blue',
            keyword: 'arena',
          },
        },
      ],
    },
    // BS7-096 Espresso Cookie：有紫色 Arena Cookie 時，LV.2 以上附著
    // 餅乾增加 1 HP。
    'BS7-096': {
      effects: [
        {
          kind: 'gain-hp',
          amount: 1,
          target: {
            side: 'self',
            min: 1,
            max: 1,
            sourceOnly: true,
            minLevel: 2,
          },
          condition: {
            kind: 'battle-area-has-color',
            side: 'self',
            color: 'purple',
            keyword: 'arena',
          },
        },
      ],
    },
    // BS7-100 Witchberry Cookie：手牌至多 5 張且有紫色 Arena Cookie
    // 時，翻開後抽最多 2 張。
    'BS7-100': {
      effects: [
        {
          kind: 'draw-up-to',
          max: 2,
          condition: {
            kind: 'all-of',
            conditions: [
              { kind: 'hand-count-at-most', count: 5 },
              {
                kind: 'battle-area-has-color',
                side: 'self',
                color: 'purple',
                keyword: 'arena',
              },
            ],
          },
        },
      ],
    },
    // BS7-011 Yoga Cookie：翻開時同時檢查手牌至多 5 張，以及己方戰鬥區
    // 存在紅色【Arena】Cookie，成立後最多抽 2 張；兩個條件不可被 generic
    // parser 拆掉或遺漏，必須由同一個 all-of condition 綁在 draw-up-to 上。
    'BS7-011': {
      effects: [
        {
          kind: 'draw-up-to',
          max: 2,
          condition: {
            kind: 'all-of',
            conditions: [
              { kind: 'hand-count-at-most', count: 5 },
              {
                kind: 'battle-area-has-color',
                side: 'self',
                color: 'red',
                keyword: 'arena',
              },
            ],
          },
        },
      ],
    },
    'BS1-040': {
      effects: [
        {
          kind: 'gain-hp',
          amount: 2,
          target: { side: 'self', min: 1, max: 1, sourceOnly: true },
          condition: { kind: 'break-level-at-least', level: 6 },
        },
      ],
    },
    'BS2-034': {
      effects: [
        {
          kind: 'draw-up-to',
          max: 2,
          condition: { kind: 'break-level-at-least', level: 4 },
        },
      ],
    },
    'BS2-063': {
      effects: [
        {
          kind: 'field-to-trash',
          target: { side: 'opponent', min: 0, max: 1, maxLevel: 2 },
          allowStage: true,
          autoSelect: true,
          condition: { kind: 'break-level-at-least', level: 3 },
        } satisfies CardEffect as CardEffect,
      ],
    },
    'BS1-067': {
      effects: [
        {
          kind: 'flip-to-support',
          rested: true,
          condition: { kind: 'support-count-at-least', count: 4 },
        } satisfies CardEffect as CardEffect,
      ],
    },
    // 跟 BS3-083 的技能是同一種機制，見 exactStarterEffects 裡的註解。
    'BS4-072': {
      effects: [
        { kind: 'inspect-deck', lookCount: 3, pickCount: 0, restDestination: 'top' },
      ],
    },
    'BS4-057': {
      effects: [
        {
          kind: 'flip-to-support',
          rested: true,
          condition: { kind: 'break-level-at-least', level: 6 },
        },
      ],
    },
    'BS4-031': {
      effects: [
        {
          kind: 'break-to-hand',
          amount: 1,
          minLevel: 1,
          maxLevel: 1,
          optional: true,
        },
        {
          kind: 'flip-to-break',
          condition: { kind: 'break-level-at-least', level: 5 },
        },
      ],
    },
    // 中文卡面「從自己或對手的牌庫頂」跟 BS4-099 是同一種「自選磨誰的牌庫」，
    // 一樣用 choose-one 表達。
    'BS4-102': {
      effects: [
        {
          kind: 'choose-one',
          modes: [
            {
              label: '磨自己牌庫',
              effects: [{ kind: 'deck-to-trash', amount: 3, side: 'self' }],
            },
            {
              label: '磨對方牌庫',
              effects: [{ kind: 'deck-to-trash', amount: 3, side: 'opponent' }],
            },
          ],
        },
      ],
    },
    // BS9-053 Cream Ferret Cookie：返回至多三張支援卡後，從手牌放入
    // 同樣張數的綠色卡牌並以休息狀態進支援區；Then 的數量依前段實際
    // 選取數量傳遞，不能固定成三張。
    'BS9-053': {
      cost: { energy: {}, discardHand: 0 },
      effects: [{
        kind: 'support-to-hand',
        amount: 3,
        optional: true,
        thenEffects: [{
          kind: 'hand-to-support',
          amount: 0,
          energyColor: 'green',
          rested: true,
          sameAmountAsPreviousEffect: true,
        }],
      }],
    },
  }
  const exactFlip = exactFlipEffects[cardKey]
  const pExactFlip = P_EXACT_FLIP_EFFECTS[cardKey]
  if (exactFlip) {
    return {
      text: flipText,
      cost: exactFlip.cost ?? parseAbilityCost(flipText),
      effects: exactFlip.effects,
      ...(exactFlip.handCostDestination ? { handCostDestination: exactFlip.handCostDestination } : {}),
      ...(exactFlip.attachedHpBonus !== undefined
        ? { attachedHpBonus: exactFlip.attachedHpBonus }
        : {}),
      ...(exactFlip.attachedHpAlternateTarget !== undefined
        ? { attachedHpAlternateTarget: exactFlip.attachedHpAlternateTarget }
        : {}),
    }
  }
  if (pExactFlip) {
    return {
      text: flipText,
      cost: pExactFlip.cost ?? parseAbilityCost(flipText),
      effects: pExactFlip.effects,
      ...(pExactFlip.attachedHpBonus !== undefined
        ? { attachedHpBonus: pExactFlip.attachedHpBonus }
        : {}),
      ...(pExactFlip.attachedHpAlternateTarget !== undefined
        ? { attachedHpAlternateTarget: pExactFlip.attachedHpAlternateTarget }
        : {}),
    }
  }

  const stripped = stripEffectText(flipText)
  const drawAmount = parseSimpleDraw(stripped)

  if (drawAmount !== null) {
    return {
      text: flipText,
      cost: parseAbilityCost(flipText),
      effects: isOptionalDraw(stripped)
        ? [{ kind: 'draw-up-to', max: drawAmount }]
        : [{ kind: 'draw', amount: drawAmount }],
    }
  }

  const conditionalDrawAmount = parseConditionalDraw(stripped)
  if (conditionalDrawAmount !== null) {
    return {
      text: flipText,
      cost: parseAbilityCost(flipText),
      effects: [
        {
          kind: 'draw-up-to',
          max: conditionalDrawAmount,
          condition: parseCondition(stripped),
        },
      ],
    }
  }

  const target = parseTarget(flipText)
  const damageMatch = flipText.match(/receives?\s+(\d+)\s+damage/i)
  if (target && damageMatch) {
    return {
      text: flipText,
      cost: parseAbilityCost(flipText),
      effects: [
        {
          kind: 'damage',
          amount: Number(damageMatch[1]),
          target,
        },
      ],
    }
  }

  const gainHpMatch = stripped.match(
    /^The Cookie with this card attached for HP gains \+(\d+) HP\.?$/i,
  )

  if (gainHpMatch) {
    // The attachment wording identifies the receiving Cookie. This FLIP only
    // gains real HP after being revealed and paid for, never while face-down.
    // Keep the existing attachedHpBonus field for converter compatibility;
    // resolveFlip translates it into the same one-time gain as the exact maps.
    return {
      text: flipText,
      cost: parseAbilityCost(flipText),
      effects: [],
      attachedHpBonus: Number(gainHpMatch[1]),
    }
  }

  return undefined
}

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

const exactCookieSkillSpecialPlayCosts: Partial<Record<string, AbilityCost>> = {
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

const exactCookieSkillCosts: Partial<Record<string, AbilityCost>> = {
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
const exactCookieSkillPassiveEffects: Partial<Record<string, CardEffect[]>> = {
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

const exactCookieSkillTextOverrides: Partial<Record<string, string>> = {
  // Transcribed from the official card image because the candidate API record
  // has the skill name but omits its text.
  'BS11-077': 'If there are 15 cards or more in your trash, your [Dark Choco Cookie] gains +1 attack damage.',
}

/** 動態攻擊限制不能轉為一次性 state flag，必須隨 HP 即時判定。 */
const exactCookieSkillAttackRestrictions: Partial<Record<string, EffectCondition>> = {
  'BS10-021': { kind: 'source-hp-at-most', amount: 3 },
}

/** 卡面同時有獨立 On Play 與 Activate 子句時，保留登場效果的單次時機。 */
const exactCookieSkillOnPlayEffects: Partial<Record<string, CardEffect[]>> = {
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

const exactCookieSkillOnPlayCosts: Partial<Record<string, AbilityCost>> = {
  'BS11-035': { energy: { yellow: 2 }, discardHand: 0 },
}

const exactCookieSkillSourceEnergy: Partial<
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
const exactCookieSkillTriggers: Partial<Record<string, SkillTrigger>> = {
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
const exactCookieSkillYourTurn: Partial<Record<string, boolean>> = {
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
const exactCookieSkillFaintOptional: Partial<Record<string, boolean>> = {
  'BS3-061': true,
}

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
