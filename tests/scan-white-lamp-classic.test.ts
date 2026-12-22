import { test } from 'vitest'
import { checkLight } from './scan-check'
import { WHITE_LAMP } from '../src/synth/photo'

test('reads every hero, monster, spring and treasure: white lamp, classic pens', () => checkLight(WHITE_LAMP, 'classic'))
