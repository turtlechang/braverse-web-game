import { X } from 'lucide-react'
import type { CookieCard, GameCard } from '../../game/core'
import { CardEffectText, CardFace, EnergyCostIcons } from '../cards/CardVisuals'
import { useModalFocus } from '../../hooks/useModalFocus'
import './GameModals.css'

export interface CardDetailModalProps {
  card: GameCard
  equippedCards?: GameCard[]
  onInspectEquip?: (card: GameCard) => void
  awakenedUnderlay?: CookieCard[]
  onInspectUnderlay?: (card: CookieCard) => void
  onClose: () => void
}

const splitNormalAttackText = (attackText: string) => {
  const match = attackText.match(/^([\s\S]*?\{da\})\s*(\d+)([\s\S]*)$/i)

  if (!match) return null

  return {
    mainText: match[1],
    attackPower: Number(match[2]),
    followUpText: match[3].trim(),
  }
}

const splitStageEffectText = (effectText: string) =>
  effectText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

export function CardDetailModal({
  card,
  equippedCards,
  onInspectEquip,
  awakenedUnderlay,
  onInspectUnderlay,
  onClose,
}: CardDetailModalProps) {
  const modalRef = useModalFocus(onClose)
  const normalAttack = card.type === 'cookie' && card.attackText
    ? splitNormalAttackText(card.attackText)
    : null
  const stageEffectLines =
    card.type === 'stage' && card.effectText
      ? splitStageEffectText(card.effectText)
      : null
  const primaryEffectText = card.skill?.text ?? card.effectText ?? card.flip?.text
  const separateFlipText = card.flip?.text && card.flip.text !== primaryEffectText
    ? card.flip.text
    : undefined
  const hasSkillSection = Boolean(card.skill && primaryEffectText)
  const hasSecondaryAttackSection =
    card.type === 'cookie' && Boolean(primaryEffectText)
  const ruleSectionCount =
    (primaryEffectText ? 1 : 0) + (card.type === 'cookie' ? 1 : 0) + (separateFlipText ? 1 : 0)
  const isFlipCard = Boolean(card.flip) || card.officialType === 'flip'
  const effectHeading = card.skill
    ? '技能'
    : isFlipCard
      ? 'FLIP'
      : card.type === 'trap'
        ? '陷阱效果'
        : card.type === 'item'
          ? '物品效果'
          : card.type === 'stage'
            ? '場景效果'
            : '卡牌效果'

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="card-detail-modal"
        role="dialog"
        ref={modalRef}
        aria-modal="true"
        aria-label={`${card.name} 卡牌詳情`}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          className="close-modal"
          type="button"
          title="關閉"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
        <CardFace card={card} className="detail-card" />
        <div>
          <span>{card.id}</span>
          <h2>{card.name}</h2>
          <p>
            {card.type === 'cookie'
              ? `LV ${card.level} · HP ${card.hp} · 攻擊 ${card.attack} · 費用 ${card.attackCost}`
              : `卡牌類型：${card.type.toUpperCase()}`}
          </p>
          {awakenedUnderlay && awakenedUnderlay.length > 0 && (
            <section
              className="card-detail-underlay"
              aria-label="覺醒前卡牌"
            >
              <strong>覺醒前的餅乾</strong>
              <div className="card-detail-underlay-list">
                {awakenedUnderlay.map((underlay) => (
                  <div
                    className="card-detail-underlay-entry"
                    key={underlay.instanceId}
                  >
                    <CardFace
                      card={underlay}
                      className="underlay-detail-card"
                      ariaLabel={`查看覺醒前卡牌：${underlay.name}`}
                      onClick={
                        onInspectUnderlay
                          ? () => onInspectUnderlay(underlay)
                          : undefined
                      }
                    />
                    <div>
                      <strong>{underlay.name}</strong>
                      <small>{underlay.id}</small>
                    </div>
                  </div>
                ))}
              </div>
              <small>此卡覆蓋在覺醒卡下方，昏厥時會一併進入棄牌區。</small>
            </section>
          )}
          <div
            className={`card-detail-rules ${
              ruleSectionCount === 1 ? 'single-rule' : ''
            }`}
          >
            {primaryEffectText && (
              <section className="card-rule-section card-skill-section">
                <strong>{effectHeading}</strong>
                <p>
                  {stageEffectLines
                    ? stageEffectLines.map((line, index) => (
                        <span
                          className="card-stage-effect-line"
                          key={`${line}-${index}`}
                        >
                          <CardEffectText text={line} />
                        </span>
                      ))
                    : <CardEffectText text={primaryEffectText} />}
                </p>
              </section>
            )}
            {card.type === 'cookie' && (
              <section
                className={`card-rule-section card-attack-section ${
                  !hasSkillSection && !hasSecondaryAttackSection
                    ? 'primary-rule'
                    : ''
                }`}
              >
                <strong>攻擊</strong>
                <p className="card-attack-copy">
                  {normalAttack ? (
                    <>
                      <span className="card-attack-main">
                        <CardEffectText text={normalAttack.mainText} />
                        <span
                          className="attack-power-value"
                          title={`普通攻擊力 ${normalAttack.attackPower}`}
                        >
                          {normalAttack.attackPower}
                        </span>
                      </span>
                      {normalAttack.followUpText && (
                        <span className="card-attack-follow-up">
                          <CardEffectText text={normalAttack.followUpText} />
                        </span>
                      )}
                    </>
                  ) : card.attackText ? (
                    <CardEffectText text={card.attackText} />
                  ) : (
                    <>
                      <EnergyCostIcons
                        cost={card.attackEnergyCost ?? {}}
                      />{' '}
                      Deals {card.attack} damage.
                    </>
                  )}
                </p>
              </section>
            )}
            {separateFlipText && (
              <section className="card-rule-section card-flip-section">
                <strong>FLIP</strong>
                <p><CardEffectText text={separateFlipText} /></p>
              </section>
            )}
            {equippedCards && equippedCards.length > 0 && (
              <section className="card-rule-section card-equip-section">
                <strong>已裝備</strong>
                <div className="card-equip-list">
                  {equippedCards.map((equip) => (
                    <button
                      type="button"
                      key={equip.instanceId}
                      className="card-equip-item"
                      onClick={() => onInspectEquip?.(equip)}
                    >
                      <CardFace card={equip} />
                      <span>{equip.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
