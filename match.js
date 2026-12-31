import { Game, check, identity } from './game.js';
import { draw, shuffle } from './questions.js';
import { tastes } from './tastes.js';

const surveyTime = 60;
const asked = 6;
const rounds = 3;
const roundTime = 150;
// Once everybody has found somebody, they get a moment to talk.
const chat = 20000;
// How long a phone may be gone before its match gets somebody else. Phones go dark in pockets.
const grace = 10000;
// A code has a hundred possibilities. After this many wrong ones, every further try costs a pause.
const freeTries = 3;
const tryPause = 45000;
const most = 1000;
const least = 500;

const goal = { prompt: 'Find your match' };
const pairsIn = people => people.flatMap((a, i) => people.slice(i + 1).map(b => [a, b]));

// Splits people into pairs, with one three if they are odd, for the highest total of value(a, b).
// ponytail: improves random starts by swapping, which isn't always the very best. A blossom algorithm would be.
export function pairUp(people, value) {
  const n = people.length;
  if (n < 2) return [];
  // One flat table and no small arrays below: this runs a hundred thousand times while everybody waits.
  const values = Float64Array.from({ length: n * n }, (_, i) => i % n === Math.floor(i / n) ? 0 : value(people[Math.floor(i / n)], people[i % n]));
  const last = (n >> 1) - 1;
  const groupAt = i => Math.min(i >> 1, last);
  let best;
  for (let start = 0; start < 300 && (start < 20 || best.total < 0); start++) {
    const seats = shuffle([...people.keys()]);
    const worth = group => {
      const a = seats[group * 2] * n;
      const b = seats[group * 2 + 1];
      if (n % 2 === 0 || group < last) return values[a + b];
      const c = seats[n - 1];
      return values[a + b] + values[a + c] + values[b * n + c];
    };
    for (let better = true; better;) {
      better = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const g = groupAt(i);
          const h = groupAt(j);
          if (g === h) continue;
          const before = worth(g) + worth(h);
          const seat = seats[i];
          seats[i] = seats[j];
          seats[j] = seat;
          if (worth(g) + worth(h) > before + 1e-9) better = true;
          else {
            seats[j] = seats[i];
            seats[i] = seat;
          }
        }
      }
    }
    const groups = Array.from({ length: n >> 1 }, () => []);
    for (const [i, seat] of seats.entries()) groups[groupAt(i)].push(people[seat]);
    const total = groups.keys().reduce((sum, group) => sum + worth(group), 0);
    if (!best || total > best.total) best = { total, groups };
  }
  return best.groups;
}

// Find your match: a few harmless questions, then everyone looks for the person they have the most in common with.
export class MatchGame extends Game {
  mode = 'match';
  grace = grace;
  // With fewer people here than this, the game waits: one person can't be matched.
  quorum = 2;
  // Player to answers. Only what two people in a group have in common ever leaves this object, and only to them.
  #answers = new Map();
  // How many gave each answer.
  #counts = new Map();
  // Who has been matched with whom in this game.
  #met = new Map();
  // What each player has in this round: code, group and so on.
  #seats = new Map();
  // The groups of the first round, which beginRounds() has made already.
  #first;

  start(length, seconds, now) {
    this.ready();
    const here = this.players.filter(p => p.online);
    check(here.length >= 4, 'Find your match needs at least 4 players.');
    check(here.filter(p => !p.bot).length !== 1, 'Bots only match with bots, so Find your match needs a second person.');
    this.asked = draw(tastes, asked, this.used);
    this.seconds = surveyTime;
    this.phase = 'survey';
    this.turn++;
    this.endsAt = now + surveyTime * 1000;
  }

  // Nobody's answer is rare here, and no round counts double.
  get double() {
    return false;
  }

  isDone(player) {
    if (this.phase === 'survey') return this.#answers.has(player);
    const seat = this.#seats.get(player);
    // Somebody who is the only one here has nobody to look for.
    return !!seat?.found || (player.online && !this.mates(player).length);
  }

