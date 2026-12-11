import { Layers3, Heart, Swords, Gem } from 'lucide-react'
import {
  canActivateStage,
  canAttack,
  canPlayExtraDeckCookie,
  getExtraDeckCookieUnavailableReason,
  canSpecialPlayCookie,
  canPlayItem,
  canPlayStage,
  getAttackEnergyCostForState,
  getBreakAreaLevel,
  getEffectiveAttackBreakdown,
  getEnergyCostTotal,
  getActingPlayerId,
  getForcedAttackTargetId,
  getCookieSkillUnavailableReason,
  getCookieEffectiveLevel,
  isCookieAttackRestricted,
  selectEnergyPayment,
  type GameState,
  type PlayerId,
} from '../../game/core'
import { CardFace } from '../cards/CardVisuals'
import { computeOpponentFan } from './opponentFan'
import { computePlayerHandFan } from './playerHandFan'
import './BattleRow.css'

export type BattleResourceKind = 'deck' | 'stage' | 'break' | 'extra'
export type PaymentLabel = '技能' | '物品' | '場景'

export interface BattleRowProps {
  openingHandPending?: boolean
  game: GameState
  playerId: PlayerId
  position: 'top' | 'bottom'
  selectedAttackerId: string | null
  attackTargetingActive?: boolean
  effectTargetIds: Set<string>
  breakEffectTargetIds: Set<string>
  selectedEffectTargetIds: Set<string>
  selectedSkillPaymentIds: Set<string>
  skillPaymentLabel?: PaymentLabel
  skillPaymentTargetIds?: Set<string>
  skillCostSupportTargetIds?: Set<string>
  selectedSkillCostSupportIds?: Set<string>
  selectedSkillTrashBattleCookieIds?: Set<string>
  skillTrashBattleCookieTargetIds?: Set<string>
  selectedAttackPaymentIds: Set<string>
  attackPaymentTargetIds?: Set<string>
  selectedTrapPaymentIds?: Set<string>
  trapPaymentTargetIds?: Set<string>
  onTrapPayment?: (instanceId: string) => void
  attackPaymentValid: boolean
  interactionLocked: boolean
  selectedHandCardId?: string | null
  openResourceKind?: BattleResourceKind | null
  attackShakeId?: string | null
  damageFlashId?: string | null
  faintAnimIds?: Set<string>
  drawAnimIds?: Set<string>
  onSelectAttacker?: (instanceId: string) => void
  onAttackTarget?: (instanceId: string) => void
  onAttackTargetUnavailable?: (message: string) => void
  onEffectTarget?: (instanceId: string) => void
  onSkillPayment?: (instanceId: string) => void
  onSkillCostSupport?: (instanceId: string) => void
  onSkillTrashBattleCookie?: (instanceId: string) => void
  onAttackPayment?: (instanceId: string) => void
  onActivateSkill?: (instanceId: string) => void
  onPlaceSupport?: (instanceId: string) => void
  onDeployCookie?: (instanceId: string) => void
  onPlayExtraDeckCookie?: (instanceId: string) => void
  onSpecialPlayCookie?: (instanceId: string) => void
  onPlayItem?: (instanceId: string) => void
  onPlayStage?: (instanceId: string) => void
  onActivateStage?: () => void
  onSelectHandCard?: (instanceId: string | null) => void
  onToggleResource?: (kind: BattleResourceKind) => void
  onInspectCard: (card: import('../../game').GameCard) => void
  onInspectDiscard: (playerId: PlayerId) => void
  onHoverCard?: (card: import('../../game').GameCard | null) => void
  onFocusCard?: (card: import('../../game').GameCard | null) => void
}

