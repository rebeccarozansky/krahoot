import test from 'node:test';
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { Game } from '../game.js';
import { numbers } from '../numbers.js';
import { closest, deal, normalize, questions } from '../questions.js';
import { avatars, creatures, lengths, packs, parseNumber, picture } from '../public/rules.js';
import { createGameServer } from '../server.js';

// For one test, these are all the number questions there are. With none, 'All topics' has only word questions.
function useNumbers(t, ...list) {
  const before = numbers.splice(0, numbers.length, ...list);
  t.after(() => numbers.splice(0, numbers.length, ...before));
}
const trees = { topic: 'Everyday', prompt: 'How many trees?', value: 18000, unit: 'trees', source: 'https://example.com' };

test('answers are validated before locking, score once, and stay private until reveal', () => {
  const game = new Game();
  const a = game.add('Sky', 'crunchy-nose');
  const b = game.add('Pip', 'crunchy-holy');
  game.start(3, 15, 0);
  game.question = questions.find(q => q.prompt.includes('2026 World Cup'));
  assert.throws(() => game.lock(a, 'Baltic Sea', 120), /Try another/);
  game.lock(a, 'the cape VERDE ', 200);
  assert.throws(() => game.lock(a, 'Brazil', 250), /one answer/);
  assert.throws(() => game.lock(b, 'Brazil', game.endsAt), /Time is up/);
  assert.doesNotMatch(JSON.stringify(game.view(b)), /Cape Verde|Legendary|1000/);
  game.reveal();
  assert.equal(game.view(a).me.score, 1000);
  assert.equal(game.view(b).me.score, 0);
  assert.equal(game.view().rarest.length, 1);
  assert.throws(() => game.reveal(), /no open question/);
});

test('round and cumulative top fives diverge, break ties by time, and lead to a final podium', t => {
  useNumbers(t);
  const game = new Game();
  for (let i = 0; i < 7; i++) game.add(`Guest${i}`, 'crunchy-sit');
  game.start(3, 25, 0, 'All topics');
  const play = tiers => {
    for (const [i, tier] of tiers.entries()) {
      game.lock(game.players[i], game.question.groups[tier][0].text, game.started + 100 - i);
    }
    game.reveal();
  };
  play([4, 4, 3, 2, 1, 0, 0]);
  // Two people split the Legendary, so the Epic was worth more. The faster of the two gets the row.
  assert.deepEqual(game.view().rarest.map(r => [r.name, r.points, r.others]),
    [['Guest2', 750, 0], ['Guest3', 500, 0], ['Guest1', 500, 1], ['Guest4', 250, 0], ['Guest6', 50, 1]]);
  assert.equal(game.view(game.players[0]).me.pick.points, 500);
  game.next(31000);
  play([3, 0, 1, 0, 2, 2, 4]);
  const { leaders, double } = game.view();
  assert.deepEqual(leaders.map(p => [p.name, p.score]),
    [['Guest0', 1250], ['Guest6', 1050], ['Guest2', 1000], ['Guest3', 550], ['Guest1', 550]]);
  assert.equal(double, false);
  game.next(62000);
  assert.equal(game.view().double, true);
  play([0, 4, 1, 0, 0, 2, 1]);
  // Three people on a Common get 40 each, twice that in the last question.
  assert.equal(game.view(game.players[0]).me.pick.points, 80);
  game.next(93000);
  assert.equal(game.phase, 'podium');
  assert.equal(game.view().leaders[0].name, 'Guest1');
  assert.equal(game.view(game.players[1]).me.score, 2550);
  game.replay();
  assert.equal(game.view(game.players[1]).me.score, 0);
});

test('an accepted answer counts for everyone who gave it, once, and only this round', () => {
  for (const double of [false, true]) {
    for (const during of ['question', 'results']) {
      const game = new Game();
      const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(name => game.add(name, 'crunchy-sit'));
      game.start(3, 15, 0, 'All topics');
      if (double) game.index = 2;
      const original = questions.find(q => q.prompt.includes('2026 World Cup'));
      game.question = original;
      const refuse = (player, text) => assert.throws(() => game.lock(player, text, 1000), /Try another/);
      refuse(a, 'Lake Norman');
      refuse(b, 'Moon');
      refuse(b, ' the lake norman ');
      refuse(c, 'Lake Norman');
      game.lock(c, 'Brazil', 2000);
      refuse(d, 'Moon');
      assert.deepEqual(game.refused.map(r => r.name), ['A', 'B', 'D']);
      assert.doesNotMatch(JSON.stringify(game.view(c)), /Norman/);
      if (during === 'results') game.reveal();
      // The admin's button still showed what they tried before.
      assert.throws(() => game.accept(b.id, 'Moon'), /changed/);
      assert.throws(() => game.accept(b.id), /changed/);
      game.accept(a.id, 'Lake Norman');
      assert.throws(() => game.accept(a.id, 'Lake Norman'), /gone/);
      assert.throws(() => game.accept(c.id, 'Lake Norman'), /gone/);
      if (during === 'question') game.reveal();
      const factor = double ? 2 : 1;
      assert.deepEqual(game.players.map(p => p.score), [250, 250, 100, 0].map(n => n * factor));
      assert.deepEqual(game.players.map(p => p.time), [1000, 1000, 2000, 15000]);
      assert.deepEqual(game.view().rarest.map(r => [r.text, r.points, r.others]),
        [['Lake Norman', 250 * factor, 1], ['Brazil', 100 * factor, 0]]);
      assert.equal(game.view(a).me.place, 1);
      assert.equal(original.answers.has('lakenorman'), false);
      if (!double) {
        game.next(50000);
        assert.deepEqual(game.refused, []);
      }
    }
  }
});

test('punctuation and a leading "a" or "my" make no difference, unless they are the answer', () => {
  for (const text of ['Balloon', 'a balloon', 'The Balloon!', ' my  balloon ', '"Some balloon"', 'An balloon?']) {
    assert.equal(normalize(text), 'balloon', text);
  }
  for (const [a, b] of [['A Christmas Story', 'christmas story'], ['My Hero Academia', 'Hero Academia'],
    ['Monsters, Inc.', 'monsters inc'], ['Mac & cheese', 'mac and cheese'], ['M&Ms', "M & M's"],
    ['A&T', 'A & T'], ['A&T', 'A and T'], ['A. J. Burnett', 'a j burnett']]) {
    assert.equal(normalize(a), normalize(b));
  }
  for (const [text, key] of [['A', 'a'], ['Her', 'her'], ['A&T', 'aandt'], ['a-ha', 'aha'],
    ['Vitamin A', 'vitamina'], ['Anaconda', 'anaconda'], ['Myrtle Beach', 'myrtlebeach'], ['Theater', 'theater']]) {
    assert.equal(normalize(text), key);
  }
  const game = new Game();
  const player = game.add('Sky', 'crunchy-yell');
  game.start(3, 15, 0);
  game.question = questions[0];
  for (const text of ['', '?!', ' "," ', '.', '“”']) assert.throws(() => game.lock(player, text, 10), /Try another/);
  assert.deepEqual(game.refused, []);
});

