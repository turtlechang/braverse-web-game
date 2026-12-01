import type { GameState } from './types'
import { createDemoSetupGame } from './match-setup'
import { registerSyncTestStateResolver, type TestStateConfig } from './test-state-registry'
import { createDeckAdditionDemoState } from './bs12-deck-addition-demo'
import { createSt10012FlipPreviewState } from './st10-012-demo'
import {
  createSt1017To018TrapPreviewState,
  createSt1020StagePreviewState,
} from './st10-017-018-020-demo'
import { createAiTrapTargetPreview } from './ai-trap-target-demo'
import {
  createAttackEffectDemoState,
  createBs8076ActivePreventionDemoState,
  createBs8084AttackRequirementDemoState,
  createBs8011DoubleSkillDemoState,
  createBs8011FaintContinuationDemoState,
  createBs8ExtraDeckDemoState,
  createBs10ExtraDeckDemoState,
  createAiDiscardRevealDemoState,
  createBlockerResponseDemoState,
  createBlueActivateSkillDemoState,
  createBlueInspectDeckDemoState,
  createBlueOptionalCostAttackDemoState,
  createBreakToTrashDemoState,
  createBs2015CostDepartureDemoState,
  createCardCheckDemoState,
  createBs4077TimekeeperCostDemoState,
  createBs4026OnPlayDemoState,
  createBs6031AttackAfterDemoState,
  createBs6079OnPlayDemoState,
  createBs6008TrapDemoState,
  createBs8021TrapDemoState,
  createBs8GreenConditionDemoState,
  createPConditionDemoState,
  createSoulJamEquippedDemoState,
  createSoulJam115ProtectionDemoState,
  createFaintDamageDemoState,
  createFlipResponseDemoState,
  createItemUsageDemoState,
  createPretzelSnareDemoState,
  createReplacementChoiceDemoState,
  createSt5010OnPlayDemoState,
  createOpponentDiscardHandDemoState,
  createStageUsageDemoState,
  createSupportToTrashSkillDemoState,
  createTrapAndBlockerDemoState,
  createTrapResponseDemoState,
  createBlueSt4DemoState,
  createBlueSt4TrapDemoState,
  createBs4ConditionDemoState,
  createBs4024TargetRestrictionDemoState,
  createBs3SilverbellConditionDemoState,
  createBs5CroissantEndPhaseDemoState,
  createBs5FlipDemoState,
  createBs9CandidatePreviewDemoState,
  createBs9041AttackDemoState,
  createBs9041OwnTurnDemoState,
  createBs9018ProtectionDemoState,
  createBs9018KumihoAttackDemoState,
  createBs5FaintDemoState,
  createBs5TrapDemoState,
  createBs5ItemConditionDemoState,
  createBs5StageConditionDemoState,
  createBs5Item111DemoState,
  createBs9ActualDamageDemoState,
  createBs1008FlipPreviewDemoState,
  createBs1009HpCostPreviewDemoState,
  createBs11FlipPreviewDemoState,
  createBs11TwelfthBatchDemoState,
  createBs11ThirteenthBatchDemoState,
  createBs11064ReplacementDemoState,
  createBs11066TrapDemoState,
  createBs11067AttackDemoState,
  createBs11068FaintDemoState,
  createBs11069ResponseDemoState,
  createBs11070OnPlayDemoState,
  createBs11070AttackDemoState,
  createBs11071AttackDemoState,
  createBs11072SkillDemoState,
  createBs11073AttackDemoState,
  createBs11074AttackDemoState,
  createBs11077AuraDemoState,
  createBs11078AttackDemoState,
  createBs11079OnPlayDemoState,
  createBs11080ItemDemoState,
  createBs11081ItemDemoState,
  createBs11082TrapDemoState,
  createBs11083StageDemoState,
  createBs11083ReplacementDemoState,
  createBs11VanillaAttackDemoState,
  createBs12AttackDemoState,
  createBs12FlipDemoState,
  createBs12ActivateDemoState,
  createBs12PositionCostDemoState,
  createBs12EquipDemoState,
  createBs12ReadyDemoState,
  createBs12TrapDemoState,
  createBs12YappingDemoState,
  createBs12EntranceDemoState,
  createBs12WorkshopDemoState,
  createBs12SpotlightDemoState,
  createBs12ChouxDemoState,
  createBs12EspressoDemoState,
  createBs12MadeleineDemoState,
  createBs12KouignDemoState,
  createBs12ClottedDemoState,
  createBs12FinancierDemoState,
  createBs12GreenbellDemoState,
  createBs12CarpetDemoState,
  createBs12OptionalTrapDemoState,
  createBs12StageDemoState,
  createBs12GuitarDemoState,
  createBs12RecordDemoState,
  createBs12ActivePhaseDemoState,
  createBs12ParfaitDemoState,
  createBs12MochiDemoState,
  createBs12CandyAppleDemoState,
  createBs12GlitterDemoState,
  createBs12MuscleDemoState,
  createBs12MelonDemoState,
  createBs12BasilDemoState,
  createBs12BaguetteDemoState,
  createBs12StrawberryDemoState,
  createBs12MangoDemoState,
  createBs12MintWaferDemoState,
  createBs12ChamomileDemoState,
  createBs12KohlrabiDemoState,
  createBs12CoffeeCandyDemoState,
  createBs12HerbTeapotDemoState,
  createBs12CloverDemoState,
  createBs12CameraDemoState,
  createBs12HarmonyDemoState,
  createBs12OrchestraDemoState,
  createBs12AudienceDemoState,
  createBs12MelodyDemoState,
  createBs12FerretDemoState,
  createBs12CocoaDemoState,
  createBs12MarbleberryDemoState,
  createBs12PeppermintDemoState,
  createBs12SourBeltDemoState,
  createBs12SorbetSharkDemoState,
  createBs12SonicWaterDemoState,
  createBs12CakePopsDemoState,
  createBs12AngelLightstickDemoState,
  createBs12CreamPuffDemoState,
  createBs12FanLetterDemoState,
  createBs12EndingPoseDemoState,
  createBs12ComebackStageDemoState,
  createBs12MultivitaminDemoState,
  createBs12PhotocardDemoState,
  createBs12StardustDemoState,
  createBs12IcePopDemoState,
  createBs12CreamSodaDemoState,
  createBs12DjMiyaDemoState,
  createBs12PoppingCandyDemoState,
  createBs12GnomeBandDemoState,
  createBs12BlackberryDemoState,
  createBs12SpotlightFanDemoState,
  createBs12OnionDemoState,
  createBs12CurrantCreamDemoState,
  createBs12PuddingDemoState,
  createBs12DjDemoState,
  createBs12GuitarStringDemoState,
  createBs12SummerSodaDemoState,
  createBs12RainbowHeadphonesDemoState,
  createBs12TrueRockSpiritDemoState,
  createBs12UnderstandingDemoState,
  createBs12BlackSapphireDemoState,
  createBs12WerewolfDemoState,
  createBs12MilkyWayDemoState,
  createBs12CaramelArrowDemoState,
  createBs12BlackLemonadeDemoState,
  createBs12RockstarDemoState,
  createBs12ButterRollDemoState,
  createBs12JasmineDemoState,
  createBs12BlueberryDemoState,
  createBs12CrimsonDemoState,
  createBs12CaramelPuddingDemoState,
  createBs12CakeHoundDemoState,
  createBs12StrategistDemoState,
  createBs12ChessChocoDemoState,
  createBs12CoffeeTruckDemoState,
  createBs12SunglassesDemoState,
  createBs12RecipeDemoState,
  createBs12PerfectStageDemoState,
  createBs12TailPhysicalDemoState,
  createBs12FinalPhysicalDemoState,
  createBs12RulingsDemoState,
  createBs12KumihoDemoState,
  createBs12MintChocoDemoState,
  createBs12HerbDemoState,
  createBs12AppleFaerieDemoState,
  createBs12BonbonDemoState,
  createBs12GingerBraveDemoState,
  createBs12MayorDemoState,
  createBs12BananaRotiDemoState,
  createBs12EquippedAttackDemoState,
  createBs11RedSkillDemoState,
  createBs11006OnPlayDemoState,
  createBs11RedConditionalItemDemoState,
  createBs11011StageDemoState,
  createBs11013TrapDemoState,
  createBs11010TrapDemoState,
  createBs11014AttackDemoState,
  createBs11015AttackDemoState,
  createBs11092ActivateDemoState,
  createBs11094BlockerDemoState,
  createBs11108StageDemoState,
  createBs11017AttackDemoState,
  createBs11ConditionalActivateDemoState,
  createBs11018AttackDemoState,
  createBs11018SkillDemoState,
  createBs11025AttackDemoState,
  createBs11024FaintDemoState,
  createBs11026SkillDemoState,
  createBs11YellowItemDemoState,
  createBs11027TrapDemoState,
  createBs11028StageDemoState,
  createBs11029TrapDemoState,
  createBs11033AttackDemoState,
  createBs11036SkillDemoState,
  createBs11036AttackDemoState,
  createBs11032AttackDemoState,
  createBs11032EndTurnDemoState,
  createBs11034BreakSkillDemoState,
  createBs11034AttackDemoState,
  createBs11035OnPlayDemoState,
  createBs11035AttackDemoState,
  createBs11BlackAttackThenDemoState,
  createBs11089AttackDemoState,
  createBs11031ActivateContinuationDemoState,
  createBs11027AttackCostContinuationDemoState,
  createBs11FourteenthBatchDemoState,
  createBs10ConditionDemoState,
  createBs6ConditionDemoState,
  createCardNegativeDemoState,
  createP082TrapDemoState,
  createP084ItemConditionDemoState,
  createP147SpecialPlayDemoState,
  createBs11097To099SpecialPlayGateDemoState,
  createBs11103104109InspectDemoState,
  createBs11106107110ConditionDemoState,
  createBs11088105AttackThenDemoState,
  createBs11088OnPlayDemoState,
  createBs11084TrapDemoState,
  createBs11016HpTotalDemoState,
  createBs11086087AttackThenDemoState,
  createBs111113SpecialPlayDemoState,
  createBs11114OnPlayDemoState,
  createBs11089OnPlayDemoState,
  createBs11090ExtraDeckDemoState,
  createBs11115SpecialPlayDemoState,
  createBs11116ExtraDeckDemoState,
  createBs11116MovementProtectionDemoState,
  createBs3SpecialVictoryDemoState,
  parseTestStateConfig,
} from './demo'
import { createSt10006ItemDepartureCostState } from './st10-006-demo'
import { createSt1014To016ItemPreviewState } from './st10-014-016-demo'
import {
  createSt10009BothPlayersDepartureState,
  createSt10009FaintState,
  createSt10009ItemCostState,
} from './st10-009-demo'

