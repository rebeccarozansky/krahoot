import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createGameServer, videoId } from '../server.js';

test('only YouTube links to one video give an id', () => {
  const id = 'ndBNcbSdlQk';
  for (const link of [
    `https://www.youtube.com/watch?v=${id}`, `https://www.youtube.com/watch?app=desktop&v=${id}&t=10s`,
    `http://m.youtube.com/watch?v=${id}`, `youtube.com/watch/?v=${id}`, `https://youtu.be/${id}?si=abc`, `youtu.be/${id}`,
    `https://www.youtube.com/live/${id}?feature=share`, `https://www.youtube.com/embed/${id}`, `  https://youtu.be/${id}/ `,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ]) assert.equal(videoId(link), id, link);
  for (const link of [
    '', ' ', null, undefined, 5, {}, id, 'https://example.com/watch?v=ndBNcbSdlQk', `https://youtube.com.example.com/watch?v=${id}`,
    `https://example.com/?u=youtube.com/watch?v=${id}`, `https://youtube.com@example.com/watch?v=${id}`, `javascript:alert("youtu.be/${id}")`,
    'https://www.youtube.com/@TimesSquareTSq/live', 'https://www.youtube.com/watch', 'https://youtu.be/short', `https://youtu.be/${id}x`,
    'https://youtu.be/"><script>a', `https://www.youtube.com/playlist?list=${id}`, 'http://', `https://youtu.be/${id}?${'a'.repeat(500)}`,
  ]) assert.throws(() => videoId(link), { name: 'Error', message: /YouTube/ }, String(link));
});

async function serve(t) {
  Object.assign(process.env, { ADMIN_KEY: 'secret', PUBLIC_URL: 'https://party.example.com', PUBLIC_PORT: '0' });
  const server = createGameServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  if (!server.outside.listening) await once(server.outside, 'listening');
  const sockets = [];
  t.after(() => {
    for (const key of ['ADMIN_KEY', 'PUBLIC_URL', 'PUBLIC_PORT']) delete process.env[key];
    sockets.forEach(socket => socket.terminate());
    server.close();
  });
  const connect = async (outside = false) => {
    const { port } = (outside ? server.outside : server).address();
    const socket = new WebSocket(`ws://127.0.0.1:${port}/live`);
    sockets.push(socket);
    const seen = [];
    const waiting = new Set();
    socket.on('message', data => {
      seen.push(JSON.parse(data));
      waiting.forEach(look => look());
    });
    await once(socket, 'open');
    return {
      seen,
      send: (type, data) => socket.send(JSON.stringify({ type, ...data })),
      // The first message like this that nobody has read yet.
      read: want => new Promise(resolve => {
        const look = () => {
          const at = seen.findIndex(message => !message.read && want(message));
          if (at < 0) return;
          waiting.delete(look);
          seen.slice(0, at + 1).forEach(message => { message.read = true; });
          resolve(seen[at]);
        };
        waiting.add(look);
        look();
      }),
    };
  };
  const admin = await connect();
  admin.send('admin', { key: 'secret' });
  await admin.read(m => m.type === 'admin');
  admin.send('admin', { do: 'create' });
  const { pin } = await admin.read(m => m.pin);
  const tv = await connect();
  tv.send('tv');
  await tv.read(m => m.stream);
  const stream = data => admin.send('admin', { do: 'stream', ...data });
  return { connect, admin, tv, pin, stream };
}
const error = m => m.type === 'error';

