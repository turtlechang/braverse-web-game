import { applyGameCommand, getPendingDecision, type AttackCommand, type PlayerActionCommand } from '../../commands'
import { getActingPlayerId } from '../../controller'
import { getAttackDamageAgainst, isOpponentDamagePrevented } from '../../effects/combat'
import { getAttackEnergyCost, selectEnergyPayment } from '../../energy'
import { getCookieEffectiveLevel, getOpponentId } from '../../helpers'
import { getLegalTurnCommands } from '../../legal-actions'
import { maskGameStateForViewer } from '../../masked-state'
import { hasBlockingPending } from '../../pending'
import { createPlayerView, type PlayerView } from '../../player-view'
import type { GameState, PlayerId } from '../../types'
import { handleAiPendingBattle } from '../battle-handler'
import { isAllowedAiDeploymentCommand } from '../deployment-policy'
import { getSupportsAfterNextActive } from '../next-active-pressure'
import { handleAiPendingDecision } from '../pending-handler'
import { hasPayableTrap, hasReadyBlocker } from './defensive-reserve'
import { evaluatePublicMinimaxCounterplay } from './lv5-minimax'

const MAX_ROLLOUT_STEPS = 72
const MAX_ROOT_CANDIDATES = 10

const BREAK_CURVE = [0, 20, 42, 66, 92, 120, 155, 198, 250, 315, 1000] as const

const supportRampValue = (count: number): number => {
  if (count <= 0) return 0
  if (count <= 6) return count * 16
  if (count === 7) return 6 * 16 + 10
  return 6 * 16 + 10 + (count - 7) * 4
}

const breakCurveValue = (breakLevel: number): number => {
  if (breakLevel <= 0) return 0
  if (breakLevel >= 10) return 1000
  return BREAK_CURVE[breakLevel] ?? 1000
}

const sumBreakLevel = (cards: readonly { level: number }[]): number =>
  cards.reduce((sum, card) => sum + card.level, 0)

/**
 * Lv.5 end-of-turn public board evaluation (PlayerView-only):
 * - Non-linear Break race curve
 * - Combat-effective board presence (HP, attack power, energy payability)
 * - True 2-ply opponent counterattack minimax on the post-combat board
 */
