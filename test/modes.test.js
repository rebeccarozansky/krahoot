import test from 'node:test';
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { promisify } from 'node:util';
import { WebSocket } from 'ws';
import { Game } from '../game.js';
import { startGame } from '../modes.js';
import { statements } from '../statements.js';
import { survey } from '../survey.js';
import { own } from '../own.js';
import { trivia } from '../trivia.js';
import { createGameServer } from '../server.js';

// For one test, this is all there is in a content file.
function useOnly(t, list, ...items) {
  const before = list.splice(0, list.length, ...items);
  t.after(() => list.splice(0, list.length, ...before));
}

const number = { kind: 'number', min: 0, max: 5000, bot: [1, 90] };
const age = {
  ...number, id: 'age', prompt: 'How old are you?', unit: 'years',
  stats: [{ of: 'lowest', prompt: 'Youngest?', unit: 'years' }, { of: 'highest', prompt: 'Oldest?', unit: 'years' },
    { of: 'average', prompt: 'Average?', unit: 'years' }],
};
const miles = { ...number, id: 'miles', prompt: 'How far?', unit: 'miles', stats: [{ of: 'total', prompt: 'Total?', unit: 'miles' }] };
const pet = { id: 'pet', kind: 'yesno', prompt: 'A pet?', bot: 0.5, stats: [{ of: 'yes', prompt: 'Pets?', unit: 'people' }] };
const quiz = [1, 2, 3, 4, 5].flatMap(level => [1, 2, 3].map(n => ({
  topic: `T${n}`, level, prompt: `Q${level}${n}`, options: [`right${level}${n}`, 'b', 'c', 'd'], correct: 0, source: 'https://secret.example',
})));
const facts = [1, 2, 3].flatMap(level => Array.from({ length: 8 }, (_, n) => ({
  topic: `T${n % 4}`, level, text: `S${level}${n}`, true: n % 2 === 0, fact: `fact${level}${n}`, source: 'https://secret.example',
})));

function begin(mode, people, { length = 5, used } = {}) {
  const lobby = new Game(used);
  for (let i = 0; i < people; i++) lobby.add(`P${i}`, 'crunchy-sit');
  const game = startGame(lobby, { mode, length, seconds: 25 }, 0);
  return { game, players: [...game.players], views: () => [game.view(), ...game.players.map(p => game.view(p))] };
}
const json = value => JSON.stringify(value);

test('the menu is checked, and a game that cannot start leaves the lobby as it was', t => {
  useOnly(t, trivia, ...quiz);
  const lobby = new Game();
  const start = (mode, length = 3, seconds = 15) => () => startGame(lobby, { mode, length, seconds }, 0);
  lobby.add('A', 'crunchy-sit');
  for (const mode of ['x', 'toString', '__proto__', null, 5, ['room']]) assert.throws(start(mode), /Choose a game/);
  assert.throws(start('room'), /at least 3/);
  assert.throws(start('teams'), /at least 2/);
  assert.throws(start('last'), /at least 2/);
  lobby.add('B', 'crunchy-sit');
  assert.throws(start('teams', 4), /length/);
  assert.throws(start('teams', 3, '15'), /length/);
  assert.equal(lobby.used.size, 0);
  assert.deepEqual([lobby.phase, lobby.turn, lobby.players[0].team], ['lobby', 0, undefined]);
  assert.equal(start(undefined)().mode, 'classic');
});

test('teams: questions of your own come in their order, only when chosen', t => {
  useOnly(t, trivia, ...quiz);
  useOnly(t, own.questions, ...Array.from({ length: 6 }, (_, n) => ({ prompt: `Own${n}`, options: ['x', 'y', 'z'], correct: 1 })));
  const { name } = own;
  own.name = 'Smith';
  t.after(() => { own.name = name; });
  const start = (length, pack) => {
    const lobby = new Game();
    for (const player of ['A', 'B']) lobby.add(player, 'crunchy-sit');
    return startGame(lobby, { mode: 'teams', length, seconds: 25, pack }, 0);
  };
  for (const pack of [undefined, 'Everything', 'Party mix']) assert.ok(start(5, pack).deck.every(q => q.prompt.startsWith('Q')), pack);
  // Fewer than ten, so the game is shorter.
  const game = start(10, 'Smith');
  assert.deepEqual(game.deck.map(q => q.prompt), [0, 1, 2, 3, 4, 5].map(n => `Own${n}`));
  assert.ok(game.deck.every(q => q.options.length === 3 && q.options[q.correct] === 'y'));
  const three = start(3, 'Smith').deck.map(q => q.prompt);
  assert.deepEqual([three.length, three], [3, three.toSorted()]);
});