test('obvious typos count, but never as a different answer', () => {
  const find = (prompt, guess) => closest(questions.find(q => q.prompt.includes(prompt)), normalize(guess))?.text;
  for (const [guess, country] of [['Morrocco', 'Morocco'], ['Netherlnads', 'Netherlands'], ['Switerland', 'Switzerland'],
    ['Uzbekestan', 'Uzbekistan'], ['Argentinna', 'Argentina'], ['Urugauy', 'Uruguay']]) {
    assert.equal(find('2026 World Cup', guess), country);
  }
  for (const guess of ['Fayettville', 'Fayetville']) {
    assert.equal(find('city or town in North Carolina', guess), 'Fayetteville');
  }
  // Too short, another first letter, too far off, or right somewhere else.
  for (const guess of ['Brzil', 'Ergentina', 'Argntna', 'Kangaroo', '']) assert.equal(find('2026 World Cup', guess), undefined, guess);

  const one = { text: 'Starling' }, two = { text: 'Startling' };
  const list = words => ({ answers: new Map(words.map(([word, answer]) => [word, answer])) });
  assert.equal(closest(list([['starling', one]]), 'startling'), undefined);
  assert.equal(closest(list([['needles', one]]), 'needless'), undefined);
  assert.equal(closest(list([['1000000', one]]), '10000000'), undefined);
  assert.equal(closest(list([['chlorinate', one]]), 'chlornate'), one);
  assert.equal(closest(list([['chlorinate', one], ['chloronate', one]]), 'chlornate'), one, 'two spellings of one answer');
  assert.equal(closest(list([['chlorinate', one], ['chloronate', two]]), 'chlornate'), undefined, 'two answers');

  // In these the spelling is the question.
  for (const rule of ['5 letters', 'ends in', 'double letter', 'backwards', 'ZZ']) {
    assert.ok(questions.filter(q => q.prompt.includes(rule)).every(q => q.strict), rule);
  }
  const game = new Game();
  const player = game.add('Sky', 'crunchy-yell');
  game.start(3, 15, 0);
  game.question = questions.find(q => q.prompt.includes('2026 World Cup'));
  game.lock(player, 'Morrocco!', 100);
  assert.equal(player.pick.text, 'Morocco');
});

test('a round lasts as long as the menu says', () => {
  const game = new Game();
  game.add('Sky', 'crunchy-yell');
  assert.throws(() => game.start(3, 30, 0), /time/);
  game.start(3, 25, 0);
  assert.equal(game.view().seconds, 25);
  assert.equal(game.endsAt, 25000);
});

test('packs deal the right questions, and a room gets new ones until they run out', () => {
  const count = (deck, topic) => deck.filter(q => q.topic === topic).length;
  const isNumber = q => numbers.includes(q);
  for (const pack of ['New Year', 'North Carolina']) assert.equal(count(deal(10, pack), pack), 10);
  assert.ok(deal(10, 'Closest guess').every(isNumber));
  for (const pack of ['New Year', 'North Carolina', 'All topics']) {
    assert.ok(Array.from({ length: 50 }, () => deal(10, pack)).flat().some(isNumber), pack);
  }
  for (let i = 0; i < 100; i++) {
    for (const [length, guesses] of [[3, 1], [5, 2], [10, 3]]) {
      const deck = deal(length);
      assert.equal(deck.length, length);
      assert.equal(deck.filter(isNumber).length, guesses);
      assert.ok(!deck.some((q, at) => isNumber(q) && at && isNumber(deck[at - 1])), 'two in a row');
      const words = deck.filter(q => !isNumber(q));
      assert.ok(count(words, 'Everyday') > words.length / 2);
      if (length === 10) assert.ok([1, 2].includes(count(words, 'North Carolina')));
    }
  }
  for (const pack of packs) {
    // The number questions alone may be fewer than one game.
    const most = pack === 'Closest guess' ? numbers.length : Infinity;
    for (const length of lengths) assert.equal(new Set(deal(length, pack)).size, Math.min(length, most));
    const used = new Set();
    for (let i = 0; i < 30; i++) {
      const deck = deal(10, pack, used);
      assert.equal(deck.length, 10);
      if (most >= 10) assert.equal(new Set(deck).size, 10);
    }
  }
  // Nothing comes back before the whole group has been played.
  for (const [pack, total] of [['North Carolina', count([...questions, ...numbers], 'North Carolina')], ['Closest guess', numbers.length]]) {
    const used = new Set();
    const played = Array.from({ length: Math.ceil(total / 3) }, () => deal(3, pack, used)).flat();
    assert.equal(new Set(played.slice(0, total)).size, total);
  }
});

test('a pool smaller than one game repeats instead of failing', t => {
  useNumbers(t, trees);
  const used = new Set();
  for (let i = 0; i < 3; i++) assert.deepEqual(deal(10, 'Closest guess', used), Array(10).fill(trees));
  assert.equal(deal(10, 'Party mix', used).filter(q => q === trees).length, 3);
});

test('every number question is complete', () => {
  const topics = new Set(questions.map(q => q.topic));
  for (const { topic, prompt, value, unit, source } of numbers) {
    assert.ok(topics.has(topic), prompt);
    assert.match(prompt, /^How .+\?$/);
    assert.ok(Number.isFinite(value) && value > 0, prompt);
    assert.equal(parseNumber(String(value)), value, prompt);
    assert.ok(typeof unit === 'string' && unit.trim(), prompt);
    assert.equal(new URL(source).protocol, 'https:', prompt);
  }
  const prompts = [...questions, ...numbers].map(q => q.prompt.toLowerCase());
  assert.equal(new Set(prompts).size, prompts.length);
});

// A game with one player for each guess, in its first or last question. Undefined is no answer.
function guessing(guesses, { double = false, question = trees } = {}) {
  const game = new Game();
  const players = guesses.map((_, i) => game.add(`Guest${i}`, 'crunchy-sit'));
  game.start(3, 15, 0);
  if (double) game.index = 2;
  game.question = question;
  for (const [i, guess] of guesses.entries()) if (guess !== undefined) game.lock(players[i], guess, 100 + i);
  return { game, players };
}

test('the closest guess wins, and everyone equally far off gets the same points', () => {
  for (const double of [false, true]) {
    // Over and under by 1000, the same guess twice, a zero, and no answer.
    const { game, players } = guessing(['19,000', '17k', '18 thousand', '18000', '0', undefined, '1 million'], { double });
    game.reveal();
    const factor = double ? 2 : 1;
    assert.deepEqual(players.map(p => p.score), [900, 900, 1000, 1000, 800, 0, 700].map(n => n * factor));
    assert.deepEqual(players.map(p => p.pick?.place), [1, 1, 0, 0, 2, undefined, 3]);
    const view = game.view(players[1]);
    assert.deepEqual(view.me.pick, { text: '17,000', guess: 17000, off: 1000, place: 1, tier: 3, points: 900 * factor, elapsed: 101 });
    assert.deepEqual([view.truth, view.unit, 'example' in view], [18000, 'trees', false]);
    assert.deepEqual(view.rarest.map(r => [r.name, r.text, r.off, r.place, r.tier, r.others]), [
      ['Guest2', '18,000', 0, 0, 4, 1], ['Guest0', '19,000', 1000, 1, 3, 0], ['Guest1', '17,000', 1000, 1, 3, 0],
      ['Guest4', '0', 18000, 2, 3, 0], ['Guest6', '1 million', 982000, 3, 2, 0]]);
    assert.equal(game.view(players[5]).me.pick, null);
  }
  const { game, players } = guessing(['0.1', '0.3'], { question: { ...trees, value: 0.2 } });
  game.reveal();
  assert.deepEqual(players.map(p => p.score), [1000, 1000]);
});

test('a number question takes only numbers, once and in time, and keeps its value to itself', () => {
  const { game, players: [a, b, c] } = guessing([undefined, undefined, undefined]);
  for (const text of ['', 'lots', '5 or 6', '1e5', '9999 trillion']) assert.throws(() => game.lock(a, text, 50), /just a number/, text);
  assert.throws(() => game.lock(a, 5, 50), /shorter/);
  assert.deepEqual(game.refused, []);
  assert.throws(() => game.accept(a.id, 'lots'), /gone/);
  game.lock(a, '2.5 million', 100);
  assert.throws(() => game.lock(a, '3', 110), /one answer/);
  assert.throws(() => game.lock(b, '3', game.endsAt), /Time is up/);
  assert.equal(game.view(a).me.answer, '2.5 million');
  assert.equal(game.view(b).unit, 'trees');
  for (const view of [game.view(), game.view(a), game.view(b)]) {
    assert.doesNotMatch(JSON.stringify(view), /18,?000|truth|source|example|"off"|"guess"/);
  }
  game.reveal();
  assert.throws(() => game.lock(c, '18000', 200), /Time is up/);
  assert.deepEqual([a, b, c].map(p => [p.score, p.time]), [[1000, 100], [0, 15000], [0, 15000]]);
});

