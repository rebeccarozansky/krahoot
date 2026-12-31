import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { Game } from '../game.js';
import { pairUp } from '../match.js';
import { startGame } from '../modes.js';
import { createGameServer } from '../server.js';
import { tastes } from '../tastes.js';

const json = value => JSON.stringify(value);
const random = n => Math.floor(Math.random() * n);

function lobby(people, bots = 0) {
  const game = new Game();
  for (let i = 0; i < people; i++) game.add(`P${i}`, 'crunchy-sit');
  for (let i = 0; i < bots; i++) game.addBot();
  return game;
}
const begin = (...args) => startGame(lobby(...args), { mode: 'match' }, 0);
// Everyone answers: `choose` gets the player's number and the question.
function answer(game, choose = (i, item) => random(item.options.length)) {
  for (const [i, player] of game.players.entries()) {
    game.take(player, { answers: Object.fromEntries(game.asked.map(item => [item.id, choose(i, item)])) }, 5);
  }
  game.reveal(10);
  game.arrange(10);
}
const me = (game, player) => game.view(player).me;
const matesOf = (game, player) => me(game, player).mates.map(mate => game.find(mate.id));
const codeOf = (game, player) => me(game, player).code;
const find = (game, player, now) => game.take(player, { text: codeOf(game, matesOf(game, player)[0]) }, now);

// Nobody who is here is alone or in a crowd, and what one sees the other sees.
function checkGroups(game, most = 3) {
  const codes = game.players.map(p => codeOf(game, p));
  assert.equal(new Set(codes).size, codes.length);
  for (const player of game.players.filter(p => p.online)) {
    const { found, mates } = me(game, player);
    if (!found) assert.ok(mates.length >= 1 && mates.length < most, `${player.name} has ${mates.length}`);
    for (const mate of mates) assert.equal(game.find(mate.id).bot, player.bot);
  }
}

test('match: who can start', () => {
  assert.throws(() => begin(3), /at least 4/);
  assert.throws(() => begin(1, 5), /second person/);
  for (const [people, bots] of [[4, 0], [0, 4], [2, 2]]) assert.equal(begin(people, bots).phase, 'survey');
});

test('match: the questions keep away from what nobody should be asked at a party', () => {
  assert.doesNotMatch(json(tastes), /\bage\b|\bold\b|decade|single|married|date|love life|weight|health|church|god|vote|salary|rent/i);
  assert.equal(new Set(tastes.map(q => q.id)).size, tastes.length);
  for (const { options } of tastes) assert.ok(options.length >= 2 && options.length <= 4 && options.every(o => o.length === 2));
});

test('match: bad answers to the questions are refused, and all of them can be skipped', () => {
  const game = begin(4);
  const [a, b] = game.players;
  const { id } = game.asked[0];
  for (const answers of [undefined, null, 5, [1], { nope: 1 }, { [id]: 9 }, { [id]: -1 }, { [id]: 'x' }, { [id]: 0.5 }, JSON.parse('{"__proto__":1}')]) {
    assert.throws(() => game.take(a, { answers }, 5), json(answers));
  }
  game.take(a, { answers: {} }, 5);
  assert.throws(() => game.take(a, { answers: {} }, 5), /already/);
  assert.throws(() => game.take(undefined, { answers: {} }, 5));
  game.take(b, { answers: { [id]: 0 } }, 5);
  game.reveal(9);
  for (const p of game.players) assert.deepEqual(me(game, p).mates.flatMap(m => m.common), []);
});

test('match: people with the same rare thing find each other', () => {
  for (let i = 0; i < 20; i++) {
    const game = begin(20);
    // Everyone is the same, but two of them differ in one answer, and those two are the same.
    answer(game, n => n === 3 || n === 11 ? 1 : 0);
    assert.deepEqual(matesOf(game, game.players[3]), [game.players[11]]);
    assert.equal(me(game, game.players[3]).mates[0].common.length, 6);
  }
  // Two rare things beat three common ones.
  const value = (a, b) => a.kind === b.kind ? 5 : 1;
  const groups = pairUp([1, 2, 1, 2, 3, 3].map(kind => ({ kind })), value);
  assert.ok(groups.every(([a, b]) => a.kind === b.kind));
});

