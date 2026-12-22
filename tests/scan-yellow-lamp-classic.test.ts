import { test } from 'vitest'
import { checkLight } from './scan-check'
import { YELLOW_LAMP } from '../src/synth/photo'

test('reads every hero, monster, spring and treasure: yellow lamp, classic pens', () => checkLight(YELLOW_LAMP, 'classic'))
