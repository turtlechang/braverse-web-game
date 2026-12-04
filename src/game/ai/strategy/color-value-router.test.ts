import { describe, expect, it } from 'vitest'
import { createDemoGame } from '../../demo'
import { createPlayerView } from '../../player-view'
import { createMaskedPpoModel } from './ppo'
import {
  BRAVERSE_PPO_ACTION_FEATURE_COUNT,
  BRAVERSE_VALUE_STATE_FEATURE_COUNT,
} from './ppo-braverse'
import {
  detectPublicSelfColor,
  selectColorRoutedValueModel,
} from './color-value-router'

describe('color-value-router', () => {
  it('detects the dominant self color from PlayerView only and routes to the matching model', () => {
    const state = createDemoGame(202640000, { player: 'bs7-blue-arena', ai: 'bs7-green-arena' })
    const view = createPlayerView(state, 'player-one')
    expect(detectPublicSelfColor(view)).toBe('blue')

    const blueModel = {
      ...createMaskedPpoModel(
        BRAVERSE_VALUE_STATE_FEATURE_COUNT,
        BRAVERSE_PPO_ACTION_FEATURE_COUNT,
        8,
        1,
      ),
      updates: 1,
    }
    const fallbackModel = {
      ...createMaskedPpoModel(
        BRAVERSE_VALUE_STATE_FEATURE_COUNT,
        BRAVERSE_PPO_ACTION_FEATURE_COUNT,
        8,
        2,
      ),
      updates: 1,
    }

    expect(selectColorRoutedValueModel(view, { blue: blueModel, green: null }, fallbackModel)).toBe(blueModel)
    expect(selectColorRoutedValueModel(view, { blue: null }, fallbackModel)).toBeUndefined()
    expect(selectColorRoutedValueModel(view, { green: null }, fallbackModel)).toBe(fallbackModel)
  })
})