test('points for a guess stay as they were, whatever happens during the results', () => {
  const { game, players } = guessing(Array.from({ length: 100 }, (_, i) => String(18000 + i)));
  game.reveal();
  assert.deepEqual([0, 1, 8, 9, 10, 99].map(i => players[i].score), [1000, 900, 200, 100, 100, 100]);
  assert.deepEqual([0, 1, 2, 3, 5, 6, 8, 9].map(i => players[i].pick.tier), [4, 3, 3, 2, 2, 1, 1, 0]);
  const scores = players.map(p => p.score);
  for (const player of players.slice(0, 10)) game.remove(player);
  game.addPoints(players[99], 50);
  game.add('Late', 'crunchy-yell');
  assert.deepEqual(players.map(p => p.score), scores.with(99, 150));
  // All of these got 100, and the closest still comes first.
  assert.deepEqual(game.view().rarest.map(r => r.place), [10, 11, 12, 13, 14]);
  assert.equal(game.view(players[99]).me.place, 1);
});

test('bots guess like people, and the value only goes out with the results', { timeout: 5000 }, async t => {
  useNumbers(t, { ...trees, value: 18273645 }, { ...trees, prompt: 'How many quadrillions?', value: 1e15 });
  process.env.ADMIN_KEY = 'secret';
  t.after(() => { delete process.env.ADMIN_KEY; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect } = await serve(t);
  const [admin, tv, phone] = await Promise.all([connect(), connect(), connect()]);
  tv.send('tv');
  await tv.read('idle');
  admin.send('admin', { key: 'secret' });
  admin.send('admin', { do: 'create' });
  const { pin } = await admin.read('admin', s => s.pin);
  phone.send('join', { pin, name: 'Blue', avatar: 'crunchy-polite' });
  await admin.read('admin', s => s.size === 1);
  for (let i = 0; i < 4; i++) admin.send('admin', { do: 'addBot' });
  await admin.read('admin', s => s.size === 5);
  admin.send('admin', { do: 'start', length: 10, seconds: 15, pack: 'Closest guess' });
  for (let turn = 1; turn <= 10; turn++) {
    const open = s => s.phase === 'question' && s.turn === turn;
    const views = await Promise.all([admin.read('admin', open), tv.read('state', open), phone.read('state', open)]);
    for (const view of views) assert.doesNotMatch(JSON.stringify(view), /18273645|1000000000000000|18\.27|truth/);
    phone.send('answer', { turn, text: '0' });
    await admin.read('admin', s => s.locked === 1);
    t.mock.timers.tick(7000);
    const { truth, rarest, me } = await phone.read('state', s => s.phase === 'results' && s.turn === turn);
    assert.ok(truth === 18273645 || truth === 1e15);
    assert.equal(me.pick.guess, 0);
    for (const { guess } of rarest.filter(r => r.bot)) {
      assert.ok(guess > truth / 4.3 && guess < truth * 4.3 && guess <= 1e15, String(guess));
      assert.equal(guess, Number(guess.toPrecision(2)));
    }
    admin.send('admin', { do: 'next', turn });
  }
  await admin.read('admin', s => s.phase === 'podium');
});

async function serve(t) {
  const server = createGameServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `127.0.0.1:${server.address().port}`;
  if (server.outside && !server.outside.listening) await once(server.outside, 'listening');
  const outsideUrl = server.outside && `127.0.0.1:${server.outside.address().port}`;
  const clients = [];
  t.after(() => {
    for (const client of clients) client.terminate();
    server.close();
  });
  async function connect(host = url, options) {
    const socket = new WebSocket(`ws://${host}/live`, options);
    clients.push(socket);
    const messages = on(socket, 'message');
    await once(socket, 'open');
    return {
      socket,
      send: (type, data) => socket.send(JSON.stringify({ type, ...data })),
      async read(type, match = () => true) {
        while (true) {
          const [data] = (await messages.next()).value;
          const msg = JSON.parse(data);
          if (msg.type === type && match(msg)) return msg;
          if (msg.type === 'error') assert.fail(msg.message);
        }
      },
    };
  }
  return { url, outsideUrl, connect };
}

test('a host and a phone share a room, enforce roles and reconnect to live results', { timeout: 5000 }, async t => {
  useNumbers(t);
  const { url, connect } = await serve(t);
  const [host, phone, tv] = await Promise.all([connect(), connect(), connect()]);
  tv.send('tv');
  await tv.read('idle');
  host.send('create');
  const { pin } = await host.read('session');
  const qr = await fetch(`http://${url}/qr/${pin}`);
  assert.match(await qr.text(), /^<svg/);
  assert.equal((await tv.read('state')).pin, pin);
  const other = await connect();
  other.send('create');
  assert.equal((await other.read('state')).onTv, false);
  phone.send('join', { pin, name: 'Blue', avatar: 'crunchy-polite' });
  const { token } = await phone.read('session');
  const lobby = await host.read('state', s => s.size === 1);
  assert.equal(lobby.roster[0].name, 'Blue');
  phone.send('start', { length: 3, seconds: 15 });
  assert.match((await phone.read('error')).message, /host/);
  assert.equal((await tv.read('state', s => s.size === 1)).pin, pin);
  host.send('start', { length: 3, seconds: 15, pack: 'All topics' });
  assert.equal((await tv.read('state', s => s.phase === 'question')).me, undefined);
  const q = await phone.read('state', s => s.phase === 'question');
  const text = questions.find(item => item.prompt === q.prompt).groups[3][0].text;
  phone.send('answer', { turn: q.turn, text });
  const board = await host.read('state', s => s.phase === 'results');
  assert.equal(board.leaders[0].score, 750);
  assert.equal(board.rarest[0].text, text);
  // The phone's Wi-Fi drops: the server still sees the old connection, and the new one takes over.
  const rejoined = await connect();
  rejoined.send('resume', { pin, token });
  assert.equal((await rejoined.read('state')).me.score, 750);
  assert.equal((await once(phone.socket, 'close'))[0], 4000);
  const late = await connect();
  late.send('join', { pin, name: 'Late', avatar: 'crunchy-yell' });
  assert.equal((await late.read('state')).me.place, 2);
  host.send('next', { turn: q.turn });
  const next = await rejoined.read('state', s => s.phase === 'question');
  assert.notEqual(next.prompt, q.prompt);
  late.send('leave');
  await late.read('left');
  host.send('reveal', { turn: next.turn });
  const empty = await rejoined.read('state', s => s.phase === 'results');
  assert.equal(empty.rarest.length, 0);
  assert.equal(empty.me.score, 750);
  host.send('leave');
  await rejoined.read('left');
  // When the game on the TV ends, the next open one takes its place, then the start page.
  await tv.read('state', s => s.pin !== pin);
  other.send('leave');
  await tv.read('idle');
});

test('a name has to have something to see, and invisible characters do not make another one', () => {
  const game = new Game();
  for (const name of ['\u200b', '\u0000', ' \u202e ', '\u3164', '\u200d', '\u2800', '\ufdfd'.repeat(16)]) assert.throws(() => game.add(name, 'crunchy-sit'), /name/);
  assert.equal(game.add('\u202eAnn\tLee ', 'crunchy-sit').name, 'Ann Lee');
  assert.throws(() => game.add('Ann\u200b Lee', 'crunchy-sit'), /taken/);
  // A family is several people with joiners in between.
  assert.equal(game.add('👨‍👩‍👧', 'crunchy-sit').name, '👨‍👩‍👧');
});

test('100 people fit, and the next is turned away', () => {
  const game = new Game();
  for (let i = 0; i < 100; i++) game.add(`Guest${i}`, 'crunchy-sit');
  assert.throws(() => game.add('Late', 'crunchy-sit'), /full/);
});

test('players get the photos, bots the sea creatures', () => {
  const game = new Game();
  for (const avatar of [...creatures, 'crunchy-', 'crunchy-nobody', '../crunchy-sit', 'toString', '', undefined, ['crunchy-sit']]) {
    assert.throws(() => game.add('Sky', avatar), /avatar/, String(avatar));
  }
  for (const [i, avatar] of avatars.entries()) assert.equal(game.add(`Guest${i}`, avatar).avatar, avatar);
  for (let i = 0; i < 8; i++) assert.ok(creatures.includes(game.addBot().avatar));
  for (const id of avatars) assert.match(id, /^crunchy-[a-z-]+$/);
  assert.equal(new Set(avatars).size, avatars.length);
});

test('people who were removed are out of the table, and everything counts the same people', t => {
  useNumbers(t);
  const game = new Game();
  const all = Array.from({ length: 100 }, (_, i) => game.add(`Guest${i}`, 'crunchy-sit'));
  game.start(3, 15, 0, 'All topics');
  for (const player of all.slice(0, 40)) game.lock(player, game.question.groups[4][0].text, 100);
  game.reveal();
  for (const player of all.slice(0, 60)) game.remove(player);
  const { size, me, leaders } = game.view(all[99]);
  assert.deepEqual([size, me.place], [40, 40]);
  assert.equal(leaders[0].name, 'Guest60');
  for (let i = 0; i < 60; i++) game.add(`Guest${i}`, 'crunchy-sit');
  assert.throws(() => game.add('Late', 'crunchy-sit'), /full/);
  // Someone who comes late still comes after everyone who has played.
  assert.equal(game.ranked.at(-1).name, 'Guest59');
  assert.equal(game.view(game.ranked.at(-1)).me.place, 100);
  while (game.phase !== 'podium') {
    game.next(0);
    if (game.phase === 'question') game.reveal();
  }
  game.replay();
  assert.equal(game.view().roster.length, 100);
});

test('a new room goes on with new questions, and solo games leave them alone', { timeout: 5000 }, async t => {
  const { connect } = await serve(t);
  const play = async solo => {
    const host = await connect();
    host.send('create', { solo });
    await host.read('state');
    if (!solo) host.send('playToo', { name: 'Hosty', avatar: 'crunchy-yell' });
    host.send('start', { length: 10, seconds: 40, pack: 'North Carolina' });
    const prompts = [];
    for (let turn = 1; turn <= 10; turn++) {
      prompts.push((await host.read('state', s => s.phase === 'question' && s.turn === turn)).prompt);
      host.send('reveal', { turn });
      host.send('next', { turn });
    }
    host.send('leave');
    await host.read('left');
    return prompts;
  };
  const total = [...questions, ...numbers].filter(q => q.topic === 'North Carolina').length;
  const first = await play(false);
  await play(true);
  assert.equal(new Set([...first, ...await play(false)]).size, Math.min(20, total));
});

test('people who are gone for a quarter of an hour lose their seat in the lobby', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const { connect } = await serve(t);
  const [host, a, b, c] = await Promise.all([connect(), connect(), connect(), connect()]);
  host.send('create');
  const { pin } = await host.read('session');
  for (const [client, name] of [[a, 'A'], [b, 'B'], [c, 'C']]) client.send('join', { pin, name, avatar: 'crunchy-yell' });
  await host.read('state', s => s.size === 3);
  host.send('start', { length: 3, seconds: 15 });
  await host.read('state', s => s.phase === 'question');
  a.socket.terminate();
  await b.read('state');
  // Gone for long enough, but during a game: A keeps the seat.
  for (let turn = 1; turn <= 3; turn++) {
    host.send('reveal', { turn });
    await host.read('state', s => s.phase === 'results' && s.turn === turn);
    if (turn === 1) {
      host.send('x');
      await host.read('error');
      t.mock.timers.tick(1);
    }
    host.send('next', { turn });
    await host.read('state', s => s.turn > turn || s.phase === 'podium');
  }
  t.mock.timers.tick(900000);
  c.socket.terminate();
  host.send('again');
  const { roster } = await host.read('state', s => s.phase === 'lobby');
  assert.equal(roster.some(p => p.name === 'A'), false);
  assert.equal(roster.some(p => p.name === 'B'), true);

  // The last one who is really there leaves. C is only asleep, and that doesn't keep the game going.
  host.send('start', { length: 3, seconds: 15 });
  await host.read('state', s => s.phase === 'question');
  await new Promise(setImmediate);
  b.send('leave');
  await b.read('left');
  t.mock.timers.tick(120000);
  assert.deepEqual((await host.read('state', s => s.phase === 'lobby')).roster.map(p => p.name), ['C']);
  t.mock.timers.tick(900000);
  await host.read('state', s => s.size === 0);
});

