import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { OfficialCardRecord } from '../src/cards/types'
import type {
  CompactCardPoolPayload,
  CompactCardTuple,
} from '../src/game/card-pool-codec'

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
export const cardsDirectory = join(projectRoot, 'data', 'cards')
export const generatedPoolPath = join(
  projectRoot,
  'src',
  'game',
  'generated-card-pool.ts',
)

const STANDARD_CARD_KEYS = new Set([
  'sourceId',
  'locale',
  'cardNumber',
  'baseCardNumber',
  'variant',
  'name',
  'type',
  'officialType',
  'rarity',
  'grade',
  'level',
  'hp',
  'energyType',
  'color',
  'skill',
  'attackText',
  'flipText',
  'keywords',
  'product',
  'restrictions',
  'flags',
  'imageUrl',
  'officialUpdatedAt',
  'sourceUrl',
])

export const getCardDataFiles = (directory = cardsDirectory): string[] =>
  readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .sort((left, right) => left.localeCompare(right))

export const encodeCompactCardPool = (
  cards: readonly OfficialCardRecord[],
): CompactCardPoolPayload => {
  const s: string[] = []
  const strMap = new Map<string, number>()
  const internStr = (value: string | null | undefined): number => {
    if (value === null || value === undefined) return 0
    const existing = strMap.get(value)
    if (existing !== undefined) return existing
    const next = s.length + 1
    s.push(value)
    strMap.set(value, next)
    return next
  }

  const k: string[][] = [[]]
  const kwMap = new Map<string, number>([['[]', 0]])
  const internKeywords = (keywords: readonly string[] | undefined): number => {
    const list = keywords ?? []
    const key = JSON.stringify(list)
    const existing = kwMap.get(key)
    if (existing !== undefined) return existing
    const next = k.length
    k.push([...list])
    kwMap.set(key, next)
    return next
  }

  const p: [number | null, number, number][] = []
  const prodMap = new Map<string, number>()
  const internProduct = (
    product: OfficialCardRecord['product'] | undefined,
  ): number => {
    const id = product?.id ?? null
    const titleIdx = internStr(product?.title ?? null)
    const categoryIdx = internStr(product?.category ?? null)
    const key = `${id}|${titleIdx}|${categoryIdx}`
    const existing = prodMap.get(key)
    if (existing !== undefined) return existing
    const next = p.length
    p.push([id, titleIdx, categoryIdx])
    prodMap.set(key, next)
    return next
  }

  const r: OfficialCardRecord['restrictions'][] = []
  const restrMap = new Map<string, number>()
  const internRestrictions = (
    restrictions: OfficialCardRecord['restrictions'] | undefined,
  ): number => {
    const normalized = restrictions ?? { banned: false, limited: false }
    const key = JSON.stringify(normalized)
    const existing = restrMap.get(key)
    if (existing !== undefined) return existing
    const next = r.length
    r.push(normalized)
    restrMap.set(key, next)
    return next
  }

  const f: OfficialCardRecord['flags'][] = []
  const flagMap = new Map<string, number>()
  const internFlags = (flags: OfficialCardRecord['flags'] | undefined): number => {
    const normalized = flags ?? { enabled: true, hidden: false, extra: false }
    const key = JSON.stringify(normalized)
    const existing = flagMap.get(key)
    if (existing !== undefined) return existing
    const next = f.length
    f.push(normalized)
    flagMap.set(key, next)
    return next
  }

  const c: CompactCardTuple[] = cards.map((card) => {
    const baseCardNumberIdx =
      card.baseCardNumber === card.cardNumber
        ? 0
        : internStr(card.baseCardNumber)

    let imagePrefixIdx = 0
    let imageSuffix = ''
    if (typeof card.imageUrl === 'string') {
      const slash = card.imageUrl.lastIndexOf('/')
      const prefix = slash >= 0 ? card.imageUrl.slice(0, slash + 1) : ''
      imagePrefixIdx = internStr(prefix)
      imageSuffix = slash >= 0 ? card.imageUrl.slice(slash + 1) : card.imageUrl
    }

    const extraEntries: [string, unknown][] = []
    for (const [key, value] of Object.entries(card)) {
      if (!STANDARD_CARD_KEYS.has(key)) {
        extraEntries.push([key, value])
      }
    }

    const baseTuple = [
      card.sourceId,
      card.cardNumber,
      baseCardNumberIdx,
      internStr(card.variant),
      internStr(card.name),
      internStr(card.type),
      internStr(card.officialType),
      internStr(card.rarity),
      internStr(card.grade),
      card.level,
      card.hp,
      internStr(card.energyType),
      internStr(card.color),
      internStr(card.skill?.name ?? null),
      internStr(card.skill?.text ?? null),
      internStr(card.attackText),
      internStr(card.flipText),
      internKeywords(card.keywords),
      internProduct(card.product),
      internRestrictions(card.restrictions),
      internFlags(card.flags),
      imagePrefixIdx,
      imageSuffix,
      internStr(card.officialUpdatedAt),
      internStr(card.sourceUrl),
      internStr(card.locale),
    ] as const

    if (extraEntries.length > 0) {
      return [...baseTuple, Object.fromEntries(extraEntries)] as const
    }
    return baseTuple
  })

  return { s, k, p, r, f, c }
}