export const scoreLv5EndOfTurnView = (
  view: PlayerView,
  options: { afterOpponentCounterTurn?: boolean } = {},
): number => {
  if (view.status === 'finished') {
    if (!view.result) return 0
    return view.result.winnerId === view.viewerId ? 50000 : -50000
  }

  const { self, opponent } = view
  const selfSupportsNext = getSupportsAfterNextActive(self)
  const oppSupportsNext = getSupportsAfterNextActive(opponent)

  const scoreSelfBoard = (
    cookies: PlayerView['self']['battleArea'],
    nextSupports: ReturnType<typeof getSupportsAfterNextActive>,
  ): number => {
    let total = 0
    for (const cookie of cookies) {
      const level = cookie.printedLevel ?? cookie.card.level
      const attack = cookie.card.nonAttackable ? 0 : (cookie.card.attack ?? 0)
      total += 20 + level * 6 + cookie.hpCount * 14 + attack * 6
      if (attack > 0 && selectEnergyPayment(getAttackEnergyCost(cookie.card), nextSupports) !== null) {
        total += 10
      }
      if (cookie.hpCount <= 1) {
        total -= 14
      }
    }
    return total
  }

  const scoreOpponentBoard = (
    cookies: PlayerView['opponent']['battleArea'],
    nextSupports: ReturnType<typeof getSupportsAfterNextActive>,
  ): number => {
    let total = 0
    for (const cookie of cookies) {
      const level = cookie.printedLevel ?? cookie.card.level
      const attack = cookie.card.nonAttackable ? 0 : (cookie.card.attack ?? 0)
      total += 38 + level * 10 + cookie.hpCount * 26 + attack * 8
      if (attack > 0 && selectEnergyPayment(getAttackEnergyCost(cookie.card), nextSupports) !== null) {
        total += 10
      }
      if (cookie.hpCount <= 1) {
        total -= 10
      }
    }
    return total
  }

  const selfHealthyCount = self.battleArea.filter((cookie) => cookie.hpCount >= 2).length
  const oppHealthyCount = opponent.battleArea.filter((cookie) => cookie.hpCount >= 2).length
  const boardScore =
    scoreSelfBoard(self.battleArea, selfSupportsNext) -
    scoreOpponentBoard(opponent.battleArea, oppSupportsNext) +
    (selfHealthyCount >= 2 ? 12 : 0) -
    (oppHealthyCount >= 2 ? 12 : 0)

  const selfBreak = sumBreakLevel(self.breakArea)
  const oppBreak = sumBreakLevel(opponent.breakArea)
  const breakScore = breakCurveValue(oppBreak) - Math.round(breakCurveValue(selfBreak) * 1.05)

  const handCookies = view.hand.filter((c) => c.type === 'cookie' && !c.extraDeckOrigin).length
  const replacementReservePenalty =
    handCookies === 0 && self.battleArea.length <= 2
      ? -60
      : handCookies === 1 && self.battleArea.length <= 1
        ? -18
        : 0
  const effectiveHandValue = (count: number): number =>
    Math.min(5, count) * 7 + Math.max(0, count - 5) * 2
  const handScore = effectiveHandValue(self.handCount) - Math.round(effectiveHandValue(opponent.handCount) * 0.45) + replacementReservePenalty
  const activeSupports = self.supportArea.filter((support) => !support.rested).length
  // After opponent's counter-turn has already been simulated, our next phase is
  // our own Active phase (all supports untap), so do not reward unused active
  // supports or unspent defense traps after the counter-turn is over.
  const baseSupportValue =
    supportRampValue(self.supportArea.length) -
    Math.round(supportRampValue(opponent.supportArea.length) * 0.4)
  const resourceScore = options.afterOpponentCounterTurn
    ? baseSupportValue
    : baseSupportValue + activeSupports * 8
  const stageScore = (self.stage ? 10 : 0) - (opponent.stage ? 8 : 0)
  // Account for deck-burn / Refresh risk when deploying high-HP cookies or drawing heavily.
  const deckValue = (count: number): number => {
    let val = count * 3
    if (count <= 10) val -= (10 - count) * 5
    if (count <= 5) val -= (5 - count) * 12
    return val
  }
  const deckScore = deckValue(self.deckCount) - Math.round(deckValue(opponent.deckCount) * 0.4)

  const hasDefense = hasPayableTrap(view) || hasReadyBlocker(view)
  const oppHasThreat = opponent.battleArea.some(
    (cookie) => !cookie.card.nonAttackable && cookie.card.attack > 0,
  )
  const defenseBonus = !options.afterOpponentCounterTurn && hasDefense && oppHasThreat ? 18 : 0

  const minimax = evaluatePublicMinimaxCounterplay(view)
  const minimaxScale = options.afterOpponentCounterTurn
    ? (minimax.projectedLethal ? 0.25 : 0.12)
    : (minimax.projectedLethal ? 0.65 : 0.38)
  const counterLethalSurvival = !options.afterOpponentCounterTurn && minimax.projectedLethal
    ? (hasDefense ? -120 : -240)
    : 0
  const counterplayScore = Math.round(minimax.worstCaseScore * minimaxScale) + counterLethalSurvival

  // 3rd-ply public next-turn lethal setup: reward leaving a surviving board that
  // can publicly knock out opponent cookies (especially for Break 10) next turn.
  let nextTurnOffenseBonus = 0
  if (options.afterOpponentCounterTurn && self.battleArea.length > 0 && opponent.battleArea.length > 0) {
    let remainingSupports = selfSupportsNext
    const targetHps = opponent.battleArea.map((c) => ({
      hp: c.hpCount,
      level: c.printedLevel ?? c.card.level,
    }))
    const readyAttackers = self.battleArea
      .filter((c) => !c.card.nonAttackable && c.card.attack > 0)
      .sort((a, b) => b.card.attack - a.card.attack)
    let projectedBreakGain = 0
    for (const attacker of readyAttackers) {
      const payment = selectEnergyPayment(getAttackEnergyCost(attacker.card), remainingSupports)
      if (!payment) continue
      const paidSet = new Set(payment)
      remainingSupports = remainingSupports.map((s) =>
        paidSet.has(s.card.instanceId) ? { ...s, rested: true } : s,
      )
      // Prefer highest-level target we can KO; otherwise highest-level lowest-HP target.
      let bestIdx = -1
      for (let i = 0; i < targetHps.length; i += 1) {
        if (targetHps[i]!.hp <= 0) continue
        if (bestIdx === -1) {
          bestIdx = i
          continue
        }
        const curKills = attacker.card.attack >= targetHps[i]!.hp
        const bestKills = attacker.card.attack >= targetHps[bestIdx]!.hp
        if (curKills && !bestKills) bestIdx = i
        else if (curKills === bestKills && targetHps[i]!.level > targetHps[bestIdx]!.level) bestIdx = i
      }
      if (bestIdx !== -1) {
        targetHps[bestIdx]!.hp -= attacker.card.attack
        if (targetHps[bestIdx]!.hp <= 0) {
          projectedBreakGain += targetHps[bestIdx]!.level
        }
      }
    }
    if (oppBreak + projectedBreakGain >= 10) {
      nextTurnOffenseBonus = 110
    } else if (projectedBreakGain > 0) {
      nextTurnOffenseBonus = Math.min(60, projectedBreakGain * 18)
    }
  }

  return (
    boardScore +
    breakScore +
    handScore +
    resourceScore +
    stageScore +
    deckScore +
    defenseBonus +
    counterplayScore +
    nextTurnOffenseBonus
  )
}