test('someone who stops reading is dropped before they fill up the memory', { timeout: 5000 }, async t => {
  const { connect } = await serve(t);
  const [host, slow] = await Promise.all([connect(), connect()]);
  host.send('create');
  const { pin } = await host.read('session');
  slow.send('join', { pin, name: 'Slow', avatar: 'crunchy-yell' });
  await slow.read('session');
  slow.socket.pause();
  // Each of these gets an error back that is just as long.
  for (let i = 0; i < 8000; i++) slow.send('x', { do: 'x'.repeat(1900) });
  const state = await host.read('state', s => s.roster[0]?.online === false);
  assert.equal(state.size, 1);
});

test('other websites cannot connect on the Wi-Fi', { timeout: 5000 }, async t => {
  const { url } = await serve(t);
  const open = (origin, host = url) => {
    const socket = new WebSocket(`ws://${url}/live`, { headers: { host, ...origin && { origin } } });
    t.after(() => socket.terminate());
    return once(socket, 'open');
  };
  for (const origin of ['https://evil.example', 'null', `http://${url}.evil.example`, 'http://127.0.0.1:1']) {
    await assert.rejects(open(origin), /401/, origin);
  }
  await open();
  await open(`http://${url}`);
  await open('http://192.168.1.5:4317', '192.168.1.5:4317');
  await open('http://pi', 'pi');
});

test('when everyone leaves, the game goes back to the lobby after two minutes', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect } = await serve(t);
  const [host, a, b] = await Promise.all([connect(), connect(), connect()]);
  host.send('create');
  const { pin } = await host.read('session');
  a.send('join', { pin, name: 'A', avatar: 'crunchy-yell' });
  await host.read('state', s => s.size === 1);
  host.send('addBot');
  host.send('start', { length: 3, seconds: 15 });
  await host.read('state', s => s.phase === 'question');
  a.send('leave');
  await a.read('left');
  t.mock.timers.tick(119000);
  assert.equal((await host.read('state')).phase, 'question');
  t.mock.timers.tick(1000);
  assert.equal((await host.read('state', s => s.phase !== 'question')).phase, 'lobby');
  b.send('join', { pin, name: 'A', avatar: 'crunchy-yell' });
  assert.equal((await b.read('state')).me.score, 0);
  host.send('start', { length: 3, seconds: 15 });
  await b.read('state', s => s.phase === 'question');
});

