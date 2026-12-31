import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

// Just enough of a browser to run main.js and admin.js: any element exists, and does nothing.
function element() {
  const classes = new Set();
  return {
    innerHTML: '', textContent: '', value: '', hidden: false, dataset: {}, attributes: [], childNodes: [], children: [], classes,
    style: { setProperty() {} },
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, on) => on ? classes.add(c) : classes.delete(c) },
    get firstElementChild() { return element(); },
    querySelector: element, querySelectorAll: () => [], closest: () => null, addEventListener() {}, setAttribute() {}, append() {},
    appendChild: child => child, insertBefore() {}, replaceChildren() {}, remove() {}, showModal() {}, close() {}, focus() {}, select() {}, animate: () => ({ cancel() {} }), cloneNode: element,
  };
}

let pages = 0;
async function open(t, file, { session, draft } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const nodes = { '#modes :checked': Object.assign(element(), { value: 'classic' }) };
  const heard = {};
  const sockets = [];
  const storage = entries => {
    const kept = new Map(Object.entries(entries).filter(([, value]) => value));
    return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) };
  };
  class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor() { sockets.push(this); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; }
  }
  const fakes = {
    window: globalThis, WebSocket: Socket, Node: { TEXT_NODE: 3 }, Option: class {}, matchMedia: () => ({ matches: false }), scrollTo() {},
    addEventListener() {}, location: { search: '', hash: '#key', protocol: 'http:', host: 'a.b', pathname: '/' },
    localStorage: storage({ 'krahoot-session': session && JSON.stringify(session) }),
    sessionStorage: storage({ 'krahoot-survey': draft && JSON.stringify(draft) }),
    document: {
      body: element(), documentElement: element(), fonts: { ready: Promise.resolve() }, hidden: false,
      querySelector: selector => nodes[selector] ??= element(), querySelectorAll: () => [], createElement: element,
      addEventListener: (type, listener) => { heard[type] = listener; },
    },
  };
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  await import(`../public/${file}?${++pages}`);
  const page = {
    nodes, sockets,
    get socket() { return sockets.at(-1); },
    connected() { page.socket.readyState = 1; page.socket.onopen(); },
    get: message => page.socket.onmessage({ data: JSON.stringify(message) }),
    submit: id => heard.submit({ preventDefault() {}, target: { id, reset() {} } }),
    click: action => heard.click({ target: { closest: () => ({ dataset: { action } }) } }),
  };
  page.connected();
  return page;
}

const surveying = me => ({
  type: 'state', mode: 'room', phase: 'survey', pin: '123456', turn: 1, size: 3, locked: 0, seconds: 60, now: 0, endsAt: 60000, hostOnline: true,
  survey: [{ id: 'age', prompt: 'How old are you?', kind: 'number', unit: 'years', min: 1, max: 120 }],
  me: { name: 'Bob', avatar: 'crunchy-sit', surveyed: false, ...me },
});
const session = { pin: '123456', token: 'x' };

test('"Is this you?", No and Back lead to the title screen, not to a seat this phone does not have', async t => {
  const page = await open(t, 'main.js');
  page.get({ type: 'found', pin: '123456' });
  page.get({ type: 'seatTaken', name: 'Bob', avatar: 'crunchy-sit', score: 0 });
  await page.click('notMe');
  await page.click('back');
  assert.match(page.nodes.main.innerHTML, /pin-form/);
});

test('Rejoin works out that another tab gave the seat up', async t => {
  const page = await open(t, 'main.js', { session: { ...session, left: true } });
  page.get({ type: 'seat', pin: '123456', name: 'Bob', avatar: 'crunchy-sit', score: 0 });
  localStorage.removeItem('krahoot-session');
  await page.click('rejoin');
  assert.equal(page.socket.sent.at(-1).type, 'resume');
  page.get({ type: 'error', action: 'resume', message: 'This game has ended.' });
  assert.match(page.nodes.main.innerHTML, /pin-form/);
});

test('"Join as someone else" without a connection goes on once there is one', async t => {
  const page = await open(t, 'main.js', { session: { ...session, left: true } });
  page.get({ type: 'seat', pin: '123456', name: 'Bob', avatar: 'crunchy-sit', score: 0 });
  page.socket.readyState = 3;
  await page.click('someoneElse');
  page.socket.onclose({ code: 1006 });
  t.mock.timers.tick(2000);
  page.connected();
  assert.deepEqual(page.socket.sent, [{ type: 'lookup', pin: '123456' }]);
});

test('joining over a connection that is dead but looks open goes through on the next one', async t => {
  const page = await open(t, 'main.js');
  page.get({ type: 'found', pin: '123456' });
  globalThis.FormData = class { *[Symbol.iterator]() { yield ['name', 'Bob']; } };
  page.submit('profile-form');
  t.mock.timers.tick(4100);
  assert.equal(page.sockets.length, 2);
  page.connected();
  assert.deepEqual(page.socket.sent, [{ type: 'join', name: 'Bob', pin: '123456' }]);
});