const scoreGreedyFollowupAttack = (
  state: GameState,
  playerId: PlayerId,
  attack: AttackCommand,
): number => {
  const opponentId = getOpponentId(playerId)
  const target = state.players[opponentId].battleArea.find(
    (cookie) => cookie.card.instanceId === attack.targetInstanceId,
  )
  if (!target) return -1000
  if (isOpponentDamagePrevented(state, attack.targetInstanceId, playerId)) return -200
  const damage = getAttackDamageAgainst(state, attack.attackerInstanceId, attack.targetInstanceId)
  if (damage <= 0) return -100
  const hp = target.hpCards.length
  const ko = damage >= hp
  const targetLevel = getCookieEffectiveLevel(target)
  const oppBreak = sumBreakLevel(state.players[opponentId].breakArea)
  if (ko && oppBreak + targetLevel >= 10) return 10000
  const overkill = Math.max(0, damage - hp)
  const koValue = ko ? 320 + targetLevel * 35 + (target.card.attack ?? 0) * 18 : 0
  return koValue + Math.min(damage, hp) * 28 - overkill * 6 - attack.supportPaymentIds.length * 6
}

const chooseGreedyFollowupCommand = (
  state: GameState,
  playerId: PlayerId,
): PlayerActionCommand | null => {
  const legal = getLegalTurnCommands(state, playerId).filter((command) =>
    isAllowedAiDeploymentCommand(state, playerId, command),
  )
  if (legal.length === 0) return null

  const attacks = legal.filter((command): command is AttackCommand => command.kind === 'attack')
  if (attacks.length > 0) {
    let bestAttack = attacks[0]!
    let bestScore = scoreGreedyFollowupAttack(state, playerId, bestAttack)
    for (let i = 1; i < attacks.length; i += 1) {
      const candidate = attacks[i]!
      const score = scoreGreedyFollowupAttack(state, playerId, candidate)
      if (score > bestScore) {
        bestScore = score
        bestAttack = candidate
      }
    }
    if (bestScore > 0) return bestAttack
  }

  const self = state.players[playerId]
  const extraPlays = legal.filter((command) => command.kind === 'play-extra-deck-cookie')
  if (extraPlays.length > 0 && self.battleArea.length <= 2) {
    return extraPlays[0]!
  }
  const handCookies = self.hand.filter((card) => card.type === 'cookie' && !card.extraDeckOrigin)
  const oppCount = state.players[getOpponentId(playerId)].battleArea.length
  const needsBoardParity =
    self.battleArea.length === 1 &&
    handCookies.length >= 2 &&
    (oppCount >= 2 || self.battleArea[0]!.hpCards.length <= 2)
  if (self.battleArea.length === 0 || needsBoardParity) {
    const deploys = legal.filter((command) => command.kind === 'deploy-cookie')
    if (deploys.length > 0) {
      let bestDeploy = deploys[0]!
      let bestDeployScore = -Infinity
      for (const deploy of deploys) {
        if (deploy.kind !== 'deploy-cookie') continue
        const card = self.hand.find((c) => c.instanceId === deploy.instanceId)
        if (!card || card.type !== 'cookie') continue
        const canAttackNow =
          card.attack > 0 &&
          selectEnergyPayment(getAttackEnergyCost(card), self.supportArea) !== null
        const deployScore =
          card.hp * 14 + card.attack * 10 + card.level * 5 + (canAttackNow ? 30 : 0) -
          (card.officialType === 'flip' || Boolean(card.flip) ? 20 : 0)
        if (deployScore > bestDeployScore) {
          bestDeployScore = deployScore
          bestDeploy = deploy
        }
      }
      if (bestDeployScore > 30 || self.battleArea.length === 0) return bestDeploy
    }
  }

  return legal.find((command) => command.kind === 'advance-phase') ?? null
}

