import { Game, check } from './game.js';
import { order } from './order.js';
import { draw, shuffle } from './questions.js';
import { durations, lengths } from './public/rules.js';

const perPlace = 250;
const mostBonus = 200;

// What the phones get is mixed up; `right` says which of those comes first, second and so on.
function mixUp({ topic, prompt, from, to, items }) {
  let mixed;
  // A round that is in order already would look like a mistake.
  do mixed = shuffle([...items]); while (mixed.every((item, i) => item === items[i]));
  return {
    topic, prompt, from, to, options: mixed.map(item => item.text),
    right: items.map(item => mixed.indexOf(item)), shown: items.map(item => item.shown),
  };
}

// Put it in order: four things, first to last. Points for each one in its place, and for speed if all of them are.
export class OrderGame extends Game {
  mode = 'order';

  start(length, seconds, now) {
    this.ready();
    check(lengths.includes(length) && durations.includes(seconds), 'Select a game length and a time.');
    check(this.players.some(p => p.online), 'Add at least one player to start.');
    this.begin(draw(order, length, this.used).map(mixUp), seconds, now);
  }

  // Four places, each with the number of an item. What someone had when the time ran out can have empty places (null).
  take(player, { order: places }, now) {
    check(this.phase === 'question' && now < this.endsAt, 'Time is up for this question.');
    check(player && !player.pick, 'Only one answer per player.');
    const count = this.question.options.length;
    check(Array.isArray(places) && places.length === count, 'Put all four in order.');
    const placed = places.filter(item => item !== null);
    check(placed.length && new Set(placed).size === placed.length
      && placed.every(item => Number.isInteger(item) && item >= 0 && item < count), 'Put all four in order.');
    player.pick = { order: places, elapsed: now - this.started };
  }

  // All four right about one time in four.
  botAnswer() {
    const places = [...this.question.right];
    if (Math.random() > 0.25) {
      const at = Math.floor(Math.random() * 3);
      [places[at], places[at + 1]] = [places[at + 1], places[at]];
      if (Math.random() < 0.5) shuffle(places);
    }
    return { order: places };
  }

  // Nobody's answer is rare here.
  answerGroups() {
    return new Map();
  }

  reveal() {
    check(this.phase === 'question', 'There is no open question.');
    const { right } = this.question;
    const times = this.double ? 2 : 1;
    for (const { pick } of this.players) {
      if (!pick) continue;
      pick.exact = pick.order.filter((item, i) => item === right[i]).length;
      const left = 1 - pick.elapsed / (this.seconds * 1000);
      pick.bonus = pick.exact === right.length ? Math.round(mostBonus * left / 10) * 10 * times : 0;
      pick.points = perPlace * pick.exact * times + pick.bonus;
    }
    super.reveal();
  }

  showQuestion(view, player) {
    const { topic, from, to, options } = this.question;
    Object.assign(view, { topic, from, to, options });
    if (player?.pick) view.me.order = player.pick.order;
  }

  showResults(view, player) {
    const { right, shown } = this.question;
    const picks = this.players.filter(p => p.pick);
    this.showQuestion(view, player);
    Object.assign(view, { right, shown, answered: picks.length, perfect: picks.filter(p => p.pick.exact === right.length).length });
    if (player) view.me.pick = player.pick;
  }
}
