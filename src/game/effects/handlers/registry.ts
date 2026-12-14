import type { CardEffect, EffectContext, GameState, Shuffle } from '../../types'

export interface EffectExecutionContext {
  readonly context: EffectContext
  readonly selectedTargetIds: string[]
  readonly shuffle: Shuffle
  /** Executes nested effects (e.g. Then clauses) through the same dispatcher. */
  readonly executeNested: (
    state: GameState,
    effect: CardEffect,
    selectedTargetIds?: string[],
    overrideContext?: EffectContext,
  ) => GameState
}

export type EffectHandler<K extends CardEffect['kind']> = (
  state: GameState,
  effect: Extract<CardEffect, { kind: K }>,
  exec: EffectExecutionContext,
) => GameState

/**
 * Compile-time exhaustive handler map covering every variant of `CardEffect`.
 * Adding a new `CardEffect` variant to `src/game/types.ts` without registering
 * a handler here immediately fails TypeScript compilation.
 */
export type EffectHandlerMap = {
  readonly [K in CardEffect['kind']]: EffectHandler<K>
}

export const assertNeverEffect = (effect: never): never => {
  throw new Error(
    `Unhandled CardEffect kind: ${String((effect as { kind?: unknown })?.kind)}`,
  )
}

export const createEffectDispatcher = (
  handlers: EffectHandlerMap,
  hooks?: {
    beforeExecute?: (
      state: GameState,
      context: EffectContext,
      effect: CardEffect,
    ) => void
    afterExecute?: (
      beforeState: GameState,
      afterState: GameState,
      context: EffectContext,
      effect: CardEffect,
    ) => GameState
  },
) => {
  const dispatch = (
    state: GameState,
    context: EffectContext,
    effect: CardEffect,
    selectedTargetIds: string[],
    shuffle: Shuffle,
  ): GameState => {
    hooks?.beforeExecute?.(state, context, effect)
    const handler = handlers[effect.kind] as EffectHandler<typeof effect.kind> | undefined
    if (!handler) {
      return assertNeverEffect(effect as never)
    }
    const nextState = handler(state, effect, {
      context,
      selectedTargetIds,
      shuffle,
      executeNested: (
        nestedState,
        nestedEffect,
        nextTargetIds = selectedTargetIds,
        overrideContext = context,
      ) =>
        dispatch(nestedState, overrideContext, nestedEffect, nextTargetIds, shuffle),
    })
    return hooks?.afterExecute
      ? hooks.afterExecute(state, nextState, context, effect)
      : nextState
  }
  return dispatch
}