const toExecutableCommand = (command: PlayerActionCommand): PlayerActionCommand =>
  command.kind === 'attack' ? { ...command, kind: 'declare-attack' } : command

const rolloutMaskedTurn = (
  initialMaskedState: GameState,
  playerId: PlayerId,
  shuffleSeed: number,
): number | null => {
  let current = initialMaskedState
  const startTurn = initialMaskedState.turnNumber
  const opponentId = getOpponentId(playerId)
  let opponentSkippedReplacements = 0
  let reachedOpponentMain = false

  for (let step = 0; step < MAX_ROLLOUT_STEPS; step += 1) {
    if (current.status !== 'playing') break
    if (current.turnNumber > startTurn + 1) break

    const hasPending =
      Boolean(getPendingDecision(current)) ||
      hasBlockingPending(current) ||
      Boolean(current.pendingBattle)

    if (hasPending) {
      const actor = getActingPlayerId(current)
      // On a masked state, opponent's hidden hand has no known cookies for replacement.
      if (current.pendingReplacement && actor !== playerId) {
        const oppHandCount = current.players[actor].hand.length
        try {
          const skipped = applyGameCommand(current, { kind: 'skip-replacement', playerId: actor }, { shuffleSeed: shuffleSeed + step + 1 })
          if (skipped !== current) {
            if (oppHandCount > 0) {
              opponentSkippedReplacements += 1
            }
            current = skipped
            continue
          }
        } catch {
          break
        }
      }
      if (current.pendingRefresh) {
        // Stop on pending Refresh so we don't speculate on unknown deck order.
        break
      }
      // Use Lv.5 defense/replacement for our own decisions, Lv.2 for opponent's public board responses.
      const responseLevel = actor === playerId ? 5 : 2
      let resolved: ReturnType<typeof handleAiPendingDecision>
      try {
        resolved =
          handleAiPendingDecision(current, actor, { level: responseLevel, shuffleSeed: shuffleSeed + step + 1 }) ??
          handleAiPendingBattle(current, actor, responseLevel, undefined, shuffleSeed + step + 1)
      } catch {
        break
      }
      if (!resolved || resolved.state === current) break
      current = resolved.state
      continue
    }

    if (current.turnNumber === startTurn && current.activePlayerId === playerId) {
      if (current.phase === 'support' || current.phase === 'end' || current.phase === 'active' || current.phase === 'draw') {
        try {
          const advanced = applyGameCommand(current, { kind: 'advance-phase', playerId }, {
            shuffleSeed: shuffleSeed + step + 1,
          })
          if (advanced === current) break
          current = advanced
          continue
        } catch {
          break
        }
      }
      if (current.phase === 'main') {
        const nextCommand = chooseGreedyFollowupCommand(current, playerId)
        if (!nextCommand) break
        try {
          const nextState = applyGameCommand(current, toExecutableCommand(nextCommand), {
            shuffleSeed: shuffleSeed + step + 1,
          })
          if (nextState === current) break
          current = nextState
          continue
        } catch {
          break
        }
      }
      break
    }

    // Ply 2: Opponent's public counter-turn (only visible board attackers & supports).
    if (current.turnNumber === startTurn + 1 && current.activePlayerId === opponentId) {
      if (current.phase === 'active' || current.phase === 'draw' || current.phase === 'support') {
        try {
          const advanced = applyGameCommand(current, { kind: 'advance-phase', playerId: opponentId }, {
            shuffleSeed: shuffleSeed + step + 1,
          })
          if (advanced === current) break
          current = advanced
          continue
        } catch {
          break
        }
      }
      if (current.phase === 'main') {
        reachedOpponentMain = true
        const oppCommand = chooseGreedyFollowupCommand(current, opponentId)
        if (!oppCommand || oppCommand.kind === 'advance-phase') break
        try {
          const nextState = applyGameCommand(current, toExecutableCommand(oppCommand), {
            shuffleSeed: shuffleSeed + step + 1,
          })
          if (nextState === current) break
          current = nextState
          continue
        } catch {
          break
        }
      }
      break
    }

    break
  }

  // Never score an incomplete battle state (where attacker/supports are rested
  // before combat damage has settled).
  if (current.status === 'playing' && current.pendingBattle) {
    return null
  }

  // If opponent only "lost" via no-cookie-available because we forced skip-replacement
  // on a masked hidden hand, do NOT treat it as a +50000 guaranteed win! Score the
  // non-terminal board state instead (with realistic expected replacement adjustment).
  const fakeNoCookieWin =
    current.status === 'finished' &&
    current.result?.winnerId === playerId &&
    current.result.reason === 'no-cookie-available' &&
    opponentSkippedReplacements > 0

  const viewForScoring = fakeNoCookieWin
    ? createPlayerView({ ...current, status: 'playing', result: null }, playerId)
    : createPlayerView(current, playerId)

  const replacementAdjustment = opponentSkippedReplacements * 45
  return (
    scoreLv5EndOfTurnView(viewForScoring, { afterOpponentCounterTurn: reachedOpponentMain }) -
    replacementAdjustment
  )
}