test('someone whose seat was taken on another device can join with another name', async t => {
  const page = await open(t, 'main.js', { session });
  page.get({ type: 'error', action: 'resume', message: 'In use on another device.', taken: true });
  assert.deepEqual(page.socket.sent.at(-1), { type: 'lookup', pin: '123456' });
  page.get({ type: 'found', pin: '123456' });
  assert.match(page.nodes.main.innerHTML, /profile-form/);
});

test('no page script has a lookbehind, which stops the page from loading before iOS 16.4', async () => {
  for (const file of await readdir(new URL('../public/', import.meta.url))) {
    if (file.endsWith('.js')) assert.doesNotMatch(await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8'), /\(\?<[=!]/, file);
  }
});

test('the survey can be answered after a reload', async t => {
  // `at` is from a page that had been open for longer than this one.
  const draft = { key: '123456/1/7', step: 0, answers: {}, text: '', done: false, at: 1e9 };
  const page = await open(t, 'main.js', { session, draft });
  page.get(surveying({ id: 7 }));
  await page.click('skip');
  assert.deepEqual(page.socket.sent.at(-1), { type: 'survey', turn: 1, answers: { age: null } });
});

test('someone else on the same phone gets the survey too', async t => {
  const page = await open(t, 'main.js');
  page.get(surveying({ id: 7, surveyed: true }));
  page.get({ type: 'left', rejoin: true });
  await page.click('someoneElse');
  page.get({ type: 'found', pin: '123456' });
  page.get(surveying({ id: 8, name: 'Ann' }));
  await page.click('skip');
  assert.equal(page.socket.sent.at(-1).type, 'survey');
});

test('the admin has no points buttons where the server refuses points', async t => {
  const page = await open(t, 'admin.js');
  const state = {
    type: 'admin', adminRun: true, pin: '123456', link: 'http://a.b/?pin=123456', home: 'http://a.b', phase: 'lobby', turn: 3, size: 0, players: [], refused: [],
    auto: true, outside: null, tv: { volume: .3, banner: '', stream: { id: null, show: 'off', sound: false, problem: '' } },
  };
  page.get({ ...state, mode: 'last' });
  assert.ok(page.nodes['#list'].classes.has('pointless'));
  page.get({ ...state, mode: 'teams' });
  assert.ok(!page.nodes['#list'].classes.has('pointless'));
});

// Most Chromecasts run Chrome 90. One rule or call it doesn't know, and the TV shows a broken screen or none.
test('the TV page uses nothing newer than Chrome 90', async () => {
  const read = file => readFile(new URL(`../public/${file}`, import.meta.url), 'utf8');
  for (const file of ['main.js', 'views.js', 'order.js', 'match.js', 'stream.js', 'music.js', 'rules.js']) {
    assert.doesNotMatch(await read(file), /Object\.hasOwn\(|Object\.groupBy|structuredClone|\.(at|findLast|toSorted|toReversed|toSpliced|with)\(|static \{/, file);
  }
  const css = async file => (await read(file)).replace(/\/\*[^]*?\*\//g, '');
  const rules = text => text.match(/[^{}]+(?=\{)/g);
  const forTv = rules(await css('style.css')).filter(rule => /\.tv\b|\.with-|\.stream-full/.test(rule.replaceAll(':not(.tv)', '')));
  // In a game's own file every rule can matter to the TV, except the ones for small screens and for the host's lobby.
  for (const file of ['order.css', 'match.css']) {
    const text = await css(file);
    assert.doesNotMatch(text, /\d[dsl]v[hw]\b|@layer|@container|color-mix|[{;\s](translate|scale|rotate|accent-color):/, file);
    const own = rules(text.replace(/@media \(max-[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '')).filter(rule => !rule.includes('.settings'));
    assert.ok(own.length > 50, file);
    forTv.push(...own);
  }
  assert.ok(forTv.length > 200);
  assert.deepEqual(forTv.filter(rule => /:has\(/.test(rule)), []);
});

const finding = me => ({
  type: 'state', mode: 'match', phase: 'question', pin: '123456', turn: 2, size: 4, number: 1, rounds: 3, seconds: 150, now: 0, endsAt: 150000, hostOnline: true,
  pairs: { found: 0, of: 2 }, latest: [],
  me: { id: 7, name: 'Bob', avatar: 'crunchy-sit', score: 0, code: '11', triesLeft: 3, pausedUntil: 0, mates: [{ name: 'Ann', avatar: 'crunchy-sit', common: [] }], ...me },
});
for (const [what, triesLeft, times] of [['a wrong code that got there is not sent again, which would cost a try', 2, 0], ['a code that got lost is sent again', 3, 1]]) {
  test(what, async t => {
    const page = await open(t, 'main.js', { session });
    page.get(finding());
    globalThis.FormData = class { *[Symbol.iterator]() { yield ['answer', '22']; } };
    page.submit('answer-form');
    t.mock.timers.tick(4100);
    page.connected();
    page.get(finding({ triesLeft }));
    assert.equal(page.socket.sent.filter(message => message.type === 'answer').length, times);
  });
}

test('a clock over a minute shows minutes', async () => {
  const { clock } = await import('../public/rules.js');
  assert.deepEqual([150, 61, 60, 9].map(clock), ['2:30', '1:01', '60', '9']);
});