test('match: only what both picked is shown, only to these two, and never on the TV', () => {
  const game = begin(5);
  answer(game, (i, item) => (i + item.prompt.length) % 2);
  const secrets = game.asked.flatMap(({ options }) => options.map(([, shared]) => shared));
  const kept = new Map(game.players.map((p, i) => [p, game.asked.map(item => item.options[(i + item.prompt.length) % 2][1])]));
  const seen = view => secrets.filter(text => json(view).includes(json(text)));
  assert.deepEqual(seen(game.view()), []);
  for (const player of game.players) {
    const { me: mine, ...rest } = game.view(player);
    assert.deepEqual(seen(rest), []);
    for (const mate of mine.mates) {
      const both = kept.get(player).filter(text => kept.get(game.find(mate.id)).includes(text));
      assert.deepEqual([...mate.common].sort(), both.sort());
      assert.equal(json(mate).includes('code'), false);
    }
  }
});

test('match: both score with one code, faster pairs more, and an own or wrong code does nothing', () => {
  const game = begin(4);
  answer(game);
  const [a] = game.players;
  const [b] = matesOf(game, a);
  const [c, d] = game.players.filter(p => p !== a && p !== b);
  for (const text of [undefined, 5, '', '1', '123', 'ab', '1e']) assert.throws(() => game.take(a, { text }, 20), /two digits/);
  assert.throws(() => game.take(a, { text: codeOf(game, a) }, 20), /your own/);
  assert.equal(me(game, a).triesLeft, 3);
  game.take(a, { text: ` ${codeOf(game, b)} ` }, 15010);
  assert.deepEqual([a.score, b.score], [950, 950]);
  assert.equal(me(game, b).found.name, a.name);
  // The other one types too.
  game.take(b, { text: codeOf(game, a) }, 16000);
  assert.deepEqual([a.score, b.score, game.view().pairs], [950, 950, { found: 1, of: 2 }]);
  assert.equal(game.allLocked, false);
  find(game, c, 75010);
  assert.deepEqual([c.score, d.score], [750, 750]);
  assert.equal(game.allLocked, true);
  assert.equal(game.closeAt(80000), 100000);
  assert.equal(game.closeAt(90000), 100000);
  game.reveal(100000);
  assert.deepEqual([game.view().fastest.length, game.view().fastest[0].people[0].name], [2, a.name]);
  assert.throws(() => game.take(a, { text: '11' }, 100001), /Time is up/);
});

test('match: codes cannot be guessed', () => {
  const game = begin(4);
  answer(game);
  const [a] = game.players;
  const [b] = matesOf(game, a);
  const right = codeOf(game, b);
  const wrong = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0')).filter(code => ![right, codeOf(game, a)].includes(code));
  let tries = 0;
  for (let now = 20; now < game.endsAt; now += 500) {
    try {
      game.take(a, { text: wrong[tries] }, now);
      tries++;
    } catch (error) {
      assert.match(error.message, /Too many/);
      // Not even the right one, or the pause would tell nothing apart.
      assert.throws(() => game.take(a, { text: right }, now), /Too many/);
    }
  }
  assert.ok(tries <= 6, `${tries} tries`);
  // The other one still can.
  game.take(b, { text: codeOf(game, a) }, game.endsAt - 5);
  assert.ok(me(game, a).found);
});

test('match: odd numbers make one group of three, where everyone needs only one of the others', () => {
  const game = begin(7);
  answer(game);
  checkGroups(game);
  const three = game.players.filter(p => matesOf(game, p).length === 2);
  assert.equal(three.length, 3);
  const [a, b, c] = three;
  game.take(a, { text: codeOf(game, b) }, 20);
  assert.ok(me(game, a).found && me(game, b).found && !me(game, c).found);
  assert.deepEqual(me(game, a).mates.map(m => m.name), [c.name]);
  assert.deepEqual(game.view().pairs, { found: 1, of: 4 });
  // Someone who is done can still take in the third.
  game.take(b, { text: codeOf(game, c) }, 30);
  assert.ok(me(game, c).found);
  assert.equal(game.view().pairs.found, 2);
});