export interface Lv5LookaheadAbilityCandidate {
  action: 'activate-skill' | 'play-item' | 'activate-stage'
  description: string
  maskedAfterState: GameState
  applyToRealState: () => GameState | null
}

export interface Lv5LookaheadResult {
  command?: PlayerActionCommand
  ability?: Lv5LookaheadAbilityCandidate
  lookaheadScore: number
  baselineScore: number
  advantage: number
}

/**
 * Pure, hidden-info-safe 2-ply masked turn lookahead for Lv.5 MAIN phase.
 * Compares legal root attacks, deployments, and phase-end against the baseline
 * decision by rolling out the masked public rest of turn and evaluating the
 * post-combat board with 2-ply opponent counterattack minimax.
 */
const countPreservedPayables = (
  state: GameState,
  playerId: PlayerId,
  attack: AttackCommand,
): number => {
  const player = state.players[playerId]
  const spent = new Set(attack.supportPaymentIds)
  const remainingSupports = player.supportArea.map((support) =>
    spent.has(support.card.instanceId) ? { ...support, rested: true } : support,
  )
  let count = 0
  for (const cookie of player.battleArea) {
    if (
      cookie.card.instanceId === attack.attackerInstanceId ||
      cookie.rested ||
      cookie.card.nonAttackable ||
      cookie.card.attack <= 0
    ) {
      continue
    }
    if (selectEnergyPayment(getAttackEnergyCost(cookie.card), remainingSupports) !== null) {
      count += 2
    }
  }
  for (const card of player.hand) {
    if (card.type === 'trap' && card.trap) {
      if (selectEnergyPayment(card.trap.cost.energy ?? card.trap.cost, remainingSupports) !== null) {
        count += 1
      }
    }
  }
  return count
}

