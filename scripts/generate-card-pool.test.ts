import { describe, expect, it } from 'vitest'
import {
  cardsDirectory,
  createGeneratedPoolSource,
  encodeCompactCardPool,
  getCardDataFiles,
  isGeneratedCardPoolCurrent,
} from './generate-card-pool'
import { decodeCompactCardPool } from '../src/game/card-pool-codec'
import type { OfficialCardRecord } from '../src/cards/types'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('generated card pool registry', () => {
  it('lists source datasets deterministically in sorted order', () => {
    const source = createGeneratedPoolSource([
      'official-a.json',
      'official-z.json',
    ])

    expect(source.indexOf('official-a.json')).toBeLessThan(
      source.indexOf('official-z.json'),
    )
    expect(source).toContain('decodeCompactCardPool')
  })

  it('detects missing and stale registries without writing files (including CRLF normalization)', () => {
    const directory = mkdtempSync(join(tmpdir(), 'braverse-card-pool-'))
    const outputPath = join(directory, 'generated-card-pool.ts')
    try {
      writeFileSync(join(directory, 'official-a.json'), '{"cards":[]}', 'utf8')
      expect(isGeneratedCardPoolCurrent(directory, outputPath)).toBe(false)

      const generated = createGeneratedPoolSource(['official-a.json'], directory)
      writeFileSync(outputPath, generated.replace(/\n/g, '\r\n'), 'utf8')
      expect(isGeneratedCardPoolCurrent(directory, outputPath)).toBe(true)

      writeFileSync(join(directory, 'official-b.json'), '{"cards":[]}', 'utf8')
      expect(isGeneratedCardPoolCurrent(directory, outputPath)).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('round-trips every official card in data/cards/*.json losslessly', () => {
    const files = getCardDataFiles(cardsDirectory)
    const rawCards: OfficialCardRecord[] = []
    for (const file of files) {
      const parsed = JSON.parse(
        readFileSync(join(cardsDirectory, file), 'utf8'),
      ) as { cards?: OfficialCardRecord[] }
      if (Array.isArray(parsed.cards)) {
        rawCards.push(...parsed.cards)
      }
    }

    expect(rawCards.length).toBeGreaterThan(2000)
    const encoded = encodeCompactCardPool(rawCards)
    const decoded = decodeCompactCardPool(encoded)
    expect(decoded).toEqual(rawCards)
  })
})
