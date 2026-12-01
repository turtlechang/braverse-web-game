import type { CardEffect, CardSkill, EffectTargetSelector } from '../../game/core'
import { energyColorLabel } from '../gameUiLabels'

export const getSkillLabels = (
  skill: CardSkill,
  options?: { endPhase?: boolean },
) => [
  options?.endPhase
    ? '回合結束效果'
    : skill.trigger === 'activate'
    ? 'Activate 啟動'
    : skill.trigger === 'opponent-attack'
      ? '對手攻擊時'
    : skill.trigger === 'on-play'
      ? 'OnPlay 登場'
      : 'Skill',
  ...(skill.oncePerTurn ? ['每回合一次'] : []),
  ...(skill.yourTurn ? ['你的回合'] : []),
]

const targetText = (
  effect: { target: EffectTargetSelector },
): { target: string; count: string } => ({
  target:
    effect.target.side === 'self'
      ? '我方餅乾'
      : effect.target.side === 'opponent'
        ? '對手餅乾'
        : '雙方餅乾',
  count:
    effect.target.min === effect.target.max
      ? `${effect.target.max} 張`
      : `最多 ${effect.target.max} 張`,
})

export const describeEffect = (effect: CardEffect) => {
  if (effect.kind === 'damage' && effect.target.countPerPlayer !== undefined) {
    const selection = `先從雙方各選 ${effect.target.countPerPlayer} 張餅乾，確認後各受到 ${effect.amount} 點傷害。`
    return effect.target.min === 0 ? `${selection}也可以略過整段效果。` : selection
  }
  if (effect.kind === 'draw') return `抽 ${effect.amount} 張牌。`
  if (effect.kind === 'draw-up-to') {
    return effect.untilHandSize !== undefined
      ? `抽牌直到手牌有 ${effect.untilHandSize} 張（最多 ${effect.max} 張）。`
      : `最多抽 ${effect.max} 張牌。`
  }
  if (effect.kind === 'draw-until-hand-equals-opponent') {
    return '抽牌直到手牌數與對手相同。'
  }
  if (effect.kind === 'hand-to-deck-and-draw') return '將手牌洗回牌庫後抽同樣張數。'
  if (effect.kind === 'deck-to-support') {
    return `從牌庫頂放 ${effect.amount} 張到支援區${effect.rested ? '（疲勞）' : ''}。`
  }
  if (effect.kind === 'deck-to-trash' && effect.selectableAmount) {
    return `選擇將牌庫頂 ${effect.selectableAmount.min}～${effect.selectableAmount.max} 張放入${effect.side === 'self' ? '我方' : '對手'}棄牌區。`
  }
  if (effect.kind === 'modify-attack-cost') {
    const duration = effect.duration === 'this-turn'
      ? '本回合'
      : effect.duration === 'opponent-next-turn'
        ? '直到對手的下一個回合結束，'
        : '持續'
    const target = effect.target.sourceOnly ? '這張餅乾' : '符合條件的餅乾'
    const cost = Object.entries(effect.energyCost)
      .filter(([, amount]) => typeof amount === 'number' && amount > 0)
      .map(([color, amount]) => color === 'neutral'
        ? `${amount} 任意能量`
        : `${amount} ${energyColorLabel[color] ?? color}能量`)
      .join('、')
    return (effect.operation ?? 'set') === 'reduce'
      ? `${target}${duration}攻擊費用減少 ${cost}。`
      : `${target}${duration}攻擊費用改為 ${cost}。`
  }
  if (effect.kind === 'multiply-attack-damage') {
    return `符合條件時攻擊傷害乘以 ${effect.multiplier}。`
  }
  if (effect.kind === 'break-to-trash') {
    const level = effect.sameLevelAsPreviousEffectTarget
      ? '與先前選定／支付代價的餅乾同等級的'
      : effect.exactLevel !== undefined ? `LV.${effect.exactLevel} `
        : effect.maxLevel !== undefined ? `LV.${effect.maxLevel} 以下的` : ''
    return `從休息區選最多 ${effect.max} 張${level}餅乾放入棄牌區。`
  }
  if (effect.kind === 'gain-hp') {
    if (effect.perBreakCard?.keyword === 'arena' && effect.perBreakCard.divisor !== undefined) {
      return `我方休息區每有 ${effect.perBreakCard.divisor} 張【Arena】餅乾，${effect.target?.sourceOnly ? '這張技能來源餅乾' : '目標餅乾'}獲得 ${effect.amount} HP。`
    }
    if (effect.target?.previousEffectTargetOnly) {
      return `若條件成立，先前選定的同一張餅乾再獲得 ${effect.amount} HP（不能改選目標）。`
    }
    if (effect.perBreakCard?.exactLevel !== undefined) {
      return `休息區每有 1 張 LV.${effect.perBreakCard.exactLevel} 餅乾，獲得 ${effect.amount} HP。`
    }
    if (effect.target?.min === 0) {
      const { count, target } = targetText({ target: effect.target })
      const namedTarget = effect.target.cardName ? target.replace('餅乾', `「${effect.target.cardName}」餅乾`) : target
      const exactHp = effect.target.minRemainingHp !== undefined &&
        effect.target.minRemainingHp === effect.target.maxRemainingHp
        ? `剛好剩 ${effect.target.minRemainingHp} HP 的` : ''
      return `選擇${count}${exactHp}${namedTarget}，獲得 ${effect.amount} HP（可選 0 張）。`
    }
    return `獲得 ${effect.amount} HP。`
  }
  if (effect.kind === 'support-to-trash') {
    return `將 ${effect.amount} 張支援區卡放入棄牌區。`
  }
  if (effect.kind === 'support-to-hand') {
    if (effect.keepCount !== undefined) {
      return `選擇 ${effect.keepCount} 張支援區卡保留，其餘返回手牌。`
    }
    const prefix = effect.anyNumber
      ? '任意數量的'
      : `${effect.optional ? '最多' : ''}${effect.amount} 張`
    const color = effect.energyColor ? `{${effect.energyColor[0].toUpperCase()}} ` : ''
    return effect.side === 'opponent'
      ? `將對手${prefix}${color}支援區卡返回對手手牌。`
      : `將${prefix}${color}支援區卡返回手牌。`
  }
  if (effect.kind === 'hand-to-support') {
    const count = effect.optional ? `0～${effect.amount}` : `${effect.amount}`
    const color = effect.energyColor ? energyColorLabel[effect.energyColor] : ''
    const keyword = effect.keyword === 'arena' ? '【Arena】' : effect.keyword ? `具有 [${effect.keyword}] 的` : ''
    return `點選 ${count} 張${keyword}${color}手牌，以${effect.rested ? '休息' : '活躍'}狀態放入支援區。${effect.optional ? '不選卡牌也可確認；' : ''}再次點選可取消選取。`
  }
  if (effect.kind === 'trash-to-battle') {
    return effect.optional
      ? `從棄牌區選最多 ${effect.amount} 張${effect.blockerOnly ? '具有 Blocker 的' : '符合條件的'}餅乾登場（可選 0 張）。`
      : `從棄牌區選 ${effect.amount} 張餅乾登場。`
  }
  if (effect.kind === 'modify-all-attack') {
    return `全體${effect.side === 'self' ? '我方' : '對手'}餅乾攻擊傷害 ${effect.amount >= 0 ? '+' : ''}${effect.amount}。`
  }
  if (effect.kind === 'damage-all') {
    const side = effect.side === 'either' ? '雙方' : effect.side === 'self' ? '我方' : '對手'
    const threshold = effect.minRemainingHp === undefined ? '' : `剩餘 HP 至少 ${effect.minRemainingHp} 的`
    const recipients = `${effect.excludeSource ? '來源以外的' : ''}所有${threshold}${side}餅乾`
    if (effect.sequential) {
      return `依點選順序，逐一對${recipients}造成 ${effect.amount} 點傷害；每次傷害先處理 FLIP 與昏厥。`
    }
    return `${recipients}受到 ${effect.amount} 傷害。`
  }
  if (effect.kind === 'discard-hand') return `棄掉 ${effect.count} 張手牌。`
  if (effect.kind === 'discard-hand-all') return '將整手牌放入棄牌區。'
  if (effect.kind === 'opponent-discard-hand') {
    return `對手棄掉 ${effect.count} 張手牌。`
  }
  if (effect.kind === 'opponent-random-discard') {
    return `對手隨機棄掉 ${effect.count} 張手牌。`
  }
  if (effect.kind === 'opponent-battle-to-trash') {
    return effect.destination === 'break'
      ? '將符合條件的對手餅乾放入休息區。'
      : '將符合條件的對手餅乾放入棄牌區。'
  }
  if (effect.kind === 'make-faint') {
    return '選擇目標餅乾使其昏厥。'
  }
  if (effect.kind === 'place-source-to-support') {
    return '將這張卡放入支援區。'
  }
  if (effect.kind === 'set-active') {
    return `將最多 ${effect.supportCount} 張支援區卡設為活躍。`
  }
  if (effect.kind === 'inspect-deck') {
    return `查看牌庫頂 ${effect.lookCount} 張，選 ${effect.pickCount} 張。`
  }
  if (effect.kind === 'optional-cost-attack') return effect.effectText
  if (effect.kind === 'trash-to-support') {
    const label = `${effect.keyword === 'arena' ? '【Arena】' : ''}${effect.cookieOnly === false ? '卡牌' : '餅乾'}`
    const destination = effect.rested ? '以疲勞狀態放入支援區' : '放入支援區'
    return effect.optional
      ? `從棄牌區選擇最多 ${effect.amount} 張符合條件的${label}${destination}。`
      : `從棄牌區選擇 ${effect.amount} 張符合條件的${label}${destination}。`
  }
  if (effect.kind === 'disable-block') {
    return '本回合對手不能發動 {bl}。'
  }
  if (effect.kind === 'disable-traps') {
    return '本次戰鬥中對手不能發動陷阱。'
  }
  if (effect.kind === 'prevent-opponent-damage') {
    return '你的回合中，防止對手造成的所有傷害。'
  }
  if (effect.kind === 'prevent-opponent-hp-gain') {
    return '本回合對手不能透過卡牌效果增加餅乾的 HP。'
  }
  if (effect.kind === 'prevent-opponent-on-play') {
    return '本回合對手不能發動 On Play。'
  }
  if (effect.kind === 'replace-opponent-on-play') {
    return effect.effectText
  }
  if (effect.kind === 'hp-to-trash') {
    if (effect.amount === 0) return '不移除任何 HP 卡。'
    if (effect.amountByTargetIndex) {
      return `依點選順序選擇餅乾：${effect.amountByTargetIndex.map((amount, index) =>
        `第 ${index + 1} 隻移除 ${amount} 張 HP`).join('、')}，將這些 HP 卡放入棄牌區。`
    }
    const side = effect.target.side === 'opponent' ? '對手' : effect.target.side === 'self' ? '我方' : '雙方'
    const count = effect.target.min === effect.target.max ? `${effect.target.max}` : `最多 ${effect.target.max}`
    return `選擇${side} ${count} 隻餅乾，將每隻 ${effect.amount} 張 HP 卡放入棄牌區。`
  }
  if (effect.kind === 'draw-up-to-then-discard') {
    return `最多抽 ${effect.max} 張牌，然後棄 ${effect.discardCount} 張。`
  }
  if (effect.kind === 'draw-up-to-opponent-fainted-this-turn') {
    return `依對手本回合昏厥餅乾數，最多各抽 ${effect.amountPerFainted} 張。`
  }
  if (effect.kind === 'prevent-effect-damage') {
    return '此餅乾不受效果傷害。'
  }
  if (effect.kind === 'field-to-trash-all') {
    return '雙方符合條件的餅乾放入棄牌區。'
  }
  if (effect.kind === 'field-to-deck-bottom-all') {
    return '將雙方符合條件的餅乾放到各自牌庫底。'
  }
  if (effect.kind === 'trash-to-hand') {
    return `從棄牌區選最多 ${effect.max} 張卡返回手牌。`
  }
  if (effect.kind === 'equipped-to-hp') {
    const side = effect.side === 'opponent' ? '對手' : '我方'
    const keyword = effect.keyword === 'soul-jam' ? ' [Soul Jam]' : ''
    return `選擇最多 ${effect.max} 張${side}已裝備的${keyword}，正面朝上放到裝備餅乾的 HP 最上方。`
  }
  if (effect.kind === 'trash-to-deck') {
    return effect.destination === 'bottom'
      ? `從棄牌區選最多 ${effect.max} 張卡，依選取順序放到牌庫底。`
      : `從棄牌區選最多 ${effect.max} 張卡洗回牌庫。`
  }
  if (effect.kind === 'trash-to-deck-all') {
    if (effect.condition?.kind === 'trash-blocker-cookie-count-at-least') {
      return `若自己的棄牌區至少有 ${effect.condition.count} 張具有 Blocker 技能的餅乾，將自己的全部棄牌（包含本牌）洗回牌庫並洗牌；EXTRA 餅乾改回 EXTRA Deck；付款後判斷條件。`
    }
    return '將棄牌區所有卡牌洗回牌庫。'
  }
  if (effect.kind === 'draw-up-to-battle-cookie-count') {
    return `雙方戰鬥區每有 1 隻 LV.${effect.level} 餅乾，最多抽 ${effect.amountPerCookie} 張牌。`
  }
  if (effect.kind === 'choose-one') {
    return `選擇一項：${effect.modes.map((mode) => mode.label).join('／')}。`
  }
  if (effect.kind === 'reveal-bottom-deck') {
    if (effect.playMatchedAfterSourceTrash) return '展示牌庫底 1 張；若為 LV.2 Arena 餅乾，可將來源餅乾放入棄牌區，讓展示的同一張底牌登場。不支付或不符合則保留原狀。'
    if (effect.match) {
      const match = `${effect.match.level === undefined ? '' : ` LV.${effect.match.level}`} ${effect.match.keyword === 'arena' ? 'Arena ' : ''}${effect.match.type === 'cookie' ? '餅乾' : effect.match.type}${effect.match.excludeCardName ? `（名稱不是 ${effect.match.excludeCardName}）` : ''}`
      const action = effect.addMatchedToHand
        ? `加入手牌${effect.effects?.length ? '並執行後段效果' : ''}`
        : '執行後段效果'
      return `展示牌庫底 1 張；若為${match}，${action}；不符合則保留牌庫底。`
    }
    return '揭示牌庫底 1 張，餅乾放到牌庫頂，其他卡加入手牌。'
  }
  if (effect.kind === 'reveal-top-deck') {
    const matchDesc = effect.match
      ? [
          effect.match.type && `類型:${effect.match.type}`,
          effect.match.energyColor && `顏色:${effect.match.energyColor}`,
          effect.match.level && `LV.${effect.match.level}`,
        ]
          .filter(Boolean)
          .join(', ')
      : '無條件'
    return `翻開牌庫頂 1 張，若為 ${matchDesc}，則發動後續效果。`
  }
  if (effect.kind === 'hand-to-battle') {
    return `從手牌選最多 ${effect.amount} 張餅乾登場${
      effect.gainHp ? `，並額外獲得 ${effect.gainHp} HP` : ''
    }。`
  }
  if (effect.kind === 'opponent-trash-to-break') {
    return `從對手棄牌區選最多 ${effect.max} 張餅乾放入對手休息區。`
  }
  if (effect.kind === 'opponent-break-to-trash-then-battle-to-break') {
    return '先選擇 1 張對手休息區餅乾放入棄牌區；再可選擇剛好高 1 LV 的對手戰鬥區餅乾放入休息區。'
  }
  if (effect.kind === 'break-to-battle') {
    return `從休息區選最多 ${effect.amount} 張餅乾登場（可選 0 張）。`
  }
  if (effect.kind === 'support-to-battle') {
    return `從支援區選最多 ${effect.amount} 張${effect.keyword === 'arena' ? '【Arena】' : ''}餅乾登場。${effect.optional ? '可選 0 張。' : ''}`
  }
  if (effect.kind === 'break-to-hand-by-level-sum') {
    const count = effect.cardCount === undefined ? '餅乾' : `${effect.cardCount} 張餅乾`
    const sum = effect.targetSumMode === 'at-most'
      ? `不得超過 ${effect.targetSum}`
      : `需為 ${effect.targetSum}`
    return `從休息區選擇${count}，等級總和${sum}，返回手牌。`
  }
  if (effect.kind === 'play-revealed-bottom-cookie') return '讓先前展示的同一張牌庫底餅乾登場，正常配置 HP；不從手牌另選目標。'
  if (effect.kind === 'hand-to-break-by-level-sum') {
    return `從手牌選擇餅乾，等級總和需恰好為 ${effect.targetSum}，放入休息區。`
  }
  if (effect.kind === 'set-cookie-active') {
    if (effect.target.keyword === 'arena') {
      const t = targetText(effect)
      const color = effect.target.energyColor ? energyColorLabel[effect.target.energyColor] : ''
      return `選擇 ${t.count}${t.target.replace('餅乾', `戰鬥區的${effect.target.excludeSource ? '另一張' : ''}${color}【Arena】餅乾`)}設為活躍。${effect.target.min === 0 ? '可選 0 張，未選目標不改變任何餅乾狀態。' : ''}`
    }
    return '將餅乾設為活躍。'
  }
  if (effect.kind === 'deck-to-trash') {
    if (effect.amount === 0) return '未選擇牌庫頂卡片，未放入棄牌區。'
    const owner = effect.side === 'self' ? '我方' : '對手'
    return `強制：將${owner}牌庫頂 ${effect.amount} 張牌放入棄牌區。`
  }
  if (effect.kind === 'rest-support') return `休息 ${effect.amount} 張支援區卡。`
  if (effect.kind === 'rest-cookie') {
    if (effect.target.sourceOnly) return effect.target.min === 0
      ? '可將這張技能來源餅乾橫置。可選 0 張略過，不會橫置先前選定的其他餅乾。'
      : '將這張技能來源餅乾橫置。'
    const t = targetText(effect)
    return `選擇 ${t.count}${t.target}橫置。`
  }
  if (effect.kind === 'prevent-support-active-next-phase') {
    const owner = effect.target.side === 'self'
      ? '我方'
      : effect.target.side === 'opponent' ? '對手' : '雙方'
    const phaseOwner = effect.target.side === 'either' ? '各自控制者' : owner
    const count = effect.target.min === effect.target.max
      ? `${effect.target.max}`
      : effect.target.min === 0 ? `至多 ${effect.target.max}` : `${effect.target.min}～${effect.target.max}`
    return `選擇${count} 張${owner}支援卡；所選卡在${phaseOwner}下一個活躍階段不會設為活躍（不立即橫置）。`
  }
  if (effect.kind === 'rest-support-and-damage') {
    return `休息最多 ${effect.supportAmount} 張支援區卡，並依休息張數造成傷害。`
  }
  if (effect.kind === 'stage-source-to-deck') return '場景卡已放回牌庫。'
  if (effect.kind === 'stage-source-to-trash') return '場景卡已放入棄牌區。'
  if (effect.kind === 'break-source-to-battle') return '從休息區登場。'
  if (effect.kind === 'reveal-hand') return `${effect.asCost ? '支付展示代價：' : ''}展示符合條件的手牌${effect.asCost ? '（必選，稍後將同一張牌放入休息區）' : ''}。`
  if (effect.kind === 'hand-to-break') {
    return effect.revealedCardOnly
      ? '將先前展示的同一張手牌放入休息區（不能改選）。'
      : '手牌餅乾已放入休息區。'
  }
  if (effect.kind === 'flip-to-support') return 'FLIP 卡已放入支援區。'
  if (effect.kind === 'flip-to-break') return '將這張 FLIP 卡放入休息區。'
  if (effect.kind === 'flip-to-hand') return '將這張揭示的 FLIP 卡加入自己的手牌。'
  if (effect.kind === 'trash-to-break') return effect.sourceToTrashFirst
    ? '來源餅乾先移至棄牌區，再將選定餅乾放入休息區。'
    : '棄牌區卡已放入休息區。'

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = (effect as any).target != null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? targetText(effect as any)
    : null
  if (effect.kind === 'damage' && t) {
    if (effect.target.attackTargetOnly) return `對原受攻擊的同一張餅乾造成 ${effect.amount} 傷害（不能改選）。`
    return `選擇 ${t.count}${t.target}，造成 ${effect.amount} 傷害。`
  }
  if (effect.kind === 'split-damage' && t) {
    return `選擇 ${t.count}${t.target}，第一個目標造成 ${effect.primaryAmount} 傷害，第二個目標造成 ${effect.secondaryAmount} 傷害。`
  }
  if (effect.kind === 'damage-by-break-level-difference' && t) {
    return `選擇 ${t.count}${t.target}，依雙方休息區等級差造成傷害。`
  }
  if (effect.kind === 'damage-by-break-count' && t) {
    if (effect.groupSize !== undefined) {
      const keyword = effect.keyword === 'arena' ? '【Arena】' : ''
      return `選擇 ${t.count}${t.target}，我方目前休息區每 ${effect.groupSize} 張${keyword}餅乾造成 ${effect.perCount} 點傷害。`
    }
    return `選擇 ${t.count}${t.target}，依 break 區條件造成傷害。`
  }
  if (effect.kind === 'modify-attack-by-break-count' && t) {
    return `選擇 ${t.count}${t.target}，依 break 區條件調整攻擊傷害。`
  }
  if (effect.kind === 'redirect-attack' && t) {
    return `選擇 ${t.count}${t.target}，將本次攻擊改向該餅乾。`
  }
  if (effect.kind === 'prevent-knockout' && t) {
    return `選擇 ${t.count}${t.target}，本次戰鬥 HP 不會降到 0。`
  }
  if (effect.kind === 'field-to-trash' && t) {
    if (effect.target.sourceOnly) return '將這張餅乾放入棄牌區。'
    const stageSuffix = effect.allowStage || effect.stageOnly ? '或場景' : ''
    return `選擇 ${t.count}${t.target}${stageSuffix}，放入棄牌區。`
  }
  if (effect.kind === 'return-to-hand' && t) {
    return `選擇 ${t.count}${t.target}返回手牌。`
  }
  if (effect.kind === 'field-to-deck-bottom' && t) {
    if (effect.hpOnly) return `選擇 ${t.count}${t.target}，將其最上方 1 張 HP 卡放到該餅乾持有者的牌庫底。`
    if (effect.target.sourceOnly && !effect.hpOnly) return '將來源餅乾放到自己的牌庫底。'
    const limits = [
      effect.target.excludeSource ? '來源以外' : undefined,
      effect.target.maxLevel !== undefined ? `LV.${effect.target.maxLevel} 以下` : undefined,
      effect.target.keyword === 'arena' ? '【Arena】' : undefined,
    ].filter(Boolean).join('、')
    return `選擇 ${t.count}${t.target}${limits ? `（${limits}）` : ''} 放到持有者牌庫底。`
  }
  if (effect.kind === 'return-to-deck-bottom' && t) {
    return `選擇 ${t.count}${t.target}返回牌庫底。`
  }
  if (effect.kind === 'disable-flip' && t) {
    return `選擇 ${t.count}${t.target}，本回合不能發動 FLIP。`
  }
  if (effect.kind === 'view-hp' && t) return `查看 ${t.count}${t.target}的 HP。`
  if (effect.kind === 'reorder-hp' && t) return `查看並重新排列 ${t.count}${t.target}的 HP。`
  if (effect.kind === 'battle-to-support' && t) {
    return `選擇 ${t.count}${t.target}放入支援區。`
  }
  if (effect.kind === 'battle-to-break' && t) {
    if (effect.target.sourceOnly && effect.target.min === 1 && effect.target.max === 1) {
      return '將此餅乾放入休息區。'
    }
    return `選擇 ${t.count}${t.target}放入休息區。`
  }
  if (effect.kind === 'disable-attack' && t) {
    return `選擇 ${t.count}${t.target}，下回合不能攻擊。`
  }
  if (effect.kind === 'break-to-hand' && t) {
    return `選擇 ${t.count}${t.target}從休息區返回手牌。`
  }
  if (effect.kind === 'hp-to-support' && t) {
    return `選擇 ${t.count}${t.target}，將其 1 張 HP 卡放入支援區。`
  }
  if (effect.kind === 'cycle-hp' && t) {
    return `選擇 ${t.count}${t.target}，取回最上方 HP 後可放回 1 張手牌。`
  }
  if (effect.kind === 'hand-to-hp' && t) {
    if (effect.handSide === 'opponent') {
      return `選擇${effect.optional ? '最多 ' : ''}1 張對手手牌（不查看牌面），${effect.faceUp ? '正面朝上' : '面朝下'}放到這張餅乾的 HP ${effect.hpPlacement === 'bottom' ? '最下方' : '最上方'}。`
    }
    if (effect.handHasSpecialPlay) return `選擇 ${t.count}${t.target}，將 1 張具有 Special Play 的手牌餅乾面朝上放到 HP ${effect.hpPlacement === 'bottom' ? '最下方' : '最上方'}。`
    return `選擇 ${t.count}${t.target}，將 1 張手牌當作 HP 卡。`
  }
  if (effect.kind === 'hp-to-hand' && t) {
    return `選擇 ${t.count}${t.target}，將 1 張 HP 卡加入手牌。`
  }
  if (effect.kind === 'support-to-hp' && t) {
    return `選擇 ${t.count}${t.target}，支援區卡成為 HP。`
  }
  if (effect.kind === 'equip-source' && t) {
    return `選擇 ${t.count}${t.target}，裝載這張卡。`
  }
  if (effect.kind === 'battle-to-deck-top' && t) {
    return `選擇 ${t.count}${t.target}放回牌庫頂。`
  }
  if (effect.kind === 'transfer-hp' && t) {
    if (effect.direction === 'to-source' && effect.hpPlacement === 'bottom' && !effect.receiverTarget) {
      return `選擇 ${t.count}${t.target}，將其最上方 ${effect.amount} 張 HP 卡${effect.faceUp ? '正面朝上' : '面朝下'}放到這張餅乾的 HP 最下方。`
    }
    if (effect.receiverTarget) {
      return effect.direction === 'to-source'
        ? `選擇供牌餅乾，再選擇另一張接收餅乾，將供牌餅乾最上方 ${effect.amount} 張 HP 卡移到接收餅乾（可略過）。`
        : `選擇接收餅乾，將這張餅乾最上方 ${effect.amount} 張 HP 卡移過去（可略過）。`
    }
    return effect.direction === 'to-source'
      ? `選擇 ${t.count}${t.target}，將其 ${effect.amount} 張 HP 卡移到這張餅乾上。`
      : `選擇 ${t.count}${t.target}，將這張餅乾的 ${effect.amount} 張 HP 卡移過去。`
  }
  if ((effect.kind === 'modify-attack' || effect.kind === 'modify-damage-received') && t) {
    const amount = effect.amount
    if (effect.kind === 'modify-attack' && effect.duration === 'this-turn' && effect.condition?.kind === 'battle-area-has-color' && effect.condition.side === 'self' && effect.condition.keyword === 'arena') {
      return `若己方戰鬥區有同時是${energyColorLabel[effect.condition.color]}與【Arena】的餅乾，選擇 ${t.count}${t.target}，本回合攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}。${effect.target.min === 0 ? '可選 0 張。' : ''}`
    }
    if (effect.kind === 'modify-attack' && effect.target.hasSpecialPlay && effect.duration === 'this-turn') {
      return `選擇 ${t.count}${t.target.replace('餅乾', '戰鬥區具有 Special Play 的餅乾')}，本回合攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}。${effect.target.min === 0 ? '可選 0 張；抽零也能選擇此目標。' : ''}`
    }
    if (effect.kind === 'modify-attack' && effect.duration === 'own-next-turn' && effect.target.blockerOnly) {
      return `選擇最多 ${effect.target.max} 張己方戰鬥區具有 Blocker 技能的餅乾，直到自己的下個回合結束，攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}。可選 0 張。`
    }
    if (effect.kind === 'modify-attack') {
      const then = effect.thenEffects?.find(branch => branch.kind === 'modify-attack' && branch.target.previousEffectTargetOnly && branch.condition?.kind === 'trash-keyword-count-at-least' && branch.condition.keyword === 'arena')
      if (then?.kind === 'modify-attack' && then.condition?.kind === 'trash-keyword-count-at-least') {
        return `選擇最多 ${effect.target.max} 張對手戰鬥區餅乾，本回合攻擊傷害 ${amount}。然後，若自己的棄牌區有 ${then.condition.count} 張以上【Arena】牌，同一張餅乾再 ${then.amount}（不能改選目標）。不限卡片類型與顏色；付款後本陷阱先進棄牌區再判斷。可選 0 張，兩段均不修改。`
      }
    }
    if (effect.kind === 'modify-attack' && effect.thenEffects?.some(then => then.kind === 'set-cookie-active' && then.target.previousEffectTargetOnly)) {
      const color = effect.target.energyColor ? energyColorLabel[effect.target.energyColor] : ''
      const keyword = effect.target.keyword === 'arena' ? '【Arena】' : ''
      return `選擇 ${t.count}${t.target.replace('餅乾', `戰鬥區的${color}${keyword}餅乾`)}，${effect.duration === 'this-turn' ? '本回合' : ''}攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}。然後將同一張餅乾設為活躍，不能改選目標。${effect.target.min === 0 ? '可選 0 張，兩段都不改變餅乾。' : ''}`
    }
    if (effect.target.previousEffectTargetOnly) {
      return `先前選定的同一張餅乾本回合追加 ${amount} 攻擊傷害（不能改選目標）。`
    }
    if (effect.kind === 'modify-attack' && effect.target.sourceOnly) {
      const condition = effect.condition
      const requirement = condition?.kind === 'battle-area-has-keyword' &&
        condition.side === 'self' && condition.excludeSource
        ? `若己方戰鬥區有另一張【${condition.keyword === 'ancient' ? 'Ancient' : condition.keyword}】餅乾，`
        : ''
      return `${requirement}這張餅乾${effect.duration === 'this-turn' ? '本回合' : ''}攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}；不需選擇其他餅乾。`
    }
    if (effect.kind === 'modify-damage-received' && effect.minimumDamage !== undefined && effect.setDamageTo !== undefined) {
      const recipients = effect.target.allMatching
        ? `所有${effect.target.side === 'self' ? '我方' : effect.target.side === 'opponent' ? '對手' : '雙方'}${effect.target.keyword ? `【${effect.target.keyword === 'ancient' ? 'Ancient' : effect.target.keyword}】` : ''}餅乾`
        : `選擇 ${t.count}${t.target}，`
      return `${effect.duration === 'opponent-next-turn' ? '直到對手的下一個回合結束，' : ''}${recipients}每次受到 ${effect.minimumDamage} 點以上的${effect.damageType === 'all' ? '傷害' : effect.damageType === 'effect' ? '效果傷害' : '攻擊傷害'}時，改為 ${effect.setDamageTo} 點${effect.target.allMatching ? '；自動套用全部符合條件的餅乾' : ''}。`
    }
    return effect.kind === 'modify-attack'
      ? `選擇 ${t.count}${t.target}，攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}。`
      : `選擇 ${t.count}${t.target}，受到的${effect.damageType === 'all' ? '傷害' : effect.damageType === 'effect' ? '效果傷害' : '攻擊傷害'} ${amount >= 0 ? '+' : ''}${amount}。`
  }

  return `效果已處理。`
}
export const describeEffectResult = (
  effect: CardEffect,
  targetNames: string[],
  actualHpGain?: number,
  damageByTarget?: number[],
) => {
  const names = targetNames.length > 0 ? targetNames.join('、') : '效果'

  if (effect.kind === 'draw') return `抽了 ${effect.amount} 張牌。`
  if (effect.kind === 'field-to-deck-bottom' && effect.hpOnly) return targetNames.length
    ? `${names} 的最上方 1 張 HP 卡已放到持有者牌庫底。`
    : '未選擇餅乾，未移動 HP 卡。'
  if (effect.kind === 'draw-up-to') {
    return effect.untilHandSize !== undefined
      ? `最多可抽 ${effect.max} 張牌，直到手牌有 ${effect.untilHandSize} 張。`
      : `最多可抽 ${effect.max} 張牌。`
  }
  if (effect.kind === 'hand-to-deck-and-draw') return '已重抽手牌。'
  if (effect.kind === 'deck-to-support') return `放了 ${effect.amount} 張到支援區。`
  if (effect.kind === 'deck-to-trash') {
    const owner = effect.side === 'self' ? '我方' : '對手'
    return `${owner}牌庫頂 ${effect.amount} 張牌已放入棄牌區。`
  }
  if (effect.kind === 'modify-attack-cost') return `${names} 本回合攻擊費用已改變。`
  if (effect.kind === 'multiply-attack-damage') return `攻擊傷害乘以 ${effect.multiplier}。`
  if (effect.kind === 'break-to-trash') {
    if (targetNames.length === 0) return '沒有選擇休息區目標。'
    return 'break 區卡已放入棄牌區。'
  }
  if (effect.kind === 'gain-hp') {
    if (effect.perBreakCard) return actualHpGain === undefined ? `${names} 已依休息區餅乾數量結算 HP。`
      : actualHpGain === 0 ? `${names} 未增加 HP。` : `${names} 獲得 ${actualHpGain} HP。`
    if (effect.target?.min === 0 && !effect.target.sourceOnly && targetNames.length === 0) return '未選擇餅乾，未增加 HP。'
    return `${names} 獲得 ${effect.amount} HP。`
  }
  if (effect.kind === 'support-to-trash') return '支援區卡已放入棄牌區。'
  if (effect.kind === 'support-to-hand') return effect.side === 'opponent'
    ? targetNames.length > 0 ? `對手的${names}已返回對手手牌。` : '未選擇對手支援卡，未移動卡牌。'
    : '支援區卡已返回手牌。'
  if (effect.kind === 'hand-to-support') {
    return targetNames.length > 0
      ? `${targetNames.join('、')} 已以${effect.rested ? '休息' : '活躍'}狀態放入支援區。`
      : '未選擇手牌，已略過放入支援區。'
  }
  if (effect.kind === 'trash-to-battle') {
    return targetNames.length > 0
      ? '棄牌區餅乾已登場。'
      : '未選擇棄牌區餅乾，已略過登場。'
  }
  if (effect.kind === 'damage-all') return '全體傷害已結算。'
  if (effect.kind === 'modify-all-attack') return '全體攻擊修正已套用。'
  if (effect.kind === 'discard-hand') return '已建立棄手牌決策。'
  if (effect.kind === 'opponent-discard-hand') return '已要求對手棄手牌。'
  if (effect.kind === 'opponent-random-discard') return '對手已隨機棄手牌。'
  if (effect.kind === 'opponent-battle-to-trash') return effect.destination === 'break' ? '對手餅乾已放入休息區。' : '對手餅乾已放入棄牌區。'
  if (effect.kind === 'make-faint') return `${names} 已昏厥。`
  if (effect.kind === 'place-source-to-support') return '已放入支援區。'
  if (effect.kind === 'set-active') {
    return effect.selectable && targetNames.length === 0
      ? '未選擇疲勞支援卡，效果未生效。'
      : '支援區卡已設為活躍。'
  }
  if (effect.kind === 'inspect-deck') return '已查看牌庫。'
  if (effect.kind === 'optional-cost-attack') return effect.resolution === 'ability'
    ? '等待決定是否支付 Then 代價。' : '攻擊後續效果已處理。'
  if (effect.kind === 'damage') {
    if (damageByTarget && targetNames.length > 0) {
      return targetNames.map((name, index) => `${name} 受到 ${damageByTarget[index] ?? effect.amount} 傷害。`).join(' ')
    }
    return targetNames.length > 0
      ? `${targetNames.join('、')} 受到 ${effect.amount} 傷害。`
      : '未選擇傷害目標，效果未造成傷害。'
  }
  if (effect.kind === 'damage-by-break-count') return `${names} 已依休息區餅乾張數結算傷害。`
  if (effect.kind === 'modify-attack-by-break-count') {
    return `${names} 依 break 區條件調整攻擊傷害。`
  }
  if (effect.kind === 'redirect-attack') return `本次攻擊已改向 ${names}。`
  if (effect.kind === 'prevent-knockout') return `${names} 已受到保護。`
  if (effect.kind === 'field-to-trash') {
    return effect.target.sourceOnly
      ? '這張餅乾已放入棄牌區。'
      : `${names} 已放入棄牌區。`
  }
  if (effect.kind === 'return-to-hand') return targetNames.length
    ? `${names} 已返回手牌。`
    : '未選擇餅乾，沒有卡牌返回手牌。'
  if (effect.kind === 'return-to-deck-bottom') return `${names} 已返回牌庫底。`
  if (effect.kind === 'disable-flip') return `${names} 本回合不能發動 FLIP。`
  if (effect.kind === 'view-hp') return `已查看 ${names} 的 HP。`
  if (effect.kind === 'reorder-hp') return `已選擇 ${names}，請重新排列其 HP。`
  if (effect.kind === 'battle-to-support') return `${names} 已放入支援區。`
  if (effect.kind === 'disable-block') return '對手本回合不能發動 {bl}。'
  if (effect.kind === 'disable-traps') return '本次戰鬥中對手不能發動陷阱。'
  if (effect.kind === 'prevent-opponent-damage') return '已套用對手傷害防止。'
  if (effect.kind === 'prevent-opponent-hp-gain') return '本回合已禁止對手透過卡牌效果增加 HP。'
  if (effect.kind === 'prevent-opponent-on-play') return '本回合已禁止對手發動 On Play。'
  if (effect.kind === 'replace-opponent-on-play') return '本回合已替代對手 Cookie 的 On Play。'
  if (effect.kind === 'field-to-trash-all') return '雙方符合條件的餅乾已放入棄牌區。'
  if (effect.kind === 'trash-to-hand') return '棄牌區卡牌已返回手牌。'
  if (effect.kind === 'equipped-to-hp') return '已裝備卡已正面朝上放到裝備餅乾的 HP 最上方。'
  if (effect.kind === 'trash-to-deck') {
    return effect.destination === 'bottom'
      ? '棄牌區卡牌已依選取順序放到牌庫底。'
      : '棄牌區卡牌已洗回牌庫。'
  }
  if (effect.kind === 'trash-to-deck-all') return '棄牌區已全部洗回牌庫。'
  if (effect.kind === 'draw-up-to-battle-cookie-count') {
    return '已依戰鬥區餅乾數量建立抽牌決策。'
  }
  if (effect.kind === 'choose-one') return '已選擇要執行的項目。'
  if (effect.kind === 'reveal-bottom-deck') return '已揭示牌庫底卡牌。'
  if (effect.kind === 'hand-to-battle') return '手牌餅乾已登場。'
  if (effect.kind === 'play-revealed-bottom-cookie') return '展示的同一張牌庫底餅乾已登場，並依登場流程配置 HP。'
  if (effect.kind === 'opponent-trash-to-break') {
    return '對手棄牌區餅乾已放入對手休息區。'
  }
  if (effect.kind === 'opponent-break-to-trash-then-battle-to-break') {
    return targetNames.length > 0
      ? `${names} 已處理。`
      : '已完成休息區連鎖效果。'
  }
  if (effect.kind === 'break-to-battle') {
    return targetNames.length > 0
      ? '休息區餅乾已登場。'
      : '未選擇休息區餅乾，已略過登場。'
  }
  if (effect.kind === 'support-to-battle') {
    return targetNames.length > 0
      ? '支援區餅乾已登場。'
      : '未選擇支援區餅乾，已略過登場。'
  }
  if (effect.kind === 'break-to-hand-by-level-sum') return '休息區餅乾已返回手牌。'
  if (effect.kind === 'hand-to-break-by-level-sum') return '手牌餅乾已放入休息區。'
  if (effect.kind === 'hand-to-break' && effect.revealedCardOnly) return '先前展示的同一張手牌已放入休息區。'
  if (effect.kind === 'battle-to-break') return `${names} 已放入休息區。`
  if (effect.kind === 'disable-attack') return `${names} 下回合不能攻擊。`
  if (effect.kind === 'hp-to-support') return `${names} 的 HP 卡已放入支援區。`
  if (effect.kind === 'hand-to-hp' && effect.handSide === 'opponent') {
    return targetNames.length > 0
      ? `已將選定的對手手牌${effect.faceUp ? '正面朝上' : '面朝下'}放到這張餅乾的 HP ${effect.hpPlacement === 'bottom' ? '最下方' : '最上方'}。`
      : '未選擇對手手牌，HP 未改變。'
  }
  if (effect.kind === 'transfer-hp') {
    if (targetNames.length === 0) return '未選擇 HP 移動目標，HP 未改變。'
    return effect.direction === 'to-source'
      ? `已從 ${names} 移走 ${effect.amount} 張 HP 卡。`
      : `已將 ${effect.amount} 張 HP 卡移給 ${names}。`
  }
  if (effect.kind === 'set-cookie-active') return targetNames.length === 0
    ? '未選擇餅乾，未將任何餅乾設為活躍。'
    : `${names} 已設為活躍。`
  if (effect.kind === 'rest-cookie') return targetNames.length === 0
    ? '未選擇餅乾，未將任何餅乾橫置。'
    : `${names} 已橫置。`

  if (effect.kind === 'modify-attack' || effect.kind === 'modify-damage-received') {
    const amount = effect.amount
    if (effect.kind === 'modify-attack' && effect.thenEffects?.some(then => then.kind === 'set-cookie-active' && then.target.previousEffectTargetOnly)) {
      return targetNames.length === 0 ? '未選擇餅乾，未套用攻擊力修改，也未將任何餅乾設為活躍。'
        : `${names}${effect.duration === 'this-turn' ? ' 本回合' : ''}攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}，然後已將同一張餅乾設為活躍。`
    }
    if (targetNames.length === 0) {
      return effect.kind === 'modify-attack'
        ? '未選擇攻擊力效果目標，未套用攻擊力修改。'
        : '未選擇受到攻擊傷害效果目標，未套用傷害修改。'
    }
    if (effect.kind === 'modify-attack' && effect.duration === 'own-next-turn') {
      return `${names} 攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}，直到自己的下個回合結束。`
    }
    if (effect.kind === 'modify-damage-received' && effect.minimumDamage !== undefined && effect.setDamageTo !== undefined) {
      return `${names}：${effect.duration === 'opponent-next-turn' ? '直到對手的下一個回合結束，' : ''}每次受到 ${effect.minimumDamage} 點以上的${effect.damageType === 'all' ? '傷害' : effect.damageType === 'effect' ? '效果傷害' : '攻擊傷害'}時，改為 ${effect.setDamageTo} 點。`
    }
    return effect.kind === 'modify-attack'
      ? `${names} 攻擊傷害 ${amount >= 0 ? '+' : ''}${amount}。`
      : `${names} 受到的${effect.damageType === 'all' ? '傷害' : effect.damageType === 'effect' ? '效果傷害' : '攻擊傷害'} ${amount >= 0 ? '+' : ''}${amount}。`
  }

  return `效果已處理。`
}
