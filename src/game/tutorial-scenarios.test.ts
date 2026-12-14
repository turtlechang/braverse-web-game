import { describe, expect, it } from 'vitest'
import { applyGameCommand } from './commands'
import { getBreakAreaLevel } from './victory'
import {
  TUTORIAL_MISSIONS,
  getNextTutorialStageId,
  getTutorialMissionById,
} from './tutorial-scenarios'

describe('tutorial-scenarios', () => {
  it('3 個教學關卡皆產生合法 playing 狀態且初始目標為未完成', () => {
    expect(TUTORIAL_MISSIONS).toHaveLength(3)
    expect(getNextTutorialStageId('tutorial-1-basics')).toBe('tutorial-2-defense')
    expect(getNextTutorialStageId('tutorial-2-defense')).toBe('tutorial-3-advanced')
    expect(getNextTutorialStageId('tutorial-3-advanced')).toBeNull()

    for (const mission of TUTORIAL_MISSIONS) {
      const state = mission.createState()
      expect(state.status).toBe('playing')
      expect(mission.aiLevel).toBe(1)
      expect(state.players['player-one'].battleArea.length).toBeGreaterThan(0)
      expect(state.players['player-two'].battleArea.length).toBeGreaterThan(0)

      for (const objective of mission.objectives) {
        expect(
          objective.isCompleted(state),
          `${mission.id}:${objective.id} should start false`,
        ).toBe(false)
      }
    }
  })

  it('第 1 關：放置支援、宣告攻擊並擊倒對手餅乾後所有目標轉為完成', () => {
    const mission = getTutorialMissionById('tutorial-1-basics')
    let state = mission.createState()

    const supportCardId = state.players['player-one'].hand[0]!.instanceId
    state = applyGameCommand(state, {
      kind: 'place-support',
      playerId: 'player-one',
      instanceId: supportCardId,
    })
    expect(mission.objectives[0]!.isCompleted(state)).toBe(true)

    state = applyGameCommand(state, {
      kind: 'advance-phase',
      playerId: 'player-one',
    })
    expect(state.phase).toBe('main')

    const attackerId = state.players['player-one'].battleArea[0]!.card.instanceId
    const targetId = state.players['player-two'].battleArea[0]!.card.instanceId
    const paymentId = state.players['player-one'].supportArea[0]!.card.instanceId

    state = applyGameCommand(state, {
      kind: 'declare-attack',
      playerId: 'player-one',
      attackerInstanceId: attackerId,
      targetInstanceId: targetId,
      supportPaymentIds: [paymentId],
    })
    expect(mission.objectives[1]!.isCompleted(state)).toBe(true)

    if (state.pendingBattle?.stage === 'trap') {
      state = applyGameCommand(state, {
        kind: 'skip-trap',
        playerId: 'player-two',
      })
    }
    if (state.pendingBattle) {
      state = applyGameCommand(state, {
        kind: 'resolve-battle',
        playerId: 'player-one',
      })
    }

    expect(getBreakAreaLevel(state, 'player-two')).toBeGreaterThanOrEqual(1)
    expect(mission.objectives.every((obj) => obj.isCompleted(state))).toBe(true)
  })

  it('第 2 關：面對對手攻勢發動陷阱並結算後所有目標轉為完成', () => {
    const mission = getTutorialMissionById('tutorial-2-defense')
    let state = mission.createState()

    expect(state.pendingBattle?.stage).toBe('trap')
    const trapCard = state.players['player-one'].hand.find(
      (card) => card.id === 'ST1-020',
    )!
    const aiAttackerId = state.players['player-two'].battleArea[0]!.card.instanceId
    const paymentId = state.players['player-one'].supportArea[0]!.card.instanceId

    state = applyGameCommand(state, {
      kind: 'play-trap',
      playerId: 'player-one',
      trapInstanceId: trapCard.instanceId,
      paymentIds: [paymentId],
      targetIds: [aiAttackerId],
    })
    expect(mission.objectives[0]!.isCompleted(state)).toBe(true)

    if (state.pendingBattle?.stage === 'trap') {
      state = applyGameCommand(state, {
        kind: 'skip-trap',
        playerId: 'player-one',
      })
    }
    if (state.pendingBattle) {
      state = applyGameCommand(state, {
        kind: 'resolve-battle',
        playerId: 'player-two',
      })
    }

    expect(state.pendingBattle).toBeNull()
    expect(mission.objectives.every((obj) => obj.isCompleted(state))).toBe(true)
  })

  it('第 3 關：牌庫處於 Refresh 警戒且召喚 EXTRA BS8-005 後所有目標轉為完成', () => {
    const mission = getTutorialMissionById('tutorial-3-advanced')
    let state = mission.createState()

    expect(state.players['player-one'].deck.length).toBeLessThanOrEqual(6)
    const extraCard = state.players['player-one'].extraDeck?.[0]
    expect(extraCard?.id).toBe('BS8-005')

    state = applyGameCommand(state, {
      kind: 'play-extra-deck-cookie',
      playerId: 'player-one',
      instanceId: extraCard!.instanceId,
    })

    if (state.pendingOnPlay) {
      const opponentCookieIds = state.players['player-two'].battleArea.map(
        (slot) => slot.card.instanceId,
      )
      state = applyGameCommand(state, {
        kind: 'activate-skill',
        playerId: 'player-one',
        sourceInstanceId: state.pendingOnPlay.sourceInstanceId,
        trigger: 'on-play',
        paymentIds: [],
        effectTargets: [opponentCookieIds],
      })
    }

    for (let step = 0; step < 6 && state.pendingBattle; step += 1) {
      if (state.pendingBattle.stage === 'damage') {
        state = applyGameCommand(state, {
          kind: 'resolve-next-damage',
          playerId:
            state.pendingBattle.damagePlayerId ??
            state.pendingBattle.defenderPlayerId,
        })
      } else {
        state = applyGameCommand(state, {
          kind: 'resolve-battle',
          playerId: state.pendingBattle.attackerPlayerId,
        })
      }
    }

    expect(mission.objectives[0]!.isCompleted(state)).toBe(true)
    expect(getBreakAreaLevel(state, 'player-two')).toBeGreaterThanOrEqual(1)
    expect(mission.objectives.every((obj) => obj.isCompleted(state))).toBe(true)
  })
})
