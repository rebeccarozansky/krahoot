// Guess the room: everyone answers these about themselves, then guesses the room's number.
// Age stays first. A yes/no item's `bot` is the chance a test player says yes.
const people = 'people';
export const survey = [
  {
    id: 'age', kind: 'number', unit: 'years old', min: 1, max: 110, bot: [18, 74],
    prompt: 'How old are you?',
    stats: [
      { of: 'average', prompt: 'What is the average age in this room?', unit: 'years old' },
      { of: 'highest', prompt: 'How old is the oldest person in this room?', unit: 'years old' },
      { of: 'lowest', prompt: 'How old is the youngest person in this room?', unit: 'years old' },
    ],
  },
  {
    id: 'battery', kind: 'number', unit: 'percent', min: 0, max: 100, bot: [12, 98],
    prompt: 'What percent is your phone battery at right now?',
    stats: [
      { of: 'average', prompt: 'What is the average phone battery in this room?', unit: 'percent' },
      { of: 'lowest', prompt: 'What percent is the lowest phone battery in this room?', unit: 'percent' },
    ],
  },
  {
    id: 'states', kind: 'number', unit: 'states', min: 0, max: 50, bot: [4, 38],
    prompt: 'How many US states have you been to?',
    stats: [
      { of: 'average', prompt: 'How many US states has the average person here been to?', unit: 'states' },
      { of: 'highest', prompt: 'How many US states has this room\'s top state visitor been to?', unit: 'states' },
    ],
  },
  {
    id: 'countries', kind: 'number', unit: 'countries', min: 1, max: 195, bot: [1, 22],
    prompt: 'How many countries have you been to, counting the US?',
    stats: [
      { of: 'average', prompt: 'How many countries has the average person here been to, counting the US?', unit: 'countries' },
      { of: 'highest', prompt: 'How many countries has this room\'s biggest traveler been to, counting the US?', unit: 'countries' },
    ],
  },
  {
    id: 'born-nc', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.45,
    prompt: 'Were you born in North Carolina?',
    stats: [{ of: 'yes', prompt: 'How many people in this room were born in North Carolina?', unit: people }],
  },
  {
    id: 'sleep', kind: 'number', unit: 'hours', min: 0, max: 24, bot: [4, 10],
    prompt: 'How many hours did you sleep last night?',
    stats: [
      { of: 'average', prompt: 'How many hours did the average person here sleep last night?', unit: 'hours' },
      { of: 'lowest', prompt: 'How many hours did this room\'s shortest sleeper get last night?', unit: 'hours' },
    ],
  },
  {
    id: 'left-handed', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.11,
    prompt: 'Do you write with your left hand?',
    stats: [{ of: 'yes', prompt: 'How many people in this room write with their left hand?', unit: people }],
  },
  {
    id: 'bone', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.4,
    prompt: 'Have you ever broken a bone?',
    stats: [{ of: 'yes', prompt: 'How many people in this room have broken a bone?', unit: people }],
  },
  {
    id: 'pets', kind: 'number', unit: 'pets', min: 0, max: 100, bot: [0, 4],
    prompt: 'How many pets live in your home?',
    stats: [
      { of: 'highest', prompt: 'How many pets does the fullest home in this room have?', unit: 'pets' },
      { of: 'average', prompt: 'How many pets does the average person here have at home?', unit: 'pets' },
    ],
  },
];