export const createGeneratedPoolSource = (
  files: readonly string[],
  directory?: string,
): string => {
  const allCards: OfficialCardRecord[] = []
  if (directory) {
    for (const file of files) {
      const raw = JSON.parse(
        readFileSync(join(directory, file), 'utf8'),
      ) as { cards?: OfficialCardRecord[] }
      if (Array.isArray(raw.cards)) {
        allCards.push(...raw.cards)
      }
    }
  }

  const payload = encodeCompactCardPool(allCards)
  const serialized = JSON.stringify(payload)

  return [
    '/*',
    ' * Generated by scripts/generate-card-pool.ts.',
    ' * Do not edit manually; run the generator after promoting card data.',
    ` * Source datasets (${files.length}):`,
    ...files.map((file) => ` * - ${file}`),
    ' */',
    "import { decodeCompactCardPool, type CompactCardPoolPayload } from './card-pool-codec'",
    '',
    `const compactCardPool: CompactCardPoolPayload = ${serialized}`,
    '',
    'export const officialCardDatasets = [',
    '  { cards: decodeCompactCardPool(compactCardPool) },',
    '] as const',
    '',
  ].join('\n')
}

export const generateCardPool = (
  directory = cardsDirectory,
  outputPath = generatedPoolPath,
): string[] => {
  const files = getCardDataFiles(directory)
  if (files.length === 0) {
    throw new Error('data/cards/ 必須至少包含一份卡牌資料。')
  }
  writeFileSync(outputPath, createGeneratedPoolSource(files, directory), 'utf8')
  return files
}

const normalizeLineEndings = (value: string): string =>
  value.replace(/\r\n/g, '\n')

export const isGeneratedCardPoolCurrent = (
  directory = cardsDirectory,
  outputPath = generatedPoolPath,
): boolean => {
  if (!existsSync(outputPath)) return false
  const files = getCardDataFiles(directory)
  return (
    normalizeLineEndings(readFileSync(outputPath, 'utf8')) ===
    normalizeLineEndings(createGeneratedPoolSource(files, directory))
  )
}

const isDirectExecution =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (isDirectExecution && process.argv.includes('--check')) {
  if (!isGeneratedCardPoolCurrent()) {
    console.error(
      'generated card pool registry 與 data/cards/*.json 不一致，請執行 npm run generate:card-pool。',
    )
    process.exitCode = 1
  } else {
    console.log('generated card pool registry 與 data/cards/*.json 一致。')
  }
}

if (isDirectExecution && !process.argv.includes('--check')) {
  const files = generateCardPool()
  console.log(`已生成卡池 registry：${files.length} 個資料檔案。`)
}
