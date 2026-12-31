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
    id: 'knew', kind: 'number', unit: people, min: 0, max: 100, bot: [0, 15],
    prompt: 'How many people here did you know before tonight?',
    stats: [
      { of: 'average', prompt: 'How many people here did the average guest know before tonight?', unit: people },
      { of: 'highest', prompt: 'How many people here did the best-connected guest know before tonight?', unit: people },
    ],
  },
  {
    id: 'miles', kind: 'number', unit: 'miles', min: 0, max: 12_000, bot: [0, 60],
    prompt: 'About how many miles did you travel to get to this party?',
    stats: [
      { of: 'highest', prompt: 'How many miles did the farthest traveler come to get to this party?', unit: 'miles' },
      { of: 'total', prompt: 'How many miles did everyone here travel to this party, added together?', unit: 'miles' },
    ],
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
    id: 'siblings', kind: 'number', unit: 'siblings', min: 0, max: 25, bot: [0, 5],
    prompt: 'How many siblings do you have, counting half and step?',
    stats: [
      { of: 'highest', prompt: 'How many siblings does the person here with the most have?', unit: 'siblings' },
      { of: 'total', prompt: 'How many siblings do people in this room have, added together?', unit: 'siblings' },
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
    id: 'language', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.25,
    prompt: 'Can you hold a conversation in more than one language?',
    stats: [{ of: 'yes', prompt: 'How many people in this room can hold a conversation in more than one language?', unit: people }],
  },
  {
    id: 'famous', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.5,
    prompt: 'Have you ever met someone famous?',
    stats: [{ of: 'yes', prompt: 'How many people in this room have met someone famous?', unit: people }],
  },
  {
    id: 'unread', kind: 'number', unit: 'emails', min: 0, max: 999_999, bot: [0, 9_000],
    prompt: 'How many unread emails do you have?',
    stats: [
      { of: 'highest', prompt: 'How many unread emails does this room\'s fullest inbox have?', unit: 'emails' },
      { of: 'total', prompt: 'How many unread emails does this whole room have, added together?', unit: 'emails' },
    ],
  },
  {
    id: 'pets', kind: 'number', unit: 'pets', min: 0, max: 100, bot: [0, 4],
    prompt: 'How many pets live in your home?',
    stats: [
      { of: 'highest', prompt: 'How many pets does the fullest home in this room have?', unit: 'pets' },
      { of: 'average', prompt: 'How many pets does the average person here have at home?', unit: 'pets' },
    ],
  },
  {
    id: 'photos', kind: 'number', unit: 'photos', min: 0, max: 999_999, bot: [100, 30000],
    prompt: 'About how many photos are on your phone?',
    stats: [
      { of: 'average', prompt: 'How many photos are on the average phone in this room?', unit: 'photos' },
      { of: 'highest', prompt: 'How many photos are on the fullest phone in this room?', unit: 'photos' },
    ],
  },
  {
    id: 'coffee', kind: 'number', unit: 'cups', min: 0, max: 30, bot: [0, 4],
    prompt: 'How many cups of coffee did you drink today?',
    stats: [
      { of: 'total', prompt: 'How many cups of coffee did this whole room drink today?', unit: 'cups' },
      { of: 'highest', prompt: 'How many cups did the biggest coffee drinker here have today?', unit: 'cups' },
    ],
  },
  {
    id: 'nc-years', kind: 'number', unit: 'years', min: 0, max: 110, bot: [0, 60],
    prompt: 'How many years have you lived in North Carolina?',
    stats: [
      { of: 'average', prompt: 'How many years has the average person here lived in North Carolina?', unit: 'years' },
      { of: 'total', prompt: 'How many years have we all lived in North Carolina, added together?', unit: 'years' },
    ],
  },
  {
    id: 'tongue', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.7,
    prompt: 'Can you roll your tongue into a tube?',
    stats: [{ of: 'yes', prompt: 'How many people in this room can roll their tongue into a tube?', unit: people }],
  },
  {
    id: 'bear', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.4,
    prompt: 'Have you ever seen a bear in the wild?',
    stats: [{ of: 'yes', prompt: 'How many people in this room have seen a bear in the wild?', unit: people }],
  },
  {
    id: 'horse', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.6,
    prompt: 'Have you ever ridden a horse?',
    stats: [{ of: 'yes', prompt: 'How many people in this room have ridden a horse?', unit: people }],
  },
  {
    id: 'resolution', kind: 'yesno', unit: people, min: 0, max: 1, bot: 0.4,
    prompt: 'Are you making a New Year\'s resolution for 2027?',
    stats: [{ of: 'yes', prompt: 'How many people in this room are making a New Year\'s resolution for 2027?', unit: people }],
  },
];
