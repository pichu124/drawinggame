import { expect, test } from 'vitest'
import { tally, toCsv, type Entry } from '../src/ui/testlog'

const entry = (over: Partial<Entry>): Entry => ({
  file: 'a.jpg', light: 'daylight', ms: 900, paper: true, hero: true, monsters: 1, springs: 0, treasures: 2, playable: '', note: '', ...over,
})

test('CSV quotes commas, quotes and line breaks', () => {
  const [, row] = toCsv([entry({ note: 'said "cat", not star' })]).split('\n')
  expect(row).toBe('a.jpg,daylight,900,true,true,1,0,2,,"said ""cat"", not star"')
})

test('CSV cells cannot turn into spreadsheet formulas', () => {
  expect(toCsv([entry({ note: '=1+1' })])).toContain(",'=1+1")
})

test('the tally counts only drawings judged playable', () => {
  expect(tally([entry({ playable: 'yes' }), entry({ playable: 'no' }), entry({})])).toBe(
    '1 of 3 playable with no fixing. Goal: 16 of 20. 1 still to judge.',
  )
})