test('match: whoever loses their match gets another at once, and a phone that blinks keeps its own', () => {
  const game = begin(6);
  answer(game);
  const [a] = game.players;
  const [b] = matesOf(game, a);
  // The connection drops for a moment.
  b.online = false;
  game.arrange(1000);
  assert.deepEqual([me(game, a).mates[0].name, me(game, a).mates[0].away], [b.name, true]);
  b.online = true;
  game.arrange(9000);
  assert.deepEqual([me(game, a).mates[0].name, me(game, a).mates[0].away], [b.name, false]);
  // For longer.
  b.online = false;
  game.arrange(20000);
  game.arrange(30000);
  assert.notEqual(me(game, a).mates[0].name, b.name);
  assert.equal(me(game, a).news, 'moved');
  checkGroups(game);
  assert.equal(matesOf(game, a).length, 2);
  // Back again, and nobody is left alone.
  b.online = true;
  game.arrange(31000);
  checkGroups(game, 4);
  // The two were in front of each other all along: that still counts.
  game.take(a, { text: codeOf(game, b) }, 32000);
  assert.ok(me(game, a).found && me(game, b).found);
  // Pressing Leave, as server.js does it, and being removed don't wait.
  const c = game.players.find(p => p.online && !me(game, p).found);
  const [d] = matesOf(game, c);
  Object.assign(d, { online: false, awayAt: -Infinity });
  game.arrange(33000);
  checkGroups(game, 4);
  assert.ok(!matesOf(game, c).includes(d));
  game.remove(matesOf(game, c)[0]);
  game.arrange(34000);
  checkGroups(game, 5);
});

test('match: the last one here is not waited for, and gets the next one who comes', () => {
  const game = begin(4);
  answer(game);
  const [a, ...others] = game.players;
  for (const p of others) Object.assign(p, { online: false, awayAt: -Infinity });
  game.arrange(100);
  assert.deepEqual(me(game, a).mates, []);
  assert.equal(game.allLocked, true);
  const late = game.add('Late', 'crunchy-sit');
  game.arrange(200);
  assert.deepEqual(matesOf(game, a), [late]);
  assert.deepEqual(matesOf(game, late), [a]);
  assert.equal(game.allLocked, false);
});

test('match: bots only match with bots, and can play it alone', () => {
  for (const [people, bots] of [[4, 3], [2, 2], [0, 5], [5, 1]]) {
    const game = begin(people, bots);
    answer(game);
    for (let round = 0; game.phase !== 'podium'; round++) {
      assert.ok(round < 3);
      for (const p of game.players) for (const mate of matesOf(game, p)) assert.equal(mate.bot, p.bot);
      for (const p of game.players) if (p.bot || !me(game, p).found) p.bot ? game.take(p, game.botAnswer(), 50) : find(game, p, 50);
      assert.equal(game.allLocked, true);
      game.reveal(100);
      game.next(200);
      game.arrange(200);
    }
  }
});

test('match: no pair twice with 4 to 100 people, and three rounds wherever there are enough', () => {
  for (const people of [4, 5, 6, 7, 8, 9, 10, 11, 25, 60, 99, 100]) {
    const game = begin(people);
    answer(game);
    const met = new Set();
    let played = 0;
    while (game.phase !== 'podium') {
      played++;
      checkGroups(game);
      assert.ok(game.players.filter(p => matesOf(game, p).length === 2).length === (people % 2 ? 3 : 0));
      for (const p of game.players) for (const mate of matesOf(game, p).filter(m => m.id > p.id)) {
        const pair = `${p.id}/${mate.id}`;
        assert.ok(!met.has(pair), `${people}: ${pair} twice`);
        met.add(pair);
      }
      for (const p of game.players) if (!me(game, p).found) find(game, p, game.started + 5);
      game.reveal(game.started + 10);
      const { number, rounds } = game.view();
      game.next(game.started + 20);
      game.arrange(game.started);
      assert.equal(number === rounds, game.phase === 'podium');
    }
    // Five people can't make a pair and a three again without anyone meeting twice.
    assert.equal(played, people === 5 ? 1 : 3, `${people} people`);
    const [first] = game.players;
    assert.equal(me(game, first).met.length >= played, true);
    game.replay();
    assert.equal(game.phase, 'lobby');
  }
});

test('match: pairing sixty people is quick, and as good as it can be where that is known', () => {
  const people = [...Array(60).keys()];
  // The best is known: everybody has one person they fit with far better than with the rest.
  const value = (a, b) => (a >> 1 === b >> 1 ? 50 : (a * 7 + b * 7) % 5);
  let asked = 0;
  const groups = pairUp(people, (a, b) => { asked++; return value(a, b); });
  assert.equal(asked, 60 * 59);
  assert.ok(groups.every(([a, b]) => a >> 1 === b >> 1));
  const three = pairUp([1, 2, 3, 4, 5], (a, b) => a + b === 9 ? 100 : 1);
  assert.deepEqual(three.map(g => g.length), [2, 3]);
  assert.ok(three.some(g => g.includes(4) && g.includes(5)));

  // The first round is worked out once, not once to see if it can be done and again to do it.
  const game = begin(20);
  for (const player of game.players) game.take(player, { answers: {} }, 5);
  let plans = 0;
  const { plan } = game;
  game.plan = () => { plans++; return plan.call(game); };
  game.reveal(10);
  assert.deepEqual([game.phase, plans], ['question', 1]);
});

