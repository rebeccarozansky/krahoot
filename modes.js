import { Game, check, identity } from './game.js';
import { OrderGame } from './order-game.js';
import { draw, shuffle } from './questions.js';
import { MatchGame } from './match.js';
import { own } from './own.js';
import { durations, lengths } from './public/rules.js';
import { statements } from './statements.js';
import { survey } from './survey.js';
import { trivia } from './trivia.js';

const surveyTime = 60;
// With fewer answers than this, a result would say too much about one person.
const fewest = 3;
// With fewer, everybody can tell who the oldest and the youngest are, so their ages are not asked for.
const crowd = 8;
const statementTime = 12;
// People are still looking up from the last game, and a missed answer is the end.
const firstStatementTime = 20;
// How long a team can still change its mind after the last vote.
const lastCall = 5000;

const colors = { pink: 'Pink', blue: 'Blue', yellow: 'Yellow', green: 'Green' };
// The level of each question, and what it is worth.
const ladders = {
  3: { levels: [1, 3, 5], worth: [200, 500, 1000] },
  5: { levels: [1, 2, 3, 4, 5], worth: [100, 200, 300, 500, 1000] },
  10: { levels: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5], worth: [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000] },
};
const statementLevels = [...Array(7).fill(1), ...Array(7).fill(2), ...Array(6).fill(3)];

const online = players => players.filter(p => p.online);

function checkMenu(length, seconds) {
  check(lengths.includes(length) && durations.includes(seconds), 'Select a game length and a time.');
}

// One question for each level: new ones first, and on another topic than the last few if there is one.
function climb(pool, levels, used) {
  const deck = [];
  for (const level of levels) {
    const left = pool.filter(q => !deck.includes(q));
    const fitting = left.filter(q => q.level === level);
    const recent = deck.slice(-4).map(q => q.topic);
    const varied = fitting.filter(q => !used.has(q) && !recent.includes(q.topic));
    const from = [varied, fitting, left].find(list => list.length);
    check(from, 'There are not enough questions for this game.');
    deck.push(...draw(from, 1, used));
  }
  return deck;
}

const sum = values => values.reduce((a, b) => a + b, 0);
// Rounded, because 0.1 + 0.2 is not quite 0.3.
const tenths = value => Math.round(value * 10) / 10;
const stats = {
  average: values => tenths(sum(values) / values.length),
  highest: values => Math.max(...values),
  lowest: values => Math.min(...values),
  total: values => tenths(sum(values)),
  yes: values => values.filter(Boolean).length,
};
// How many things people answer about themselves besides their age: just what the rounds need, for a minute of typing.
const otherItems = { 3: 2, 5: 3, 10: 7 };
const ageOrder = ['average', 'highest', 'lowest'];

// Guess the room: everyone answers about themselves, then guesses what the whole room said.
export class RoomGame extends Game {
  mode = 'room';
  // Player to answers. They never leave this object, and are gone once the questions are made.
  #answers = new Map();

  start(length, seconds, now) {
    this.ready();
    checkMenu(length, seconds);
    const here = online(this.players).length;
    check(here >= fewest, `Guess the room needs at least ${fewest} players.`);
    const age = survey.filter(item => item.id === 'age');
    const others = survey.filter(item => item.id !== 'age');
    // Without those two rounds about age, longer games need one thing more.
    const count = Math.min(others.length, otherItems[length] + (here < crowd && length > 3 ? 1 : 0));
    this.asked = [...age, ...count ? draw(others, count, this.used) : []];
    this.length = length;
    this.guessing = seconds;
    this.seconds = surveyTime;
    this.phase = 'survey';
    this.turn++;
    this.endsAt = now + surveyTime * 1000;
  }

  isDone(player) {
    return this.phase === 'survey' ? this.#answers.has(player) : super.isDone(player);
  }