export function BattleRow({
  openingHandPending = false,
  game,
  playerId,
  position,
  selectedAttackerId,
  attackTargetingActive = false,
  effectTargetIds,
  breakEffectTargetIds,
  selectedEffectTargetIds,
  selectedSkillPaymentIds,
  skillPaymentLabel = '技能',
  skillPaymentTargetIds = new Set<string>(),
  skillCostSupportTargetIds = new Set<string>(),
  selectedSkillCostSupportIds = new Set<string>(),
  selectedSkillTrashBattleCookieIds = new Set<string>(),
  skillTrashBattleCookieTargetIds = new Set<string>(),
  selectedAttackPaymentIds,
  attackPaymentTargetIds = new Set<string>(),
  selectedTrapPaymentIds = new Set<string>(),
  trapPaymentTargetIds = new Set<string>(),
  onTrapPayment,
  attackPaymentValid,
  interactionLocked,
  selectedHandCardId = null,
  openResourceKind = null,
  attackShakeId,
  damageFlashId,
  faintAnimIds,
  drawAnimIds,
  onSelectAttacker,
  onAttackTarget,
  onAttackTargetUnavailable,
  onEffectTarget,
  onSkillPayment,
  onSkillCostSupport,
  onSkillTrashBattleCookie,
  onAttackPayment,
  onActivateSkill,
  onPlaceSupport,
  onDeployCookie,
  onPlayExtraDeckCookie,
  onSpecialPlayCookie,
  onPlayItem,
  onPlayStage,
  onActivateStage,
  onSelectHandCard,
  onToggleResource,
  onInspectCard,
  onInspectDiscard,
  onHoverCard,
  onFocusCard,
}: BattleRowProps) {
  const authoritativePlayer = game.players[playerId]
  // Presentation only: opening cards remain off the table until order is confirmed.
  const player = openingHandPending
    ? { ...authoritativePlayer, hand: [], deck: [...authoritativePlayer.deck, ...authoritativePlayer.hand] }
    : authoritativePlayer
  // Pending battle stages can hand control to the defender or attacker without
  // changing activePlayerId; reflect the actual decision owner in the row UI.
  const isActivePlayer = getActingPlayerId(game) === playerId
  const isOpponent = position === 'top'
  const canOperate = isActivePlayer && !isOpponent && !interactionLocked
  const forcedAttackTargetId =
    isOpponent && attackTargetingActive && attackPaymentValid
      ? getForcedAttackTargetId(game, game.activePlayerId)
      : undefined
  const forcedAttackTarget = forcedAttackTargetId
    ? player.battleArea.find(
        (cookie) => cookie.card.instanceId === forcedAttackTargetId,
      )
    : undefined
  const attackTargetRestrictionMessage = forcedAttackTarget
    ? `目標限制：因「${forcedAttackTarget.card.name}」的被動效果${
        forcedAttackTarget.card.id === 'BS4-024'
          ? '（場上有黃色 LV.3 餅乾）'
          : ''
      }，對手只能攻擊「${forcedAttackTarget.card.name}」。`
    : null
  const toggleResource = (kind: BattleResourceKind) =>
    onToggleResource?.(kind)
  const selectedHandCard = !isOpponent
    ? (player.hand.find((card) => card.instanceId === selectedHandCardId) ?? null)
    : null
  const selectedHandCardCanSupport =
    Boolean(selectedHandCard) &&
    canOperate &&
    game.phase === 'support' &&
    !game.supportPlacedThisTurn
  const selectedHandCardCanDeploy =
    Boolean(selectedHandCard) &&
    canOperate &&
    game.phase === 'main' &&
    selectedHandCard?.type === 'cookie' &&
    player.battleArea.length < 2
  const breakLevel = getBreakAreaLevel(game, playerId)
  const breakLevelBand =
    breakLevel >= 10 ? 'critical' : breakLevel >= 8 ? 'danger' : breakLevel >= 6 ? 'caution' : 'safe'
  const isBreakDanger = breakLevel >= 7
  const isDeckDanger = player.deck.length <= 6
  // 攻擊能量選擇沿用原本的緊湊堆疊排版，不套用付款展開；其餘
  // 技能／代價／陷阱付款維持展開以保留完整點擊區（U2）。
  const isAttackPaymentActive = attackPaymentTargetIds.size > 0
  const isSkillPaymentActive = skillPaymentTargetIds.size > 0
  const supportZone = (
    <div className={`support-zone${selectedHandCardCanSupport ? ' is-legal-target' : ''}`}>
      <span className="zone-watermark">支援區</span>
      <strong className="support-count">支援 {player.supportArea.length} 張</strong>
      <div className={`support-cards${isAttackPaymentActive ? ' is-attack-payment' : ''}${isSkillPaymentActive ? ' is-skill-payment' : ''}`}>
        {player.supportArea.map((support, supportIndex) => {
          const supportId = support.card.instanceId
          const canSelectSkillCost =
            skillCostSupportTargetIds.has(supportId)
          const canSelectSkillPayment =
            skillPaymentTargetIds.has(supportId)
          const canSelectTrapPayment =
            trapPaymentTargetIds.has(supportId)
          const selectedForSkillCost =
            selectedSkillCostSupportIds.has(supportId)

          return (
            <div
              key={supportId}
              className="support-card-wrap"
              data-card-instance-id={supportId}
              style={{ '--support-index': isOpponent ? player.supportArea.length - 1 - supportIndex : supportIndex } as React.CSSProperties}
              onMouseEnter={() => onHoverCard?.(support.card)}
              onMouseLeave={() => onHoverCard?.(null)}
              onFocus={() => onFocusCard?.(support.card)}
              onBlur={() => onFocusCard?.(null)}
            >
              <CardFace
                card={support.card}
                className="support-card"
                rested={
                  support.rested ||
                  selectedSkillPaymentIds.has(supportId) ||
                  selectedAttackPaymentIds.has(supportId) ||
                  selectedTrapPaymentIds.has(supportId)
                }
                selected={
                  selectedForSkillCost ||
                  selectedSkillPaymentIds.has(supportId) ||
                  selectedAttackPaymentIds.has(supportId) ||
                  selectedTrapPaymentIds.has(supportId)
                }
                targetable={
                canSelectSkillCost ||
                canSelectSkillPayment ||
                canSelectTrapPayment ||
                (canOperate &&
                  Boolean(selectedAttackerId) &&
                  !support.rested &&
                  Boolean(onAttackPayment) &&
                  attackPaymentTargetIds.has(supportId))
              }
              ariaLabel={
                canSelectSkillCost
                  ? `選擇${support.card.name}作為技能代價`
                  : canSelectSkillPayment
                    ? `選擇${support.card.name}支付${skillPaymentLabel}能量`
                  : canSelectTrapPayment
                    ? `選擇${support.card.name}支付陷阱能量`
                  : undefined
              }
              onClick={
                canSelectSkillPayment && onSkillPayment
                  ? () => onSkillPayment(supportId)
                  : canSelectSkillCost && onSkillCostSupport
                    ? () => onSkillCostSupport(supportId)
                    : canSelectTrapPayment && onTrapPayment
                      ? () => onTrapPayment(supportId)
                      : canOperate &&
                          selectedAttackerId &&
                          !support.rested &&
                          attackPaymentTargetIds.has(supportId) &&
                          onAttackPayment
                        ? () => onAttackPayment(supportId)
                        : () => onInspectCard(support.card)
              }
            />
            </div>
          )
        })}
        {player.supportArea.length === 0 && (
          <span className="empty-zone">尚未配置支援</span>
        )}
      </div>
    </div>
  )
  const extraDeck = player.extraDeck ?? []
  // The rule layer remains the sole authority for EXTRA eligibility.  The
  // resource dock only surfaces a reminder when its owner can actually use
  // at least one card now (for BS8-005: two of their Cookies fainted this
  // turn), rather than duplicating that condition in the UI.
  const playableExtraDeckCardIds = new Set(
    canOperate
      ? extraDeck
          .filter((card) =>
            canPlayExtraDeckCookie(game, playerId, card.instanceId),
          )
          .map((card) => card.instanceId)
      : [],
  )
  const hasPlayableExtraDeckCard = playableExtraDeckCardIds.size > 0
  const extraZone = (
    <div className="extra-zone resource-dock">
      <button
        className={`resource-summary${hasPlayableExtraDeckCard ? ' is-extra-deck-ready' : ''}`}
        type="button"
        aria-label={`${player.name} EXTRA Deck ${extraDeck.length} 張`}
        aria-expanded={openResourceKind === 'extra'}
        title={`EXTRA Deck ${extraDeck.length} 張${isOpponent ? '；內容為私密資訊' : ''}`}
        data-extra-deck-ready={hasPlayableExtraDeckCard}
        onClick={() => toggleResource('extra')}
      >
        <Layers3 aria-hidden="true" />
        <strong>{extraDeck.length} 張</strong>
        <span>EXTRA</span>
        {hasPlayableExtraDeckCard && (
          <span className="extra-ready-hint" aria-live="polite">
            EXTRA 可登場
          </span>
        )}
      </button>
      {openResourceKind === 'extra' && (
        <div
          className="resource-popover extra-deck-popover"
          role="dialog"
          aria-label={`${player.name} EXTRA Deck`}
        >
          <span>{player.name} EXTRA Deck</span>
          <strong>{extraDeck.length} 張</strong>
          {isOpponent ? (
            <small>對手的 EXTRA Deck 內容為私密資訊。</small>
          ) : extraDeck.length === 0 ? (
            <small>目前沒有 EXTRA 卡。</small>
          ) : (
            <div className="extra-deck-card-list">
              {extraDeck.map((card) => {
                const canPlay = playableExtraDeckCardIds.has(card.instanceId)
                return (
                  <div className="extra-deck-card-entry" key={card.instanceId}>
                    <CardFace
                      card={card}
                      className="extra-deck-card-image"
                    />
                    <div className="extra-deck-card-details">
                      <strong>{card.name}</strong>
                      <small>{card.id}</small>
                      {canPlay ? (
                        <button
                          className="skill-action"
                          type="button"
                          onClick={() => onPlayExtraDeckCookie?.(card.instanceId)}
                        >
                          從 EXTRA 登場
                        </button>
                      ) : (
                        <small>目前無法登場：{getExtraDeckCookieUnavailableReason(game, playerId, card.instanceId) ?? '請先完成目前的操作。'}</small>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )

  return (
    <section
      className={`battle-row ${position}-field`}
      data-animation-player={playerId}
      aria-label={`${player.name}場地`}
    >
      <div className="side-zones">
        {position === 'top' && extraZone}
        <div
          className="break-zone resource-dock"
          data-break-danger={isBreakDanger ? 'true' : undefined}
        >
        <div className="zone-heading" data-level-band={breakLevelBand}>
          <span>休息</span>
          <strong>LV. {breakLevel}/10</strong>
          <b>{player.breakArea.length} 張</b>
          {isBreakDanger && (
            <span
              className="zone-danger-badge is-break"
              data-testid="break-danger-badge"
              title="休息區接近 LV.10 敗北門檻"
            >
              警戒
            </span>
          )}
        </div>
        <button
          className="resource-summary break-summary"
          type="button"
          aria-label={`${player.name}休息區摘要`}
          aria-expanded={openResourceKind === 'break'}
          title={`休息區 LV.${breakLevel}/10 · ${player.breakArea.length} 張`}
          onClick={() => toggleResource('break')}
        >
          <div className="mini-break-stack" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        </button>
        <div className="break-cards">
          {player.breakArea.map((card) => {
            const canSelectBreakEffectTarget = breakEffectTargetIds.has(
              card.instanceId,
            )
            // 這個小格子只負責視覺摘要，不放「啟動技能」按鈕（BS3-025 這類
            // 休息區可發動技能的卡）——格子太窄，按鈕會擠壓版面觀感。發動
            // 入口統一收在下面的休息區摘要彈出視窗（.break-popover）。
            return (
              <div
                className="break-card-wrap"
                key={card.instanceId}
                onMouseEnter={() => onHoverCard?.(card)}
                onMouseLeave={() => onHoverCard?.(null)}
                onFocus={() => onFocusCard?.(card)}
                onBlur={() => onFocusCard?.(null)}
              >
                <CardFace
                  card={card}
                  className="break-card"
                  selected={selectedEffectTargetIds.has(card.instanceId)}
                  targetable={canSelectBreakEffectTarget}
                  onClick={
                    canSelectBreakEffectTarget
                      ? () => onEffectTarget?.(card.instanceId)
                      : () => toggleResource('break')
                  }
                />
                {canSelectBreakEffectTarget && (
                  <span className="target-hint">效果目標</span>
                )}
              </div>
            )
          })}
          {player.breakArea.length === 0 && (
            <small className="empty-zone">0 張</small>
          )}
        </div>
        {openResourceKind === 'break' && (
          <div
            className="resource-popover break-popover"
            role="dialog"
            aria-label={`${player.name}休息區資訊`}
          >
            <span>{player.name}休息區</span>
            <strong>
              LV. {breakLevel}/10 · {player.breakArea.length} 張
            </strong>
            {player.breakArea.length > 0 ? (
              <div className="resource-card-list">
                {player.breakArea.map((card) => {
                  // Keep a declared Break skill discoverable when blocked;
                  // its disabled state and explanation come from the rules layer.
                  const showBreakSkillAction =
                    canOperate &&
                    !selectedAttackerId &&
                    card.skill?.fromBreakArea &&
                    card.skill.trigger === 'activate'
                  const unavailableReason = showBreakSkillAction
                    ? getCookieSkillUnavailableReason(game, playerId, card.instanceId, 'activate')
                    : undefined
                  const reasonId = `break-skill-reason-${card.instanceId}`
                  return (
                    <div className="resource-card-entry" key={card.instanceId}>
                      <button type="button" onClick={() => onInspectCard(card)}>
                        <CardFace card={card} className="resource-card" />
                        <small>{card.name}</small>
                      </button>
                      {showBreakSkillAction && (
                        <>
                          <button
                            className="skill-action"
                            type="button"
                            disabled={unavailableReason !== undefined}
                            aria-describedby={unavailableReason ? reasonId : undefined}
                            onClick={() => onActivateSkill?.(card.instanceId)}
                          >
                            啟動技能
                          </button>
                          {unavailableReason && (
                            <small id={reasonId} className="skill-unavailable-reason">
                              {unavailableReason}
                            </small>
                          )}
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <small>目前沒有卡牌。</small>
            )}
          </div>
        )}
        </div>
        {position === 'bottom' && extraZone}
      </div>

      <div className="field-stack">
        {position === 'top' && supportZone}
        {isOpponent && player.hand.length > 0 && (() => {
          const baseFan = computeOpponentFan(player.hand.length, 0)
          return (
            <div
              className="hand-fan top-hand"
              aria-label="對手手牌"
              style={{ '--safety-ratio': baseFan.safetyRatio } as React.CSSProperties}
            >
              {player.hand.map((card, index) => {
                const fan = computeOpponentFan(player.hand.length, index)
                return (
                  <div
                    className={`hand-card-wrap opponent-hand-card${player.hand.length === 1 ? ' single-card' : ''}`}
                    key={card.instanceId}
                    style={{
                      '--opponent-x': `${fan.opponentX}px`,
                      '--opponent-y': `${fan.opponentY}px`,
                      '--fan-z-index': fan.fanZIndex,
                    } as React.CSSProperties}
                    data-hand-slot={index}
                  >
                    <CardFace
                      card={card}
                      className="hand-card opponent-oriented-card"
                      concealed
                    />
                  </div>
                )
              })}
            </div>
          )
        })()}
        <div
          className="row-meta"
          data-active={isActivePlayer ? 'true' : 'false'}
        >
          <span className="row-avatar" aria-hidden="true">
            {player.name.trim().charAt(0).toUpperCase() || '?'}
          </span>
          <div className="row-meta-info">
            <span className="row-role">{isOpponent ? 'OPPONENT' : 'PLAYER'}</span>
            <strong>{player.name}</strong>
            <b className="turn-order-badge">
              {game.firstPlayerId === playerId ? '先攻' : '後攻'}
            </b>
            <div
              className="row-status"
              data-active={isActivePlayer ? 'true' : 'false'}
              aria-label={`${player.name}狀態：${isActivePlayer ? '行動中' : '等待'}，手牌 ${player.hand.length}`}
            >
              <span
                className={`row-stat row-stat-status ${isActivePlayer ? 'is-active' : 'is-waiting'}`}
                data-active={isActivePlayer ? 'true' : 'false'}
              >
                {isActivePlayer ? '行動中' : '等待'}
              </span>
              <span className="row-stat row-stat-hand" aria-label={`手牌 ${player.hand.length}`}>
                <span className="row-stat-label">手牌</span>
                <b className="row-stat-value">{player.hand.length}</b>
              </span>
            </div>
          </div>
        </div>
        <div
          className={`combat-zone battle-count-${player.battleArea.length}${selectedHandCardCanDeploy ? ' is-legal-target' : ''}`}
        >
          <span className="zone-watermark">戰鬥區</span>
          <div className="combat-slots">
            {player.battleArea.map((cookie, cookieIndex) => {
              const canSelectEffectTarget = effectTargetIds.has(
                cookie.card.instanceId,
              )
              const attackEligibleExceptEnergy =
                canOperate &&
                game.phase === 'main' &&
                canAttack(game) &&
                !cookie.rested &&
                !cookie.card.nonAttackable &&
                !isCookieAttackRestricted(game, playerId, cookie)
              const attackEnergyCost = getAttackEnergyCostForState(
                game,
                cookie.card.instanceId,
              )
              const canAffordAttack =
                selectEnergyPayment(attackEnergyCost, player.supportArea) !==
                null
              const canSelectAttack =
                attackEligibleExceptEnergy && canAffordAttack
              const showEnergyShortfallHint =
                attackEligibleExceptEnergy && !canAffordAttack
              const availableEnergyCount = player.supportArea.filter(
                (support) => !support.rested,
              ).length
              const canTarget =
                !interactionLocked &&
                isOpponent &&
                attackTargetingActive &&
                attackPaymentValid
              const attackTargetRestricted =
                Boolean(forcedAttackTargetId) &&
                cookie.card.instanceId !== forcedAttackTargetId
              const canSelectAttackTarget =
                canTarget && !attackTargetRestricted
              const showBattleSkillAction =
                canOperate &&
                !selectedAttackerId &&
                cookie.card.skill?.trigger === 'activate' &&
                !cookie.card.skill.faint &&
                !cookie.card.skill.afterDamage &&
                !cookie.card.skill.endPhase &&
                !cookie.card.skill.fromBreakArea
              const skillUnavailableReason = showBattleSkillAction
                ? getCookieSkillUnavailableReason(game, playerId, cookie.card.instanceId, 'activate')
                : undefined
              const skillReasonId = `battle-skill-reason-${cookie.card.instanceId}`
              const revealTargetId =
                game.pendingBattle?.damageTargetInstanceId ??
                game.pendingBattle?.targetInstanceId
              const revealedHpCard =
                game.pendingBattle &&
                (game.pendingBattle.stage === 'damage' ||
                  game.pendingBattle.stage === 'flip') &&
                revealTargetId === cookie.card.instanceId
                  ? game.pendingBattle.revealedHpCard
                  : null
              const awakenedUnderlay =
                cookie.card.extraDeckOrigin === 'awakened'
                  ? cookie.awakenedUnderlay ?? []
                  : []
              const isPendingAttackTarget =
                game.pendingBattle?.targetInstanceId === cookie.card.instanceId
              const battleSlotClass =
                player.battleArea.length === 2
                  ? cookieIndex === 0
                    ? 'is-left-slot'
                    : 'is-right-slot'
                  : 'is-single-slot is-left-slot'

              const animClasses = [
                faintAnimIds?.has(cookie.card.instanceId) && 'animate-faint-shrink',
                attackShakeId === cookie.card.instanceId && 'animate-attack-shake',
                damageFlashId === cookie.card.instanceId && 'animate-damage-flash',
                isPendingAttackTarget && 'is-attack-target',
                attackTargetRestricted && 'is-attack-target-restricted',
                revealedHpCard && 'has-hp-reveal',
                battleSlotClass,
                cookie.rested && 'is-rested',
              ]
                .filter(Boolean)
                .join(' ')

              return (
                <div
                  className={`combat-card-wrap ${animClasses}`}
                  key={cookie.card.instanceId}
                  data-card-instance-id={cookie.card.instanceId}
                  onMouseEnter={() => onHoverCard?.(cookie.card)}
                  onMouseLeave={() => onHoverCard?.(null)}
                  onFocus={() => onFocusCard?.(cookie.card)}
                  onBlur={() => onFocusCard?.(null)}
                >
                  <CardFace
                    card={cookie.card}
                    rested={cookie.rested}
                    selected={
                      selectedAttackerId === cookie.card.instanceId ||
                      selectedEffectTargetIds.has(cookie.card.instanceId) ||
                      selectedSkillTrashBattleCookieIds.has(cookie.card.instanceId)
                    }
                    targetable={
                      canSelectEffectTarget ||
                      skillTrashBattleCookieTargetIds.has(
                        cookie.card.instanceId,
                      ) ||
                      canSelectAttackTarget
                    }
                    ariaLabel={
                      canSelectAttackTarget
                        ? `選擇攻擊目標：${cookie.card.name}`
                        : attackTargetRestricted && attackTargetRestrictionMessage
                          ? `${cookie.card.name}：${attackTargetRestrictionMessage}`
                          : undefined
                    }
                    attackable={
                      canSelectAttack &&
                      (!selectedAttackerId ||
                        selectedAttackerId === cookie.card.instanceId)
                    }
                    onClick={
                      canSelectEffectTarget
                        ? () => onEffectTarget?.(cookie.card.instanceId)
                        : skillTrashBattleCookieTargetIds.has(cookie.card.instanceId)
                          ? () => onSkillTrashBattleCookie?.(cookie.card.instanceId)
                        : canSelectAttackTarget
                        ? () => onAttackTarget?.(cookie.card.instanceId)
                        : attackTargetRestricted && onAttackTargetUnavailable
                          ? () =>
                              onAttackTargetUnavailable(
                                attackTargetRestrictionMessage ??
                                  '此卡目前不能成為攻擊目標。',
                              )
                          : canSelectAttack
                          ? () => onSelectAttacker?.(cookie.card.instanceId)
                          : () => onInspectCard(cookie.card)
                    }
                  />
                  {awakenedUnderlay.length > 0 && (
                    <div
                      className="awakened-underlay-preview"
                      aria-label={`覺醒前卡牌：${awakenedUnderlay
                        .map((card) => card.name)
                        .join('、')}`}
                    >
                      <span className="awakened-underlay-label">覺醒前</span>
                      {awakenedUnderlay.map((underlay) => (
                        <CardFace
                          key={underlay.instanceId}
                          card={underlay}
                          className="awakened-underlay-card"
                          ariaLabel={`查看覺醒前卡牌：${underlay.name}`}
                          onClick={() => onInspectCard(underlay)}
                        />
                      ))}
                      <small className="awakened-underlay-card-name">
                        {awakenedUnderlay.map((card) => card.name).join('、')}
                      </small>
                    </div>
                  )}
                  <div className="card-badges">
                    {cookie.levelOverride !== undefined &&
                      getCookieEffectiveLevel(cookie) !== cookie.card.level && (
                        <span
                          className="badge-level"
                          title={`目前 LV ${getCookieEffectiveLevel(cookie)}；卡面 LV ${cookie.card.level}`}
                        >
                          LV {getCookieEffectiveLevel(cookie)}
                        </span>
                      )}
                    <span
                      className="badge-hp"
                      title={cookie.card.extraDeckOrigin === 'awakened'
                        ? `目前 HP ${cookie.hpCards.length}；覺醒HP +${cookie.card.awakenHpBonus ?? 0} 是覺醒時增加的 HP，不是 HP 上限。`
                        : undefined}
                    >
                      <Heart size={12} aria-hidden="true" />{' '}
                      {cookie.card.extraDeckOrigin === 'awakened' ? (
                        <strong>
                          {cookie.hpCards.length}
                          <br />
                          <small>覺醒HP +{cookie.card.awakenHpBonus ?? 0}</small>
                        </strong>
                      ) : `${cookie.hpCards.length}/${cookie.card.hp}`}
                    </span>
                    {(() => {
                      const attackInfo = getEffectiveAttackBreakdown(
                        game,
                        cookie.card.instanceId,
                      )
                      const modifierSummary = attackInfo.entries
                        .map(
                          (entry) =>
                            `${entry.sourceCardName} ${entry.amount > 0 ? '+' : ''}${entry.amount}`,
                        )
                        .join('、')
                      return (
                        <span
                          className="badge-atk"
                          title={
                            modifierSummary
                              ? `基礎攻擊力 ${attackInfo.base}，目前 ${attackInfo.effective}（${modifierSummary}）`
                              : undefined
                          }
                        >
                          <Swords size={12} aria-hidden="true" /> {attackInfo.effective}
                        </span>
                      )
                    })()}
                  </div>
                  {cookie.equippedCards && cookie.equippedCards.length > 0 && (
                    <button
                      type="button"
                      className="badge-equip"
                      title={`已裝備：${cookie.equippedCards.map((equipped) => equipped.name).join('、')}`}
                      aria-label={`查看裝備：${cookie.equippedCards.map((equipped) => equipped.name).join('、')}`}
                      onClick={(e) => { e.stopPropagation(); onInspectCard(cookie.equippedCards![0]) }}
                    >
                      <Gem size={12} aria-hidden="true" /> {cookie.equippedCards.length}
                    </button>
                  )}
                  <div
                    className="hp-card-stack"
                    aria-label={`${cookie.card.name} HP 卡 ${cookie.hpCards.length} 張`}
                  >
                    {cookie.hpCards.map((hpCard) => (
                      <CardFace
                        card={hpCard}
                        className="hp-card"
                        concealed={!cookie.faceUpHpCardInstanceIds?.includes(hpCard.instanceId)}
                        key={hpCard.instanceId}
                        onClick={() => onInspectCard(
                          cookie.faceUpHpCardInstanceIds?.includes(hpCard.instanceId) ? hpCard : cookie.card,
                        )}
                      />
                    ))}
                  </div>
                  {revealedHpCard && (
                    <div className="hp-reveal-indicator" aria-live="polite">
                      <CardFace
                        card={revealedHpCard}
                        className="hp-reveal-card"
                        key={revealedHpCard.instanceId}
                        onClick={() => onInspectCard(cookie.card)}
                      />
                      {revealedHpCard.flip && (
                        <span className="hp-reveal-flip-badge">FLIP</span>
                      )}
                    </div>
                  )}
                  {(canSelectAttackTarget || canSelectEffectTarget) && (
                    <span className="target-hint">
                      {canSelectEffectTarget ? '效果目標' : '攻擊目標'}
                    </span>
                  )}
                  {(showEnergyShortfallHint || showBattleSkillAction) && (
                    <div className="combat-action-stack">
                      {showEnergyShortfallHint && (
                        <span className="energy-shortfall-hint">
                          攻擊費用無法支付：需要 {getEnergyCostTotal(attackEnergyCost)} 張符合能量需求的活躍支援卡（目前活躍 {availableEnergyCount} 張）。
                        </span>
                      )}
                      {showBattleSkillAction && (
                        <>
                          <button
                            className="skill-action"
                            type="button"
                            disabled={skillUnavailableReason !== undefined}
                            aria-describedby={skillUnavailableReason ? skillReasonId : undefined}
                            onClick={() =>
                              onActivateSkill?.(cookie.card.instanceId)
                            }
                          >
                            啟動技能
                          </button>
                          {skillUnavailableReason && (
                            <small id={skillReasonId} className="energy-shortfall-hint skill-unavailable-reason">
                              {skillUnavailableReason}
                            </small>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            {player.battleArea.length === 0 && (
              <span className="empty-zone">等待餅乾登場</span>
            )}
          </div>
          {attackTargetRestrictionMessage && (
            <div
              className="attack-target-restriction-hint"
              role="status"
              aria-live="polite"
            >
              {attackTargetRestrictionMessage}
            </div>
          )}
        </div>
        {position === 'bottom' && supportZone}
      </div>

      <div className="utility-zones">
        <div
          className="deck-zone resource-dock"
          data-deck-danger={isDeckDanger ? 'true' : undefined}
        >
          <button
            className="resource-summary"
            type="button"
            aria-label={`${player.name}牌庫 ${player.deck.length} 張`}
            aria-expanded={openResourceKind === 'deck'}
            title={`牌庫剩餘 ${player.deck.length} 張${isDeckDanger ? '（接近牌庫 Refresh）' : ''}`}
            onClick={() => toggleResource('deck')}
          >
            <div className="mini-deck" />
            <strong>{player.deck.length}</strong>
            <span>牌庫</span>
            {isDeckDanger && (
              <span
                className="zone-danger-badge is-deck"
                data-testid="deck-danger-badge"
              >
                即將 Refresh
              </span>
            )}
          </button>
          {openResourceKind === 'deck' && (
            <div
              className="resource-popover"
              role="dialog"
              aria-label={`${player.name}牌庫資訊`}
            >
              <span>{player.name}牌庫</span>
              <strong>牌庫剩餘 {player.deck.length} 張</strong>
              <small>牌庫內容在對局中保持隱藏。</small>
            </div>
          )}
        </div>
        <div className="stage-zone resource-dock">
          <button
            className="resource-summary"
            type="button"
            aria-label={`${player.name}場景區`}
            aria-expanded={openResourceKind === 'stage'}
            title={player.stage ? `${player.stage.card.name} ${player.stage.rested ? '(已橫置)' : '(活躍)'}` : '場景區空'}
            onClick={() => toggleResource('stage')}
            onMouseEnter={() => player.stage && onHoverCard?.(player.stage.card)}
            onMouseLeave={() => onHoverCard?.(null)}
            onFocus={() => player.stage && onFocusCard?.(player.stage.card)}
            onBlur={() => onFocusCard?.(null)}
          >
            {player.stage ? (
              <CardFace
                card={player.stage.card}
                className="stage-card"
                rested={player.stage.rested}
              />
            ) : (
              <Layers3 aria-hidden="true" />
            )}
            <span>場景</span>
          </button>
          {canOperate && canActivateStage(game, playerId) && (
            <button
              className="stage-quick-action"
              type="button"
              onClick={() => onActivateStage?.()}
            >
              啟動
            </button>
          )}
          {openResourceKind === 'stage' && (
            <div
              className="resource-popover"
              role="dialog"
              aria-label={`${player.name}場景區資訊`}
            >
              <span>{player.name}場景區</span>
              {player.stage ? (
                <>
                  <strong>{player.stage.card.name}</strong>
                  <small>
                    {player.stage.rested ? '目前已橫置' : '目前為活躍狀態'}
                  </small>
                  <button
                    className="resource-detail-button"
                    type="button"
                    onClick={() => onInspectCard(player.stage!.card)}
                  >
                    查看卡牌詳情
                  </button>
                </>
              ) : (
                <small>目前沒有場景卡。</small>
              )}
            </div>
          )}
        </div>
        <button
          className="discard-zone resource-summary"
          type="button"
          disabled={player.discardPile.length === 0}
          title={`棄牌區 ${player.discardPile.length} 張`}
          onClick={() => onInspectDiscard(playerId)}
          onMouseEnter={() => {
            const topCard = player.discardPile[player.discardPile.length - 1]
            if (topCard) onHoverCard?.(topCard)
          }}
          onMouseLeave={() => onHoverCard?.(null)}
          onFocus={() => {
            const topCard = player.discardPile[player.discardPile.length - 1]
            if (topCard) onFocusCard?.(topCard)
          }}
          onBlur={() => onFocusCard?.(null)}
        >
          <span>棄牌區</span>
          {player.discardPile.length > 0 && (
            <div className="discard-card-stack">
              <i />
              <i />
              <CardFace
                card={player.discardPile[player.discardPile.length - 1]}
                className="discard-top-card"
              />
            </div>
          )}
          <strong>{player.discardPile.length}</strong>
        </button>
      </div>

      {!isOpponent && (
        <div
          className="hand-fan bottom-hand"
          aria-label="我方手牌"
        >
          {player.hand.map((card, index) => {
            const canSupport =
              canOperate &&
              game.phase === 'support' &&
              !game.supportPlacedThisTurn
            const canDeploy =
              canOperate &&
              game.phase === 'main' &&
              card.type === 'cookie' &&
              player.battleArea.length < 2
            const canSpecialPlay =
              canOperate &&
              canSpecialPlayCookie(game, playerId, card.instanceId)
            const canUseItem =
              canOperate &&
              canPlayItem(game, playerId, card.instanceId)
            const canPlaceStage =
              canOperate &&
              canPlayStage(game, playerId, card.instanceId) &&
              Boolean(
                card.stageAbility &&
                  selectEnergyPayment(
                    card.stageAbility.placementCost,
                    player.supportArea,
                  ),
              )
            const actionLabel = canDeploy
              ? '登場'
              : canUseItem
                ? '使用'
                : canPlaceStage
                  ? '放置'
                  : canSupport
                    ? '支援'
                    : null
            const hasAction = Boolean(actionLabel) || canSpecialPlay
            const isSelected = selectedHandCardId === card.instanceId
            const count = player.hand.length
            const { fanX, fanY, fanRotation } = computePlayerHandFan(count, index)

            return (
              <div
                data-card-instance-id={card.instanceId}
                className={`hand-card-wrap${isSelected ? ' is-selected' : ''}${hasAction ? ' is-actionable' : ''} ${drawAnimIds?.has(card.instanceId) ? 'animate-draw-slide-up' : ''}`}
                data-hand-slot={index}
                key={card.instanceId}
                style={{
                  '--fan-index': index,
                  '--fan-x': `${fanX}px`,
                  '--fan-y': `${fanY}px`,
                  '--fan-rotation': `${fanRotation}deg`,
                } as React.CSSProperties}
                onMouseEnter={() => onHoverCard?.(card)}
                onMouseLeave={() => onHoverCard?.(null)}
                onFocus={() => onFocusCard?.(card)}
                onBlur={() => onFocusCard?.(null)}
              >
                <CardFace
                  card={card}
                  className="hand-card"
                  ariaPressed={isSelected}
                  onClick={
                    hasAction && onSelectHandCard
                      ? () => onSelectHandCard(card.instanceId)
                      : () => onInspectCard(card)
                  }
                />
                {isSelected && hasAction && (
                  <div className="hand-card-actions">
                    {actionLabel && (
                      <button
                        className="hand-card-action"
                        type="button"
                        onClick={() => {
                          onSelectHandCard?.(null)
                          if (canDeploy) onDeployCookie?.(card.instanceId)
                          else if (canUseItem) onPlayItem?.(card.instanceId)
                          else if (canPlaceStage) onPlayStage?.(card.instanceId)
                          else onPlaceSupport?.(card.instanceId)
                        }}
                      >
                        {actionLabel}
                      </button>
                    )}
                    {canSpecialPlay && (
                      <button
                        className="hand-card-action"
                        type="button"
                        onClick={() => {
                          onSelectHandCard?.(null)
                          onSpecialPlayCookie?.(card.instanceId)
                        }}
                      >
                        特殊登場
                      </button>
                    )}
                    <button
                      className="hand-card-detail"
                      type="button"
                      onClick={() => onInspectCard(card)}
                    >
                      詳情
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
