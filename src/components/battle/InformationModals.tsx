import { phaseLabels } from '../gameUiLabels'
import { serializeReplayIssueBundle } from '../../game/core'
import type { CookieCard, GameCard } from '../../game/core'
import { DiscardRevealModal, CardRevealModal } from '../modals/GameModals'
import { CardDetailModal } from '../modals/CardDetailModal'
import { CardPileModal } from '../modals/CardPileModal'
import { PauseModal } from '../modals/PauseModal'
import { DeckListModal } from '../modals/DeckListModal'
import { copyTextToClipboard } from '../copyTextToClipboard'
import type { useMatchController } from '../../hooks/useMatchController'
import type { useAiTurn } from '../../hooks/useAiTurn'
import type { useMatchDialogs } from '../../hooks/useMatchDialogs'

export interface InformationModalsProps {
  match: ReturnType<typeof useMatchController>
  ai: ReturnType<typeof useAiTurn>
  dialogs: ReturnType<typeof useMatchDialogs>
}

export function InformationModals({ match, ai, dialogs }: InformationModalsProps) {
  const findCookieEquips = (card: GameCard): GameCard[] | undefined => {
    if (card.type !== 'cookie') return undefined
    for (const player of Object.values(match.game.players)) {
      const cookie = player.battleArea.find(
        (c) => c.card.instanceId === card.instanceId,
      )
      if (cookie?.equippedCards?.length) return cookie.equippedCards
    }
    return undefined
  }

  const inspectedEquippedCards = dialogs.inspectedCard
    ? findCookieEquips(dialogs.inspectedCard)
    : undefined

  const findAwakenedUnderlay = (
    card: GameCard,
  ): CookieCard[] | undefined => {
    if (card.type !== 'cookie') return undefined
    for (const player of Object.values(match.game.players)) {
      const cookie = player.battleArea.find(
        (entry) => entry.card.instanceId === card.instanceId,
      )
      if (cookie?.awakenedUnderlay?.length) return cookie.awakenedUnderlay
    }
    return undefined
  }

  const inspectedAwakenedUnderlay = dialogs.inspectedCard
    ? findAwakenedUnderlay(dialogs.inspectedCard)
    : undefined

  return (
    <>
      {ai.pendingAiDecision?.revealedCard && (
        <CardRevealModal
          card={ai.pendingAiDecision.revealedCard}
          title="AI 公開卡牌"
          description={
            ai.pendingAiDecision.revealedCard.effectText ??
            ai.pendingAiDecision.description
          }
          confirmLabel="確認並繼續 AI 行動"
          onConfirm={ai.confirmAiDecision}
        />
      )}

      {ai.pendingAiDecision?.revealedCards?.length ? (
        <DiscardRevealModal
          cards={ai.pendingAiDecision.revealedCards}
          onConfirm={ai.confirmAiDecision}
        />
      ) : null}

      {dialogs.inspectedCard && (
        <CardDetailModal
          card={dialogs.inspectedCard}
          equippedCards={inspectedEquippedCards}
          onInspectEquip={dialogs.openCardDetail}
          awakenedUnderlay={inspectedAwakenedUnderlay}
          onInspectUnderlay={dialogs.openCardDetail}
          onClose={dialogs.closeCardDetail}
        />
      )}

      {dialogs.inspectedDiscardPlayerId && (
        <CardPileModal
          title={`${match.game.players[dialogs.inspectedDiscardPlayerId].name}棄牌區`}
          cards={
            match.game.players[dialogs.inspectedDiscardPlayerId]
              .discardPile
          }
          onInspect={(card) => {
            dialogs.closeDiscardPile()
            dialogs.openCardDetail(card)
          }}
          onClose={dialogs.closeDiscardPile}
        />
      )}

      {dialogs.inspectedHpPile && (
        <CardPileModal
          title={dialogs.inspectedHpPile.title}
          cards={dialogs.inspectedHpPile.cards}
          onInspect={dialogs.openCardDetail}
          onClose={dialogs.closeHpPile}
        />
      )}

      {dialogs.showPause && (
        <PauseModal
          turnNumber={match.game.turnNumber}
          phaseLabel={phaseLabels[match.game.phase]}
          deckConfig={match.deckConfig}
          aiActionCount={ai.aiActionCount}
          onResume={dialogs.closePause}
          onCopyIssueBundle={() =>
            copyTextToClipboard(
              serializeReplayIssueBundle(match.buildIssueBundle(null)),
            )
          }
        />
      )}

      {dialogs.showDeckList && (
        <DeckListModal
          deckListOwner={dialogs.deckListOwner}
          viewedDeck={match.deckConfig[dialogs.deckListOwner]}
          customDeck={match.selectedCustomDeck}
          onSetDeckListOwner={dialogs.openDeckList}
          onClose={dialogs.closeDeckList}
        />
      )}
    </>
  )
}