test('the admin takes over a guest game by running it', { timeout: 5000 }, async t => {
  process.env.ADMIN_KEY = 'secret';
  t.after(() => { delete process.env.ADMIN_KEY; });
  const { connect } = await serve(t);
  for (const playing of [true, false]) {
    const [admin, host, guest] = await Promise.all([connect(), connect(), connect()]);
    host.send('create');
    const { pin, token } = await host.read('session');
    if (playing) host.send('playToo', { name: 'Hosty', avatar: 'crunchy-yell' });
    guest.send('join', { pin, name: 'Guest', avatar: 'crunchy-yell' });
    await host.read('state', s => s.size === (playing ? 2 : 1));
    admin.send('admin', { key: 'secret' });
    assert.equal((await admin.read('admin')).adminRun, false);
    // A failed command changes nothing, and neither does a small one.
    admin.send('admin', { do: 'start', length: 4, seconds: 15 });
    await admin.read('error');
    admin.send('admin', { do: 'banner', text: playing ? 'one' : 'two' });
    assert.equal((await admin.read('admin', s => s.tv.banner === (playing ? 'one' : 'two'))).adminRun, false);
    admin.send('admin', { do: 'start', length: 3, seconds: 15 });
    await admin.read('admin', s => s.adminRun && s.phase === 'question');
    if (playing) {
      assert.equal((await host.read('state', s => !s.host)).me.name, 'Hosty');
      host.send('reveal', { turn: 1 });
      assert.match((await host.read('error')).message, /Only the host/);
      host.send('leave');
      await host.read('left');
    } else {
      assert.match((await host.read('left')).message, new RegExp(pin));
      host.send('resume', { pin, token });
      assert.match((await host.read('error')).message, /ended/);
    }
    assert.equal((await guest.read('state', s => s.phase === 'question')).hostOnline, true);
    admin.send('admin', { do: 'end' });
    await guest.read('left');
  }
});

test('a lost TV is tried again until the game ends or the admin takes it off', { timeout: 10000 }, async t => {
  Object.assign(process.env, { ADMIN_KEY: 'secret', CAST_PYTHON: '/usr/bin/true' });
  t.after(() => { delete process.env.ADMIN_KEY; delete process.env.CAST_PYTHON; });
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect } = await serve(t);
  const admin = await connect();
  const command = (name, data) => admin.send('admin', { do: name, ...data });
  let marks = 0;
  // Everything the admin hears until now, to see that no attempt was made.
  const quiet = async () => {
    const text = `mark ${++marks}`;
    command('banner', { text });
    await admin.read('admin', s => {
      assert.equal(s.tv.casting, false);
      return s.tv.banner === text;
    });
  };
  // Past the first minute, in which it is tried more often.
  let ahead = 0;
  const { now } = Date;
  t.mock.method(Date, 'now', () => now() + ahead);
  admin.send('admin', { key: 'secret' });
  for (const stop of ['end', 'uncast']) {
    process.env.CAST_PYTHON = '/usr/bin/true';
    command('create');
    const tv = await connect();
    tv.send('tv');
    await admin.read('admin', s => s.pin && s.tv.connected);
    command('cast');
    await admin.read('admin', s => s.tv.casting);
    let done = false;
    const cast = admin.read('admin', s => !s.tv.casting).then(() => { done = true; });
    while (!done) {
      t.mock.timers.tick(1000);
      await new Promise(setImmediate);
    }
    await cast;
    process.env.CAST_PYTHON = '/usr/bin/false';
    tv.socket.terminate();
    await admin.read('admin', s => !s.tv.connected);
    ahead += 61000;
    t.mock.timers.tick(5000);
    for (let i = 0; i < 3; i++) {
      await admin.read('admin', s => s.tv.casting);
      await admin.read('admin', s => !s.tv.casting);
      t.mock.timers.tick(29000);
      await quiet();
      if (i < 2) t.mock.timers.tick(1000);
    }
    command(stop);
    if (stop === 'uncast') {
      await admin.read('error');
      await admin.read('admin', s => !s.tv.casting);
    } else {
      await admin.read('admin', s => !s.pin);
    }
    t.mock.timers.tick(60000);
    await quiet();
  }
});

test('a TV that may be reconnecting is only started afresh after a while', { timeout: 10000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'krahoot-'));
  const log = join(dir, 'log');
  const python = join(dir, 'python');
  writeFileSync(log, '');
  // Stands in for cast.py: the page is still there, so --if-gone fails. Anything else starts it.
  writeFileSync(python, `#!/bin/sh\necho "$2" >> "${log}"\n[ "$2" != --if-gone ]\n`, { mode: 0o755 });
  Object.assign(process.env, { ADMIN_KEY: 'secret', CAST_PYTHON: python });
  t.after(() => {
    delete process.env.ADMIN_KEY;
    delete process.env.CAST_PYTHON;
    rmSync(dir, { recursive: true });
  });
  t.mock.method(console, 'error', () => {});
  // Real time, or an hour goes by while the script starts.
  const { setTimeout: later } = globalThis;
  const sleep = ms => new Promise(resolve => later(resolve, ms));
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const { connect } = await serve(t);
  const admin = await connect();
  admin.send('admin', { key: 'secret' });
  admin.send('admin', { do: 'create' });
  const attempts = () => readFileSync(log, 'utf8').trim().split('\n').map(line => line.startsWith('http') ? 'now' : line);
  // Until we stop waiting for the page. Only somebody who pressed the button hears that it didn't open.
  const finish = async type => {
    await admin.read('admin', s => s.tv.casting);
    let done = false;
    const over = admin.read(type, s => type === 'error' || !s.tv.casting).then(() => { done = true; });
    while (!done) {
      t.mock.timers.tick(1000);
      await sleep(10);
    }
    await over;
  };
  admin.send('admin', { do: 'cast' });
  await finish('error');
  // The page was only slow.
  const tv = await connect();
  tv.send('tv');
  await admin.read('admin', s => s.tv.connected);
  tv.socket.terminate();
  await admin.read('admin', s => !s.tv.connected);
  t.mock.timers.tick(5000);
  // Often while it may still be there, and with those few seconds the minute isn't over.
  for (let i = 0; i < 3; i++) {
    await admin.read('admin', s => s.tv.casting);
    await admin.read('admin', s => !s.tv.casting);
    await sleep(10);
    t.mock.timers.tick(i < 2 ? 3000 : 55000);
  }
  await finish('admin');
  assert.deepEqual(attempts(), ['now', '--if-gone', '--if-gone', '--if-gone', '--if-idle']);
  // The admin doesn't have to wait.
  admin.send('admin', { do: 'cast' });
  await finish('error');
  assert.equal(attempts().at(-1), 'now');
  // A page that comes back while we are still looking for the TV is left alone.
  writeFileSync(python, '#!/bin/sh\nexec sleep 60\n');
  const [before, after] = await Promise.all([connect(), connect()]);
  before.send('tv');
  await admin.read('admin', s => s.tv.connected);
  before.socket.terminate();
  await admin.read('admin', s => !s.tv.connected);
  t.mock.timers.tick(5000);
  await admin.read('admin', s => s.tv.casting);
  after.send('tv');
  await admin.read('admin', s => s.tv.connected && !s.tv.casting);
  // Or it would be put back once more after the test.
  process.env.CAST_PYTHON = '/usr/bin/false';
  admin.send('admin', { do: 'uncast' });
  await admin.read('error');
});

test('the TV hears something regularly, so that it can tell when its connection is dead', { timeout: 5000 }, async t => {
  const intervals = t.mock.method(globalThis, 'setInterval', () => {});
  const { connect } = await serve(t);
  const tv = await connect();
  tv.send('tv');
  await tv.read('idle');
  for (const { arguments: [beat, every] } of intervals.mock.calls) if (every === 12000) beat();
  await tv.read('alive');
});

