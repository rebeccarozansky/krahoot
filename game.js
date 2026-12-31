import { closest, deal, normalize } from './questions.js';
import { avatars, creatures, durations, formatNumber, lengths, nameLimit, packs, parseNumber, placePoints, tiers } from './public/rules.js';

export class RuleError extends Error {}

export function check(condition, message) {
  if (!condition) throw new RuleError(message);
}

const bots = ['Bubbles', 'Inky', 'Coral', 'Shelly', 'Finn', 'Pearl', 'Sunny', 'Reef'];
const identity = ({ id, name, avatar, bot }) => ({ id, name, avatar, bot });
// Only for the colors: how rare an answer looks when it is the closest, the second closest and so on.
const placeTiers = [4, 3, 3, 2, 2, 2, 1, 1, 1];
const freshScore = () => ({ score: 0, time: 0, pick: null, refused: null });

export class Game {
  phase = 'lobby';
  players = [];
  nextId = 1;
  turn = 0;
  ranked = [];

  // The questions already played, which games can share.
  constructor(used = new Set()) {
    this.used = used;
  }

  add(name, avatar, bot = false) {
    check(this.phase !== 'podium', 'This game is over. Wait for the next one.');
    check(this.players.length < 100, 'The lobby is full.');
    check(typeof name === 'string' && (bot ? creatures : avatars).includes(avatar), 'Choose a name and an avatar.');
    name = name.trim().replace(/\s+/g, ' ');
    check(name && name.length <= nameLimit, `Use a name between 1 and ${nameLimit} characters.`);
    check(!this.players.some(p => p.name.toLowerCase() === name.toLowerCase()), 'That name is taken. Choose another.');
    const player = { id: this.nextId++, name, avatar, bot, online: true, ...freshScore() };
    // Latecomers count as having skipped the questions so far, so they start at the bottom of the table.
    const missed = { question: this.index, results: this.index + 1 }[this.phase] ?? 0;
    player.time = missed * this.seconds * 1000 || 0;
    this.players.push(player);
    this.rank();
    return player;
  }

  addBot() {
    check(this.phase === 'lobby', 'This game has already started.');
    const index = bots.findIndex(name => !this.players.some(p => p.name.toLowerCase() === name.toLowerCase()));
    check(index !== -1, 'All the bots are playing.');
    return this.add(bots[index], creatures[(index + 1) % creatures.length], true);
  }

  start(length, seconds, now, pack = packs[0]) {
    check(this.phase === 'lobby', 'This game has already started.');
    check(lengths.includes(length) && durations.includes(seconds) && packs.includes(pack), 'Select questions, a game length and a time.');
    check(this.players.some(p => p.online), 'Add at least one player to start.');
    this.deck = deal(length, pack, this.used);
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

  get allLocked() {
    return this.players.every(p => p.pick || !p.online);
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

  rank() {
    this.ranked = this.players.toSorted((a, b) => b.score - a.score || a.time - b.time);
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

  // The final podium stays as it was, whoever goes home first.
  leave(player) {
    if (this.phase !== 'podium') return this.remove(player);
    this.players = this.players.filter(p => p !== player);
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
    const view = { phase: this.phase, turn: this.turn, size: this.players.length };
    if (player) view.me = { ...identity(player), score: player.score };
    if (this.phase === 'lobby') {
      view.roster = this.players.map(p => ({ ...identity(p), online: p.online }));
      return view;
    }
    view.rounds = this.deck.length;
    if (this.phase !== 'podium') {
      view.number = this.index + 1;
      view.prompt = this.question.prompt;
      view.double = this.double;
      if (this.numeric) view.unit = this.question.unit;
    }
    if (this.phase === 'question') {
      view.endsAt = this.endsAt;
      view.seconds = this.seconds;
      view.locked = this.players.filter(p => p.pick).length;
      if (player?.pick) view.me.answer = player.pick.text;
    } else {
      view.leaders = this.ranked.slice(0, 5).map(p => ({ ...identity(p), score: p.score }));
      if (player) view.me.place = this.ranked.indexOf(player) + 1;
      if (this.phase === 'results') {
        view.rarest = this.rarest;
        if (this.numeric) view.truth = this.question.value;
        else view.example = this.question.groups.at(-1)[0].text;
        if (player) view.me.pick = player.pick;
      }
    }
    return view;
  }
}
