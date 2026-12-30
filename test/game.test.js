import test from 'node:test';
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { WebSocket } from 'ws';
import { Game } from '../game.js';
import { deal, questions } from '../questions.js';
import { packs } from '../public/rules.js';
import { createGameServer } from '../server.js';

test('answers are validated before locking, score once, and stay private until reveal', () => {
  const game = new Game();
  const a = game.add('Sky', 'Starfish');
  const b = game.add('Pip', 'Whale');
  game.start(3, 15, 0);
  game.question = questions.find(q => q.prompt.includes('five oceans'));
  assert.throws(() => game.lock(a, 'Baltic Sea', 120), /Try another/);
  game.lock(a, 'the ANTARCTIC ocean ', 200);
  assert.throws(() => game.lock(a, 'Pacific', 250), /one answer/);
  assert.throws(() => game.lock(b, 'Pacific', 15000), /Time is up/);
  assert.doesNotMatch(JSON.stringify(game.view(b)), /Southern|Legendary|1000/);
  game.reveal();
  assert.equal(game.view(a).me.score, 1000);
  assert.equal(game.view(b).me.score, 0);
  assert.equal(game.view().rarest.length, 1);
  assert.throws(() => game.reveal(), /no open question/);
});

test('round and cumulative top fives diverge, break ties by time, and lead to a final podium', () => {
  const game = new Game();
  for (let i = 0; i < 7; i++) game.add(`Guest${i}`, 'Jelly');
  game.start(3, 30, 0);
  const play = tiers => {
    for (const [i, tier] of tiers.entries()) {
      game.lock(game.players[i], game.question.groups[tier][0].text, game.started + 100 - i);
    }
    game.reveal();
  };
  play([4, 4, 3, 2, 1, 0, 0]);
  assert.equal(game.view().leaders[0].name, 'Guest1');
  game.next(31000);
  play([3, 0, 1, 0, 2, 2, 4]);
  const { leaders, rarest } = game.view();
  assert.deepEqual(leaders.map(p => p.score), [1750, 1100, 1100, 1000, 750]);
  assert.deepEqual(rarest.map(p => p.name), ['Guest6', 'Guest0', 'Guest5', 'Guest4', 'Guest2']);
  game.next(62000);
  play([0, 4, 1, 0, 0, 2, 1]);
  game.next(93000);
  assert.equal(game.phase, 'podium');
  assert.equal(game.view().leaders[0].name, 'Guest1');
  assert.equal(game.view(game.players[1]).me.score, 2100);
  game.replay();
  assert.equal(game.view(game.players[1]).me.score, 0);
});

test('a pack only deals its own topic, and a room gets new questions until they run out', () => {
  const used = new Set();
  const first = deal(10, packs[0], used);
  const second = deal(10, packs[0], used);
  assert.equal(new Set([...first, ...second]).size, 20);
  assert.ok(deal(10, 'New Year').every(q => q.topic === 'New Year'));
  for (let i = 0; i < 20; i++) assert.equal(new Set(deal(10, packs[0], used)).size, 10);
});

test('a host and a phone share a room, enforce roles and reconnect to live results', { timeout: 5000 }, async t => {
  const server = createGameServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `127.0.0.1:${server.address().port}`;
  const clients = [];
  t.after(() => {
    for (const client of clients) client.terminate();
    server.close();
  });
  async function connect() {
    const socket = new WebSocket(`ws://${url}/live`);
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
  phone.send('join', { pin, name: 'Blue', avatar: 'Krill' });
  const { token } = await phone.read('session');
  const lobby = await host.read('state', s => s.size === 1);
  assert.equal(lobby.roster[0].name, 'Blue');
  phone.send('start', { length: 3, seconds: 15 });
  assert.match((await phone.read('error')).message, /host/);
  assert.equal((await tv.read('state', s => s.size === 1)).pin, pin);
  host.send('start', { length: 3, seconds: 15 });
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
  late.send('join', { pin, name: 'Late', avatar: 'Crab' });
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

test('100 people fit, and the next is turned away', () => {
  const game = new Game();
  for (let i = 0; i < 100; i++) game.add(`Guest${i}`, 'Jelly');
  assert.throws(() => game.add('Late', 'Jelly'), /full/);
});