export const createInitialTestStateGame = (
  testStateConfig: NonNullable<TestStateConfig>,
): GameState => {
  if (testStateConfig?.kind === 'break-to-trash') {
    return createBreakToTrashDemoState(testStateConfig.level)
  }
  if (testStateConfig?.kind === 'trap-response') {
    return createTrapResponseDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'blocker-response') {
    return createBlockerResponseDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'trap-and-blocker-response') {
    return createTrapAndBlockerDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'flip-response') {
    return createFlipResponseDemoState()
  }
  if (testStateConfig?.kind === 'replacement-choice') {
    return createReplacementChoiceDemoState()
  }
  if (testStateConfig?.kind === 'st5-010-on-play') {
    return createSt5010OnPlayDemoState()
  }
  if (testStateConfig?.kind === 'ai-discard-reveal') {
    return createAiDiscardRevealDemoState()
  }
  if (testStateConfig?.kind === 'item-usage') {
    return createItemUsageDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'stage-usage') {
    return createStageUsageDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'faint-damage') {
    return createFaintDamageDemoState()
  }
  if (testStateConfig?.kind === 'trap-pretzel') {
    return createPretzelSnareDemoState(testStateConfig.attack)
  }
  if (testStateConfig?.kind === 'opponent-discard-hand') {
    return createOpponentDiscardHandDemoState()
  }
  if (testStateConfig?.kind === 'attack-effect') {
    return createAttackEffectDemoState()
  }
  if (testStateConfig?.kind === 'bs8-extra-deck') {
    return createBs8ExtraDeckDemoState(
      testStateConfig.conditionMet,
      testStateConfig.cardNumber,
      testStateConfig.cardNumber,
      testStateConfig.orderedTargets,
    )
  }
  if (testStateConfig?.kind === 'bs10-extra-deck') {
    return createBs10ExtraDeckDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs9-candidate') {
    return createBs9CandidatePreviewDemoState(
      testStateConfig.cardNumber,
      testStateConfig.negative,
    )
  }
  if (testStateConfig?.kind === 'bs10-008-flip') {
    return createBs1008FlipPreviewDemoState(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'st10-012-flip') {
    return createSt10012FlipPreviewState(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'st10-item') {
    return createSt1014To016ItemPreviewState(testStateConfig.cardNumber, testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'st10-trap') {
    return createSt1017To018TrapPreviewState(testStateConfig.cardNumber, testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'st10-stage') {
    return createSt1020StagePreviewState(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs10-009-hp-cost') {
    return createBs1009HpCostPreviewDemoState(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs11-flip') {
    return createBs11FlipPreviewDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-071-hp-no-flip') {
    return createBs11FlipPreviewDemoState('BS11-071@2', false)
  }
  if (testStateConfig?.kind === 'bs11-twelfth-batch') {
    return createBs11TwelfthBatchDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-thirteenth-batch') {
    return createBs11ThirteenthBatchDemoState(
      testStateConfig.cardNumber,
      testStateConfig.scenario,
    )
  }
  if (testStateConfig?.kind === 'bs11-064-replacement') {
    return createBs11064ReplacementDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-066-trap') {
    return createBs11066TrapDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-067-attack') {
    return createBs11067AttackDemoState(testStateConfig.cardNumber, testStateConfig.thenPayable)
  }
  if (testStateConfig?.kind === 'bs11-068-faint') {
    return createBs11068FaintDemoState(testStateConfig.cardNumber, testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-069-response') {
    return createBs11069ResponseDemoState(testStateConfig.cardNumber, testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-070-on-play') {
    return createBs11070OnPlayDemoState(testStateConfig.cardNumber, testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-070-attack') {
    return createBs11070AttackDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs11-071-attack') {
    return createBs11071AttackDemoState(testStateConfig.cardNumber, testStateConfig.thenPayable)
  }
  if (testStateConfig?.kind === 'bs11-072-skill') {
    return createBs11072SkillDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-073-attack') {
    return createBs11073AttackDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-074-attack') {
    return createBs11074AttackDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-077-aura') {
    return createBs11077AuraDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-078-attack') {
    return createBs11078AttackDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-079-on-play') {
    return createBs11079OnPlayDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-080-item') {
    return createBs11080ItemDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-081-item') {
    return createBs11081ItemDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-082-trap') {
    return createBs11082TrapDemoState(testStateConfig.cardNumber, testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-083-stage') {
    return createBs11083StageDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-083-replacement') {
    return createBs11083ReplacementDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs12-attack') {
    return createBs12AttackDemoState(testStateConfig.cardNumber, testStateConfig.payable, testStateConfig.blockedColor, testStateConfig.blockedRest)
  }
  if (testStateConfig?.kind === 'bs12-006') {
    return createBs12PositionCostDemoState(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs12-008') return createBs12ReadyDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-009') return createBs12TrapDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-010') return createBs12OptionalTrapDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-027') return createBs12YappingDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-029') return createBs12EntranceDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-030') return createBs12WorkshopDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-031') return createBs12SpotlightDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-032') return createBs12ChouxDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-033') return createBs12EspressoDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-034') return createBs12MadeleineDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-035') return createBs12KouignDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-036') return createBs12ClottedDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-037') return createBs12FinancierDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-038') return createBs12GreenbellDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-028') return createBs12CarpetDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-011') return createBs12StageDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-012') return createBs12GuitarDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-013') return createBs12RecordDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-015') return createBs12ParfaitDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-016') return createBs12MochiDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-017') return createBs12CandyAppleDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-018') return createBs12GlitterDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-019') return createBs12MuscleDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-039') return createBs12MelonDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-041') return createBs12BasilDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-040') return createBs12BaguetteDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-020') return createBs12StrawberryDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-021') return createBs12MangoDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-022') return createBs12MintWaferDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-042') return createBs12ChamomileDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-080') return createBs12KohlrabiDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-043') return createBs12CoffeeCandyDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-044') return createBs12HerbTeapotDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-045') return createBs12CloverDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-046') return createBs12CameraDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-047') return createBs12HarmonyDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-048') return createBs12OrchestraDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-049') return createBs12AudienceDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-050') return createBs12MelodyDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-051') return createBs12FerretDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-052') return createBs12CocoaDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-053') return createBs12KumihoDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-054') return createBs12MintChocoDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-055') return createBs12HerbDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-056') return createBs12AppleFaerieDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-063') return createBs12CakePopsDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-062') return createBs12AngelLightstickDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-064') return createBs12CreamPuffDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-065') return createBs12FanLetterDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-066') return createBs12EndingPoseDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-067') return createBs12ComebackStageDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-068') return createBs12MultivitaminDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-069') return createBs12PhotocardDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-070') return createBs12StardustDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-071') return createBs12IcePopDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-072') return createBs12CreamSodaDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-073') return createBs12DjMiyaDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-074') return createBs12PoppingCandyDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-075') return createBs12GnomeBandDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-076') return createBs12BlackberryDemoState(testStateConfig.scenario)
    if (testStateConfig?.kind === 'bs12-077') return createBs12SpotlightFanDemoState(testStateConfig.scenario)
    if (testStateConfig?.kind === 'bs12-078') return createBs12OnionDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-079') return createBs12CurrantCreamDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-081') return createBs12PuddingDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-082') return createBs12DjDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-083') return createBs12GuitarStringDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-084') return createBs12SummerSodaDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-085') return createBs12RainbowHeadphonesDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-086') return createBs12TrueRockSpiritDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-087') return createBs12UnderstandingDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-088') return createBs12BlackSapphireDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-090') return createBs12MilkyWayDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-091') return createBs12CaramelArrowDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-092') return createBs12BlackLemonadeDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-093') return createBs12RockstarDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-094') return createBs12ButterRollDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-097') return createBs12JasmineDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-095') return createBs12BlueberryDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-096') return createBs12CrimsonDemoState(testStateConfig.scenario, true)
  if (testStateConfig?.kind === 'bs12-098') return createBs12CaramelPuddingDemoState(testStateConfig.scenario, true)
  if (testStateConfig?.kind === 'bs12-099') return createBs12CakeHoundDemoState(testStateConfig.scenario, true)
  if (testStateConfig?.kind === 'bs12-100') return createBs12StrategistDemoState(testStateConfig.scenario, true)
  if (testStateConfig?.kind === 'bs12-101') return createBs12ChessChocoDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-102') return createBs12CoffeeTruckDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-103') return createBs12SunglassesDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-104') return createBs12RecipeDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-105') return createBs12PerfectStageDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-final') return createBs12FinalPhysicalDemoState(testStateConfig.cardNumber,testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-rulings') return createBs12RulingsDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-tail') return createBs12TailPhysicalDemoState(testStateConfig.cardNumber,testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-089') return createBs12WerewolfDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-061') return createBs12SonicWaterDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-060') return createBs12SorbetSharkDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-059') return createBs12SourBeltDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-057') return createBs12MarbleberryDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-058') return createBs12PeppermintDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-023') return createBs12BonbonDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-024') return createBs12GingerBraveDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-025') return createBs12MayorDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-026') return createBs12BananaRotiDemoState(testStateConfig.scenario)
  if (testStateConfig?.kind === 'bs12-014') return createBs12ActivePhaseDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  if (testStateConfig?.kind === 'bs12-007') return ['equipped', 'unequipped'].includes(testStateConfig.scenario)
    ? createBs12EquippedAttackDemoState(testStateConfig.scenario === 'equipped')
    : createBs12EquipDemoState(testStateConfig.scenario as Parameters<typeof createBs12EquipDemoState>[0])
  if (testStateConfig?.kind === 'bs12-005') {
    return createBs12ActivateDemoState(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs12-flip') {
    return createBs12FlipDemoState(testStateConfig.scenario, testStateConfig.cardNumber)
  }
  if (testStateConfig?.kind === 'bs11-vanilla-attack') {
    return createBs11VanillaAttackDemoState(testStateConfig.cardNumber, testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-red-skill') {
    return createBs11RedSkillDemoState(testStateConfig.cardNumber, testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-006-on-play') {
    return createBs11006OnPlayDemoState(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs11-red-conditional-item') {
    return createBs11RedConditionalItemDemoState(testStateConfig.cardNumber, testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-011-stage') {
    return createBs11011StageDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-013-trap') {
    return createBs11013TrapDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-010-trap') {
    return createBs11010TrapDemoState(testStateConfig.cardNumber, testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-014-attack') {
    return createBs11014AttackDemoState(testStateConfig.cardNumber, testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-015-attack') {
    return createBs11015AttackDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs11-092-activate') {
    return createBs11092ActivateDemoState(testStateConfig.alreadyUsed)
  }
  if (testStateConfig?.kind === 'bs11-094-blocker') {
    return createBs11094BlockerDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-108-stage') {
    return createBs11108StageDemoState(testStateConfig.specialPlay, testStateConfig.cardNumber)
  }
  if (testStateConfig?.kind === 'bs11-017-attack') {
    return createBs11017AttackDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs11-conditional-activate') {
    return createBs11ConditionalActivateDemoState(testStateConfig.cardNumber, testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-018-attack') {
    return createBs11018AttackDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs11-018-skill') {
    return createBs11018SkillDemoState(testStateConfig.cardNumber, testStateConfig.alreadyUsed)
  }
  if (testStateConfig?.kind === 'bs11-025-attack') {
    return createBs11025AttackDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-024-faint') {
    return createBs11024FaintDemoState(testStateConfig.hasLv3)
  }
  if (testStateConfig?.kind === 'bs11-026-skill') {
    return createBs11026SkillDemoState(testStateConfig.hasFlip)
  }
  if (testStateConfig?.kind === 'bs11-yellow-item') {
    return createBs11YellowItemDemoState(testStateConfig.cardNumber, testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-031-activate-continuation') {
    return createBs11031ActivateContinuationDemoState(testStateConfig.canDiscardTwo)
  }
  if (testStateConfig?.kind === 'bs11-027-trap') {
    return createBs11027TrapDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs11-027-attack-cost-continuation') {
    return createBs11027AttackCostContinuationDemoState(testStateConfig.canPayExtra)
  }
  if (testStateConfig?.kind === 'bs11-028-stage') {
    return createBs11028StageDemoState(testStateConfig.hasYellowCookie)
  }
  if (testStateConfig?.kind === 'bs11-029-trap') {
    return createBs11029TrapDemoState(testStateConfig.cardNumber, testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-033-attack') {
    return createBs11033AttackDemoState(testStateConfig.cardNumber, testStateConfig.gainedHp)
  }
  if (testStateConfig?.kind === 'bs11-036-skill') {
    return createBs11036SkillDemoState(testStateConfig.cardNumber, testStateConfig.hasOther)
  }
  if (testStateConfig?.kind === 'bs11-036-attack') {
    return createBs11036AttackDemoState(testStateConfig.cardNumber, testStateConfig.lowHp)
  }
  if (testStateConfig?.kind === 'bs11-032-attack') {
    return createBs11032AttackDemoState(testStateConfig.cardNumber, testStateConfig.hasOther)
  }
  if (testStateConfig?.kind === 'bs11-032-end-turn') {
    return createBs11032EndTurnDemoState(testStateConfig.cardNumber, testStateConfig.playedLevelThree)
  }
  if (testStateConfig?.kind === 'bs11-034-break-skill') {
    return createBs11034BreakSkillDemoState(testStateConfig.cardNumber, testStateConfig.hasLevelSum)
  }
  if (testStateConfig?.kind === 'bs11-034-attack') {
    return createBs11034AttackDemoState(testStateConfig.cardNumber, testStateConfig.hasAncients)
  }
  if (testStateConfig?.kind === 'bs11-035-on-play') {
    return createBs11035OnPlayDemoState(testStateConfig.cardNumber, testStateConfig.hasHandCost)
  }
  if (testStateConfig?.kind === 'bs11-035-attack') {
    return createBs11035AttackDemoState(testStateConfig.cardNumber, testStateConfig.hasFlip)
  }
  if (testStateConfig?.kind === 'bs11-black-attack-then') {
    return createBs11BlackAttackThenDemoState(testStateConfig.cardNumber, testStateConfig.hasThenCost)
  }
  if (testStateConfig?.kind === 'bs11-089-attack') {
    return createBs11089AttackDemoState(testStateConfig.cardNumber, testStateConfig.refreshed)
  }
  if (testStateConfig?.kind === 'bs11-fourteenth-batch') {
    return createBs11FourteenthBatchDemoState(
      testStateConfig.cardNumber,
      testStateConfig.scenario,
    )
  }
  if (testStateConfig?.kind === 'bs10-condition') {
    return createBs10ConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs9-damage') {
    return createBs9ActualDamageDemoState(
      testStateConfig.cardNumber,
      testStateConfig.negative,
    )
  }
  if (testStateConfig?.kind === 'bs9-protection') {
    return createBs9018ProtectionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.negative,
    )
  }
  if (testStateConfig?.kind === 'bs9-018-kumiho') {
    return createBs9018KumihoAttackDemoState(
      testStateConfig.cardNumber,
      testStateConfig.negative,
      testStateConfig.targetCardNumber,
    )
  }
  if (testStateConfig?.kind === 'bs9-041-attack') {
    return createBs9041AttackDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs9-041-own-turn') {
    return createBs9041OwnTurnDemoState(
      testStateConfig.cardNumber,
      testStateConfig.negative,
    )
  }
  if (testStateConfig?.kind === 'bs8-011-double-skill') {
    return createBs8011DoubleSkillDemoState()
  }
  if (testStateConfig?.kind === 'bs8-011-faint-continuation') {
    return createBs8011FaintContinuationDemoState(testStateConfig.faint)
  }
  if (testStateConfig?.kind === 'bs8-076-active-prevention') {
    return createBs8076ActivePreventionDemoState()
  }
  if (testStateConfig?.kind === 'support-to-trash-skill') {
    return createSupportToTrashSkillDemoState()
  }
  if (testStateConfig?.kind === 'st10-006-cost') {
    return createSt10006ItemDepartureCostState()
  }
  if (testStateConfig?.kind === 'st10-009-cost') {
    return createSt10009ItemCostState()
  }
  if (testStateConfig?.kind === 'st10-009-faint') {
    return createSt10009FaintState()
  }
  if (testStateConfig?.kind === 'st10-009-both-departure') {
    return createSt10009BothPlayersDepartureState(testStateConfig.opponentDeck)
  }
  if (testStateConfig?.kind === 'blue-activate-skill') {
    return createBlueActivateSkillDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'blue-optional-cost-attack') {
    return createBlueOptionalCostAttackDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'blue-inspect-deck') {
    return createBlueInspectDeckDemoState()
  }
  if (testStateConfig?.kind === 'blue-st4-016') {
    return createBlueSt4DemoState('ST4-016')
  }
  if (testStateConfig?.kind === 'blue-st4-017') {
    return createBlueSt4DemoState('ST4-017')
  }
  if (testStateConfig?.kind === 'blue-st4-018') {
    return createBlueSt4DemoState('ST4-018')
  }
  if (testStateConfig?.kind === 'blue-st4-019') {
    return createBlueSt4DemoState('ST4-019')
  }
  if (testStateConfig?.kind === 'blue-st4-020') {
    return createBlueSt4TrapDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'card-check') {
    return createCardCheckDemoState(testStateConfig.cardNumber, {
      preferSkillSurface: testStateConfig.preferSkillSurface,
      sourceHpCount: testStateConfig.sourceHpCount,
      faintSourceMoved: testStateConfig.faintSourceMoved,
      normalAttack: testStateConfig.normalAttack,
      bs8021Scenario: testStateConfig.bs8021Scenario,
      st9012Scenario: testStateConfig.st9012Scenario,
    })
  }
  if (testStateConfig?.kind === 'ai-trap-target') {
    return createAiTrapTargetPreview(testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'deck-addition') {
    return createDeckAdditionDemoState(testStateConfig.cardNumber, testStateConfig.scenario)
  }
  if (testStateConfig?.kind === 'bs8-084-attack-discard') {
    return createBs8084AttackRequirementDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'card-negative') {
    return createCardNegativeDemoState(testStateConfig.cardNumber, {
      preferSkillSurface: testStateConfig.preferSkillSurface,
      normalAttack: testStateConfig.normalAttack,
    })
  }
  if (testStateConfig?.kind === 'bs6-079-on-play') {
    return createBs6079OnPlayDemoState(testStateConfig.blocked)
  }
  if (testStateConfig?.kind === 'bs4-026-on-play') {
    return createBs4026OnPlayDemoState(testStateConfig.blocked)
  }
  if (testStateConfig?.kind === 'bs6-031-attack-after') {
    return createBs6031AttackAfterDemoState(testStateConfig.payable)
  }
  if (testStateConfig?.kind === 'bs6-010-movement') {
    return createBs6079OnPlayDemoState(testStateConfig.blocked)
  }
  if (testStateConfig?.kind === 'bs6-008-trap') {
    return createBs6008TrapDemoState(testStateConfig.remainingHp)
  }
  if (testStateConfig?.kind === 'bs8-021-trap') {
    return createBs8021TrapDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs8-green-condition') {
    return createBs8GreenConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs4-077-timekeeper-cost') {
    return createBs4077TimekeeperCostDemoState()
  }
  if (testStateConfig?.kind === 'bs5-060-end-phase') {
    return createBs5CroissantEndPhaseDemoState(testStateConfig.supportState)
  }
  if (testStateConfig?.kind === 'p-condition') {
    return createPConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'p082-trap') {
    return createP082TrapDemoState(testStateConfig.payment)
  }
  if (testStateConfig?.kind === 'p084-item-condition') {
    return createP084ItemConditionDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'p147-special-play') {
    return createP147SpecialPlayDemoState()
  }
  if (testStateConfig?.kind === 'bs11-097-099-special-play') {
    return createBs11097To099SpecialPlayGateDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-103-104-109-inspect') {
    return createBs11103104109InspectDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-106-107-110-condition') {
    return createBs11106107110ConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-088-105-attack-then') {
    return createBs11088105AttackThenDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-088-on-play') {
    return createBs11088OnPlayDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-084-trap') {
    return createBs11084TrapDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs11-016-hp-total') {
    return createBs11016HpTotalDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-086-087-attack-then') {
    return createBs11086087AttackThenDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-111-113-special-play') {
    return createBs111113SpecialPlayDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-114-on-play') {
    return createBs11114OnPlayDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-089-on-play') {
    return createBs11089OnPlayDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-115-special-play') {
    return createBs11115SpecialPlayDemoState(
      testStateConfig.cardNumber,
      testStateConfig.negative,
      testStateConfig.supportConditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs11-116-movement-protection') {
    return createBs11116MovementProtectionDemoState()
  }
  if (testStateConfig?.kind === 'bs11-090-extra-deck') {
    return createBs11090ExtraDeckDemoState(
      testStateConfig.conditionMet, testStateConfig.sourceCardNumber, testStateConfig.extraCardNumber,
    )
  }
  if (testStateConfig?.kind === 'bs11-116-extra-deck') {
    return createBs11116ExtraDeckDemoState(
      testStateConfig.conditionMet,
      testStateConfig.cardNumber,
      testStateConfig.missingRequirement,
    )
  }
  if (testStateConfig?.kind === 'bs2-015-cost') {
    return createBs2015CostDepartureDemoState(
      testStateConfig.replacementAvailable,
    )
  }
  if (testStateConfig?.kind === 'bs3-061-condition') {
    return createBs3SilverbellConditionDemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs4-condition') {
    return createBs4ConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs4-024-target-restriction') {
    return createBs4024TargetRestrictionDemoState()
  }
  if (testStateConfig?.kind === 'bs5-flip') {
    return createBs5FlipDemoState(
      testStateConfig.cardNumber,
      testStateConfig.activate,
    )
  }
  if (testStateConfig?.kind === 'bs5-faint') {
    return createBs5FaintDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs5-trap') {
    return createBs5TrapDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs5-item-condition') {
    return createBs5ItemConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs5-stage-condition') {
    return createBs5StageConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs6-condition') {
    return createBs6ConditionDemoState(
      testStateConfig.cardNumber,
      testStateConfig.conditionMet,
    )
  }
  if (testStateConfig?.kind === 'bs5-item-111') {
    return createBs5Item111DemoState(testStateConfig.conditionMet)
  }
  if (testStateConfig?.kind === 'bs3-121-special-victory') {
    return createBs3SpecialVictoryDemoState()
  }
  if (testStateConfig?.kind === 'soul-jam-019-equipped') {
    return createSoulJamEquippedDemoState('BS3-019', 'BS3-017')
  }
  if (testStateConfig?.kind === 'soul-jam-043-equipped') {
    return createSoulJamEquippedDemoState('BS3-043', 'BS3-025')
  }
  if (testStateConfig?.kind === 'soul-jam-066-equipped') {
    return createSoulJamEquippedDemoState('BS3-066', 'BS3-055')
  }
  if (testStateConfig?.kind === 'soul-jam-091-equipped') {
    return createSoulJamEquippedDemoState('BS3-091', 'BS3-088')
  }
  if (testStateConfig?.kind === 'soul-jam-115-equipped') {
    return createSoulJamEquippedDemoState('BS3-115', 'BS3-100')
  }
  if (testStateConfig?.kind === 'soul-jam-115-protection-demo') {
    return createSoulJam115ProtectionDemoState()
  }
  return createDemoSetupGame('player-one')
}

registerSyncTestStateResolver(createInitialTestStateGame)

export const resolveLocalTestState = (
  searchString: string,
  hostname: string,
): { config: NonNullable<TestStateConfig>; initialGame: GameState } | null => {
  const config = parseTestStateConfig(searchString, hostname)
  if (!config) return null
  return {
    config,
    initialGame: createInitialTestStateGame(config),
  }
}
