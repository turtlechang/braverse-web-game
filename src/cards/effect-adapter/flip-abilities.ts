import type {
  AbilityCost,
  CardEffect,
  EffectTargetSelector,
  FlipAbility,
} from '../../game'
import type { OfficialCardRecord } from '../types'
import { P_EXACT_FLIP_EFFECTS } from '../p-card-effects'
import {
  isOptionalDraw,
  parseAbilityCost,
  parseCondition,
  parseConditionalDraw,
  parseSimpleDraw,
  parseTarget,
  stripEffectText,
} from './parsing-helpers'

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