test('match: people come and go all the time, and nobody is ever stuck alone', () => {
  for (let run = 0; run < 60; run++) {
    const game = begin(4 + random(40));
    answer(game);
    let now = 10;
    while (game.phase !== 'podium') {
      for (let i = 0; i < 80 && now < game.endsAt; i++) {
        now += random(3000);
        const p = game.players[random(game.players.length)];
        switch (random(6)) {
          case 0: p.online = false; break;
          case 1: Object.assign(p, { online: false, awayAt: -Infinity }); break;
          case 2: p.online = true; break;
          case 3: if (game.players.length > 4) game.remove(p); break;
          case 4: if (game.players.length < 60) game.add(`N${run}-${game.nextId}`, 'crunchy-sit'); break;
          case 5: if (now < game.endsAt && me(game, p).mates.length) find(game, p, now); break;
        }
        if (now >= game.endsAt) break;
        game.arrange(now);
        const here = game.players.filter(q => q.online);
        for (const q of here) assert.ok(me(game, q).found || me(game, q).mates.length || here.length === 1);
        const { found, of } = game.view().pairs;
        assert.ok(found <= of);
      }
      for (const p of game.players) p.online ||= random(2) === 1;
      game.reveal(now);
      game.view(game.players[0]);
      game.next(now += 10000);
      game.arrange(now);
    }
  }
});

test('match: many people coming in at once do not all end up in one group', () => {
  for (const drop of [true, false]) {
    const game = begin(drop ? 60 : 4);
    answer(game);
    if (drop) {
      for (const p of game.players) p.online = false;
      game.arrange(1000);
      game.arrange(12000);
    }
    for (let i = 0; i < 60; i++) {
      if (drop) game.players[i].online = true;
      else game.add(`N${i}`, 'crunchy-sit');
      game.arrange(13000 + i);
      if (i) checkGroups(game, 4);
    }
  }
});

test('match: on the server, leaving gives the other one a new match at once, and people outside get the page', { timeout: 8000 }, async t => {
  Object.assign(process.env, { PUBLIC_URL: 'https://party.example', PUBLIC_PORT: '0' });
  const server = createGameServer();
  delete process.env.PUBLIC_URL;
  delete process.env.PUBLIC_PORT;
  server.listen(0, '127.0.0.1');
  await once(server.outside, 'listening');
  const phones = [];
  t.after(() => { for (const { socket } of phones) socket.terminate(); server.close(); });
  for (const file of ['match.js', 'match.css']) {
    assert.equal((await fetch(`http://127.0.0.1:${server.outside.address().port}/${file}`)).status, 200, file);
  }
  const connect = async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/live`);
    const phone = { socket, send: (type, data) => socket.send(json({ type, ...data })) };
    phones.push(phone);
    socket.on('message', data => { const msg = JSON.parse(data); phone[msg.type] = msg; socket.emit('told'); });
    await once(socket, 'open');
    phone.until = async good => { while (!phone.state || !good(phone.state)) await once(socket, 'told'); return phone.state; };
    return phone;
  };
  const host = await connect();
  host.send('create');
  const { pin } = await host.until(() => true);
  const guests = [];
  for (let i = 0; i < 6; i++) {
    const guest = await connect();
    guest.send('join', { pin, name: `G${i}`, avatar: 'crunchy-sit' });
    await guest.until(s => s.me);
    guests.push(guest);
  }
  host.send('start', { mode: 'match' });
  for (const guest of guests) guest.send('survey', { turn: (await guest.until(s => s.phase === 'survey')).turn, answers: {} });
  for (const guest of guests) await guest.until(s => s.phase === 'question' && s.me.mates.length);
  const [a] = guests;
  const old = a.state.me.mates[0].id;
  const b = guests.find(g => g.state.me.id === old);
  b.send('leave');
  await once(b.socket, 'told');
  const before = Date.now();
  const { me } = await a.until(s => !s.me.mates.some(m => m.id === old));
  assert.ok(Date.now() - before < 1000);
  assert.deepEqual([me.mates.length, me.news], [2, 'moved']);
  b.send('resume', { pin, token: b.session.token });
  assert.ok((await b.until(s => s.phase === 'question' && s.me.mates.length)).me.mates[0].id);
});