test('cast.py leaves a running DashCast alone with --if-gone', t => {
  // pychromecast is only on the Pi.
  const script = `
import runpy, sys, types
from unittest.mock import MagicMock
app, option = sys.argv[1:]
cast = MagicMock(cast_type="cast", app_id=app)
cast.name = "TV"
cast.status.is_stand_by = False
package = MagicMock(PyChromecastError=OSError)
package.get_chromecasts.return_value = ([cast], MagicMock())
dash = MagicMock()
sys.modules.update({
    "pychromecast": package,
    "pychromecast.config": types.SimpleNamespace(APP_BACKDROP="backdrop", APP_DASHCAST="dashcast"),
    "pychromecast.controllers.dashcast": dash,
    "pychromecast.controllers": MagicMock(),
})
sys.modules["time"] = MagicMock()
sys.argv = ["cast.py"] + [a for a in [option, "http://pi/?tv"] if a]
try:
    runpy.run_path("pi/cast.py", run_name="__main__")
except SystemExit:
    pass
print(cast.quit_app.called, dash.DashCastController().load_url.called)
`;
  const run = (app, option) => {
    const { error, stdout, stderr } = spawnSync('python3', ['-c', script, app, option], { encoding: 'utf8' });
    if (error?.code === 'ENOENT') return t.skip('no python3');
    assert.equal(stderr, '');
    return stdout.trim();
  };
  if (run('dashcast', '--if-gone') === undefined) return;
  assert.equal(run('dashcast', '--if-gone'), 'False False');
  assert.equal(run('backdrop', '--if-gone'), 'False True');
  assert.equal(run('youtube', '--if-gone'), 'False False');
  assert.equal(run('dashcast', '--if-idle'), 'True True');
  assert.equal(run('youtube', '--if-idle'), 'False False');
  assert.equal(run('dashcast', ''), 'True True');
});

test('the admin needs the key', { timeout: 5000 }, async t => {
  t.after(() => { delete process.env.ADMIN_KEY; });
  const { connect } = await serve(t);
  const admin = await connect();
  const refused = async (data, message) => {
    admin.send('admin', data);
    const error = await admin.read('error');
    assert.equal(error.action, 'admin');
    assert.match(error.message, message);
  };
  for (const key of [undefined, '']) {
    if (key === undefined) delete process.env.ADMIN_KEY; else process.env.ADMIN_KEY = key;
    for (const guess of [undefined, '', 'undefined']) await refused({ key: guess }, /wrong/);
  }
  process.env.ADMIN_KEY = 'secret';
  await refused({ key: 'Secret' }, /wrong/);
  await refused({ key: ['secret'] }, /wrong/);
  await refused({ do: 'create' }, /admin link/);
  admin.send('admin', { key: 'secret' });
  const state = await admin.read('admin');
  assert.equal(state.pin, null);
  assert.deepEqual(state.players, []);
  assert.deepEqual(state.tv, { connected: false, casting: false, volume: 0.3, banner: '' });
});

test('the admin runs a game that also moves on by itself', { timeout: 5000 }, async t => {
  useNumbers(t);
  process.env.ADMIN_KEY = 'secret';
  t.after(() => { delete process.env.ADMIN_KEY; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect } = await serve(t);
  const [admin, phone, other, tv] = await Promise.all([connect(), connect(), connect(), connect()]);
  const command = (name, data) => admin.send('admin', { do: name, ...data });
  const refused = async (name, data) => {
    command(name, data);
    return (await admin.read('error')).message;
  };
  tv.send('tv');
  assert.equal((await tv.read('idle')).volume, 0.3);
  admin.send('admin', { key: 'secret' });
  assert.match(await refused('start', { length: 3, seconds: 15 }), /no game/);
  command('create');
  const { pin } = await admin.read('admin', s => s.pin);
  assert.match(await refused('create'), /already/);
  phone.send('join', { pin, name: 'Blue', avatar: 'crunchy-polite' });
  assert.equal((await phone.read('state')).hostOnline, true);
  other.send('join', { pin, name: 'Red', avatar: 'crunchy-yell' });
  const { players: [blue, red] } = await admin.read('admin', s => s.size === 2);
  assert.match(await refused('start', { length: 4, seconds: 15 }), /length/);
  command('start', { length: 3, seconds: 15, pack: 'All topics' });

  const first = await phone.read('state', s => s.phase === 'question');
  assert.equal(first.auto, true);
  const legendary = prompt => questions.find(q => q.prompt === prompt).groups[4][0].text;
  for (const client of [phone, other]) client.send('answer', { turn: 1, text: legendary(first.prompt) });
  const { me, rarest } = await phone.read('state', s => s.phase === 'results');
  assert.equal(me.score, 500);
  assert.equal(rarest[0].others, 1);

  // A second press on "reveal" must not lose the timer, and "next" must stop it.
  assert.match(await refused('reveal', { turn: 1 }), /no open question/);
  command('next', { turn: 1 });
  await admin.read('admin', s => s.turn === 2);
  t.mock.timers.tick(10000);
  command('points', { id: blue.id, by: 100 });
  const second = await admin.read('admin', s => s.players[0].score === 600);
  assert.deepEqual([second.turn, second.phase], [2, 'question']);
  for (const by of [1.5, 1001, '5', null]) assert.match(await refused('points', { id: blue.id, by }), /whole number/);
  command('points', { id: red.id, by: -1000 });
  await admin.read('admin', s => s.players[1].score === 0);

  // Kicking the last person who hasn't answered ends the question.
  const { prompt } = await phone.read('state', s => s.turn === 2);
  phone.send('answer', { turn: 2, text: legendary(prompt) });
  await admin.read('admin', s => s.locked === 1);
  command('kick', { id: red.id });
  assert.match((await other.read('left')).message, /removed/);
  assert.equal((await admin.read('admin', s => s.phase === 'results')).size, 1);
  assert.match(await refused('kick', { id: red.id }), /gone/);
  assert.match(await refused('reveal', { turn: 2 }), /no open question/);
  t.mock.timers.tick(10000);
  await admin.read('admin', s => s.turn === 3 && s.phase === 'question');

  command('auto', { on: false });
  command('reveal', { turn: 3 });
  await admin.read('admin', s => s.phase === 'results');
  t.mock.timers.tick(60000);
  command('banner', { text: ' Cake! ' });
  assert.equal((await admin.read('admin', s => s.tv.banner)).phase, 'results');
  assert.equal((await tv.read('state', s => s.banner)).banner, 'Cake!');
  command('auto', { on: true });
  await admin.read('admin', s => s.auto);
  t.mock.timers.tick(10000);
  await admin.read('admin', s => s.phase === 'podium');
  command('again');
  await admin.read('admin', s => s.phase === 'lobby');

  for (const value of [-0.1, 1.1, '1', null]) assert.match(await refused('volume', { value }), /volume/);
  assert.match(await refused('banner', { text: 'x'.repeat(81) }), /80/);
  assert.match(await refused('auto', { on: 1 }), /on or off/);
  assert.match(await refused('toString'), /Unknown/);
  // A guest's own game can't take the TV from the admin's.
  const guest = await connect();
  guest.send('create');
  await guest.read('state');
  guest.send('showOnTv');
  assert.match((await guest.read('error')).message, /busy/);
  guest.send('leave');
  await guest.read('left');
  command('end');
  await phone.read('left');
  assert.equal((await admin.read('admin', s => !s.pin)).phase, null);
});

test('the admin can remove a guest host from the players without ending their game', { timeout: 5000 }, async t => {
  useNumbers(t);
  process.env.ADMIN_KEY = 'secret';
  t.after(() => { delete process.env.ADMIN_KEY; });
  const { connect } = await serve(t);
  const [admin, host] = await Promise.all([connect(), connect()]);
  host.send('create');
  await host.read('state');
  host.send('playToo', { name: 'Hosty', avatar: 'crunchy-yell' });
  await host.read('state', s => s.me);
  admin.send('admin', { key: 'secret' });
  const { players } = await admin.read('admin');
  // Accepting the only answer that is missing ends the question.
  host.send('start', { length: 3, seconds: 15, pack: 'All topics' });
  await host.read('state', s => s.phase === 'question');
  host.send('answer', { turn: 1, text: 'qzxv' });
  assert.match((await host.read('error')).message, /Try another/);
  const { refused } = await admin.read('admin', s => s.refused.length);
  assert.deepEqual(refused, [{ id: players[0].id, name: 'Hosty', text: 'qzxv' }]);
  admin.send('admin', { do: 'accept', id: 99 });
  assert.equal((await admin.read('error')).do, 'accept');
  admin.send('admin', { do: 'accept', id: players[0].id, text: 'qzxv' });
  assert.equal((await host.read('state', s => s.phase === 'results')).me.score, 500);
  admin.send('admin', { do: 'kick', id: players[0].id });
  assert.equal((await host.read('state', s => !s.me)).host, true);
  admin.send('admin', { do: 'end' });
  assert.match((await host.read('left')).message, /ended/);
});

async function serveOutside(t) {
  Object.assign(process.env, { PUBLIC_URL: 'https://party.example', PUBLIC_PORT: '0', ADMIN_KEY: 'secret' });
  t.after(() => { for (const name of ['PUBLIC_URL', 'PUBLIC_PORT', 'ADMIN_KEY']) delete process.env[name]; });
  const { url, outsideUrl, connect } = await serve(t);
  const host = await connect();
  host.send('create');
  const { pin, token } = await host.read('session');
  // fetch() would tidy up the odd paths.
  const status = (path, target = outsideUrl) => new Promise((resolve, reject) => {
    const [hostname, port] = target.split(':');
    request({ hostname, port, path }, res => resolve(res.resume().statusCode)).on('error', reject).end();
  });
  return { url, outsideUrl, connect, outsider: options => connect(outsideUrl, options), host, pin, token, status };
}

test('without a public address there is no way in from outside', async t => {
  for (const address of [undefined, '', 'nonsense', 'http://party.example']) {
    if (address === undefined) delete process.env.PUBLIC_URL; else process.env.PUBLIC_URL = address;
    const server = createGameServer();
    assert.equal(server.outside, undefined, address);
    server.emit('close');
  }
  delete process.env.PUBLIC_URL;
});

test('a port that is taken outside does not end the game on the Wi-Fi', { timeout: 5000 }, async t => {
  const other = createServer().listen(0, '127.0.0.1');
  await once(other, 'listening');
  Object.assign(process.env, { PUBLIC_URL: 'https://party.example', PUBLIC_PORT: String(other.address().port) });
  t.after(() => { delete process.env.PUBLIC_URL; delete process.env.PUBLIC_PORT; other.close(); });
  t.mock.method(console, 'error', () => {});
  const server = createGameServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server.outside, 'error');
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/`)).status, 200);
});

test('outside, only the game page can be loaded', { timeout: 5000 }, async t => {
  const { url, status, pin } = await serveOutside(t);
  // Everything the page uses, so a new file can't be forgotten in the list.
  const files = new Set(['/']);
  for (const name of ['index.html', 'style.css', 'main.js', 'views.js', 'music.js', 'rules.js']) {
    files.add(`/${name}`);
    const text = readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
    for (const [, file] of text.matchAll(/['"(/]([\w-]+\.(?:css|js|svg|woff2))\b/g)) files.add(`/${file}`);
  }
  assert.ok(files.has('/avatars.svg') && files.has('/archivo.woff2'));
  for (const file of files) assert.equal(await status(file), 200, file);
  assert.equal(await status(`/?pin=${pin}`), 200);
  assert.equal(await status(`/qr/${pin}`), 200);
  assert.equal(await status('/admin', url), 200);
  for (const path of ['/admin', '/admin/', '/Admin', '/ADMIN.html', '/admin?x=1', '/admin.html', '/admin.html?/main.js', '/admin.js',
    '/admin.css', '/%61dmin', '/admin%2ehtml', '//admin', '/./admin', '/main.js/../admin.html', '/admin;x', 'http://x/admin',
    '/qr/home', `/qr/${pin}/`, '/server.js', '/../server.js', '/package.json', '/live']) {
    assert.ok([400, 404].includes(await status(path)), path);
  }
});

test('only the known pictures can be loaded, in and out of the Wi-Fi', { timeout: 5000 }, async t => {
  const { url, outsideUrl, status } = await serveOutside(t);
  const known = avatars.map(picture);
  for (const target of [url, outsideUrl]) {
    for (const file of known) assert.equal(await status(file, target), 200, file);
    const { headers } = await fetch(`http://${target}${known[0]}`);
    assert.equal(headers.get('content-type'), 'image/webp');
    assert.match(headers.get('cache-control'), /max-age=\d{4,}/);
    for (const path of ['/crunchy/', '/crunchy/crunchy-nobody.webp', '/crunchy/crunchy-sit-move.webp', '/crunchy/crunchy-sit.png',
      '/memes/crunchy-sit.webp', '/crunchy/../crunchy/crunchy-sit.webp',
      '/crunchy/%2e%2e%2fserver.js', '/crunchy/..%2f..%2fgame.js', '/crunchy//crunchy-sit.webp', '/crunchy/crunchy-sit.webp/../../../game.js',
      '/crunchy/crunchy-sit.webp%00', '/crunchy-sit.webp']) {
      assert.ok([400, 404].includes(await status(path, target)), path);
    }
  }
});

