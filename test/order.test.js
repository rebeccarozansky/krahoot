import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, RuleError } from '../game.js';
import { startGame } from '../modes.js';
import { order } from '../order.js';

function begin(people, { length = 3, seconds = 25 } = {}) {
  const lobby = new Game();
  for (let i = 0; i < people; i++) lobby.add(`P${i}`, 'crunchy-sit');
  const game = startGame(lobby, { mode: 'order', length, seconds }, 0);
  return { game, players: [...game.players] };
}
const swap = ([a, b, c, d]) => [b, a, c, d];

test('order: thirty rounds, each with four things clearly apart, and sources', () => {
  assert.equal(order.length, 30);
  assert.ok(order.filter(r => r.topic === 'North Carolina').length >= 6);
  assert.equal(new Set(order.map(r => r.prompt)).size, 30);
  const texts = order.flatMap(r => r.items.map(item => item.text.toLowerCase()));
  assert.equal(new Set(texts).size, 120);
  for (const { topic, prompt, from, to, items, source } of order) {
    assert.ok(topic && from && to && prompt.length <= 85, prompt);
    assert.equal(items.length, 4, prompt);
    for (const { text, value, shown } of items) assert.ok(text.length < 26 && Number.isFinite(value) && shown && shown.length <= 14, text);
    const steps = items.slice(1).map((item, i) => Math.sign(item.value - items[i].value));
    assert.ok(steps[0] && steps.every(step => step === steps[0]), prompt);
    assert.ok(source.length && source.every(url => /^https:\/\/\S+$/.test(url)), prompt);
  }
});

test('order: points for places, speed only with all four, and double at the end', () => {
  const { game, players: [a, b, c, d, e] } = begin(5);
  const totals = [0, 0, 0, 0, 0];
  for (const times of [1, 1, 2]) {
    const { right } = game.question;
    const at = game.started;
    assert.notDeepEqual(right, [0, 1, 2, 3]);
    game.take(a, { order: right }, at);
    game.take(b, { order: right }, at + 12500);
    game.take(c, { order: swap(right) }, at + 1);
    game.take(d, { order: [right[0], null, null, null] }, at + 24999);
    game.reveal();
    const view = game.view(a);
    assert.deepEqual([view.answered, view.perfect, view.double], [4, 2, times === 2]);
    assert.deepEqual([view.me.pick.points, view.me.pick.bonus], [1200 * times, 200 * times]);
    [1200, 1100, 500, 250, 0].forEach((points, i) => { totals[i] += points * times; });
    assert.deepEqual([a, b, c, d, e].map(p => p.score), totals);
    game.next(at + 40000);
  }
  assert.equal(game.phase, 'podium');
  assert.deepEqual(game.view().leaders.map(p => p.name), ['P0', 'P1', 'P2', 'P3', 'P4']);
});

test('order: the right order and the values stay secret until the reveal', () => {
  for (let i = 0; i < 40; i++) {
    const { game, players: [a] } = begin(2);
    game.take(a, { order: [2, 0, 3, 1] }, 5);
    const { items } = order.find(r => r.prompt === game.question.prompt);
    for (const view of [game.view(), ...game.players.map(p => game.view(p))]) {
      for (const field of ['right', 'shown', 'perfect', 'answered', 'items']) assert.ok(!(field in view), field);
      const sent = JSON.stringify(view);
      for (const { shown } of items) assert.ok(!sent.includes(`"${shown}"`), shown);
      assert.notDeepEqual(view.options, items.map(item => item.text));
    }
    assert.deepEqual(game.view(a).me.order, [2, 0, 3, 1]);
    assert.equal(game.view(game.players[1]).me.order, undefined);
    game.reveal();
    const { right, options, shown } = game.view();
    assert.deepEqual(right.map(item => options[item]), items.map(item => item.text));
    assert.deepEqual(shown, items.map(item => item.shown));
  }
});

test('order: only an order of these four counts, once, in time', () => {
  const { game, players: [a] } = begin(1);
  const bad = [undefined, null, 'abcd', {}, [], [0, 1, 2], [0, 1, 2, 3, null], [0, 1, 2, 2], [0, 1, 2, 4], [-1, 0, 1, 2], [0, 1, 2, '3'], [0.5, 1, 2, 3],
    [null, null, null, null], [0, 1, 2, undefined], [[0], 1, 2, 3], { length: 4 }];
  for (const places of bad) assert.throws(() => game.take(a, { order: places }, 5), RuleError, JSON.stringify(places));
  assert.throws(() => game.take(undefined, { order: [0, 1, 2, 3] }, 5), /Only one/);
  assert.throws(() => game.take(a, { order: [0, 1, 2, 3] }, 25000), /Time is up/);
  game.take(a, { order: [0, 1, 2, 3] }, 5);
  assert.throws(() => game.take(a, { order: [3, 1, 2, 0] }, 6), /Only one/);
});

test('order: bots give orders that count, and ten rounds are ten different ones', () => {
  const { game, players } = begin(3, { length: 10 });
  assert.equal(new Set(game.deck.map(q => q.prompt)).size, 10);
  while (game.phase !== 'podium') {
    for (const p of players) game.take(p, game.botAnswer(), game.started + 9);
    game.reveal();
    game.next(0);
  }
});

test('order: a half-made order survives a reload, and a tap takes one out of its place', async t => {
  const kept = new Map();
  globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) };
  t.after(() => { delete globalThis.localStorage; });
  const state = { mode: 'order', phase: 'question', pin: '123456', turn: 4, options: ['a', 'b', 'c', 'd'], me: { id: 7 } };
  const before = await import('../public/order.js');
  before.recall(state);
  assert.equal(before.lock(state), false);
  for (const item of [2, 0, 3, 2, 1]) assert.ok(before.place(state, item));
  assert.deepEqual(before.places(), [1, 0, 3, null]);
  const after = await import('../public/order.js?reloaded');
  after.recall(state);
  assert.deepEqual(after.places(), [1, 0, 3, null]);
  assert.ok(after.lock(state) && after.unheard(state) && !after.place(state, 2));
  after.recall({ ...state, turn: 5 });
  assert.deepEqual(after.places(), [null, null, null, null]);
});