export const chooseLv5TurnLookaheadCommand = (
  state: GameState,
  playerId: PlayerId,
  baselineAfterState: GameState,
  baselineAction: string,
  shuffleSeed: number,
  options: {
    minAdvantage?: number
    getMaskedAbilityCandidates?: (maskedState: GameState) => readonly Lv5LookaheadAbilityCandidate[]
  } = {},
): Lv5LookaheadResult | null => {
  if (
    state.status !== 'playing' ||
    (state.phase !== 'main' && state.phase !== 'support') ||
    state.activePlayerId !== playerId ||
    hasBlockingPending(state) ||
    Boolean(getPendingDecision(state)) ||
    Boolean(state.pendingBattle)
  ) {
    return null
  }

  if (state.phase === 'support') {
    if (baselineAction !== 'place-support' && baselineAction !== 'advance-phase') return null
    const maskedRoot = maskGameStateForViewer({ ...state, commandLog: undefined }, playerId)
    const maskedBaselineAfter = maskGameStateForViewer(
      { ...baselineAfterState, commandLog: undefined },
      playerId,
    )
    const self = maskedRoot.players[playerId]
    const opp = maskedRoot.players[getOpponentId(playerId)]
    const oppThreat = opp.battleArea.some((c) => !c.rested && !c.card.nonAttackable && c.card.attack > 0)
    const trapsInHand = self.hand.filter((c) => c.type === 'trap' && c.trap)
    const nonExtraCookiesInHand = self.hand.filter((c) => c.type === 'cookie' && !c.extraDeckOrigin)

    const legalSupports = getLegalTurnCommands(maskedRoot, playerId).filter(
      (cmd): cmd is Extract<PlayerActionCommand, { kind: 'place-support' }> => cmd.kind === 'place-support',
    )
    const seenCardKeys = new Set<string>()
    const supportCandidates: Extract<PlayerActionCommand, { kind: 'place-support' }>[] = []
    for (const cmd of legalSupports) {
      const card = self.hand.find((c) => c.instanceId === cmd.instanceId)
      if (!card) continue
      // Preserve unique trap retention when opponent threatens.
      if (oppThreat && trapsInHand.length === 1 && card.type === 'trap' && card.trap) continue
      // Preserve last replacement cookie when other cards exist.
      if (card.type === 'cookie' && !card.extraDeckOrigin && nonExtraCookiesInHand.length === 1 && self.hand.length > 1) {
        continue
      }
      const key = `${card.id}|${card.energyColor ?? card.cardColor ?? ''}`
      if (seenCardKeys.has(key)) continue
      seenCardKeys.add(key)
      supportCandidates.push(cmd)
      if (supportCandidates.length >= 6) break
    }
    if (supportCandidates.length === 0 || (supportCandidates.length === 1 && baselineAction !== 'advance-phase')) {
      return null
    }

    const baselineScore = rolloutMaskedTurn(maskedBaselineAfter, playerId, shuffleSeed)
    if (baselineScore === null) return null

    let bestCommand: PlayerActionCommand | null = null
    let bestScore = baselineScore
    for (const candidate of supportCandidates) {
      try {
        const afterCandidate = applyGameCommand(maskedRoot, candidate, { shuffleSeed })
        if (afterCandidate === maskedRoot) continue
        const score = rolloutMaskedTurn(afterCandidate, playerId, shuffleSeed)
        if (score !== null && score > bestScore) {
          bestScore = score
          bestCommand = candidate
        }
      } catch {
        // ignore illegal candidate
      }
    }
    if (!bestCommand || bestScore - baselineScore < 6) return null
    return {
      command: bestCommand,
      lookaheadScore: bestScore,
      baselineScore,
      advantage: bestScore - baselineScore,
    }
  }

  // Never override specialized skill/item/stage/extra-deck activations unless
  // a legal command achieves a guaranteed public win.
  const baselineIsSpecialAbility =
    baselineAction === 'activate-skill' ||
    baselineAction === 'play-item' ||
    baselineAction === 'activate-stage' ||
    baselineAction === 'play-stage' ||
    baselineAction === 'play-extra-deck-cookie'

  const maskedRoot = maskGameStateForViewer({ ...state, commandLog: undefined }, playerId)
  const maskedBaselineAfter = maskGameStateForViewer(
    { ...baselineAfterState, commandLog: undefined },
    playerId,
  )

  const legal = getLegalTurnCommands(maskedRoot, playerId).filter((command) =>
    isAllowedAiDeploymentCommand(maskedRoot, playerId, command),
  )
  if (legal.length <= 1) return null

  // Deduplicate attacks by (attacker, target) keeping the first legal payment,
  // plus top deploys and advance-phase, bounded by MAX_ROOT_CANDIDATES.
  const bestAttackByPair = new Map<string, { cmd: AttackCommand; preserved: number }>()
  const deploys: PlayerActionCommand[] = []
  const extraPlays: PlayerActionCommand[] = []
  let advanceCmd: PlayerActionCommand | undefined

  for (const cmd of legal) {
    if (cmd.kind === 'attack') {
      const pairKey = `${cmd.attackerInstanceId}->${cmd.targetInstanceId}`
      const preserved = countPreservedPayables(maskedRoot, playerId, cmd)
      const existing = bestAttackByPair.get(pairKey)
      if (!existing || preserved > existing.preserved) {
        bestAttackByPair.set(pairKey, { cmd, preserved })
      }
    } else if (cmd.kind === 'deploy-cookie') {
      deploys.push(cmd)
    } else if (cmd.kind === 'play-extra-deck-cookie') {
      extraPlays.push(cmd)
    } else if (cmd.kind === 'advance-phase') {
      advanceCmd = cmd
    }
  }
  const attacks = [...bestAttackByPair.values()].map((entry) => entry.cmd)

  attacks.sort(
    (left, right) =>
      scoreGreedyFollowupAttack(maskedRoot, playerId, right) -
      scoreGreedyFollowupAttack(maskedRoot, playerId, left),
  )

  const selfPlayer = maskedRoot.players[playerId]
  const scoreDeployCmd = (cmd: PlayerActionCommand): number => {
    if (cmd.kind !== 'deploy-cookie') return -1000
    const card = selfPlayer.hand.find((c) => c.instanceId === cmd.instanceId)
    if (!card || card.type !== 'cookie') return -1000
    const canAttackNow =
      !card.nonAttackable &&
      card.attack > 0 &&
      selectEnergyPayment(getAttackEnergyCost(card), selfPlayer.supportArea) !== null
    return (
      card.hp * 14 +
      card.attack * 10 +
      card.level * 5 +
      (canAttackNow ? 30 : 0) -
      (card.officialType === 'flip' || Boolean(card.flip) ? 25 : 0)
    )
  }
  deploys.sort((left, right) => scoreDeployCmd(right) - scoreDeployCmd(left))

  const scoreExtraCmd = (cmd: PlayerActionCommand): number => {
    if (cmd.kind !== 'play-extra-deck-cookie') return -1000
    const card = selfPlayer.extraDeck?.find((c) => c.instanceId === cmd.instanceId)
    if (!card) return -1000
    return (card.hp ?? 2) * 14 + (card.attack ?? 1) * 10 + (card.level ?? 2) * 5
  }
  extraPlays.sort((left, right) => scoreExtraCmd(right) - scoreExtraCmd(left))

  const candidates: PlayerActionCommand[] = [
    ...attacks.slice(0, 6),
    ...extraPlays.slice(0, 2),
    ...deploys.slice(0, 2),
    ...(advanceCmd ? [advanceCmd] : []),
  ].slice(0, MAX_ROOT_CANDIDATES)

  const abilityCandidates = options.getMaskedAbilityCandidates?.(maskedRoot).slice(0, 4) ?? []

  if (candidates.length === 0 && abilityCandidates.length === 0) return null

  const baselineScore = rolloutMaskedTurn(maskedBaselineAfter, playerId, shuffleSeed)
  if (baselineScore === null) return null

  let bestCommand: PlayerActionCommand | null = null
  let bestAbility: Lv5LookaheadAbilityCandidate | null = null
  let bestScore = baselineScore

  for (const candidate of candidates) {
    // Never downgrade a legal attack or deploy-cookie to advance-phase unless baseline self-loses.
    if (
      (baselineAction === 'attack' || baselineAction === 'deploy-cookie') &&
      candidate.kind === 'advance-phase' &&
      baselineScore > -40000
    ) {
      continue
    }
    try {
      const afterCandidate = applyGameCommand(maskedRoot, toExecutableCommand(candidate), {
        shuffleSeed,
      })
      if (afterCandidate === maskedRoot) continue
      const score = rolloutMaskedTurn(afterCandidate, playerId, shuffleSeed)
      if (score !== null && score > bestScore) {
        bestScore = score
        bestCommand = candidate
        bestAbility = null
      }
    } catch {
      // ignore illegal candidate in masked rollout
    }
  }

  for (const ability of abilityCandidates) {
    try {
      const score = rolloutMaskedTurn(ability.maskedAfterState, playerId, shuffleSeed)
      if (score !== null && score > bestScore) {
        bestScore = score
        bestCommand = null
        bestAbility = ability
      }
    } catch {
      // ignore illegal ability rollout
    }
  }

  if (!bestCommand && !bestAbility) return null

  const oppId = getOpponentId(playerId)
  const isKoAttack = (cmd: PlayerActionCommand | null): boolean => {
    if (!cmd || cmd.kind !== 'attack') return false
    const target = maskedRoot.players[oppId].battleArea.find(
      (c) => c.card.instanceId === cmd.targetInstanceId,
    )
    return (
      target !== undefined &&
      getAttackDamageAgainst(maskedRoot, cmd.attackerInstanceId, cmd.targetInstanceId) >=
        target.hpCards.length
    )
  }

  const advantage = bestScore - baselineScore
  const requiredAdvantage = bestAbility
    ? 85
    : baselineIsSpecialAbility
      ? 40000
      : baselineAction === 'attack' && bestCommand?.kind === 'deploy-cookie'
        ? 110
        : baselineAction === 'advance-phase' && isKoAttack(bestCommand)
          ? 1
          : baselineAction === 'attack' && bestCommand?.kind === 'attack'
            ? (options.minAdvantage ?? 12)
            : (options.minAdvantage ?? 20)

  if (advantage < requiredAdvantage) return null

  const hasAnyKoAttack = attacks.some(isKoAttack)

  if (bestAbility) {
    // Never downgrade a public KO attack to a skill/item unless lookahead proves a public win.
    if (baselineAction === 'attack' && hasAnyKoAttack && bestScore < 40000) {
      return null
    }
    return {
      ability: bestAbility,
      lookaheadScore: bestScore,
      baselineScore,
      advantage,
    }
  }

  if (!bestCommand) return null

  // Never override a positive-damage attack with a 0-damage attack (e.g. damage immunity).
  if (baselineAction === 'attack' && bestCommand.kind === 'attack') {
    const bestDmg = getAttackDamageAgainst(maskedRoot, bestCommand.attackerInstanceId, bestCommand.targetInstanceId)
    if (bestDmg <= 0) return null
  }
  // If a public KO attack is available, never let lookahead downgrade to a non-KO
  // attack (or downgrade a KO attack to a non-attack) unless it proves a public win.
  if (
    hasAnyKoAttack &&
    !isKoAttack(bestCommand) &&
    (baselineAction === 'attack' || bestCommand.kind === 'attack') &&
    bestScore < 40000
  ) {
    return null
  }

  // Preserve the defensive-reserve low-value-scratch discipline when baseline
  // chose advance-phase and the challenger is only a 1-dmg non-KO scratch.
  if (baselineAction === 'advance-phase' && bestCommand.kind === 'attack') {
    const dmg = getAttackDamageAgainst(
      maskedRoot,
      bestCommand.attackerInstanceId,
      bestCommand.targetInstanceId,
    )
    const opponentId = getOpponentId(playerId)
    const target = maskedRoot.players[opponentId].battleArea.find(
      (c) => c.card.instanceId === bestCommand.targetInstanceId,
    )
    if (target && dmg <= 1 && target.hpCards.length >= 4 && bestScore < 40000) {
      return null
    }
  }

  // Avoid passive over-deployment of a 2nd cookie when opponent has <= 1 cookie
  // and the new cookie cannot immediately attack this turn (prevents deck burn &
  // replacement starvation while keeping opening-turn contract intact).
  if (
    bestCommand.kind === 'deploy-cookie' &&
    baselineAction !== 'deploy-cookie' &&
    maskedRoot.players[playerId].battleArea.length === 1 &&
    maskedRoot.players[getOpponentId(playerId)].battleArea.length <= 1 &&
    bestScore < 40000
  ) {
    const deployedCard = maskedRoot.players[playerId].hand.find(
      (c) => c.instanceId === bestCommand.instanceId,
    )
    const canAttackImmediately =
      deployedCard?.type === 'cookie' &&
      !deployedCard.nonAttackable &&
      deployedCard.attack > 0 &&
      maskedRoot.turnNumber > 2 &&
      selectEnergyPayment(
        getAttackEnergyCost(deployedCard),
        maskedRoot.players[playerId].supportArea,
      ) !== null
    if (!canAttackImmediately) {
      return null
    }
  }

  return {
    command: bestCommand,
    lookaheadScore: bestScore,
    baselineScore,
    advantage,
  }
}
