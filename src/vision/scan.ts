import type { Img, Quad } from './image'
import { readInk } from './ink'
import { buildLevel, type Level } from './level'
import { findSheet } from './sheet'
import { warpSheet } from './warp'

export const PAGE = 1200

/** From a photo to a level, or null when the paper cannot be found. */
export function scan(photo: Img, corners?: Quad): { quad: Quad; level: Level } | null {
  const quad = corners ?? findSheet(photo)
  if (!quad) return null
  return { quad, level: buildLevel(readInk(warpSheet(photo, quad, PAGE))) }
}
