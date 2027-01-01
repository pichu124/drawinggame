import type { Img, Quad } from './image'
import { readInk } from './ink'
import { buildLevel, type Level } from './level'
import { findPage } from './sheet'
import { warpSheet } from './warp'

export const PAGE = 1200

export interface Scan {
  quad: Quad
  level: Level
  /**
   * What may have gone wrong. 'shadow': the edge found may be a shadow's, not the
   * paper's. 'lines': printed squares could not be told from the drawing.
   */
  doubt?: 'shadow' | 'lines'
}

/**
 * From a photo to a level, or null when the paper cannot be found.
 * `turn: false` is for later pages, which need no hero's box to tell the way up.
 */
export function scan(photo: Img, corners?: Quad, { turn = true }: { turn?: boolean } = {}): Scan | null {
  const found = corners ? { quad: corners, shadow: false } : findPage(photo)
  if (!found) return null
  const { quad, shadow } = found
  const ink = readInk(warpSheet(photo, quad, PAGE))
  const level = buildLevel(ink, { turn })
  if (shadow) return { quad, level, doubt: 'shadow' }
  return ink.lines ? { quad, level, doubt: 'lines' } : { quad, level }
}
