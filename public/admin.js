import { durations, lengths, packs } from './rules.js';

const $ = selector => document.querySelector(selector);
const saved = 'krahoot-admin';
const rows = new Map();
// Where each command was last used, so that a failure is shown there.
const places = {};
let slots = [];
const error = Object.assign(document.createElement('p'), { className: 'error' });
error.setAttribute('role', 'alert');
let key, state, socket, retry, deadline, refusedTurn, leaving = false;
let volumeTimer, volumeHeld = 0, loud = 0.3, listHeld = 0, listTimer, mainTimer;

function text(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function readHash() {
  key = location.hash.slice(1) || localStorage.getItem(saved);
}

function askForKey(message) {
  state = null;
  $('main').hidden = true;
  $('#connection').hidden = true;
  $('#key').hidden = false;
  text($('#key-error'), message);
}

function status(message, starting = false) {
  $('#connection').hidden = !message;
  $('#connection').classList.toggle('starting', starting);
  text($('#connection'), message);
}

function connect() {
  clearTimeout(retry);
  if (socket) {
    socket.onopen = socket.onclose = socket.onmessage = null;
    socket.close();
  }
  if (!key) return askForKey('');
  let accepted = false;
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/live`);
  socket.onopen = () => socket.send(JSON.stringify({ type: 'admin', key }));
  socket.onclose = () => {
    status('Not connected. Reconnecting...');
    retry = setTimeout(connect, 1200);
  };
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'admin') {
      if (!accepted) {
        accepted = true;
        localStorage.setItem(saved, key);
        $('#key').hidden = true;
        $('main').hidden = false;
        error.remove();
        status('');
      }
      state = msg;
      deadline = performance.now() + msg.endsAt - msg.now;
      render();
    } else if (msg.type === 'error') {
      if (accepted) return showError(msg.message, msg.do);
      socket.onclose = null;
      socket.close();
      askForKey(msg.message);
    }
  };
}

function showError(message, command) {
  const place = places[command];
  error.textContent = message;
  (place?.isConnected ? place : $('#main-action')).append(error);
  // A refused switch or slider goes back to what the server has.
  volumeHeld = 0;
  render();
}

function send(command, data, from) {
  error.remove();
  places[command] = from.closest('li, [data-errors]');
  if (command.endsWith('cast')) leaving = command === 'uncast';
  if (socket.readyState !== WebSocket.OPEN || !state) return showError('Not sent. Try again once it has reconnected.', command);
  socket.send(JSON.stringify({ type: 'admin', do: command, ...data }));
}

function nextStep() {
  switch (state.pin && state.phase) {
    case 'lobby': return ['start', 'Start'];
    case 'question': return ['reveal', 'End question'];
    case 'results': return ['next', state.number === state.rounds ? 'Show the podium' : 'Next question'];
    case 'podium': return ['again', 'Play again'];
    default: return ['create', 'Create game'];
  }
}

function render() {
  const { phase, players, tv } = state;
  const asking = phase === 'question' || phase === 'results';
  const people = `${state.size} ${state.size === 1 ? 'player' : 'players'}`;
  text($('#phase'), asking ? `Question ${state.number} of ${state.rounds}`
    : { lobby: 'Lobby', podium: 'Podium' }[phase] ?? 'No game running');
  $('#clock').hidden = phase !== 'question';
  $('#prompt').hidden = !asking;
  text($('#prompt'), state.prompt ?? '');
  renderRefused(asking);
  $('#status').hidden = !phase;
  $('#guest').hidden = state.adminRun !== false;
  text($('#status'), phase === 'question' ? `${state.locked} of ${state.size} answered`
    : phase === 'results' ? 'Showing the results' : phase === 'podium' ? `Game over, ${people}` : `${people} in`);
  $('#pin').hidden = !state.pin;
  text($('#pin dd'), state.pin ? `${state.pin.slice(0, 3)} ${state.pin.slice(3)}` : '');
  text($('#address dd'), new URL(state.link ?? state.home).host);
  $('#outside-line').hidden = typeof state.outside !== 'boolean';
  $('#outside').checked = state.outside === true;
  tick();

  const [step, label] = nextStep();
  const main = $('#main');
  if (main.dataset.step !== step) {
    // The button just changed by itself: don't let a tap meant for the old one through.
    clearTimeout(mainTimer);
    mainTimer = main.dataset.step && setTimeout(() => { mainTimer = 0; render(); }, 600);
    main.dataset.step = step;
  }
  text(main, label);
  main.disabled = !!mainTimer || (step === 'start' && !players.some(p => p.online));

  if (tv.volume) loud = tv.volume;
  if (performance.now() > volumeHeld) {
    $('#volume').value = Math.round(tv.volume * 100);
    showVolume();
  }

  text($('#tv-status'), tv.casting ? leaving ? 'Taking the game off the TV...' : 'Connecting. This can take half a minute.' : tv.connected ? 'Connected' : 'Not connected');
  if (!tv.connected) $('#tv').disarm?.();
  // While it asks "Sure?", leave it.
  if (!$('#tv').armedAt) text($('#tv'), tv.connected ? 'Take off TV' : 'Put on TV');
  $('#tv').disabled = tv.casting;
  text($('#banner-now'), tv.banner ? `Showing now: ${tv.banner}` : 'No message showing');
  $('#clear').disabled = !tv.banner;

  $('#game').hidden = !state.pin;
  $('#auto').checked = state.auto;
  $('#settings').hidden = $('#bot').hidden = phase !== 'lobby';
  $('#players').hidden = !state.pin;
  text($('#count'), String(state.size));
  $('#empty').hidden = players.length > 0;
  renderPlayers();
}

function tick() {
  if (state?.phase === 'question') text($('#clock'), String(Math.max(0, Math.ceil((deadline - performance.now()) / 1000))));
}

function showVolume() {
  const value = Number($('#volume').value);
  text($('#level'), `${value}%`);
  text($('#mute'), value ? 'Mute' : 'Unmute');
}

// Rows never move during a round, so Accept can't slip under a thumb: a row that is done with stays, dimmed,
// and a later answer may take its place.
function renderRefused(asking) {
  const list = $('#refused ol');
  if (refusedTurn !== state.turn || !asking) {
    refusedTurn = state.turn;
    slots = [];
    list.replaceChildren();
  }
  const groups = new Map();
  for (const { id, name, text } of (asking && state.refused) || []) {
    const same = text.trim().replace(/\s+/g, ' ').toLowerCase();
    const group = groups.get(same) ?? { id, text, names: [] };
    group.names.push(name);
    groups.set(same, group);
  }
  const now = performance.now();
  for (const slot of slots) {
    const group = groups.get(slot.same);
    if (!group && !slot.row.inert) slot.goneAt = now;
    slot.row.inert = !group;
    if (group) fillSlot(slot, group);
    groups.delete(slot.same);
  }
  for (const [same, group] of groups) {
    let slot = slots.find(s => s.row.inert && now - s.goneAt > 1500);
    if (!slot) {
      slot = { row: document.createElement('li') };
      slot.row.innerHTML = '<div><b></b><span></span></div><button>Accept</button>';
      slots.push(slot);
      list.append(slot.row);
    }
    slot.same = same;
    slot.row.inert = false;
    fillSlot(slot, group);
  }
  $('#refused').hidden = !asking;
  $('#refused').classList.toggle('none', !!state.unit);
  text($('#refused-count'), String(slots.filter(slot => !slot.row.inert).length));
}

function fillSlot({ row }, { id, text: answer, names }) {
  row.dataset.id = id;
  text(row.querySelector('b'), answer);
  text(row.querySelector('span'), names.join(', '));
  row.querySelector('button').setAttribute('aria-label', `Accept ${answer}`);
}

function newRow({ id, name }) {
  const row = document.createElement('li');
  row.dataset.id = id;
  row.innerHTML = `<div><span class="name"></span><span class="score"></span><span class="note"></span></div>
    <button data-by="-100">−100</button><button data-by="100">+100</button><button class="remove">Remove</button>`;
  row.querySelector('.name').textContent = name;
  for (const button of row.querySelectorAll('button')) button.setAttribute('aria-label', `${button.textContent}, ${name}`);
  rows.set(id, row);
  return row;
}

function renderPlayers() {
  const list = $('#list');
  // Rows keep their places just after a tap, so the next tap can't land on someone else.
  const wait = listHeld - performance.now();
  clearTimeout(listTimer);
  if (wait > 0) listTimer = setTimeout(renderPlayers, wait + 20);
  const ids = new Set(state.players.map(p => p.id));
  for (const [id, row] of rows) {
    row.inert = !ids.has(id);
    if (row.inert && wait <= 0) {
      row.remove();
      rows.delete(id);
    }
  }
  state.players.forEach((player, i) => {
    const row = rows.get(player.id) ?? (wait <= 0 && newRow(player));
    if (!row) return;
    text(row.querySelector('.score'), player.score.toLocaleString('en-US'));
    text(row.querySelector('.note'), !player.online ? 'Offline' : state.phase === 'question' && player.locked ? 'Answered' : player.bot ? 'Bot' : '');
    if (wait <= 0 && list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
  });
}

// The first tap turns the button into the question, the second does it.
function confirmed(button, question) {
  if (button.armedAt) {
    // A double tap is not an answer.
    if (performance.now() - button.armedAt < 400) return false;
    button.disarm();
    return true;
  }
  const label = button.textContent;
  const name = button.getAttribute('aria-label');
  button.armedAt = performance.now();
  button.textContent = question;
  if (name) button.setAttribute('aria-label', `${question} ${name}`);
  button.classList.add('armed');
  const timer = setTimeout(() => button.disarm(), 4000);
  button.disarm = () => {
    clearTimeout(timer);
    button.armedAt = 0;
    button.textContent = label;
    if (name) button.setAttribute('aria-label', name);
    button.classList.remove('armed');
  };
  return false;
}

function setVolume(value, from) {
  $('#volume').value = Math.round(value * 100);
  showVolume();
  volumeHeld = performance.now() + 1000;
  send('volume', { value }, from);
}

$('#main').addEventListener('click', event => {
  const step = event.target.dataset.step;
  const { pack, length, seconds } = Object.fromEntries(new FormData($('#settings')));
  send(step, step === 'start' ? { pack, length: Number(length), seconds: Number(seconds) }
    : step === 'reveal' || step === 'next' ? { turn: state.turn } : {}, event.target);
});
$('#refused').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) {
    const row = button.closest('li');
    send('accept', { id: Number(row.dataset.id), text: row.querySelector('b').textContent }, button);
  }
});
$('#volume').addEventListener('input', event => {
  showVolume();
  volumeHeld = performance.now() + 1000;
  volumeTimer ??= setTimeout(() => {
    volumeTimer = null;
    setVolume(event.target.value / 100, event.target);
  }, 120);
});
$('#mute').addEventListener('click', event => {
  const value = $('#volume').value / 100;
  if (value) loud = value;
  setVolume(value ? 0 : loud, event.target);
});
$('#tv').addEventListener('click', event => {
  if (!state.tv.connected) send('cast', {}, event.target);
  else if (confirmed(event.target, 'Sure?')) send('uncast', {}, event.target);
});
$('#banner-form').addEventListener('submit', event => {
  event.preventDefault();
  send('banner', { text: $('#banner').value.trim() }, event.target);
});
$('#clear').addEventListener('click', event => send('banner', { text: '' }, event.target));
$('#auto').addEventListener('change', event => send('auto', { on: event.target.checked }, event.target));
$('#outside').addEventListener('change', event => send('outside', { on: event.target.checked }, event.target));
$('#settings').addEventListener('submit', event => event.preventDefault());
$('#bot').addEventListener('click', event => send('addBot', {}, event.target));
$('#end').addEventListener('click', event => {
  if (confirmed(event.target, 'Tap again to end')) send('end', {}, event.target);
});
$('#list').addEventListener('pointerdown', () => { listHeld = performance.now() + 2000; });
$('#list').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  listHeld = performance.now() + 2000;
  const id = Number(button.closest('li').dataset.id);
  if (button.dataset.by) send('points', { id, by: Number(button.dataset.by) }, button);
  else if (confirmed(button, 'Sure?')) send('kick', { id }, button);
});
$('#key').addEventListener('submit', event => {
  event.preventDefault();
  // Either the key or the whole link works.
  key = $('#key-field').value.split('#').pop().trim();
  history.replaceState(null, '', `#${key}`);
  text($('#key-error'), '');
  connect();
});

function options(name, values, chosen) {
  $(`#settings [name=${name}]`).append(...values.map(value => new Option(value, value, value === chosen, value === chosen)));
}
options('pack', packs, packs[0]);
options('length', lengths, 10);
options('seconds', durations, 25);

// A phone that wakes up can hold a dead connection that still looks open, so make a new one.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && key && $('#key').hidden) connect();
});
addEventListener('online', () => {
  if (key && $('#key').hidden) connect();
});
addEventListener('hashchange', () => {
  readHash();
  connect();
});
setInterval(tick, 200);
readHash();
status('Connecting...', true);
connect();
