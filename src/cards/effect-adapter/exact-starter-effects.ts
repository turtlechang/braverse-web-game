import type { CardEffect } from '../../game'
import type { OfficialCardRecord } from '../types'
import { DECK_ADDITION_EFFECTS } from '../bs12-deck-addition-effects'

export const exactStarterEffects: Partial<Record<string, CardEffect[] | ((card: OfficialCardRecord) => CardEffect[])>> = {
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
