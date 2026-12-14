export type TutorialStageId =
  | 'tutorial-1-basics'
  | 'tutorial-2-defense'
  | 'tutorial-3-advanced'

export interface TutorialStageSummary {
  id: TutorialStageId
  stageNumber: 1 | 2 | 3
  shortLabel: string
  title: string
  subtitle: string
}

export const TUTORIAL_STAGE_SUMMARIES: readonly TutorialStageSummary[] = [
  {
    id: 'tutorial-1-basics',
    stageNumber: 1,
    shortLabel: '第 1 關｜基礎支援與攻擊',
    title: '第 1 關｜基礎登場、支援能量與 Break LV.10',
    subtitle: '放置支援能量、宣告攻擊並擊倒對手餅乾累積 Break LV。',
  },
  {
    id: 'tutorial-2-defense',
    stageNumber: 2,
    shortLabel: '第 2 關｜防禦反制與 FLIP',
    title: '第 2 關｜防禦反制：Trap、Blocker 與 FLIP 救援',
    subtitle: '面對對手攻勢時運用陷阱、Blocker 轉移目標或 HP 區 FLIP 救援。',
  },
  {
    id: 'tutorial-3-advanced',
    stageNumber: 3,
    shortLabel: '第 3 關｜Refresh 與 EXTRA',
    title: '第 3 關｜Refresh 風險與 EXTRA 覺醒展開',
    subtitle: '掌握牌庫見底警戒（<= 6 張）並從 EXTRA Deck 召喚主力餅乾。',
  },
] as const

export const getNextTutorialStageId = (
  currentId: TutorialStageId,
): TutorialStageId | null => {
  const index = TUTORIAL_STAGE_SUMMARIES.findIndex(
    (stage) => stage.id === currentId,
  )
  if (index < 0 || index + 1 >= TUTORIAL_STAGE_SUMMARIES.length) {
    return null
  }
  return TUTORIAL_STAGE_SUMMARIES[index + 1]!.id
}
