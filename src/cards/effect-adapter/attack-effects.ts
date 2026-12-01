import type { CardEffect } from '../../game'
import type { OfficialCardRecord } from '../types'
import { getDeckAdditionAttackEffects } from '../bs12-deck-addition-effects'
import { P_EXACT_ATTACK_EFFECTS } from '../p-card-effects'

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