test('text is packed for phones that can unpack it, and stays the same', { timeout: 5000 }, async t => {
  const { outsideUrl } = await serveOutside(t);
  const get = async encoding => {
    const res = await fetch(`http://${outsideUrl}/style.css`, { headers: { 'Accept-Encoding': encoding } });
    return [res.headers.get('content-encoding'), await res.text()];
  };
  const [plain, packed] = [await get('identity'), await get('gzip')];
  assert.deepEqual([plain[0], packed[0]], [null, 'gzip']);
  assert.equal(packed[1], plain[1]);
});

test('outside, people can play but not run anything', { timeout: 5000 }, async t => {
  useNumbers(t);
  const { connect, outsider, host, pin, token } = await serveOutside(t);
  assert.equal((await host.read('state')).link, `https://party.example/?pin=${pin}`);
  const guest = await outsider();
  const refused = async (client, type, data) => {
    client.send(type, data);
    return (await client.read('error')).message;
  };
  assert.match(await refused(guest, 'create', {}), /only works on the Wi-Fi/);
  assert.match(await refused(guest, 'create', { solo: true }), /Wi-Fi/);
  assert.match(await refused(guest, 'tv'), /Wi-Fi/);
  assert.match(await refused(guest, 'admin', { key: 'secret' }), /Wi-Fi/);
  assert.match(await refused(guest, 'admin', { do: 'end' }), /Wi-Fi/);
  assert.match(await refused(guest, 'resume', { pin, token }), /ended/);
  assert.match(await refused(guest, 'answer', { turn: 1, text: 'x' }), /Join/);

  const player = await outsider();
  player.send('lookup', { pin });
  await player.read('found');
  // A taken name isn't a wrong PIN: they can go on trying.
  for (let i = 0; i < 10; i++) assert.match(await refused(player, 'join', { pin, name: '', avatar: 'crunchy-yell' }), /name/);
  player.send('join', { pin, name: 'Far', avatar: 'crunchy-yell' });
  const session = await player.read('session');
  for (const type of ['start', 'reveal', 'next', 'again', 'addBot', 'playToo', 'watch', 'showOnTv', 'create', 'admin', 'tv', 'toString']) {
    assert.match(await refused(player, type, { length: 3, seconds: 15, turn: 0 }), /Wi-Fi/, type);
  }
  host.send('start', { length: 3, seconds: 15, pack: 'All topics' });
  const { prompt } = await player.read('state', s => s.phase === 'question');
  player.send('answer', { turn: 1, text: questions.find(q => q.prompt === prompt).groups[4][0].text });
  const results = await player.read('state', s => s.phase === 'results');
  assert.equal(results.me.score, 1000);
  assert.equal(results.link, undefined);

  // Turning it off keeps who is in, and nobody else gets in.
  const admin = await connect();
  admin.send('admin', { key: 'secret' });
  assert.equal((await admin.read('admin')).outside, true);
  assert.match(await refused(admin, 'admin', { do: 'outside', on: 'no' }), /on or off/);
  admin.send('admin', { do: 'outside', on: false });
  const off = await admin.read('admin', s => s.outside === false);
  assert.match(off.link, /^http:\/\/[\d.]+:\d+\/\?pin=\d{6}$/);
  const late = await outsider();
  for (const type of ['lookup', 'join']) assert.match(await refused(late, type, { pin, name: 'Late', avatar: 'crunchy-yell' }), /outside is off/);
  assert.match(await refused(late, 'resume', { pin, token }), /ended/);
  host.send('next', { turn: 1 });
  await player.read('state', s => s.turn === 2);
  // Whoever is playing can come back, off or not.
  late.send('resume', { pin, token: session.token });
  assert.equal((await late.read('state')).me.name, 'Far');
  player.send('leave');
});

