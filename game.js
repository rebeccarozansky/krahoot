import { closest, deal, normalize } from './questions.js';
import { avatars, creatures, durations, formatNumber, lengths, nameLimit, packs, parseNumber, placePoints, tiers } from './public/rules.js';

export class RuleError extends Error {}

export function check(condition, message) {
  if (!condition) throw new RuleError(message);
}

const bots = ['Bubbles', 'Inky', 'Coral', 'Shelly', 'Finn', 'Pearl', 'Sunny', 'Reef'];
export const identity = ({ id, name, avatar, bot }) => ({ id, name, avatar, bot });
// Only for the colors: how rare an answer looks when it is the closest, the second closest and so on.
const placeTiers = [4, 3, 3, 2, 2, 2, 1, 1, 1];
// `right`, `team` and `alive` are for the games in modes.js.
const freshScore = () => ({ score: 0, time: 0, right: 0, pick: null, refused: null, team: undefined, alive: undefined });
// Without what can't be seen, or a name could be blank, look like somebody else's, turn the text around or fill the screen (\ufdfd is one very wide letter).
const unseen = /[\p{Cc}\u115f\u1160\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\u3164\ufdfa-\ufdfd\ufeff]/gu;
export const tidyName = name => typeof name === 'string' ? name.replace(/\s+/g, ' ').replace(unseen, '').trim().replace(/\s+/g, ' ') : '';

// 1.2 to 4 times too much or too little, in round numbers, as people guess.
function botGuess(value) {
  const factor = 1.2 * (4 / 1.2) ** Math.random();
  const guess = Number((Math.random() < 0.5 ? value * factor : value / factor).toPrecision(2));
  // Never more than parseNumber() takes.
  return String(Math.min(1e15, Number.isInteger(value) ? Math.round(guess) : guess));
}

// The classic game. The others, in modes.js, build on it.
export class Game {
  mode = 'classic';
  phase = 'lobby';
  players = [];
  nextId = 1;
  turn = 0;
  ranked = [];

  // The questions already played, which games can share.
  constructor(used = new Set()) {
    this.used = used;
  }

  // The same people, for another game.
  static from({ used, phase, players, nextId, turn }) {
    return Object.assign(new this(used), { phase, players, nextId, turn });
  }

  // Between the lobby and the podium.
  get running() {
    return !['lobby', 'podium'].includes(this.phase);
  }

  // Waiting for people to answer.
  get open() {
    return ['question', 'survey'].includes(this.phase);
  }

  add(name, avatar, bot = false) {
    check(this.phase !== 'podium', 'This game is over. Wait for the next one.');
    check(this.players.length < 100, 'The lobby is full.');
    name = this.checkProfile(name, avatar, bot);
    const player = { id: this.nextId++, name, avatar, bot, online: true, ...freshScore() };
    // Latecomers count as having skipped the questions so far, so they start at the bottom of the table.
    const missed = { question: this.index, results: this.index + 1 }[this.phase] ?? 0;
    player.time = missed * this.seconds * 1000 || 0;
    this.players.push(player);
    this.rank();
    return player;
  }

  // The name as it will be shown.
  checkProfile(name, avatar, bot) {
    check(typeof name === 'string' && (bot ? creatures : avatars).includes(avatar), 'Choose a name and an avatar.');
    name = tidyName(name);
    check(/[^\p{Default_Ignorable_Code_Point}\p{M}\s\u2800]/u.test(name) && name.length <= nameLimit, `Use a name between 1 and ${nameLimit} characters.`);
    check(!this.named(name), 'That name is taken. Choose another.');
    return name;
  }

  named(name) {
    return this.players.find(p => p.name.toLowerCase() === tidyName(name).toLowerCase());
  }

  addBot() {
    this.ready();
    const index = bots.findIndex(name => !this.named(name));
    check(index !== -1, 'All the bots are playing.');
    return this.add(bots[index], creatures[(index + 1) % creatures.length], true);
  }

  ready() {
    check(this.phase === 'lobby', 'This game has already started.');
  }

  start(length, seconds, now, pack = packs[0]) {
    this.ready();
    check(lengths.includes(length) && durations.includes(seconds) && packs.includes(pack), 'Select questions, a game length and a time.');
    check(this.players.some(p => p.online), 'Add at least one player to start.');
    this.begin(deal(length, pack, this.used), seconds, now);
  }