  take(player, msg, now) {
    if (this.phase !== 'survey') return super.take(player, msg, now);
    check(now < this.endsAt, 'Time is up for these questions.');
    check(player && !this.#answers.has(player), 'You have already answered these.');
    const { answers } = msg;
    check(answers && typeof answers === 'object' && Object.keys(answers).every(id => this.asked.some(item => item.id === id)),
      "That didn't go through. Try again.");
    const kept = {};
    for (const { id, prompt, kind, min, max } of this.asked) {
      const answer = Object.hasOwn(answers, id) ? answers[id] : null;
      if (answer === null) continue;
      if (kind === 'yesno') check(typeof answer === 'boolean', `Answer yes or no: ${prompt}`);
      else check(Number.isFinite(answer) && answer >= min && answer <= max, `Use a number from ${min} to ${max}: ${prompt}`);
      kept[id] = kind === 'yesno' ? answer : tenths(answer);
    }
    this.#answers.set(player, kept);
  }

  botAnswer() {
    if (this.phase !== 'survey') return super.botAnswer();
    return {
      answers: Object.fromEntries(this.asked.map(({ id, kind, bot }) => [id, kind === 'yesno' ? Math.random() < bot
        : Math.round(bot[0] + Math.random() * (bot[1] - bot[0]))])),
    };
  }

  reveal(now) {
    if (this.phase !== 'survey') return super.reveal();
    const deck = this.makeDeck();
    this.#answers.clear();
    if (deck.length) return this.begin(deck, this.guessing, now);
    this.reset();
    this.notice = `Not enough answers to play. At least ${fewest} people have to answer the same question.`;
  }

  makeDeck() {
    const questions = item => {
      const values = [...this.#answers.values()].filter(kept => Object.hasOwn(kept, item.id)).map(kept => kept[item.id]);
      if (values.length < fewest) return [];
      const shown = item.id === 'age' && values.length < crowd ? item.stats.filter(s => s.of === 'average') : item.stats;
      return shown.map(({ of, prompt, unit }) => ({ of, prompt, unit, value: stats[of](values), people: values.length }));
    };
    const age = this.asked.filter(item => item.id === 'age').flatMap(questions)
      .sort((a, b) => ageOrder.indexOf(a.of) - ageOrder.indexOf(b.of));
    const others = this.asked.filter(item => item.id !== 'age').map(item => ({ left: shuffle(questions(item)), used: 0 }));
    // Three rounds would be nothing but ages, so there only the average.
    const ageRounds = age.splice(0, this.length === 3 ? 1 : 3);
    const rest = [];
    let last;
    while (ageRounds.length + rest.length < this.length) {
      // Everything once before anything twice, and never the same thing twice in a row.
      const [item] = shuffle(others.filter(o => o !== last && o.left.length))
        .sort((a, b) => a.used - b.used || b.left.length - a.left.length);
      if (!item) break;
      rest.push(item.left.pop());
      item.used++;
      last = item;
    }
    // Still too few: more about age, at the start with the other one.
    return [...ageRounds, ...age.slice(0, this.length - ageRounds.length - rest.length), ...rest];
  }

  remove(player) {
    this.#answers.delete(player);
    super.remove(player);
  }

  reset() {
    this.#answers.clear();
    super.reset();
  }

  view(player) {
    const view = super.view(player);
    if (this.phase === 'survey') {
      view.survey = this.asked.map(({ id, prompt, kind, unit, min, max }) => ({ id, prompt, kind, unit, min, max }));
      if (player) view.me.surveyed = this.isDone(player);
    }
    if (['question', 'results'].includes(this.phase)) view.people = this.question.people;
    return view;
  }
}

// What the games with a few options to tap have in common. A question has options and the index of the correct one.
class ChoiceGame extends Game {
  // No question counts double here.
  get double() {
    return false;
  }

  // The score counts right answers or statements here, so points given in the lobby don't belong in it.
  begin(...args) {
    for (const player of this.players) player.score = 0;
    super.begin(...args);
  }

  // Nobody's answer is rare here.
  answerGroups() {
    return new Map();
  }

  take(player, { choice }, now) {
    check(this.phase === 'question' && now < this.endsAt, 'Time is up for this question.');
    check(player, 'Only players can answer.');
    check(Number.isInteger(choice) && choice >= 0 && choice < this.question.options.length, 'Choose one of the answers.');
    return this.choose(player, choice, now - this.started);
  }

  guess(chance) {
    const { options, correct } = this.question;
    const wrong = [...options.keys()].filter(i => i !== correct);
    return { choice: Math.random() < chance ? correct : wrong[Math.floor(Math.random() * wrong.length)] };
  }

  reveal() {
    check(this.phase === 'question', 'There is no open question.');
    this.phase = 'results';
    for (const player of this.players) player.time += player.pick?.elapsed ?? this.seconds * 1000;
    this.score();
    this.rank();
  }

  isRight(player) {
    return player.pick?.choice === this.question.correct;
  }

  showQuestion(view, player) {
    view.options = this.question.options;
    if (player) view.me.choice = player.pick?.choice ?? null;
  }

  showResults(view, player) {
    this.showQuestion(view, player);
    view.correct = this.question.correct;
    if (player) view.me.right = this.isRight(player);
  }
}

// Team trivia: a team's answer is what most of its people chose.
export class TeamGame extends ChoiceGame {
  mode = 'teams';

  start(length, seconds, now, pack) {
    this.ready();
    checkMenu(length, seconds);
    const here = online(this.players);
    check(here.length >= 2, 'Team trivia needs at least 2 players.');
    const { levels, worth } = ladders[length];
    // Your own questions have no levels, so they come in the order they were written.
    const chosen = own.name && pack === own.name
      ? draw(own.questions, Math.min(length, own.questions.length), this.used).sort((a, b) => own.questions.indexOf(a) - own.questions.indexOf(b))
      : climb(trivia, levels, this.used);
    const deck = chosen.map(({ prompt, options, correct }) => {
      const mixed = shuffle([...options]);
      return { prompt, options: mixed, correct: mixed.indexOf(options[correct]) };
    });
    this.worth = worth;
    const count = Math.min(4, Math.max(2, Math.floor(here.length / 2)));
    this.teams = Object.entries(colors).slice(0, count).map(([id, name]) => ({ id, name, score: 0 }));
    // Those who are away come last, so that every team gets as many people who are here.
    const order = [...shuffle(here), ...this.players.filter(p => !p.online)];
    for (const [i, player] of order.entries()) player.team = this.teams[i % count].id;
    this.begin(deck, seconds, now);
  }

  add(...args) {
    const player = super.add(...args);
    if (this.phase === 'lobby') return player;
    // The one with the fewest people who are here.
    const size = team => online(this.members(team)).length;
    player.team = this.teams.toSorted((a, b) => size(a) - size(b))[0].id;
    return player;
  }

  members(team) {
    return this.players.filter(p => p.team === team.id);
  }

  teamOf(player) {
    return this.teams.find(team => team.id === player.team);
  }

  next(now) {
    super.next(now);
    this.hurried = false;
    // For each option, when it got its first vote, its second, and so on.
    this.order = 0;
    for (const team of this.teams) team.votes = [[], [], [], []];
  }

  // false if nothing changed.
  choose(player, choice, elapsed) {
    if (player.pick?.choice === choice) return false;
    const { votes } = this.teamOf(player);
    if (player.pick) votes[player.pick.choice].pop();
    votes[choice].push(++this.order);
    player.pick = { choice, elapsed };
  }

  botAnswer() {
    return this.guess(0.6);
  }

  // Once, so that nobody can keep everyone waiting by changing their mind.
  closeAt(now) {
    if (!this.hurried) this.endsAt = Math.min(this.endsAt, now + lastCall);
    this.hurried = true;
    return this.endsAt;
  }

  score() {
    const { correct } = this.question;
    for (const team of this.teams) {
      const { votes } = team;
      // The most votes. If equal, whichever had that many first.
      const [choice = null] = [0, 1, 2, 3].filter(i => votes[i].length)
        .sort((a, b) => votes[b].length - votes[a].length || votes[a].at(-1) - votes[b].at(-1));
      const right = choice === correct;
      team.result = { choice, votes: votes.map(v => v.length), right, gained: right ? this.worth[this.index] : 0 };
      team.score += team.result.gained;
    }
    for (const player of this.players) if (this.isRight(player)) player.score++;
  }

  remove(player) {
    if (this.phase === 'question' && player.pick) this.teamOf(player).votes[player.pick.choice].pop();
    super.remove(player);
  }

  // A player's own score is how many they had right, so what the host gives goes to the team.
  addPoints(player, by) {
    if (this.phase === 'lobby') return super.addPoints(player, by);
    check(Number.isInteger(by) && Math.abs(by) <= 1000, 'Use a whole number from -1000 to 1000.');
    const team = this.teamOf(player);
    team.score = Math.max(0, team.score + by);
  }

  view(player) {
    const view = super.view(player);
    if (this.phase === 'lobby') return view;
    if (player) view.me.team = player.team;
    if (this.phase !== 'podium') view.worth = this.worth[this.index];
    view.teams = this.teams.map(team => {
      const members = this.members(team);
      return {
        id: team.id, name: team.name, score: team.score,
        size: this.counted(members).length, locked: members.filter(p => p.pick).length,
        ...this.phase === 'results' && team.result,
      };
    });
    if (this.phase === 'podium') view.teams.sort((a, b) => b.score - a.score);
    return view;
  }

  showQuestion(view, player) {
    super.showQuestion(view, player);
    // Only their own team's.
    if (player) view.me.votes = this.teamOf(player).votes.map(v => v.length);
  }

  showPodium(view) {
    const [best] = this.ranked;
    view.star = best?.score ? this.leader(best) : null;
  }
}

// Last one standing: true or false, and a wrong answer or none is the end.
export class LastGame extends ChoiceGame {
  mode = 'last';

  start(length, seconds, now) {
    this.ready();
    check(online(this.players).length >= 2, 'Last one standing needs at least 2 players.');
    const deck = climb(statements, statementLevels, this.used).map(({ text, true: isTrue, fact }) =>
      ({ prompt: text, options: ['True', 'False'], correct: isTrue ? 0 : 1, fact }));
    for (const player of this.players) Object.assign(player, { alive: true, wentOut: null });
    this.began = this.players.length;
    this.begin(deck, firstStatementTime, now);
  }

  add(...args) {
    const player = super.add(...args);
    if (this.phase === 'lobby') return player;
    player.alive = false;
    // The first statement took longer, and latecomers stay at the bottom of the table.
    player.time += (firstStatementTime - statementTime) * 1000;
    this.rank();
    return player;
  }

  get alive() {
    return this.players.filter(p => p.alive);
  }

  // Nothing comes after this but the podium.
  get over() {
    return this.alive.length <= 1 || this.index === this.deck.length - 1;
  }

  next(now) {
    if (!this.over) {
      this.seconds = this.index < 0 ? firstStatementTime : statementTime;
      return super.next(now);
    }
    this.phase = 'podium';
    // If everyone who was still in was removed, those who lasted the longest win.
    const winners = this.alive.length ? this.alive : this.players.filter(p => p.score === this.ranked[0].score);
    this.winners = winners.map(identity);
  }

  choose(player, choice, elapsed) {
    check(!player.pick, 'Only one answer per player.');
    player.pick = { choice, elapsed };
  }

  botAnswer() {
    return this.guess(0.75);
  }

  score() {
    const wrong = this.alive.filter(p => !this.isRight(p));
    // If nobody would be left, nobody goes out.
    this.spared = wrong.length > 0 && wrong.length === this.alive.length;
    this.out = this.spared ? [] : wrong;
    // So that someone who was away for it can see why.
    for (const player of this.out) Object.assign(player, { alive: false, wentOut: { number: this.index + 1, missed: !player.pick } });
    for (const player of this.players) {
      if (this.isRight(player)) player.right++;
      // The score is how many statements they survived.
      if (player.alive) player.score++;
    }
  }

  compare(a, b) {
    return b.score - a.score || b.right - a.right || a.time - b.time;
  }

  addPoints() {
    check(false, 'There are no points in Last one standing.');
  }

  leader(player) {
    return { ...super.leader(player), survived: player.score, right: player.right };
  }

  view(player) {
    const view = super.view(player);
    if (this.phase === 'lobby') return view;
    Object.assign(view, { alive: this.alive.length, started: this.began });
    if (player) Object.assign(view.me, { alive: player.alive, survived: player.score, wentOut: player.wentOut ?? null });
    return view;
  }

  showResults(view, player) {
    super.showResults(view, player);
    // Whoever was removed in the meantime isn't shown.
    const out = this.out.filter(p => this.players.includes(p)).map(identity);
    Object.assign(view, { fact: this.question.fact, out, spared: this.spared, over: this.over });
    if (player) view.me.out = this.out.includes(player);
  }

  showPodium(view) {
    view.winners = this.winners;
  }
}

const games = { classic: Game, room: RoomGame, teams: TeamGame, last: LastGame, order: OrderGame, match: MatchGame };

// Another game for the people in this one. If it can't start, the one they have stays as it is.
export function startGame(game, { mode = 'classic', length, seconds, pack }, now) {
  check(typeof mode === 'string' && Object.hasOwn(games, mode), 'Choose a game.');
  const next = games[mode].from(game);
  next.start(length, seconds, now, pack);
  return next;
}