test('outside, only the shared admin key runs games, and its screen works too', { timeout: 5000 }, async t => {
  process.env.SHARED_ADMIN_KEY = 'shared';
  t.after(() => { delete process.env.SHARED_ADMIN_KEY; });
  const { connect, outsider, host, status } = await serveOutside(t);
  for (const path of ['/admin', '/admin.js', '/admin.css']) assert.equal(await status(path), 200, path);
  for (const path of ['/admin.html', '/own.json', '/server.js', '/qr/home']) assert.equal(await status(path), 404, path);
  for (const data of [{ key: 'secret' }, { key: '' }, { key: 'x' }, {}, { key: ['shared'] }, { do: 'create' }]) {
    for (const type of ['admin', 'tv']) {
      const stranger = await outsider();
      stranger.send(type, data);
      assert.match((await stranger.read('error')).message, /Wi-Fi/, JSON.stringify(data));
    }
  }
  host.send('leave');
  const far = await outsider();
  far.send('admin', { key: 'shared' });
  await far.read('admin');
  const screen = await outsider();
  screen.send('tv', { key: 'shared' });
  const near = await connect();
  near.send('admin', { key: 'shared' });
  await near.read('admin', s => s.tv.connected);
  if ((await far.read('admin', s => s.tv.connected)).pin) { far.send('admin', { do: 'end' }); await far.read('admin', s => !s.pin); }
  assert.equal((await screen.read('idle')).link, null);
  far.send('admin', { do: 'create' });
  const { pin, link } = await far.read('admin', s => s.pin);
  assert.equal(link, `https://party.example/?pin=${pin}`);
  assert.equal((await screen.read('state')).pin, pin);
  // With joining from outside off, the link is the one on the Wi-Fi, also for a game that was made from outside.
  far.send('admin', { do: 'outside', on: false });
  assert.match((await far.read('admin', s => s.outside === false)).link, /^http:\/\/[\d.]+:\d+\/\?pin=\d{6}$/);
});

test('outside, guessing is cut off', { timeout: 10000 }, async t => {
  const { connect, outsider, status, host, pin } = await serveOutside(t);
  const solo = await connect();
  solo.send('create', { solo: true });
  const { pin: soloPin } = await solo.read('session');
  const wrong = String(100000 + (Number(pin) + 1) % 900000);
  assert.notEqual(wrong, soloPin);
  const closed = client => once(client.socket, 'close').then(([code]) => code);

  // Broken messages end the connection too, and never the server.
  const broken = await outsider();
  const end = closed(broken);
  for (const text of ['', '{', 'null', '5', '[]', '{"type":5}', '{"type":"join","pin":{"a":1}}', '{"type":"resume","pin":[],"token":{}}']) broken.socket.send(text);
  assert.equal(await end, 1008);
  const big = await outsider();
  const tooBig = closed(big);
  big.socket.send('x'.repeat(3000));
  assert.equal(await tooBig, 1009);

  // Codes have their own count.
  for (let i = 0; i < 60; i++) assert.equal(await status(`/qr/${wrong}`), 404);
  assert.equal(await status(`/qr/${pin}`), 404);
  const guest = await outsider();
  guest.send('lookup', { pin });
  await guest.read('found');

  // One of the broken ones was a wrong PIN. 59 more, at most eight for each connection.
  for (let tries = 1; tries < 60; tries += 8) {
    const guesser = await outsider();
    const code = closed(guesser);
    for (let i = 0; i < 12; i++) guesser.send('lookup', { pin: i % 2 ? wrong : soloPin });
    assert.equal(await code, 1008);
  }
  guest.send('lookup', { pin });
  assert.match((await guest.read('error')).message, /Too many/);
  // On the Wi-Fi nothing has changed.
  const near = await connect();
  near.send('join', { pin, name: 'Near', avatar: 'crunchy-yell' });
  await near.read('session');
  await host.read('state', s => s.size === 1);
});

test('outside, one person guessing does not block the rest', { timeout: 10000 }, async t => {
  const { outsider, status, pin } = await serveOutside(t);
  const from = address => ({ headers: { 'X-Forwarded-For': address } });
  const wrong = String(100000 + (Number(pin) + 1) % 900000);
  const guess = async (address, times) => {
    for (let tries = 0; tries < times; tries += 6) {
      const guesser = await outsider(from(address));
      for (let i = 0; i < 6; i++) {
        guesser.send('lookup', { pin: wrong });
        await assert.rejects(guesser.read('found'));
      }
      guesser.socket.close();
    }
  };
  const lookup = async address => {
    const guest = await outsider(from(address));
    guest.send('lookup', { pin });
    return guest.read('found');
  };
  await guess('2001:db8::5', 60);
  await assert.rejects(lookup('2001:db8::6'), /Too many/);
  await guess('2001:db8:1:2::5', 60);
  // The same home with another address is still the same home.
  await assert.rejects(lookup('2001:db8:1:2::6'), /Too many/);
  await lookup('203.0.113.7');
  for (let i = 0; i < 8; i++) await guess(`198.51.100.${i}`, 60);
  await assert.rejects(lookup('203.0.113.7'), /Too many/);
  assert.equal(await status(`/qr/${pin}`), 200);
});

test('outside, a flood of messages ends the connection', { timeout: 5000 }, async t => {
  const { connect, outsider, pin } = await serveOutside(t);
  const [flood, near] = [await outsider(), await connect()];
  const end = once(flood.socket, 'close');
  for (let i = 0; i < 100; i++) {
    flood.send('lookup', { pin });
    near.send('lookup', { pin });
  }
  assert.equal((await end)[0], 1008);
  for (let i = 0; i < 100; i++) await near.read('found');
});

test('with 200 people outside, the oldest who is not playing makes room', { timeout: 10000 }, async t => {
  const { outsider, connect, pin, host } = await serveOutside(t);
  const player = await outsider();
  player.send('join', { pin, name: 'First', avatar: 'crunchy-yell' });
  await player.read('session');
  const idle = [];
  for (let i = 0; i < 199; i++) idle.push(await outsider());
  const gone = once(idle[0].socket, 'close');
  const late = await outsider();
  await gone;
  late.send('join', { pin, name: 'Late', avatar: 'crunchy-yell' });
  await late.read('session');
  assert.equal(player.socket.readyState, WebSocket.OPEN);
  assert.equal(idle.filter(c => c.socket.readyState === WebSocket.OPEN).length, 198);
  await host.read('state', s => s.size === 2);
  await connect();
});

test('a number can be typed the way people say it', () => {
  for (const [text, value] of [['about 250', 250], ['-34', 34], ['~ 2.5 million', 2500000], ['1,000', 1000]]) assert.equal(parseNumber(text), value, text);
  for (const text of ['about', '-', '3 millon', '5-6', '5,5', '2,5 billion']) assert.equal(parseNumber(text), undefined, text);
});
