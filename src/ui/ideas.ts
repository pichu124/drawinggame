/** A blank page is hard. Each idea fills all four parts of a level. */
export interface Idea {
  hero: string
  treasure: string
  monster: string
  spring: string
}

export const IDEAS: Idea[] = [
  { hero: 'a hungry cat', treasure: 'three fish', monster: 'a grumpy dog', spring: 'a soft pillow' },
  { hero: 'a little robot', treasure: 'shiny batteries', monster: 'a rain cloud', spring: 'a big coil' },
  { hero: 'you', treasure: 'your favourite snack', monster: 'a silly ghost', spring: 'your bed' },
  { hero: 'a baby dinosaur', treasure: 'lost eggs', monster: 'a hot volcano', spring: 'a giant leaf' },
  { hero: 'an astronaut', treasure: 'falling stars', monster: 'a space slug', spring: 'a moon rock' },
  { hero: 'a frog', treasure: 'blueberries', monster: 'a sleepy snake', spring: 'a lily pad' },
  { hero: 'a brave snail', treasure: 'raindrops', monster: 'a pointy cactus', spring: 'a mushroom' },
  { hero: 'a pirate', treasure: 'blue jewels', monster: 'a snapping crab', spring: 'a barrel' },
  { hero: 'a penguin', treasure: 'ice lollies', monster: 'a campfire', spring: 'a snowball' },
  { hero: 'a tiny knight', treasure: 'magic keys', monster: 'a small dragon', spring: 'a drum' },
]

let last = -1
/** A different idea every time. */
export function nextIdea(): Idea {
  last = last < 0 ? Math.floor(Math.random() * IDEAS.length) : (last + 1) % IDEAS.length
  return IDEAS[last]
}
