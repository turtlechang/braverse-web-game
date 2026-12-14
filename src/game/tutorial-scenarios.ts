import { beginAttack } from './battle'
import { buildScenarioState } from './scenario'
import { createInitialTurnTrackers } from './turn-trackers'
import { getBreakAreaLevel } from './victory'
import type { GameState } from './types'
import type { TutorialStageId } from './tutorial-meta'

export type { TutorialStageId } from './tutorial-meta'
export {
  TUTORIAL_STAGE_SUMMARIES,
  getNextTutorialStageId,
  type TutorialStageSummary,
} from './tutorial-meta'

export interface TutorialObjective {
  id: string
  label: string
  isCompleted: (game: GameState) => boolean
}

export interface TutorialMissionDefinition {
  id: TutorialStageId
  stageNumber: 1 | 2 | 3
  title: string
  subtitle: string
  tip: string
  aiLevel: 1
  createState: () => GameState
  objectives: readonly TutorialObjective[]
}

const buildVerifiedScenario = (
  label: string,
  config: Parameters<typeof buildScenarioState>[0],
): GameState => {
  const built = buildScenarioState(config)
  if (!built.state || built.errors.length > 0) {
    throw new Error(
      `教學關卡「${label}」初始化失敗：${built.errors.join('；') || '未知錯誤'}`,
    )
  }
  return {
    ...built.state,
    ...createInitialTurnTrackers(),
    commandLog: [],
  }
}

const createStage1BasicsState = (): GameState => {
  const base = buildVerifiedScenario('tutorial-1-basics', {
    player: {
      battle: [{ cardNumber: 'ST1-011', hp: 2 }],
      hand: ['ST1-011', 'ST1-012'],
      deck: [
        'ST1-011',
        'ST1-012',
        'ST1-005',
        'ST1-006',
        'ST1-011',
        'ST1-012',
        'ST1-005',
        'ST1-006',
        'ST1-011',
        'ST1-012',
      ],
      breakArea: [],
      supportCount: 1,
      supportCards: ['ST1-011'],
    },
    ai: {
      battle: [
        { cardNumber: 'ST1-011', hp: 1 },
        { cardNumber: 'ST1-012', hp: 3 },
      ],
      hand: ['ST1-011'],
      deck: ['ST1-011', 'ST1-012', 'ST1-005', 'ST1-006'],
      breakArea: [],
      supportCount: 1,
      supportCards: ['ST1-011'],
    },
  })

  return {
    ...base,
    activePlayerId: 'player-one',
    turnNumber: 2,
    phase: 'support',
    supportPlacedThisTurn: false,
  }
}

const createStage2DefenseState = (): GameState => {
  const base = buildVerifiedScenario('tutorial-2-defense', {
    player: {
      battle: [
        { cardNumber: 'ST1-011', hp: 2, hpCards: ['ST1-001', 'ST1-011'] },
        { cardNumber: 'BS1-009', hp: 3 },
      ],
      hand: ['ST1-020', 'ST1-011'],
      deck: ['ST1-011', 'ST1-012', 'ST1-005', 'ST1-006', 'ST1-001'],
      breakArea: [],
      supportCount: 3,
      supportCards: ['ST1-011', 'ST1-011', 'ST1-011'],
    },
    ai: {
      battle: [{ cardNumber: 'ST1-002', hp: 2 }],
      hand: ['ST1-011'],
      deck: ['ST1-011', 'ST1-012', 'ST1-005', 'ST1-006'],
      breakArea: [],
      supportCount: 2,
      supportCards: ['ST1-011', 'ST1-011'],
    },
  })

  const opponentTurnState: GameState = {
    ...base,
    activePlayerId: 'player-two',
    turnNumber: 2,
    phase: 'main',
  }

  const aiAttacker = opponentTurnState.players['player-two'].battleArea[0]!
  const playerTarget = opponentTurnState.players['player-one'].battleArea[0]!
  const aiPaymentIds = opponentTurnState.players['player-two'].supportArea
    .slice(0, 2)
    .map((slot) => slot.card.instanceId)

  const battleState = beginAttack(
    opponentTurnState,
    aiAttacker.card.instanceId,
    playerTarget.card.instanceId,
    aiPaymentIds,
  )

  return {
    ...battleState,
    commandLog: [],
  }
}

const createStage3AdvancedState = (): GameState => {
  const base = buildVerifiedScenario('tutorial-3-advanced', {
    player: {
      battle: [{ cardNumber: 'ST1-011', hp: 2 }],
      hand: ['ST1-011', 'ST1-005'],
      deck: ['ST1-011', 'ST1-012', 'ST1-005', 'ST1-006', 'ST1-001', 'ST1-002'],
      extraDeck: ['BS8-005'],
      breakArea: ['ST1-011', 'ST1-012'],
      supportCount: 3,
      supportCards: ['ST1-011', 'ST1-011', 'ST1-011'],
      discardPile: ['ST1-011', 'ST1-012', 'ST1-005', 'ST1-006'],
    },
    ai: {
      battle: [
        { cardNumber: 'ST1-011', hp: 1 },
        { cardNumber: 'ST1-002', hp: 2 },
      ],
      hand: ['ST1-011'],
      deck: ['ST1-011', 'ST1-012', 'ST1-005', 'ST1-006'],
      breakArea: [],
      supportCount: 2,
      supportCards: ['ST1-011', 'ST1-011'],
    },
  })

  return {
    ...base,
    players: {
      ...base.players,
      'player-one': {
        ...base.players['player-one'],
        // 保留 6 張真實卡片以觸發牌庫 <= 6 的 Refresh 警戒提示（召喚 BS8-005 需 5 張 HP 卡後僅剩 1 張）
        deck: base.players['player-one'].deck.slice(0, 6),
      },
    },
    activePlayerId: 'player-one',
    turnNumber: 2,
    phase: 'main',
    // 本回合我方已有 2 張餅乾昏厥，立即滿足 BS8-005 Avatar of Ruin 的 EXTRA 登場條件
    cookiesFaintedThisTurn: {
      'player-one': 2,
      'player-two': 0,
    },
  }
}

