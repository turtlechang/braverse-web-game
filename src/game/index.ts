export * from './core'

// AI & tournament runtime exports remain available via the root barrel for
// tests, benchmarks, and server/CLI tools, while browser UI modules import
// './game/core' so Vite never eagerly preloads the AI search chunk.
export {
  selectAiEnergyPayment,
  simulateAiMatch,
  takeAiStep,
} from './ai'
export {
  DEFAULT_LV5_TOURNAMENT_EXPERIENCE_PROFILE,
  createAiTournamentExperienceAccumulator,
  finalizeAiTournamentExperience,
  recordAiTournamentMatchExperience,
  scoreTournamentExperience,
} from './ai/strategy/tournament-experience'
export {
  evaluatePlayerView,
  evaluatePlayerViewBreakdown,
} from './ai/evaluated-turn-handler'
export {
  estimateOpponentResponse,
  evaluatePublicResponseMinimax,
} from './ai/strategy/opponent-response'
export { assessLv5DefensiveReserve } from './ai/strategy/defensive-reserve'
export { simulateAiMatchDetailed } from './ai-detailed-sim'
export {
  classifyCrossPlayWinner,
  createCustomDeckMatch,
  MAX_TOURNAMENT_ACTIONS,
  runSwissTournament,
  validateTournamentMaxActions,
} from './tournament'
