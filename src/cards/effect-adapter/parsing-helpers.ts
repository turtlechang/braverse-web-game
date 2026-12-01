import type {
  AbilityCost,
  EffectCondition,
  EffectTargetSelector,
  EndPhaseScope,
} from '../../game'
import { parseOfficialCardText } from '../official-text-parser'
import type { OfficialCardRecord } from '../types'

// 官方文字對「Rest this card.」的措辭不一致，BS2-051 用「Card Rests.」，需一併比對
// Cookie REST is a declaration cost only when bracketed, not an optional Then effect (BS12-016).
export const RESTS_THIS_CARD_PATTERN = /Rest this card|Card Rests|<\s*Rest this Cookie[.!]?\s*>/i
export const STAGE_ACTIVATE_MARKER_PATTERN = /\{mob\}|【Activate】/i
// 昏厥觸發措辭不一致：多數卡是「When this Cookie faints」，P-011 用「If this Cookie has fainted」
export const FAINT_TRIGGER_PATTERN = /When this Cookie faints|If this Cookie has fainted/i

export const YOUR_TURN_END_PHASE_PATTERN =
  /(?:when (?:your|this) turn ends|at the end of (?:your|this) turn)/i
export const OPPONENT_TURN_END_PHASE_PATTERN =
  /(?:when (?:your )?opponent[’']s turn ends|at the end of (?:your |the )?opponent[’']s turn)/i

export const getEndPhaseScope = (text: string): EndPhaseScope | undefined => {
  if (OPPONENT_TURN_END_PHASE_PATTERN.test(text)) return 'opponent-turn'
  if (YOUR_TURN_END_PHASE_PATTERN.test(text)) return 'your-turn'
  return undefined
}

export const getEffectText = (card: OfficialCardRecord): string | null => {
  if (card.type === 'cookie') {
    return card.skill.text
  }

  if (card.type === 'flip') {
    // 部分官方 FLIP 記錄將效果文案放在 skill.text；runtime 仍須視為 FLIP。
    return card.flipText ?? card.skill.text
  }

  return card.skill.text ?? card.attackText
}

export const parseTarget = (text: string): EffectTargetSelector | null => {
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

export const parseCondition = (text: string): EffectCondition | undefined => {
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

export const isUnsupportedBracketCost = (text: string): boolean => {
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

export const COST_OR_MARKER_RE = /\{[A-Za-z0-9_]+\}/g
export const BRACKET_COST_RE = /(?:<|《)[^>》]*(?:>|》)/g
export const DRAW_ONLY_RE = /^(?:You can\s+)?Draw\s+(up to\s+)?(\d+)\s+card(?:s)?\s+from\s+your\s+deck\.?$/i
export const DECK_TO_SUPPORT_RE = /^Take\s+(\d+)\s+card(?:s)?\s+from\s+the\s+top(?:\s+of)?\s+your\s+deck\s+and\s+place\s+(?:it|them)\s+in\s+your\s+support\s+area\s+as\s+active\.?$/i
export const BREAK_TO_TRASH_RE = /^(?:If\s+your\s+break\s+area\s+is\s+LV\.(\d+)\s+or\s+higher,\s+)?Select\s+up\s+to\s+(\d+)\s+LV\.(\d+)\s+(?:card|Cookie)\s+(?:in|from)\s+your\s+break\s+area(?:\s+and|\.)\s+place\s+(?:it|that Cookie)\s+in\s+the\s+trash\.?$/i

export const stripEffectText = (text: string): string =>
  text.replace(COST_OR_MARKER_RE, '').replace(BRACKET_COST_RE, '').replace(/\s+/g, ' ').trim()

export const parseAbilityCost = (text: string): AbilityCost => {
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

export const parseSimpleDraw = (stripped: string): number | null => {
  const match = stripped.match(DRAW_ONLY_RE)
  return match ? Number(match[2]) : null
}

export const isOptionalDraw = (stripped: string): boolean =>
  /^\s*You can\s+draw\b/i.test(stripped) || /\bDraw\s+up to\b/i.test(stripped)

export const CONDITIONAL_DRAW_RE =
  /^If\s+.+?,\s*you\s+can\s+draw\s+(?:up\s+to\s+)?(\d+)\s+card(?:s)?\s+from\s+your\s+deck\.?$/i

export const parseConditionalDraw = (stripped: string): number | null => {
  const match = stripped.match(CONDITIONAL_DRAW_RE)
  return match ? Number(match[1]) : null
}

export const parseDeckToSupport = (stripped: string): number | null => {
  const match = stripped.match(DECK_TO_SUPPORT_RE)
  return match ? Number(match[1]) : null
}

export interface ParsedBreakToTrash {
  max: number
  exactLevel: number
  conditionLevel?: number
}

export const parseBreakToTrash = (stripped: string): ParsedBreakToTrash | null => {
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

