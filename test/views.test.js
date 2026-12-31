import test from 'node:test';
import assert from 'node:assert/strict';

// Just enough of a browser to run main.js and admin.js: any element exists, and does nothing.
function element() {
  const classes = new Set();
  return {
    innerHTML: '', textContent: '', value: '', hidden: false, dataset: {}, attributes: [], childNodes: [], children: [], classes,
    style: { setProperty() {} },
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, on) => on ? classes.add(c) : classes.delete(c) },
    get firstElementChild() { return element(); },
    querySelector: element, querySelectorAll: () => [], closest: () => null, addEventListener() {}, setAttribute() {}, append() {},
    appendChild: child => child, insertBefore() {}, replaceChildren() {}, remove() {}, showModal() {}, close() {}, focus() {}, select() {}, animate() {},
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
