import test from 'node:test';
import assert from 'node:assert/strict';
import { stayOpen } from '../public/receiver.js';

function page(t, userAgent) {
  const scripts = [], added = [], loads = [], started = [];
  const context = {
    addEventListener: (type, ready) => { context.ready = ready; },
    state: 'PLAYING', time: 100,
    getPlayerManager: () => ({ getPlayerState: () => context.state, getCurrentTimeSec: () => context.time, load: request => { loads.push(request); return Promise.reject(new Error('no')); } }),
    start: options => started.push(options),
  };
  const globals = {
    navigator: { userAgent },
    location: { origin: 'http://192.168.1.5:4317' },
    document: { createElement: tag => ({ tag }), head: { append: node => scripts.push(node) }, body: { append: node => added.push(node) } },
    window: {},
  };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => { if (before) Object.defineProperty(globalThis, name, before); else delete globalThis[name]; });
  }
  const framework = {
    CastReceiverContext: { getInstance: () => context },
    CastReceiverOptions: class {},
    messages: { LoadRequestData: class {}, MediaInformation: class {}, StreamType: { BUFFERED: 'BUFFERED' }, PlayerState: { PLAYING: 'PLAYING' } },
    system: { EventType: { READY: 'ready' } },
  };
  return { scripts, added, loads, started, context, framework };
}

test('only a Chromecast is asked to stay open, and nothing breaks if that fails', async t => {
  t.mock.method(console, 'error', () => {});
  const phone = page(t, 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0.0.0 Mobile');
  stayOpen();
  assert.equal(phone.scripts.length, 0);

  const tv = page(t, 'Mozilla/5.0 (X11; Linux armv7l) Chrome/90.0.4430.225 Safari/537.36 CrKey/1.56.500000');
  t.mock.timers.enable({ apis: ['setInterval'] });
  stayOpen();
  assert.equal(tv.scripts.length, 1);
  // Something else came instead of the library.
  tv.scripts[0].onload();
  assert.equal(tv.started.length, 0);

  window.cast = { framework: tv.framework };
  tv.scripts[0].onload();
  assert.equal(tv.started[0].disableIdleTimeout, true);
  assert.deepEqual(tv.added.map(node => node.tag), ['cast-media-player']);
  tv.context.ready();
  t.mock.timers.tick(240000);
  assert.equal(tv.loads.length, 1);
  // Almost over.
  tv.context.time = 1760;
  t.mock.timers.tick(20000);
  assert.equal(tv.loads.length, 2);
  // The TV paused it.
  tv.context.time = 0;
  tv.context.state = 'PAUSED';
  t.mock.timers.tick(20000);
  assert.equal(tv.loads.length, 3);
  // A video that doesn't load is no unhandled rejection either.
  await new Promise(setImmediate);
});