  take(player, msg, now) {
    if (this.phase === 'survey') return this.takeAnswers(player, msg, now);
    check(this.phase === 'question' && now < this.endsAt, 'Time is up for this round.');
    const seat = this.#seats.get(player);
    check(seat, 'Only players can do that.');
    if (player.bot) {
      const [mate] = this.mates(player);
      if (mate && !seat.found) this.link(player, mate, now);
      return;
    }
    const { text } = msg;
    check(typeof text === 'string' && /^\s*\d{2}\s*$/.test(text), "Type the two digits on your match's phone.");
    const code = text.trim();
    check(code !== seat.code, "That's your own code. Type in theirs.");
    // Before looking at the code, or the pause would stop nobody from guessing.
    check(seat.found || now >= seat.pausedUntil, 'Too many wrong codes. Wait a moment, or let them type in yours.');
    // Also whoever was their match a minute ago: they may be standing in front of each other.
    const mate = [...seat.matched].find(p => this.#seats.get(p)?.code === code);
    if (mate) return this.link(player, mate, now);
    if (seat.found) return;
    if (++seat.wrong >= freeTries) seat.pausedUntil = now + tryPause;
  }

  takeAnswers(player, { answers }, now) {
    check(now < this.endsAt, 'Time is up for these questions.');
    check(player && !this.#answers.has(player), 'You have already answered these.');
    check(answers && typeof answers === 'object' && Object.keys(answers).every(id => this.asked.some(item => item.id === id)),
      "That didn't go through. Try again.");
    const kept = new Map();
    for (const { id, prompt, options } of this.asked) {
      const answer = Object.hasOwn(answers, id) ? answers[id] : null;
      if (answer === null) continue;
      check(Number.isInteger(answer) && answer >= 0 && answer < options.length, `Choose one of the answers: ${prompt}`);
      kept.set(id, answer);
    }
    this.#answers.set(player, kept);
  }

  botAnswer() {
    if (this.phase !== 'survey') return {};
    return { answers: Object.fromEntries(this.asked.map(({ id, options }) => [id, Math.floor(Math.random() * options.length)])) };
  }

  // What two people both answered, the rarest first.
  common(a, b) {
    const [ours, theirs] = [a, b].map(p => this.#answers.get(p));
    if (!ours || !theirs) return [];
    return this.asked.filter(({ id }) => ours.has(id) && ours.get(id) === theirs.get(id)).map(({ id, options }) => {
      const { count, of } = this.#counts.get(`${id}/${ours.get(id)}`);
      return { text: options[ours.get(id)][1], weight: 1 + Math.log2(of / count) };
    }).sort((x, y) => y.weight - x.weight);
  }

  likeness(a, b) {
    return this.common(a, b).reduce((sum, { weight }) => sum + weight, 0);
  }

  haveMet(a, b) {
    return !!this.#met.get(a)?.has(b);
  }

  // Everyone who is here, in groups of people who haven't been matched before. Nothing if that can't be done.
  plan() {
    const groups = [false, true].flatMap(bots => pairUp(this.players.filter(p => p.online && p.bot === bots),
      (a, b) => this.haveMet(a, b) ? -1e6 : this.likeness(a, b)));
    const people = groups.filter(([a]) => !a.bot);
    if (!groups.length || (!people.length && this.players.some(p => !p.bot))) return;
    // Bots never leave people waiting for the end, or end it early.
    return (people.length ? people : groups).some(group => pairsIn(group).some(([a, b]) => this.haveMet(a, b))) ? undefined : groups;
  }

  // The groups of the next round. Without any this one is the last.
  lookAhead() {
    const groups = this.index + 1 < rounds ? this.#first ?? this.plan() : undefined;
    this.deck = Array(groups ? rounds : this.index + 1).fill(goal);
    return groups;
  }

  next(now) {
    const groups = this.lookAhead();
    this.#first = undefined;
    super.next(now);
    if (this.phase === 'podium') return this.forget();
    this.hurried = false;
    this.meetings = [];
    this.#seats.clear();
    const codes = shuffle(Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0')));
    for (const player of this.players) this.sit(player, codes.pop(), now);
    for (const group of groups) {
      for (const player of group) this.#seats.get(player).group = group;
      for (const [a, b] of pairsIn(group)) this.match(a, b);
    }
  }

  sit(player, code, now) {
    this.#seats.set(player, { code, since: now, group: [player], matched: new Set(), found: null, wrong: 0, pausedUntil: 0, news: null });
  }

  match(a, b) {
    for (const [one, other] of [[a, b], [b, a]]) {
      this.#seats.get(one).matched.add(other);
      if (!this.#met.has(one)) this.#met.set(one, new Set());
      this.#met.get(one).add(other);
    }
  }

  // The others in someone's group, without those who have been away for too long.
  mates(player) {
    return (this.#seats.get(player)?.group ?? []).filter(p => p !== player && !p.gone);
  }

  // Whoever came in, came back or lost their match gets one. Called whenever somebody comes or goes.
  arrange(now) {
    for (const player of this.players) {
      if (player.online) player.awayAt = undefined;
      else player.awayAt ??= now;
      // Timers can be a moment early.
      player.gone = !player.online && now - player.awayAt >= grace - 100;
    }
    if (this.phase !== 'question' || now >= this.endsAt) return;
    for (const player of this.players) {
      if (this.#seats.has(player)) continue;
      const taken = new Set(this.#seats.values().map(seat => seat.code));
      this.sit(player, shuffle([...Array(100).keys()].map(i => String(i).padStart(2, '0')).filter(code => !taken.has(code)))[0], now);
    }
    for (const player of this.players) {
      if (player.online && !this.#seats.get(player).found && !this.mates(player).length) this.place(player, now);
    }
  }

  // Somebody without a match either, or else a pair, and new people if there are any.
  place(player, now) {
    const groups = new Set(this.players.filter(p => p !== player && p.online && p.bot === player.bot).map(p => this.#seats.get(p).group));
    const cost = group => {
      const people = group.filter(p => p !== player && !p.gone);
      return people.filter(p => this.haveMet(p, player)).length * 1000 + (people.length > 2 ? people.length * 50 : people.length > 1 ? 10 : 0)
        + (people.every(p => this.#seats.get(p).found) ? 5 : 0) - Math.max(...people.map(p => this.likeness(p, player))) / 100;
    };
    const [old] = [...groups].map(group => ({ group, cost: cost(group) })).sort((a, b) => a.cost - b.cost);
    if (!old) return;
    const seat = this.#seats.get(player);
    const had = seat.matched.size > 0;
    seat.group = seat.group.filter(p => p !== player);
    for (const p of seat.group) this.#seats.get(p).group = seat.group;
    let others = old.group.filter(p => p !== player && !p.gone);
    // Four is enough: one of them goes with the new one instead.
    if (others.length > 3) {
      const rank = p => (this.#seats.get(p).found ? 2 : 0) + (this.haveMet(p, player) ? 1 : 0);
      const [one] = others.toSorted((a, b) => rank(a) - rank(b));
      const rest = others.filter(p => p !== one);
      for (const p of rest) this.#seats.get(p).group = rest;
      old.group = old.group.filter(p => !rest.includes(p));
      others = [one];
    }
    // Those who are gone stay behind, and get a new group when they come back.
    const group = [...others, player];
    for (const p of old.group) if (!group.includes(p)) this.#seats.get(p).group = [p];
    for (const p of group) this.#seats.get(p).group = group;
    for (const p of others) {
      this.match(p, player);
      const theirs = this.#seats.get(p);
      if (!theirs.found) theirs.news = others.length > 1 ? 'joined' : theirs.matched.size > 1 ? 'moved' : null;
    }
    Object.assign(seat, { since: now, news: had ? 'moved' : null });
    if (player.bot) this.link(player, others[0], now);
  }

  // Whoever of these two hadn't found anybody yet scores.
  link(a, b, now) {
    const seats = [a, b].map(p => this.#seats.get(p));
    if (seats.every(seat => seat.found)) return;
    const elapsed = now - Math.max(...seats.map(seat => seat.since));
    const points = Math.round((most - (most - least) * elapsed / (roundTime * 1000)) / 10) * 10;
    for (const [i, player] of [a, b].entries()) {
      if (seats[i].found) continue;
      seats[i].found = { points, elapsed, who: i ? a : b };
      player.score += points;
      player.time += elapsed;
    }
    this.meetings.push({ people: [a, b], elapsed });
    this.hellos.push([a, b]);
    this.rank();
  }

  closeAt(now) {
    if (this.phase === 'survey') return now;
    if (!this.hurried) this.endsAt = Math.min(this.endsAt, now + chat);
    this.hurried = true;
    return this.endsAt;
  }

  reveal(now) {
    if (this.phase === 'survey') return this.beginRounds(now);
    check(this.phase === 'question', 'There is no open round.');
    this.phase = 'results';
    for (const player of this.players) if (!this.#seats.get(player)?.found) player.time += this.seconds * 1000;
    this.rank();
    this.lookAhead();
  }

  beginRounds(now) {
    for (const { id, options } of this.asked) {
      const given = [...this.#answers.values()].filter(kept => kept.has(id)).map(kept => kept.get(id));
      for (const i of options.keys()) this.#counts.set(`${id}/${i}`, { count: given.filter(answer => answer === i).length, of: given.length });
    }
    this.#first = this.plan();
    if (!this.#first) {
      this.reset();
      this.notice = 'Not enough people here to match.';
      return;
    }
    // Pairs in the order they found each other, over all rounds.
    this.hellos = [];
    this.begin([], roundTime, now);
  }

  forget() {
    this.#answers.clear();
    this.#counts.clear();
    this.#met.clear();
    this.#seats.clear();
  }

  remove(player) {
    const seat = this.#seats.get(player);
    for (const p of seat?.group ?? []) this.#seats.get(p).group = seat.group.filter(other => other !== player);
    for (const { matched } of this.#seats.values()) matched.delete(player);
    this.#seats.delete(player);
    this.#answers.delete(player);
    this.#met.delete(player);
    super.remove(player);
  }

  reset() {
    this.forget();
    super.reset();
  }

  // Pairs that found each other in this round, and how many there will be if everyone does.
  get pairs() {
    let left = 0;
    for (const group of new Set(this.#seats.values().map(seat => seat.group))) {
      const here = group.filter(p => !p.gone);
      const looking = here.filter(p => !this.#seats.get(p).found).length;
      if (here.length > 1) left += looking === here.length ? looking - 1 : looking;
    }
    return { found: this.meetings.length, of: this.meetings.length + left };
  }

  view(player) {
    const view = super.view(player);
    if (this.phase === 'survey') {
      view.survey = this.asked.map(({ id, prompt, options }) => ({ id, prompt, kind: 'choice', options: options.map(([label]) => label) }));
      if (player) view.me.surveyed = this.isDone(player);
    }
    if (this.phase === 'podium' && player) {
      view.me.met = this.hellos.filter(pair => pair.includes(player)).map(([a, b]) => identity(a === player ? b : a));
    }
    if (this.phase !== 'question' && this.phase !== 'results') return view;
    // Never what anyone answered: this part is on the TV.
    const show = list => list.map(({ people, elapsed }) => ({ people: people.map(identity), elapsed }));
    const meetings = this.meetings.filter(({ people }) => people.every(p => this.players.includes(p)));
    view.pairs = this.pairs;
    view.hellos = this.hellos.length;
    if (this.phase === 'question') view.latest = show(meetings.slice(-4).reverse());
    else view.fastest = show(meetings.toSorted((a, b) => a.elapsed - b.elapsed).slice(0, 3));
    const seat = this.#seats.get(player);
    if (seat) {
      const { code, found, wrong, pausedUntil, news } = seat;
      const mateView = mate => ({
        ...identity(mate), away: !mate.online, found: !!this.#seats.get(mate)?.found,
        common: this.common(player, mate).map(({ text }) => text),
      });
      Object.assign(view.me, {
        code, news, triesLeft: Math.max(0, freeTries - wrong), pausedUntil,
        found: found && { ...mateView(found.who), points: found.points, elapsed: found.elapsed },
        // The page takes this as: a second try after the right one is no mistake.
        answer: found ? code : undefined,
        mates: this.mates(player).filter(mate => mate !== found?.who).map(mateView),
      });
    }
    return view;
  }

  showResults() {}
}
