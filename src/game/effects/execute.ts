import { recordPresentationStep } from '../presentation'
import { collectBreakEntryEffects } from '../break-effect-triggers'
import { GameRuleError } from '../errors'
import { defaultShuffle } from '../helpers'
import type { CardEffect, EffectContext, GameState, Shuffle } from '../types'
import { createEffectDispatcher, type EffectHandlerMap } from './handlers/registry'
import {
  assertCondition,
  beginEffectDamageSequence,
  placeHandCardOnHp,
  resolveDamageOutcome,
} from './handlers/shared'
import { DAMAGE_AND_HP_HANDLERS } from './handlers/damage-and-hp'
import { DRAW_AND_HAND_HANDLERS } from './handlers/draw-and-hand'
import { EXTRA_AND_DECK_HANDLERS } from './handlers/extra-and-deck'
import { MODIFIER_HANDLERS } from './handlers/modifiers'
import { PLAY_AND_SUMMON_HANDLERS } from './handlers/play-and-summon'
import { SUPPORT_AND_POSITION_HANDLERS } from './handlers/support-and-position'
import { ZONE_MOVE_HANDLERS } from './handlers/zone-moves'

export { beginEffectDamageSequence, placeHandCardOnHp, resolveDamageOutcome }

export const EFFECT_HANDLERS: EffectHandlerMap = {
  ...DAMAGE_AND_HP_HANDLERS,
  ...DRAW_AND_HAND_HANDLERS,
  ...EXTRA_AND_DECK_HANDLERS,
  ...MODIFIER_HANDLERS,
  ...PLAY_AND_SUMMON_HANDLERS,
  ...SUPPORT_AND_POSITION_HANDLERS,
  ...ZONE_MOVE_HANDLERS,
}

const dispatchCardEffect = createEffectDispatcher(EFFECT_HANDLERS, {
  beforeExecute: (state, context, effect) => {
    if (state.status !== 'playing') {
      throw new GameRuleError('只有進行中的遊戲可以執行卡牌效果。')
    }
    assertCondition(state, context, effect)
  },
  afterExecute: (beforeState, afterState, context, effect) =>
    recordPresentationStep(
      beforeState,
      collectBreakEntryEffects(beforeState, afterState, context, effect),
    ),
})

export const executeCardEffect = (
  state: GameState,
  context: EffectContext,
  effect: CardEffect,
  selectedTargetIds: string[],
  shuffle: Shuffle = defaultShuffle,
): GameState =>
  dispatchCardEffect(state, context, effect, selectedTargetIds, shuffle)