export const TUTORIAL_MISSIONS: readonly TutorialMissionDefinition[] = [
  {
    id: 'tutorial-1-basics',
    stageNumber: 1,
    title: '第 1 關｜基礎登場、支援能量與 Break LV.10',
    subtitle:
      '學習放置支援能量、宣告攻擊，並將對手餅乾送入休息區累積 Break LV。',
    tip: '先將手牌 1 張卡放入支援區補充能量，進入主要階段後點選 GingerBrave 攻擊對手 HP 1 的餅乾！',
    aiLevel: 1,
    createState: createStage1BasicsState,
    objectives: [
      {
        id: 'place-support',
        label: '在支援階段放置 1 張支援能量卡（支援區 >= 2 張）',
        isCompleted: (game) =>
          game.players['player-one'].supportArea.length >= 2 ||
          game.supportPlacedThisTurn,
      },
      {
        id: 'declare-attack',
        label: '宣告攻擊對手的戰鬥區餅乾',
        isCompleted: (game) =>
          Boolean(game.pendingBattle) ||
          (game.commandLog ?? []).some(
            (entry) =>
              entry.playerId === 'player-one' &&
              (entry.commandKind === 'declare-attack' ||
                entry.commandKind === 'attack'),
          ) ||
          game.players['player-one'].battleArea.some((slot) => slot.rested),
      },
      {
        id: 'push-break-lv',
        label: '擊倒對手餅乾，使對手 Break LV >= 1',
        isCompleted: (game) => getBreakAreaLevel(game, 'player-two') >= 1,
      },
    ],
  },
  {
    id: 'tutorial-2-defense',
    stageNumber: 2,
    title: '第 2 關｜防禦反制：Trap、Blocker 與 FLIP 救援',
    subtitle:
      '在對手攻擊視窗運用陷阱卡、Blocker 轉移或 HP 區 FLIP 救援守住戰線。',
    tip: '對手正攻擊你的 GingerBrave！可發動手牌陷阱「Overhydrated Dough Swamp」降低攻擊力，或使用「Affogato Cookie」的 Blocker 替身承傷。',
    aiLevel: 1,
    createState: createStage2DefenseState,
    objectives: [
      {
        id: 'use-defense-response',
        label: '於防禦視窗發動陷阱（Trap）或 Blocker 干擾對手攻勢',
        isCompleted: (game) =>
          (game.commandLog ?? []).some(
            (entry) =>
              entry.playerId === 'player-one' &&
              (entry.commandKind === 'play-trap' ||
                entry.commandKind === 'play-blocker'),
          ) ||
          game.players['player-one'].discardPile.some(
            (card) => card.id === 'ST1-020',
          ) ||
          game.players['player-one'].supportArea.some((slot) => slot.rested),
      },
      {
        id: 'survive-attack',
        label: '完成戰鬥結算並守住我方 GingerBrave 不昏厥',
        isCompleted: (game) =>
          game.pendingBattle === null &&
          game.players['player-one'].battleArea.some(
            (slot) => slot.card.id === 'ST1-011',
          ),
      },
    ],
  },
  {
    id: 'tutorial-3-advanced',
    stageNumber: 3,
    title: '第 3 關｜Refresh 風險與 EXTRA 覺醒展開',
    subtitle:
      '辨識牌庫見底的 Refresh 警戒（<= 6 張），並在滿足條件時從 EXTRA Deck 召喚主力。',
    tip: '注意左下角牌庫僅剩 6 張的 Refresh 警示！本回合我方已有 2 張餅乾昏厥，立即開啟 EXTRA 牌組召喚「Avatar of Ruin (BS8-005)」觸發全場 1 傷壓制對手。',
    aiLevel: 1,
    createState: createStage3AdvancedState,
    objectives: [
      {
        id: 'play-extra-cookie',
        label: '從 EXTRA Deck 召喚「Avatar of Ruin」登場',
        isCompleted: (game) =>
          game.players['player-one'].battleArea.some(
            (slot) => slot.card.id === 'BS8-005',
          ) ||
          (game.commandLog ?? []).some(
            (entry) =>
              entry.playerId === 'player-one' &&
              entry.commandKind === 'play-extra-deck-cookie',
          ),
      },
      {
        id: 'extra-break-pressure',
        label: '透過 EXTRA 登場效果或攻擊使對手 Break LV >= 1',
        isCompleted: (game) => getBreakAreaLevel(game, 'player-two') >= 1,
      },
    ],
  },
] as const

export const getTutorialMissionById = (
  id: TutorialStageId,
): TutorialMissionDefinition => {
  const mission = TUTORIAL_MISSIONS.find((candidate) => candidate.id === id)
  if (!mission) {
    throw new Error(`找不到教學關卡：${id}`)
  }
  return mission
}
