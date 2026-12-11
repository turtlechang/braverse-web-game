import type { GameState, PlayerId } from '../../game/core'

export interface ResolutionBreadcrumbStep {
  id: string
  label: string
  ownerLabel?: string
  isCurrent: boolean
}

const ownerLabelFor = (
  game: GameState,
  playerId: PlayerId,
  viewerPlayerId: PlayerId,
): string =>
  playerId === viewerPlayerId ? '我方' : game.players[playerId].name

/**
 * 從唯讀 GameState 推導巢狀結算堆疊的麵包屑路徑（由外層到目前正在處理的內層）。
 * 僅做純函式投影，不修改規則狀態；無待處理決策時回傳空陣列。
 */
export function deriveResolutionBreadcrumb(
  game: GameState,
  viewerPlayerId: PlayerId,
): ResolutionBreadcrumbStep[] {
  if (game.status !== 'playing') return []

  const rawSteps: Array<Omit<ResolutionBreadcrumbStep, 'isCurrent'>> = []

  // 1. 被暫停的外層技能／效果佇列
  if (game.suspendedAbilityEffects?.length) {
    game.suspendedAbilityEffects.forEach((entry, index) => {
      rawSteps.push({
        id: `suspended-ability-${index}-${entry.sourceInstanceId}`,
        label: `${entry.sourceCardName ?? '技能效果'}（暫停中）`,
        ownerLabel: ownerLabelFor(game, entry.playerId, viewerPlayerId),
      })
    })
  }

  // 2. 戰鬥與傷害進度（含陷阱／阻擋／逐點傷害／FLIP／攻擊後效果）
  const battle = game.pendingBattle
  if (battle) {
    if (battle.stage === 'trap') {
      rawSteps.push({
        id: 'battle-attack',
        label: '攻擊宣告',
        ownerLabel: ownerLabelFor(game, battle.attackerPlayerId, viewerPlayerId),
      })
      rawSteps.push({
        id: 'battle-defense-response',
        label: '防禦回應',
        ownerLabel: ownerLabelFor(game, battle.defenderPlayerId, viewerPlayerId),
      })
    } else if (battle.stage === 'damage' || battle.stage === 'flip') {
      const total = Math.max(1, battle.declaredDamage)
      const currentPoint = Math.min(
        total,
        Math.max(
          1,
          total - battle.remainingDamage + (battle.stage === 'flip' ? 0 : 1),
        ),
      )
      const damageKind = battle.effectDamageSequence ? '效果傷害' : '普通傷害'
      const progressText = total > 1 ? ` (${currentPoint}/${total})` : ''
      rawSteps.push({
        id: 'battle-damage',
        label: `${damageKind}${progressText}`,
        ownerLabel: ownerLabelFor(
          game,
          battle.damagePlayerId ?? battle.defenderPlayerId,
          viewerPlayerId,
        ),
      })
      if (battle.stage === 'flip') {
        rawSteps.push({
          id: 'battle-flip',
          label: battle.revealedHpCard?.name
            ? `FLIP（${battle.revealedHpCard.name}）`
            : 'FLIP 觸發',
          ownerLabel: ownerLabelFor(
            game,
            battle.damagePlayerId ?? battle.defenderPlayerId,
            viewerPlayerId,
          ),
        })
      }
    } else if (battle.stage === 'attack-effect') {
      rawSteps.push({
        id: 'battle-attack-effect',
        label: '攻擊後效果',
        ownerLabel: ownerLabelFor(game, battle.attackerPlayerId, viewerPlayerId),
      })
    }
  }

  // 3. 目前活躍的技能／道具／場景／陷阱效果佇列
  if (game.pendingAbilityEffect) {
    const ability = game.pendingAbilityEffect
    const total = Math.max(1, ability.effects.length)
    const stepIndex = Math.min(total, ability.effectIndex + 1)
    const progress = total > 1 ? ` (${stepIndex}/${total})` : ''
    rawSteps.push({
      id: `ability-${ability.sourceInstanceId}-${ability.effectIndex}`,
      label: `${ability.sourceCardName ?? '卡牌效果'}${progress}`,
      ownerLabel: ownerLabelFor(game, ability.playerId, viewerPlayerId),
    })
  }

  // 4. 同時觸發效果排序
  if (game.pendingEffectOrder && !game.pendingEffectOrder.resolvedOrder) {
    rawSteps.push({
      id: 'effect-order',
      label: '決定結算順序',
      ownerLabel: ownerLabelFor(
        game,
        game.pendingEffectOrder.playerId,
        viewerPlayerId,
      ),
    })
  }

  // 5. 昏厥觸發效果佇列
  if (game.pendingFaintEffects?.length) {
    const count = game.pendingFaintEffects.length
    rawSteps.push({
      id: 'faint-effects',
      label: count > 1 ? `昏厥觸發 (${count})` : '昏厥觸發',
      ownerLabel: ownerLabelFor(
        game,
        game.pendingFaintEffects[0].sourcePlayerId,
        viewerPlayerId,
      ),
    })
  }

  // 6. 受傷後觸發效果佇列
  if (game.pendingAfterDamageEffects?.length) {
    const count = game.pendingAfterDamageEffects.length
    rawSteps.push({
      id: 'after-damage-effects',
      label: count > 1 ? `受傷後觸發 (${count})` : '受傷後觸發',
      ownerLabel: ownerLabelFor(
        game,
        game.pendingAfterDamageEffects[0].sourcePlayerId,
        viewerPlayerId,
      ),
    })
  }

  // 7. 牌庫檢視 / 選擇抽牌 / 對手棄牌
  if (game.pendingInspectDeck) {
    rawSteps.push({
      id: 'inspect-deck',
      label: '檢視牌庫',
      ownerLabel: ownerLabelFor(
        game,
        game.pendingInspectDeck.playerId,
        viewerPlayerId,
      ),
    })
  }

  if (game.pendingDrawUpTo) {
    rawSteps.push({
      id: 'draw-up-to',
      label: `選擇抽牌（最多 ${game.pendingDrawUpTo.max} 張）`,
      ownerLabel: ownerLabelFor(
        game,
        game.pendingDrawUpTo.playerId,
        viewerPlayerId,
      ),
    })
  }

  if (game.pendingOpponentHandDiscard) {
    rawSteps.push({
      id: 'opponent-hand-discard',
      label: '棄置手牌',
      ownerLabel: ownerLabelFor(
        game,
        game.pendingOpponentHandDiscard.playerId,
        viewerPlayerId,
      ),
    })
  }

  // 8. 牌庫 Refresh（插入型強制處理）
  if (game.pendingRefresh) {
    rawSteps.push({
      id: `refresh-${game.pendingRefresh.playerId}`,
      label: '牌庫 Refresh',
      ownerLabel: ownerLabelFor(
        game,
        game.pendingRefresh.playerId,
        viewerPlayerId,
      ),
    })
  }

  // 9. 戰鬥區補位
  if (game.pendingReplacement) {
    const firstTask = game.pendingReplacement.tasks[0]
    rawSteps.push({
      id: 'replacement',
      label: '戰鬥區補位',
      ownerLabel: firstTask
        ? ownerLabelFor(game, firstTask.playerId, viewerPlayerId)
        : undefined,
    })
  }

  return rawSteps.map((step, index) => ({
    ...step,
    isCurrent: index === rawSteps.length - 1,
  }))
}
