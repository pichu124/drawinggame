import { test } from 'vitest'
import { checkLight } from './scan-check'
import { DAYLIGHT } from '../src/synth/photo'

test('reads every hero, monster, spring and treasure: daylight, tricky pens', () => checkLight(DAYLIGHT, 'tricky'))
