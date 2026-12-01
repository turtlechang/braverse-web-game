import type { OfficialCardRecord } from '../cards/types'

/**
 * Compact, 100% lossless runtime representation of `OfficialCardRecord[]`.
 *
 * String indices use 1-based indexing into `s` so `0` acts as a 1-byte `null`
 * sentinel (and for `baseCardNumber`, `0` means "same as `cardNumber`").
 * Repeated objects (`product`, `keywords`, `flags`, `restrictions`) are
 * interned in small lookup tables so all 2,186 official cards serialize to a
 * fraction of the raw JSON size while decoding back to byte-for-byte identical
 * `OfficialCardRecord` objects.
 */
export type CompactCardTuple =
  | readonly [
      sourceId: number,
      cardNumber: string,
      baseCardNumberIdx: number, // 0 => same as cardNumber, >0 => s[idx - 1]
      variantIdx: number, // 0 => null, >0 => s[idx - 1]
      nameIdx: number, // 1-based into s
      typeIdx: number, // 1-based into s
      officialTypeIdx: number, // 1-based into s
      rarityIdx: number, // 0 => null, >0 => s[idx - 1]
      gradeIdx: number, // 0 => null, >0 => s[idx - 1]
      level: number | null,
      hp: number | null,
      energyTypeIdx: number, // 0 => null, >0 => s[idx - 1]
      colorIdx: number, // 0 => null, >0 => s[idx - 1]
      skillNameIdx: number, // 0 => null, >0 => s[idx - 1]
      skillTextIdx: number, // 0 => null, >0 => s[idx - 1]
      attackTextIdx: number, // 0 => null, >0 => s[idx - 1]
      flipTextIdx: number, // 0 => null, >0 => s[idx - 1]
      keywordsIdx: number, // 0-based into k
      productIdx: number, // 0-based into p
      restrictionsIdx: number, // 0-based into r
      flagsIdx: number, // 0-based into f
      imagePrefixIdx: number, // 0 => null imageUrl, >0 => s[idx - 1] + imageSuffix
      imageSuffix: string,
      updatedAtIdx: number, // 0 => null, >0 => s[idx - 1]
      sourceUrlIdx: number, // 1-based into s
      localeIdx: number, // 1-based into s
    ]
  | readonly [
      sourceId: number,
      cardNumber: string,
      baseCardNumberIdx: number,
      variantIdx: number,
      nameIdx: number,
      typeIdx: number,
      officialTypeIdx: number,
      rarityIdx: number,
      gradeIdx: number,
      level: number | null,
      hp: number | null,
      energyTypeIdx: number,
      colorIdx: number,
      skillNameIdx: number,
      skillTextIdx: number,
      attackTextIdx: number,
      flipTextIdx: number,
      keywordsIdx: number,
      productIdx: number,
      restrictionsIdx: number,
      flagsIdx: number,
      imagePrefixIdx: number,
      imageSuffix: string,
      updatedAtIdx: number,
      sourceUrlIdx: number,
      localeIdx: number,
      extraFields: Record<string, unknown>,
    ]

export interface CompactCardPoolPayload {
  /** Interned string table (referenced with 1-based indices; 0 = null). */
  s: readonly string[]
  /** Interned keyword arrays. */
  k: readonly (readonly string[])[]
  /** Interned product tuples: [id, titleIdx (0=null), categoryIdx (0=null)]. */
  p: readonly (readonly [number | null, number, number])[]
  /** Interned restriction objects. */
  r: readonly OfficialCardRecord['restrictions'][]
  /** Interned flag objects. */
  f: readonly OfficialCardRecord['flags'][]
  /** Compact card rows. */
  c: readonly CompactCardTuple[]
}

export const decodeCompactCardPool = (
  payload: CompactCardPoolPayload,
): OfficialCardRecord[] => {
  const { s, k, p, r, f, c } = payload
  const str = (idx: number): string | null => (idx === 0 ? null : s[idx - 1]!)
  const products = p.map(([id, titleIdx, categoryIdx]) => ({
    id,
    title: str(titleIdx),
    category: str(categoryIdx),
  }))

  return c.map((row) => {
    const cardNumber = row[1]
    const imagePrefixIdx = row[21]
    const baseRecord: OfficialCardRecord = {
      sourceId: row[0],
      locale: s[row[25] - 1]!,
      cardNumber,
      baseCardNumber: row[2] === 0 ? cardNumber : s[row[2] - 1]!,
      variant: str(row[3]),
      name: s[row[4] - 1]!,
      type: s[row[5] - 1]! as OfficialCardRecord['type'],
      officialType: s[row[6] - 1]!,
      rarity: str(row[7]),
      grade: str(row[8]),
      level: row[9],
      hp: row[10],
      energyType: str(row[11]),
      color: str(row[12]),
      skill: {
        name: str(row[13]),
        text: str(row[14]),
      },
      attackText: str(row[15]),
      flipText: str(row[16]),
      keywords: [...k[row[17]]!],
      product: { ...products[row[18]]! },
      restrictions: { ...r[row[19]]! },
      flags: { ...f[row[20]]! },
      imageUrl:
        imagePrefixIdx === 0 ? '' : `${s[imagePrefixIdx - 1]!}${row[22]}`,
      officialUpdatedAt: str(row[23]),
      sourceUrl: s[row[24] - 1]!,
    }
    if (row.length > 26 && row[26]) {
      return { ...baseRecord, ...row[26] }
    }
    return baseRecord
  })
}