  begin(deck, seconds, now) {
    this.deck = deck;
    this.seconds = seconds;
    this.index = -1;
    this.next(now);
  }

  next(now) {
    if (++this.index === this.deck.length) {
      this.phase = 'podium';
      return;
    }
    this.turn++;
    this.phase = 'question';
    this.question = this.deck[this.index];
    this.started = now;
    this.endsAt = now + this.seconds * 1000;
    for (const player of this.players) player.pick = player.refused = null;
  }

  // The closest number wins, instead of the rarest answer.
  get numeric() {
    return this.question.value !== undefined;
  }

  // The last question counts double.
  get double() {
    return this.index === this.deck.length - 1;
  }

  // Called when somebody may have come or gone.
  arrange() {}

  // What a phone sent. Throws if it doesn't fit.
  take(player, msg, now) {
    this.lock(player, msg.text, now);
  }

  // What a bot would send.
  botAnswer() {
    const { value, groups } = this.question;
    if (value !== undefined) return { text: botGuess(value) };
    const roll = Math.random();
    const options = groups[[0.33, 0.62, 0.84, 0.96, 1].findIndex(limit => roll < limit)];
    return { text: options[Math.floor(Math.random() * options.length)].text };
  }

  lock(player, text, now) {
    check(this.phase === 'question' && now < this.endsAt, 'Time is up for this question.');
    check(player && !player.pick, 'Only one answer per player.');
    check(typeof text === 'string' && text.length <= 80, 'Enter a shorter answer.');
    if (this.numeric) {
      const guess = parseNumber(text);
      check(guess !== undefined, 'Type just a number, like 2.5 million.');
      player.pick = { text: formatNumber(guess), guess, elapsed: now - this.started };
      return;
    }
    const key = normalize(text);
    const answer = this.question.answers.get(key) ?? closest(this.question, key);
    const elapsed = now - this.started;
    if (!answer && key) player.refused = { text: text.trim(), elapsed };
    check(answer, 'Not on this list. Try another answer!');
    player.pick = { ...answer, elapsed };
  }

  // What the list didn't have, from everyone who still has no answer. The admin can let these through.
  get refused() {
    if (!['question', 'results'].includes(this.phase)) return [];
    return this.players.filter(p => p.refused && !p.pick).map(({ id, name, refused }) => ({ id, name, text: refused.text }));
  }

  // `seen` is what the admin was looking at. By now the player may have tried something else.
  accept(id, seen) {
    const { text } = this.refused.find(r => r.id === id) ?? {};
    check(text, 'That answer is gone.');
    check(text === seen, 'They have changed their answer. Look again.');
    const key = normalize(text);
    const answer = { text, tier: 2, points: tiers[2].points };
    // A copy, so that the next game with this question starts from its own list.
    this.question = { ...this.question, answers: new Map(this.question.answers).set(key, answer) };
    const group = this.players.filter(p => p.refused && !p.pick && normalize(p.refused.text) === key);
    for (const player of group) player.pick = { ...answer, elapsed: player.refused.elapsed };
    if (this.phase === 'question') return;
    // Nobody else can have this answer, so no other score changes.
    const points = this.split(answer.points, group.length);
    for (const player of group) {
      player.pick.points = points;
      player.score += points;
      player.time += player.pick.elapsed - this.seconds * 1000;
    }
    this.rank();
  }

  split(points, people) {
    return Math.ceil(points / people / 10) * 10 * (this.double ? 2 : 1);
  }

  isDone(player) {
    return !!player.pick;
  }

  get allLocked() {
    // A phone that lost its connection a moment ago may be right back. Timers can be a moment early.
    return this.players.every(p => this.isDone(p) || (!p.online && !(Date.now() < p.awaited - 100)));
  }

  // When to stop, now that everyone has answered.
  closeAt(now) {
    return now;
  }

  // While people are answering, those who are away only count if they had answered.
  counted(players) {
    return this.open ? players.filter(p => p.online || this.isDone(p)) : players;
  }

