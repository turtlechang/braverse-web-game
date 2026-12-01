import type { GameState } from './types'
import type { parseTestStateConfig } from './demo'

export type TestStateConfig = ReturnType<typeof parseTestStateConfig>

type SyncTestStateResolver = (
  config: NonNullable<TestStateConfig>,
) => GameState | null

let syncTestStateResolver: SyncTestStateResolver | null = null

export const registerSyncTestStateResolver = (
  resolver: SyncTestStateResolver,
): void => {
  syncTestStateResolver = resolver
}

export const resolveSyncTestStateGame = (
  config: NonNullable<TestStateConfig>,
): GameState | null => (syncTestStateResolver ? syncTestStateResolver(config) : null)
