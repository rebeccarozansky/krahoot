export const tiers = [
  { name: 'Common', points: 100 },
  { name: 'Uncommon', points: 250 },
  { name: 'Rare', points: 500 },
  { name: 'Epic', points: 750 },
  { name: 'Legendary', points: 1000 },
];

// What `start` can carry as its mode. Without one it is 'classic'.
export const modes = { classic: 'Rare answers', room: 'Guess the room', teams: 'Team trivia', last: 'Last one standing', order: 'Put it in order', match: 'Find your match' };

export const lengths = [3, 5, 10];
// See deal() in questions.js. New Year and North Carolina are topics there, Closest guess is every number question.
export const packs = ['Party mix', 'New Year', 'North Carolina', 'Closest guess', 'All topics'];
export const durations = [15, 25, 40];
// Drawn in avatars.svg. For bots, the page itself, and whoever's picture is missing.
export const creatures = ['Krill', 'Jelly', 'Puffer', 'Octopus', 'Crab', 'Starfish', 'Whale', 'Turtle'];
// What players choose from. The pictures are public/crunchy/<id>.webp.
export const crunchy = {
  'crunchy-polite': 'Polite',
  'crunchy-yell': 'Yelling',
  'crunchy-bathtub': 'Bath time',
  'crunchy-laundry': 'Laundry',
  'crunchy-drawer': 'Drawer',
  'crunchy-sit': 'Sitting',
  'crunchy-nose': 'Nose',
  'crunchy-peek': 'Peek',
  'crunchy-fridge': 'Fridge',
  'crunchy-lick': 'Lick',
  'crunchy-shocked': 'Shocked',
  'crunchy-tilt': 'Head tilt',
  'crunchy-holy': 'Holy',
};
// MEMES: one line each. The pictures are public/memes/<id>.webp, and <id>-move.webp for the moving one.
export const memes = {
  'meme-waiting': 'Still waiting',
  'meme-who': 'Who?',
  'meme-wink': 'Wink',
  'meme-side-eye': 'Side eye',
  'meme-leaving': "I'm out",
  'meme-hurry': 'Hurry up',
  'meme-pop': 'Tongue pop',
  'meme-shook': 'Shook',
  'meme-over-it': 'Over it',
  'meme-tea': 'Sipping tea',
  'meme-cheer': 'Woohoo',
  'meme-awkward': 'Awkward',
  'meme-what': 'What?',
  'meme-unbothered': 'Unbothered',
  'meme-salad': 'No thanks',
  'meme-yuck': 'Yuck',
  'meme-blink': 'Excuse me?',
  'meme-yikes': 'Yikes',
};
export const avatars = [...Object.keys(crunchy), ...Object.keys(memes)];
// Object.hasOwn is newer than the browser in most Chromecasts, which is Chrome 90.
export const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
export const picture = (id, moving) => `/${has(memes, id) ? 'memes' : 'crunchy'}/${id}${moving ? '-move' : ''}.webp`;
export const nameLimit = 16;

// Number questions: the closest guess gets the most, and everyone equally far off gets the same.
export const placePoints = place => Math.max(100, 1000 - 100 * place);

const scales = { hundred: 1e2, k: 1e3, thousand: 1e3, m: 1e6, mil: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12 };
const largest = 1e15;

// "2.5 million", "$40k" and "1,000,000" are numbers. Anything unclear is undefined, never a guess at what was meant.
export function parseNumber(text) {
  const plain = text.toLowerCase().replaceAll(',', '').replace(/(\d)\s+(?=\d{3}(?!\d))/g, '$1')
    // "about 250" and "~250" are 250. So is "-34": how many degrees below zero.
    .replace(/^\s*(about|around|maybe|like|almost|over|roughly)\s+/, '').replace(/^\s*[~\-–−]\s*(?=[\d.])/, '');
  const [, digits, words] = plain.match(/^\s*\$?\s*(\d+\.?\d*|\.\d+)\s*([a-z\s]*)%?\s*$/) ?? [];
  if (!digits) return;
  let value = Number(digits);
  for (const word of words.split(/\s+/).filter(Boolean)) {
    // No lookbehind: before iOS 16.4 one of those stops the whole page from loading.
    const scale = word.replace(/(.{4})s$/, '$1');
    if (!has(scales, scale)) return;
    value *= scales[scale];
  }
  // 2.3 million is 2300000, not 2299999.9999999995.
  value = Number(value.toPrecision(15));
  return value <= largest ? value : undefined;
}

// What a countdown shows: over a minute it is minutes and seconds.
export const clock = seconds => seconds > 60 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : `${seconds}`;

const long = new Intl.NumberFormat('en-US', { notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 3 });
export const formatNumber = value => value >= 1e6 ? long.format(value) : value.toLocaleString('en-US', { maximumFractionDigits: 3 });