  reveal() {
    check(this.phase === 'question', 'There is no open question.');
    this.phase = 'results';
    if (this.numeric) this.scoreGuesses();
    else for (const group of this.answerGroups().values()) {
      for (const { pick } of group) pick.points = this.split(pick.points, group.length);
    }
    for (const player of this.players) {
      player.score += player.pick?.points ?? 0;
      // Speed only breaks equal scores. Skipping can't improve the tie-break.
      player.time += player.pick?.elapsed ?? this.seconds * 1000;
    }
    this.rank();
  }

  // Everyone equally far off, over or under, shares a place and gets all of its points.
  scoreGuesses() {
    const picks = this.players.filter(p => p.pick).map(p => p.pick);
    // Rounded, because 0.3 - 0.2 is not quite 0.2 - 0.1.
    for (const pick of picks) pick.off = Number(Math.abs(pick.guess - this.question.value).toFixed(6));
    const distances = [...new Set(picks.map(p => p.off))].sort((a, b) => a - b);
    for (const pick of picks) {
      pick.place = distances.indexOf(pick.off);
      pick.tier = placeTiers[pick.place] ?? 0;
      pick.points = placePoints(pick.place) * (this.double ? 2 : 1);
    }
  }

  answerGroups() {
    return Map.groupBy(this.players.filter(p => p.pick), p => p.pick.guess ?? p.pick.text);
  }

  compare(a, b) {
    return b.score - a.score || a.time - b.time;
  }

  rank() {
    this.ranked = this.players.toSorted(this.compare);
    // One row for each answer, with whoever gave it first.
    this.rarest = [...this.answerGroups().values()].map(group => {
      const first = group.reduce((a, b) => b.pick.elapsed < a.pick.elapsed ? b : a);
      return { ...identity(first), ...first.pick, others: group.length - 1 };
      // Only guesses have a place. Far down, several places are worth the same.
    }).sort((a, b) => a.place - b.place || b.points - a.points || a.elapsed - b.elapsed).slice(0, 5);
  }

  find(id) {
    const player = this.players.find(p => p.id === id);
    check(player, 'That player has gone.');
    return player;
  }

  remove(player) {
    this.players = this.players.filter(p => p !== player);
    this.rank();
  }

  addPoints(player, by) {
    check(Number.isInteger(by) && Math.abs(by) <= 1000, 'Use a whole number from -1000 to 1000.');
    player.score = Math.max(0, player.score + by);
    this.rank();
  }

  replay() {
    check(this.phase === 'podium', 'Finish the game first.');
    this.reset();
  }

  reset() {
    this.phase = 'lobby';
    for (const player of this.players) Object.assign(player, freshScore());
  }

  view(player) {
    const view = { mode: this.mode, phase: this.phase, turn: this.turn, size: this.counted(this.players).length };
    if (player) view.me = { ...identity(player), score: player.score };
    if (this.phase === 'lobby') {
      view.notice = this.notice;
      view.roster = this.players.map(p => ({ ...identity(p), online: p.online }));
      return view;
    }
    if (this.open) {
      view.endsAt = this.endsAt;
      view.seconds = this.seconds;
      view.locked = this.players.filter(p => this.isDone(p)).length;
    }
    // Before the first question there is nothing else to tell.
    if (this.phase === 'survey') return view;
    view.rounds = this.deck.length;
    if (this.phase !== 'podium') {
      view.number = this.index + 1;
      view.prompt = this.question.prompt;
      view.double = this.double;
    }
    if (this.phase === 'question') {
      this.showQuestion(view, player);
      return view;
    }
    view.leaders = this.ranked.slice(0, 5).map(p => this.leader(p));
    if (player) view.me.place = this.ranked.indexOf(player) + 1;
    if (this.phase === 'results') this.showResults(view, player);
    else this.showPodium(view, player);
    return view;
  }

  leader(player) {
    return { ...identity(player), score: player.score };
  }

  // Nothing in here may give the answer away.
  showQuestion(view, player) {
    if (this.numeric) view.unit = this.question.unit;
    if (player?.pick) view.me.answer = player.pick.text;
  }

  showResults(view, player) {
    view.rarest = this.rarest;
    if (this.numeric) {
      view.unit = this.question.unit;
      view.truth = this.question.value;
    } else {
      view.example = this.question.groups.at(-1)[0].text;
    }
    if (player) view.me.pick = player.pick;
  }

  showPodium() {}
}
