import { deal, normalize } from './questions.js';
import { avatars, durations, lengths, nameLimit } from './public/rules.js';

export class RuleError extends Error {}

export function check(condition, message) {
  if (!condition) throw new RuleError(message);
}

const bots = ['Bubbles', 'Inky', 'Coral', 'Shelly', 'Finn', 'Pearl', 'Sunny', 'Reef'];
const identity = ({ id, name, avatar, bot }) => ({ id, name, avatar, bot });
const freshScore = () => ({ score: 0, time: 0, pick: null });

export class Game {
  phase = 'lobby';
  players = [];
  nextId = 1;
  turn = 0;

  add(name, avatar, bot = false) {
    check(this.phase === 'lobby', 'This game has already started.');
    check(this.players.length < 100, 'The lobby is full.');
    check(typeof name === 'string' && avatars.includes(avatar), 'Choose a name and an avatar.');
    name = name.trim().replace(/\s+/g, ' ');
    check(name && name.length <= nameLimit, `Use a name between 1 and ${nameLimit} characters.`);
    check(!this.players.some(p => p.name.toLowerCase() === name.toLowerCase()), 'That name is taken. Choose another.');
    const player = { id: this.nextId++, name, avatar, bot, online: true, ...freshScore() };
    this.players.push(player);
    return player;
  }

  addBot() {
    const index = bots.findIndex(name => !this.players.some(p => p.name.toLowerCase() === name.toLowerCase()));
    check(index !== -1, 'All the bots are playing.');
    return this.add(bots[index], avatars[(index + 1) % avatars.length], true);
  }

  start(length, seconds, now) {
    check(this.phase === 'lobby', 'This game has already started.');
    check(lengths.includes(length) && durations.includes(seconds), 'Select a game length and time.');
    check(this.players.some(p => p.online), 'Add at least one player to start.');
    this.deck = deal(length);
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
    for (const player of this.players) player.pick = null;
  }

  lock(player, text, now) {
    check(this.phase === 'question' && now < this.endsAt, 'Time is up for this question.');
    check(player && !player.pick, 'Only one answer per player.');
    check(typeof text === 'string' && text.length <= 80, 'Enter a shorter answer.');
    const answer = this.question.answers.get(normalize(text));
    check(answer, 'Not on this list. Try another answer!');
    player.pick = { ...answer, elapsed: now - this.started };
  }

  get allLocked() {
    return this.players.every(p => p.pick || !p.online);
  }

  reveal() {
    check(this.phase === 'question', 'There is no open question.');
    this.phase = 'results';
    for (const player of this.players) {
      player.score += player.pick?.points ?? 0;
      // Speed only breaks equal scores. Skipping can't improve the tie-break.
      player.time += player.pick?.elapsed ?? this.seconds * 1000;
    }
    this.ranked = this.players.toSorted((a, b) => b.score - a.score || a.time - b.time);
    this.rarest = this.players.filter(p => p.pick)
      .sort((a, b) => b.pick.points - a.pick.points || a.pick.elapsed - b.pick.elapsed)
      .slice(0, 5).map(p => ({ ...identity(p), ...p.pick }));
  }

  replay() {
    check(this.phase === 'podium', 'Finish the game first.');
    this.phase = 'lobby';
    this.players = this.players.filter(p => p.online);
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
        view.example = this.question.groups.at(-1)[0].text;
        if (player) view.me.pick = player.pick;
      }
    }
    return view;
  }
}
