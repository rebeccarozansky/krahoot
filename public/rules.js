export const tiers = [
  { name: 'Common', points: 100 },
  { name: 'Uncommon', points: 250 },
  { name: 'Rare', points: 500 },
  { name: 'Epic', points: 750 },
  { name: 'Legendary', points: 1000 },
];

export const lengths = [3, 5, 10];
// See deal() in questions.js. New Year and North Carolina are topics there, Closest guess is every number question.
export const packs = ['Party mix', 'New Year', 'North Carolina', 'Closest guess', 'All topics'];
export const durations = [15, 25, 40];
export const avatars = ['Krill', 'Jelly', 'Puffer', 'Octopus', 'Crab', 'Starfish', 'Whale', 'Turtle'];
export const nameLimit = 16;

// Number questions: the closest guess gets the most, and everyone equally far off gets the same.
export const placePoints = place => Math.max(100, 1000 - 100 * place);

const scales = { hundred: 1e2, k: 1e3, thousand: 1e3, m: 1e6, mil: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12 };
const largest = 1e15;

// "2.5 million", "$40k" and "1,000,000" are numbers. Anything unclear is undefined, never a guess at what was meant.
export function parseNumber(text) {
  const plain = text.toLowerCase().replaceAll(',', '').replace(/(?<=\d)\s+(?=\d{3}(?!\d))/g, '');
  const [, digits, words] = plain.match(/^\s*\$?\s*(\d+\.?\d*|\.\d+)\s*([a-z\s]*)%?\s*$/) ?? [];
  if (!digits) return;
  let value = Number(digits);
  for (const word of words.split(/\s+/).filter(Boolean)) {
    if (!Object.hasOwn(scales, word.replace(/(?<=.{4})s$/, ''))) return;
    value *= scales[word.replace(/(?<=.{4})s$/, '')];
  }
  // 2.3 million is 2300000, not 2299999.9999999995.
  value = Number(value.toPrecision(15));
  return value <= largest ? value : undefined;
}

const long = new Intl.NumberFormat('en-US', { notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 3 });
export const formatNumber = value => value >= 1e6 ? long.format(value) : value.toLocaleString('en-US', { maximumFractionDigits: 3 });