test('the stream goes to the TV and the admin, never to players', { timeout: 5000 }, async t => {
  const { connect, admin, tv, pin, stream } = await serve(t);
  const players = [await connect(), await connect(true)];
  for (const [i, player] of players.entries()) {
    player.send('join', { pin, name: `Guest ${i}`, avatar: 'crunchy-sit' });
    await player.read(m => m.me);
  }
  stream({ show: 'corner' });
  assert.match((await admin.read(error)).message, /link first/);
  stream({ url: 'https://example.com/ndBNcbSdlQk', show: 'corner' });
  assert.match((await admin.read(error)).message, /Only YouTube/);
  for (const bad of [{ show: 'huge' }, { show: null }, { sound: 'yes' }]) {
    stream(bad);
    assert.ok((await admin.read(error)).message);
  }
  stream({ url: 'https://youtu.be/ndBNcbSdlQk', show: 'corner' });
  assert.deepEqual((await tv.read(m => m.stream.id)).stream, { id: 'ndBNcbSdlQk', show: 'corner', sound: false });
  stream({ show: 'full', sound: true });
  assert.deepEqual((await tv.read(m => m.stream.show === 'full')).stream, { id: 'ndBNcbSdlQk', show: 'full', sound: true });
  // A new screen, like a TV that was cast to again, gets it too.
  const second = await connect();
  second.send('tv');
  assert.equal((await second.read(m => m.stream)).stream.show, 'full');
  admin.send('admin', { do: 'start', mode: 'classic', length: 3, seconds: 15 });
  for (const player of players) {
    await player.read(m => m.phase === 'question');
    assert.doesNotMatch(JSON.stringify(player.seen), /ndBNcbSdlQk|"stream"/);
  }
});

test('only the admin sets the stream, and only the TV reports about it', { timeout: 5000 }, async t => {
  const { connect, admin, tv, pin, stream } = await serve(t);
  stream({ url: 'https://youtu.be/ndBNcbSdlQk', show: 'corner', sound: true });
  await admin.read(m => m.tv?.stream.id);
  const url = 'https://youtu.be/AAAAAAAAAAA';
  const failure = { id: 'ndBNcbSdlQk', problem: 'offline' };
  for (const outside of [false, true]) {
    const player = await connect(outside);
    player.send('join', { pin, name: outside ? 'Out' : 'In', avatar: 'crunchy-sit' });
    await player.read(m => m.me);
    for (const [type, data] of [['admin', { do: 'stream', url, show: 'full' }], ['stream', { url, show: 'full' }], ['stream', failure]]) {
      player.send(type, data);
      assert.match((await player.read(error)).message, outside ? /only works on the Wi-Fi/ : /admin link|Only the host/);
    }
  }
  // Nothing they sent did anything, and neither does what the TV says about an earlier stream.
  tv.send('stream', { id: 'AAAAAAAAAAA', problem: 'offline' });
  tv.send('stream', { ...failure, problem: 'constructor' });
  tv.send('stream', { ...failure, problem: 'sound' });
  let now = (await admin.read(m => m.tv?.stream.problem)).tv.stream;
  assert.deepEqual([now.id, now.show, now.sound], ['ndBNcbSdlQk', 'corner', false]);
  assert.match(now.problem, /without/);
  tv.send('stream', failure);
  now = (await admin.read(m => m.tv?.stream.show === 'off')).tv.stream;
  assert.match(now.problem, /couldn't reach YouTube/);
  assert.equal((await tv.read(m => m.stream.id && m.stream.show === 'off')).stream.id, 'ndBNcbSdlQk');
  // Trying again clears it.
  stream({ show: 'corner' });
  assert.equal((await admin.read(m => m.tv?.stream.show === 'corner')).tv.stream.problem, '');
});

test("the TV loads YouTube's player again if only half of it came", async t => {
  const scripts = [];
  const reports = [];
  const node = { append() {}, replaceChildren() {} };
  const fakes = {
    window: globalThis,
    document: {
      querySelector: () => node, createElement: () => ({}), head: { append: script => scripts.push(script) },
      body: { classList: { toggle() {}, remove() {} } },
    },
  };
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { showStream } = await import('../public/stream.js');
  const show = () => showStream({ id: 'ndBNcbSdlQk', show: 'corner', sound: false }, 0.3, (...report) => reports.push(report));
  show();
  // The first script makes this, and then the second one doesn't come.
  globalThis.YT = { loading: 1, loaded: 0 };
  now = 26000;
  t.mock.timers.tick(1000);
  assert.deepEqual(reports, [['ndBNcbSdlQk', 'offline']]);
  show();
  assert.equal(scripts.length, 2);
  assert.ok(!globalThis.YT);
  showStream({ id: null, show: 'off', sound: false }, 0.3, () => {});
});