test('room: the truths come from the answers, age first, and nobody sees either', t => {
  useOnly(t, survey, miles, pet, age);
  const { game, players: [a, b, c, d], views } = begin('room', 4);
  assert.equal(game.view().survey[0].id, 'age');
  assert.doesNotMatch(json(views()), /stats|"bot":\[|Oldest/);
  const answer = (player, answers) => game.take(player, { answers }, 10);
  for (const bad of [undefined, null, 5, 'x', [1], { nope: 1 }, { age: '30' }, { age: -1 }, { age: 5001 }, { age: true },
    { age: Infinity }, { pet: 1 }, { pet: 'yes' }, JSON.parse('{"__proto__":1}')]) assert.throws(() => answer(a, bad), json(bad));
  assert.equal(game.view(a).me.surveyed, false);
  answer(a, { age: 1111, miles: 7.25, pet: true });
  assert.throws(() => answer(a, { age: 30 }), /already/);
  answer(b, { age: 2222, miles: null, pet: false });
  answer(c, { age: 3334, miles: 100, pet: true });
  assert.equal(game.allLocked, false);
  assert.equal(game.view(a).me.surveyed, true);
  assert.doesNotMatch(json([views(), game.players, game]), /1111|2222|3334/);
  answer(d, {});
  assert.equal(game.allLocked, true);
  assert.deepEqual([game.view().locked, game.view().size], [4, 4]);
  game.reveal(20);
  assert.throws(() => answer(d, { age: 5 }));
  // Miles had only two answers. With three people everybody would know whose age the highest one is.
  assert.deepEqual(game.deck.map(q => [q.prompt, q.value, q.people]), [['Average?', 2222.3, 3], ['Pets?', 2, 3]]);
  assert.equal(game.turn, 2);
  assert.equal(game.endsAt, 25020);
  while (game.phase !== 'podium') {
    const { value, people } = game.question;
    if (value > 100) assert.doesNotMatch(json(views()), new RegExp(`truth|1111|2222|3334`));
    assert.equal(game.view().people, people);
    game.take(a, { text: String(value) }, game.started + 5);
    game.take(b, { text: '0' }, game.started + 5);
    game.reveal(0);
    const { truth, me } = game.view(a);
    assert.deepEqual([truth, me.pick.points], [value, game.double ? 2000 : 1000]);
    game.next(0);
  }
  assert.equal(a.score, 3000);
  assert.equal(b.score, 2700);
});

test('room: too few answers means fewer rounds or the lobby, and those who were removed do not count', t => {
  useOnly(t, survey, age, miles, pet);
  const few = begin('room', 9, { length: 3 });
  for (const [i, p] of few.players.entries()) few.game.take(p, { answers: { age: 20 + i } }, 5);
  few.game.remove(few.players[8]);
  few.game.reveal(9);
  assert.deepEqual(few.game.deck.map(q => q.value), [23.5, 27, 20]);

  const { game, players } = begin('room', 3);
  for (const p of players) game.take(p, { answers: { age: 30 } }, 5);
  game.remove(players[0]);
  game.reveal(9);
  assert.equal(game.phase, 'lobby');
  assert.match(game.view().notice, /Not enough/);
  assert.match(game.view(players[1]).notice, /at least 3|At least 3/i);
  assert.equal(startGame(Object.assign(game, { used: new Set() }), { length: 3, seconds: 15 }, 0).view().notice, undefined);
});

test('room: only what the rounds need is asked, and no item comes twice in a row', () => {
  const itemOf = q => survey.find(item => item.stats.some(s => s.prompt === q.prompt)).id;
  for (const [people, length, asked, ages] of [[8, 3, 3, 1], [8, 5, 4, 3], [8, 10, 8, 3], [4, 3, 3, 1], [4, 5, 5, 1], [4, 10, 9, 1]]) {
    for (let i = 0; i < 100; i++) {
      const { game, players } = begin('room', people, { length });
      assert.equal(game.asked.length, asked);
      // One or two items that hardly anyone answers.
      const skipped = game.asked.slice(1, 1 + i % 3).map(item => item.id);
      for (const [n, p] of players.entries()) {
        const { answers } = game.botAnswer();
        if (n > 1) for (const id of skipped) delete answers[id];
        game.take(p, { answers }, 5);
      }
      game.reveal(9);
      const ids = game.deck.map(itemOf);
      assert.equal(new Set(game.deck.map(q => q.prompt)).size, ids.length);
      assert.ok(!ids.some(id => skipped.includes(id)));
      assert.match(game.deck[0].prompt, /average age/);
      const start = ids.findIndex(id => id !== 'age');
      const others = start < 0 ? [] : ids.slice(start);
      assert.ok(others.every((id, at) => id !== 'age' && id !== others[at - 1]), ids.join());
      if (!skipped.length) assert.deepEqual([ids.length, ids.length - others.length], [length, ages]);
      if (length === 3 && people === 8) assert.equal(ids.length, 3);
    }
  }
});

test('teams are even, and the votes of the others stay secret', t => {
  useOnly(t, trivia, ...quiz);
  for (const [people, sizes] of [[2, [1, 1]], [3, [2, 1]], [5, [3, 2]], [6, [2, 2, 2]], [9, [3, 2, 2, 2]], [100, [25, 25, 25, 25]]]) {
    assert.deepEqual(begin('teams', people).game.view().teams.map(team => team.size), sizes);
  }
  const { game, players, views } = begin('teams', 8);
  const of = id => players.filter(p => p.team === id);
  const [p1, p2] = of('pink');
  const [b1] = of('blue');
  for (const choice of [-1, 4, 1.5, '1', null, undefined, [1]]) assert.throws(() => game.take(p1, { choice }, 1), /Choose one/);
  assert.throws(() => game.take(undefined, { choice: 1 }, 1), /players/);
  game.take(p1, { choice: 2 }, 100);
  game.take(p2, { choice: 2 }, 100);
  game.take(p2, { choice: 1 }, 200);
  game.take(p2, { choice: 1 }, 300);
  assert.equal(p2.pick.elapsed, 200);
  assert.deepEqual(game.view(p1).me.votes, [0, 1, 1, 0]);
  assert.deepEqual(game.view(b1).me.votes, [0, 0, 0, 0]);
  assert.doesNotMatch(json([game.view(), game.view(b1)]), /"votes":\[0,1|"choice":\d/);
  assert.doesNotMatch(json(views()), /correct|"right"|secret/);
  assert.throws(() => game.take(p1, { choice: 1 }, game.endsAt), /Time is up/);
  const late = game.add('Late', 'crunchy-sit');
  assert.equal(late.team, 'pink');
  for (const p of of('green')) p.online = false;
  assert.equal(game.add('Later', 'crunchy-sit').team, 'green');
});

test('teams: the most votes count, and a tie goes to what had that many first', t => {
  useOnly(t, trivia, ...quiz);
  const { game, players } = begin('teams', 9);
  const pink = players.filter(p => p.team === 'pink');
  const blue = players.filter(p => p.team === 'blue');
  const wrong = (game.question.correct + 1) % 4;
  const vote = (p, choice) => game.take(p, { choice }, 10);
  const { correct } = game.question;
  // Wrong gets 1, right gets 1, then wrong loses it and has it again: right was first.
  vote(pink[0], wrong);
  vote(pink[1], correct);
  vote(pink[0], correct);
  vote(pink[0], wrong);
  vote(blue[0], wrong);
  vote(blue[1], correct);
  assert.equal(game.allLocked, false);
  game.reveal();
  const [first, second, third] = game.view().teams;
  assert.deepEqual([first.choice, first.right, first.gained, first.score], [correct, true, 100, 100]);
  assert.deepEqual([second.choice, second.right, second.gained], [wrong, false, 0]);
  assert.deepEqual([third.choice, third.right, third.gained, third.votes], [null, false, 0, [0, 0, 0, 0]]);
  assert.deepEqual([game.view(pink[0]).me.right, game.view(pink[1]).me.right], [false, true]);
  assert.equal(pink[1].score, 1);
  game.addPoints(blue[0], 500);
  assert.deepEqual([game.view().teams[1].score, blue[0].score], [500, 0]);
  // Whoever is removed takes their vote with them, and an empty team goes on with nothing.
  game.next(1000);
  vote(pink[0], game.question.correct);
  for (const p of pink) game.remove(p);
  assert.deepEqual(game.teams[0].votes, [[], [], [], []]);
  game.reveal();
  assert.deepEqual([game.view().teams[0].size, game.view().teams[0].gained], [0, 0]);
  assert.equal(game.add('New', 'crunchy-sit').team, 'pink');
});

test('teams: after the last vote there are five more seconds, once, and it gets harder', t => {
  useOnly(t, trivia, ...quiz);
  for (const [length, last] of [[3, 200], [5, 100], [10, 100]]) {
    const { game } = begin('teams', 4, { length });
    assert.equal(game.view().worth, last);
    assert.equal(game.worth.length, length);
    assert.ok(game.worth.every((w, i) => !i || w > game.worth[i - 1]));
    assert.equal(game.worth.at(-1), 1000);
    const levels = game.deck.map(q => Number(q.prompt[1]));
    assert.deepEqual(levels, levels.toSorted());
    for (const q of game.deck) assert.match(q.options[q.correct], /^right/);
  }
  const { game } = begin('teams', 2);
  assert.equal(game.closeAt(3000), 8000);
  assert.equal(game.closeAt(5000), 8000);
  game.reveal();
  game.next(10000);
  assert.equal(game.closeAt(34000), 35000);
});

test('teams: the podium has the teams in order and whoever was right the most', t => {
  useOnly(t, trivia, ...quiz);
  const { game, players: [a, b] } = begin('teams', 2, { length: 3 });
  while (game.phase !== 'podium') {
    game.take(b, { choice: game.question.correct }, game.started + 10);
    if (game.index) game.take(a, { choice: game.question.correct }, game.started + 5);
    game.reveal();
    game.next(0);
  }
  const { teams, star, leaders } = game.view();
  assert.deepEqual(teams.map(team => [team.id, team.score]), [[b.team, 1700], [a.team, 1500]]);
  assert.deepEqual([star.name, star.score, leaders.length], ['P1', 3, 2]);
});

test('last: wrong or no answer is out, for good, and the last one wins', t => {
  useOnly(t, statements, ...facts);
  const { game, players: [a, b, c, d], views } = begin('last', 4);
  const right = () => game.question.correct;
  // The first one leaves time to look up.
  assert.equal(game.view().seconds, 20);
  assert.doesNotMatch(json(views()), /fact|correct|secret|"right"/);
  game.take(a, { choice: right() }, 10);
  assert.throws(() => game.take(a, { choice: 1 - right() }, 20), /one answer/);
  assert.throws(() => game.take(b, { choice: 2 }, 20), /Choose/);
  game.take(b, { choice: right() }, 10);
  game.take(c, { choice: 1 - right() }, 10);
  game.reveal();
  const view = game.view(c);
  assert.deepEqual(view.out.map(p => p.name), ['P2', 'P3']);
  assert.deepEqual([view.alive, view.started, view.me.alive, view.me.out, view.spared, view.over], [2, 4, false, true, false, false]);
  assert.match(view.fact, /^fact/);
  game.next(0);
  assert.deepEqual([game.view().seconds, game.endsAt], [12, 12000]);
  const late = game.add('Late', 'crunchy-sit');
  assert.equal(game.view(late).me.alive, false);
  // Someone who comes back can see why they are out.
  assert.deepEqual([a, c, d, late].map(p => game.view(p).me.wentOut), [null, { number: 1, missed: false }, { number: 1, missed: true }, null]);
  // Those who are out can be right, and stay out. Everyone who is still in is wrong, so nobody goes.
  game.take(c, { choice: right() }, 10);
  game.take(a, { choice: 1 - right() }, 10);
  game.reveal();
  assert.deepEqual([game.view().spared, game.view().alive, game.view().out.length, c.alive, c.right], [true, 2, 0, false, 1]);
  assert.throws(() => game.addPoints(a, 100), /no points/);
  game.next(0);
  game.take(b, { choice: right() }, 10);
  game.reveal();
  assert.equal(game.view().over, true);
  game.next(0);
  assert.deepEqual([game.phase, game.view().winners.map(p => p.name)], ['podium', ['P1']]);
  assert.deepEqual(game.view().leaders.map(p => [p.name, p.survived, p.right]), [['P1', 3, 2], ['P0', 2, 1], ['P2', 0, 1], ['P3', 0, 0], ['Late', 0, 0]]);
  assert.equal(d.alive, false);
});

test('last: ends after 20 statements, and when those who are still in are gone', t => {
  useOnly(t, statements, ...facts);
  const { game } = begin('last', 3);
  let rounds = 0;
  while (game.phase !== 'podium') {
    rounds++;
    game.reveal();
    game.next(0);
  }
  assert.deepEqual([rounds, game.view().winners.length], [20, 3]);
  const levels = facts.length && game.deck.map(q => Number(q.prompt[1]));
  assert.deepEqual(levels, levels.toSorted());
  assert.equal(new Set(game.deck.map(q => q.prompt)).size, 20);

  const other = begin('last', 3);
  other.game.take(other.players[0], { choice: other.game.question.correct }, 1);
  other.game.reveal();
  other.game.remove(other.players[0]);
  other.game.next(0);
  assert.equal(other.game.phase, 'podium');
  assert.deepEqual(other.game.view().winners.map(p => p.name), ['P1', 'P2']);
});

test('nothing comes back in one evening until there is nothing new', () => {
  for (const [mode, times] of [['teams', 6], ['last', 2]]) {
    const used = new Set();
    const prompts = [];
    for (let i = 0; i < times; i++) prompts.push(...begin(mode, 4, { length: 10, used }).game.deck.map(q => q.prompt));
    assert.equal(new Set(prompts).size, prompts.length, mode);
  }
  const used = new Set();
  const [one, two] = [1, 2].map(() => begin('room', 4, { length: 5, used }).game.asked.map(item => item.id));
  assert.deepEqual([one[0], two[0]], ['age', 'age']);
  assert.equal(one.filter(id => two.includes(id)).length, 1);
});

async function serve(t) {
  const server = createGameServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.terminate();
    while (await promisify(server.getConnections.bind(server))()) await pause();
    // Its timers have to be gone before the next test has a clock of its own.
    await new Promise(resolve => server.close(resolve));
  });
  return async function connect() {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/live`);
    clients.push(socket);
    const messages = on(socket, 'message');
    await once(socket, 'open');
    return {
      socket,
      send: (type, data) => socket.send(JSON.stringify({ type, ...data })),
      async read(type, match = () => true) {
        while (true) {
          const msg = JSON.parse((await messages.next()).value[0]);
          if (msg.type === type && match(msg)) return msg;
          if (msg.type === 'error') assert.fail(msg.message);
        }
      },
    };
  };
}

// A host who watches, and people with their tokens.
async function room(t, connect, names) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const host = await connect();
  host.send('create');
  const { pin } = await host.read('session');
  const phones = [];
  for (const name of names) {
    const phone = await connect();
    phone.send('join', { pin, name, avatar: 'crunchy-nose' });
    phone.token = (await phone.read('session')).token;
    phones.push(phone);
  }
  await host.read('state', s => s.size === names.length);
  const back = async (type, data) => {
    const phone = await connect();
    phone.send(type, { pin, ...data });
    return phone;
  };
  return { host, pin, phones, back };
}
const pause = () => new Promise(resolve => setImmediate(resolve));
const isQuestion = s => s.phase === 'question';

test('leaving keeps the seat with score, team and in or out, and the others do not wait', { timeout: 5000 }, async t => {
  const { host, pin, phones: [a, b, c], back } = await room(t, await serve(t), ['A', 'B', 'C']);
  host.send('start', { mode: 'last', length: 3, seconds: 15 });
  const { turn, prompt } = await a.read('state', isQuestion);
  const correct = statements.find(s => s.text === prompt).true ? 0 : 1;
  a.send('answer', { turn, choice: correct });
  b.send('answer', { turn, choice: 1 - correct });
  await host.read('state', s => s.locked === 2);
  c.send('leave');
  assert.equal((await c.read('left')).rejoin, true);
  assert.deepEqual((await host.read('state', s => s.phase === 'results')).out.map(p => p.name), ['B', 'C']);
  for (const phone of [a, b]) { phone.send('leave'); await phone.read('left'); }
  a.send('peek', { pin, token: a.token });
  assert.deepEqual(await a.read('seat'), { type: 'seat', pin, name: 'A', avatar: 'crunchy-nose', score: 1 });
  for (const data of [{ pin, token: 'x' }, { pin: '1', token: a.token }, {}]) { a.send('peek', data); await a.read('noSeat'); }
  a.send('resume', { pin, token: a.token });
  const mine = await a.read('state');
  assert.deepEqual([mine.me.alive, mine.me.survived, mine.phase], [true, 1, 'results']);
  const b2 = await back('resume', { token: b.token });
  assert.equal((await b2.read('state')).me.alive, false);
  // Being removed is for good.
  t.after(() => { delete process.env.ADMIN_KEY; });
  process.env.ADMIN_KEY = 'secret';
  const admin = await back('admin', { key: 'secret' });
  const { players } = await admin.read('admin');
  admin.send('admin', { do: 'kick', id: players.find(p => p.name === 'B').id });
  assert.equal((await b2.read('left')).rejoin, undefined);
  b2.send('peek', { pin, token: b.token });
  await b2.read('noSeat');
});

test('a phone that drops for a moment is waited for, also when the others answer after that', { timeout: 5000 }, async t => {
  const { host, phones: [a, b, c], back } = await room(t, await serve(t), ['A', 'B', 'C']);
  const correct = s => statements.find(q => q.text === s.prompt).true ? 0 : 1;
  host.send('start', { mode: 'last' });
  const first = await a.read('state', isQuestion);
  c.socket.terminate();
  await host.read('state', s => s.phase === 'question' && s.size === 2);
  for (const phone of [a, b]) phone.send('answer', { turn: first.turn, choice: correct(first) });
  await host.read('state', s => s.locked === 2);
  t.mock.timers.tick(4000);
  const c2 = await back('resume', { token: c.token });
  const { phase, me } = await c2.read('state');
  assert.deepEqual([phase, me.alive], ['question', true]);
  c2.send('answer', { turn: first.turn, choice: correct(first) });
  await host.read('state', s => s.phase === 'results' && s.alive === 3);

  // It drops during the results. The next statement waits for it too, but not for longer than that.
  c2.socket.terminate();
  while (host.socket.readyState === WebSocket.OPEN && (await host.read('state')).size !== 3);
  await pause();
  host.send('next', { turn: first.turn });
  const second = await a.read('state', s => isQuestion(s) && s.turn > first.turn && s.size === 2);
  for (const phone of [a, b]) phone.send('answer', { turn: second.turn, choice: correct(second) });
  await host.read('state', s => s.turn === second.turn && s.locked === 2);
  t.mock.timers.tick(5000);
  assert.equal((await host.read('state', s => s.phase === 'results' && s.turn === second.turn)).alive, 2);
});

test('leaving the lobby takes them off the list, and their token puts them back', { timeout: 5000 }, async t => {
  const { host, pin, phones: [a, b], back } = await room(t, await serve(t), ['A', 'B']);
  a.send('leave');
  assert.deepEqual((await host.read('state', s => s.size === 1)).roster.map(p => p.name), ['B']);
  a.send('peek', { pin, token: a.token });
  assert.equal((await a.read('seat')).name, 'A');
  a.send('resume', { pin, token: a.token });
  assert.deepEqual((await host.read('state', s => s.size === 2)).roster.map(p => p.name), ['B', 'A']);
  // Someone else has the name by now.
  b.send('leave');
  await b.read('left');
  const other = await back('join', { name: 'b', avatar: 'crunchy-sit' });
  await other.read('session');
  b.send('peek', { pin, token: b.token });
  await b.read('noSeat');
  // Gone for a quarter of an hour, then back in the middle of a game.
  a.socket.terminate();
  await host.read('state', s => s.roster.some(p => !p.online));
  t.mock.timers.tick(900000);
  await host.read('state', s => s.size === 1);
  host.send('start', { length: 3, seconds: 15 });
  await host.read('state', isQuestion);
  const again = await back('resume', { token: a.token });
  assert.equal((await again.read('state', isQuestion)).me.name, 'A');
});

test('another browser can have a seat by name, but only one that nobody is in', { timeout: 5000 }, async t => {
  const connect = await serve(t);
  const { host, pin, phones: [a, b], back } = await room(t, connect, ['A', 'B']);
  host.send('addBot');
  host.send('start', { mode: 'teams', length: 3, seconds: 15 });
  const { me } = await a.read('state', isQuestion);
  for (const name of ['A', 'Bubbles']) {
    for (const yes of [undefined, true]) {
      const thief = await back('join', { name, avatar: 'crunchy-sit', back: yes });
      assert.match((await thief.read('error')).message, /taken/);
    }
  }
  a.socket.terminate();
  await host.read('state', s => s.size === 2);
  const other = await back('join', { name: ' a ', avatar: 'crunchy-sit' });
  assert.deepEqual(await other.read('seatTaken'), { type: 'seatTaken', name: 'A', avatar: 'crunchy-nose', score: 0 });
  other.send('join', { pin, name: 'a', avatar: 'crunchy-sit', back: true });
  assert.notEqual((await other.read('session')).token, a.token);
  assert.deepEqual((({ id, team, avatar }) => [id, team, avatar])((await other.read('state')).me), [me.id, me.team, me.avatar]);
  const old = await back('resume', { token: a.token });
  const { message, taken } = await old.read('error');
  assert.match(message, /another device/);
  assert.equal(taken, true);
  // Joining twice is a double tap, not an error.
  other.send('join', { pin, name: 'a', avatar: 'crunchy-sit' });
  other.send('answer', { turn: -1 });
  assert.match((await other.read('error')).message, /question has ended/);
  b.send('leave');

  // A guest's own seat runs their game, so a name is not enough for that.
  const boss = await connect();
  boss.send('create');
  const { pin: theirs } = await boss.read('session');
  boss.send('playToo', { name: 'Boss', avatar: 'crunchy-sit' });
  await boss.read('state', s => s.me);
  boss.socket.terminate();
  await pause();
  await pause();
  const thief = await back('join', { pin: theirs, name: 'Boss', avatar: 'crunchy-sit', back: true });
  assert.match((await thief.read('error')).message, /taken/);
});

test('when everybody drops at once, the game waits for them', { timeout: 5000 }, async t => {
  const { host, phones, back } = await room(t, await serve(t), ['A', 'B', 'C']);
  host.send('addBot');
  host.send('start', { mode: 'room', length: 3, seconds: 15 });
  await host.read('state', s => s.phase === 'survey');
  phones[0].send('survey', { turn: 1, answers: { age: 40 } });
  await host.read('state', s => s.locked === 1);
  for (const phone of phones) phone.socket.terminate();
  // The one who answered, and the bot.
  await host.read('state', s => s.size === 2);
  // The bot answers, the minute runs out, and still nothing happens.
  t.mock.timers.tick(7000);
  t.mock.timers.tick(100000);
  host.send('x');
  await host.read('error');
  const a = await back('resume', { token: phones[0].token });
  // Only two had answered.
  assert.match((await a.read('state', s => s.phase === 'lobby')).notice, /Not enough/);

  host.send('start', { mode: 'last', length: 3, seconds: 15 });
  const { turn } = await a.read('state', isQuestion);
  const b = await back('resume', { token: phones[1].token });
  await b.read('state');
  for (const phone of [a, b]) phone.socket.terminate();
  await host.read('state', s => s.phase === 'question' && s.size === 1);
  t.mock.timers.tick(20000);
  t.mock.timers.tick(99000);
  const a2 = await back('resume', { token: phones[0].token });
  const results = await a2.read('state', s => s.phase === 'results');
  assert.equal(results.turn, turn);
  t.mock.timers.tick(10000);
  await a2.read('state', s => s.turn === turn + 1);
  // Nobody comes back this time.
  a2.socket.terminate();
  await host.read('state', s => s.turn === turn + 1 && s.size === 1);
  t.mock.timers.tick(120000);
  assert.equal((await host.read('state', s => s.phase === 'lobby')).mode, 'last');
});

// Four phones past the questions of Find your match, each with its match.
async function matched(t) {
  const game = await room(t, await serve(t), ['A', 'B', 'C', 'D']);
  game.host.send('start', { mode: 'match' });
  for (const phone of game.phones) phone.send('survey', { turn: (await phone.read('state', s => s.phase === 'survey')).turn, answers: {} });
  for (const phone of game.phones) phone.me = (await phone.read('state', isQuestion)).me;
  return game;
}

test('match: whoever comes in has a match in the first thing they hear', { timeout: 5000 }, async t => {
  const { back } = await matched(t);
  const late = await back('join', { name: 'Late', avatar: 'crunchy-nose' });
  const { me } = await late.read('state');
  assert.equal(me.mates?.length > 0, true);
  assert.match(me.code, /^\d\d$/);
});

test('match: when everybody drops at once, the first one back does not end the game', { timeout: 5000 }, async t => {
  const { host, phones, back } = await matched(t);
  host.send('reveal', { turn: (await host.read('state', isQuestion)).turn });
  const { turn } = await host.read('state', s => s.phase === 'results');
  for (const { socket } of phones) socket.terminate();
  for (let i = 0; i < 20; i++) await pause();
  t.mock.timers.tick(10000);
  const a = await back('resume', { token: phones[0].token });
  assert.equal((await a.read('state')).phase, 'results');
  // Somebody they haven't met.
  const c = phones.slice(1).find(p => p.me.id !== phones[0].me.mates[0].id);
  await back('resume', { token: c.token });
  assert.equal((await a.read('state', s => s.turn > turn || s.phase === 'podium')).phase, 'question');
});

test('teams: the last vote shortens the round, and the old timer does not end the next one', { timeout: 5000 }, async t => {
  const { host, phones: [a, b] } = await room(t, await serve(t), ['A', 'B']);
  host.send('start', { mode: 'teams', length: 3, seconds: 15 });
  const first = await a.read('state', isQuestion);
  for (const phone of [a, b]) phone.send('answer', { turn: first.turn, choice: 0 });
  assert.equal((await a.read('state', s => s.locked === 2)).endsAt, first.now + 5000);
  a.send('answer', { turn: first.turn, choice: 1 });
  assert.equal((await a.read('state', s => s.me.choice === 1)).endsAt, first.now + 5000);
  t.mock.timers.tick(5000);
  const { me } = await a.read('state', s => s.phase === 'results');
  assert.equal(me.choice, 1);
  host.send('next', { turn: first.turn });
  await a.read('state', s => s.turn === first.turn + 1);
  a.send('answer', { turn: first.turn, choice: 0 });
  assert.match((await a.read('error')).message, /ended/);
  t.mock.timers.tick(14000);
  a.send('answer', { turn: first.turn + 1, choice: 0 });
  await a.read('state', s => s.phase === 'question' && s.locked === 1);
  // B is gone, and A isn't kept waiting for long.
  b.socket.terminate();
  await a.read('state', s => s.size === 1);
  t.mock.timers.tick(1000);
  await a.read('state', s => s.phase === 'results');
});

test('votes reach the voter at once and the others together, and never after a newer phase', { timeout: 5000 }, async t => {
  const wait = setTimeout;
  const beat = () => new Promise(resolve => wait(resolve, 250));
  const { host, phones } = await room(t, await serve(t), ['A', 'B', 'C', 'D']);
  host.send('start', { mode: 'teams', length: 3, seconds: 15 });
  const { turn } = await phones[0].read('state', isQuestion);
  await beat();
  const got = phones.map(({ socket }) => {
    const list = [];
    socket.on('message', data => list.push(JSON.parse(data)));
    return list;
  });
  const clear = () => got.forEach(list => list.splice(0));
  const [a, b, c] = phones;
  const vote = (phone, choice) => phone.send('answer', { turn, choice });

  for (const choice of [0, 1, 2]) vote(a, choice);
  vote(b, 3);
  await beat();
  // Each of their own votes, and then one for everybody.
  assert.deepEqual(got[0].map(s => s.me.choice), [0, 1, 2, 2]);
  assert.deepEqual(got[1].map(s => s.me.choice), [3, 3]);
  assert.deepEqual(got[2].map(s => s.locked), [2]);
  clear();

  // The same vote again is only confirmed, and a refused one only refused.
  vote(a, 2);
  vote(b, 9);
  await beat();
  assert.deepEqual(got.map(list => list.map(m => m.type)), [['state'], ['error'], [], []]);
  clear();

  // The round ends while a vote is waiting to go out. Nothing of the question comes after the results.
  vote(c, 1);
  await c.read('state', s => s.me.choice === 1);
  host.send('reveal', { turn });
  await beat();
  assert.deepEqual(got.map(list => list.map(s => s.phase)), [['results'], ['results'], ['question', 'results'], ['results']]);
  assert.ok(got.every(list => list.at(-1).teams.reduce((n, team) => n + team.locked, 0) === 3));
  clear();

  // And the next question doesn't bring back the last one's votes.
  host.send('next', { turn });
  vote(a, 0);
  await beat();
  assert.deepEqual(got.map(list => list.filter(m => m.type === 'state').map(s => [s.turn, s.me.choice])),
    phones.map(() => [[turn + 1, null]]));
});

test('someone who joins or comes back sees the game at once, and the others hear of a crowd together', { timeout: 5000 }, async t => {
  const wait = setTimeout;
  const { host, phones: [a], back } = await room(t, await serve(t), ['A']);
  await new Promise(resolve => wait(resolve, 250));
  const sizes = [];
  a.socket.on('message', data => sizes.push(JSON.parse(data).size));
  const crowd = await Promise.all(['B', 'C', 'D'].map(name => back('join', { name, avatar: 'crunchy-sit' })));
  for (const phone of crowd) {
    // In this order: the page needs its seat before the state.
    await phone.read('session');
    assert.ok((await phone.read('state')).me);
  }
  await host.read('state', s => s.size === 4);
  await new Promise(resolve => wait(resolve, 250));
  assert.equal(sizes.at(-1), 4);
  assert.ok(sizes.length < 3, String(sizes));
});

test('host and admin: reveal and next in the survey, and the admin never sees an answer', { timeout: 5000 }, async t => {
  process.env.ADMIN_KEY = 'secret';
  t.after(() => { delete process.env.ADMIN_KEY; });
  const { host, phones, back } = await room(t, await serve(t), ['A', 'B', 'C']);
  const admin = await back('admin', { key: 'secret' });
  let secret = 81;
  for (const button of ['reveal', 'next']) {
    host.send('start', { mode: 'room', length: 3, seconds: 15 });
    const { turn, survey: items } = await phones[0].read('state', s => s.phase === 'survey');
    assert.equal(items[0].id, 'age');
    phones[0].send('answer', { turn, text: '5' });
    assert.match((await phones[0].read('error')).message, /ended/);
    // One person's age that only shows up as part of the average.
    for (const phone of phones.slice(0, 2)) phone.send('survey', { turn, answers: { age: secret++ } });
    const view = await admin.read('admin', s => s.phase === 'survey' && s.locked === 2);
    assert.deepEqual([view.mode, view.players.filter(p => p.locked).length], ['room', 2]);
    assert.doesNotMatch(json({ ...view, now: 0, endsAt: 0, pin: 0, link: 0, home: 0 }), /8[1-4]/);
    host.send(button, { turn });
    await phones[0].read('state', s => s.phase === 'lobby' && s.notice);
  }
  host.send('start', { mode: 'teams', length: 3, seconds: 15 });
  const teams = await admin.read('admin', s => s.mode === 'teams' && isQuestion(s));
  assert.equal(teams.teams.length, 2);
  assert.ok(teams.players.every(p => p.team) && teams.worth === 200 && !('correct' in teams));
});

test('points given in the lobby do not count as right answers or survived statements', () => {
  for (const mode of ['teams', 'last']) {
    const lobby = new Game();
    const [a, b] = ['A', 'B'].map(name => lobby.add(name, 'crunchy-sit'));
    lobby.addPoints(a, 100);
    const game = startGame(lobby, { mode, length: 3, seconds: 15 }, 0);
    game.take(b, { choice: game.question.correct }, 5);
    game.reveal(9);
    assert.deepEqual([a.score, b.score, game.ranked[0]], [0, 1, b], mode);
  }
});

test('in a full lobby someone new gets the place of a phone that is away', { timeout: 10000 }, async t => {
  const { host, phones, back } = await room(t, await serve(t), Array.from({ length: 100 }, (_, i) => `P${i}`));
  const other = await back('join', { name: 'New', avatar: 'crunchy-sit' });
  assert.match((await other.read('error')).message, /full/);
  phones[7].socket.terminate();
  await host.read('state', s => s.roster.some(p => !p.online));
  const next = await back('join', { name: 'New', avatar: 'crunchy-sit' });
  await next.read('session');
  const { roster } = await host.read('state', s => s.roster.some(p => p.name === 'New'));
  assert.deepEqual([roster.length, roster.some(p => p.name === 'P7')], [100, false]);
});

test('in a full game only someone who really comes in gets the place of who left, and old seats are forgotten', { timeout: 10000 }, async t => {
  const { host, pin, phones: [a], back } = await room(t, await serve(t), Array.from({ length: 100 }, (_, i) => `P${i}`));
  host.send('start', { length: 3, seconds: 15 });
  const { me } = await a.read('state', isQuestion);
  a.send('leave');
  await a.read('left');
  const other = await back('join', { name: 'P5', avatar: 'crunchy-sit' });
  assert.match((await other.read('error')).message, /taken/);
  a.send('resume', { pin, token: a.token });
  assert.equal((await a.read('state')).me.id, me.id);
  a.send('leave');
  await a.read('left');
  // The first of these takes the place, and each one after it that of the one before.
  const tokens = [];
  for (let i = 0; i < 202; i++) {
    other.send('join', { pin, name: `x${i}`, avatar: 'crunchy-sit' });
    tokens.push((await other.read('session')).token);
    other.send('leave');
    await other.read('left');
  }
  for (const [token, type] of [[a.token, 'noSeat'], [tokens[0], 'noSeat'], [tokens[201], 'seat']]) {
    other.send('peek', { pin, token });
    await other.read(type);
  }
});
