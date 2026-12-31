import * as ui from './views.js';
import { Sounds } from './music.js';
import { avatars, durations, packs } from './rules.js';

const $ = selector => document.querySelector(selector);
const stage = $('main');
const dialog = $('dialog');
const sounds = new Sounds();
const screens = { lobby: ui.lobby, question: ui.question, results: ui.results, podium: ui.podium };
const sessionKey = 'krahoot-session';
const params = new URLSearchParams(location.search);
const invite = params.get('pin');
// The TV only watches: it has no buttons, and shows whichever game the server puts on it.
const tv = params.has('tv');
const settings = { length: 10, seconds: durations[1], pack: packs[0] };
// Random, so that a party isn't forty of the same cat.
const draft = { name: '', avatar: avatars[Math.floor(Math.random() * avatars.length)] };
let game, shown, idleLink, socket, pendingPin = invite, joinPin, noticeTimer, deadline, navigation, newYear, retry, second, hadTv = false;

// Scanning the code again, or opening the page in a new tab, gives people their seat back.
if (invite !== null) {
  const { pin } = JSON.parse(localStorage.getItem(sessionKey) ?? '{}');
  if (pin !== invite) localStorage.removeItem(sessionKey);
  history.replaceState(null, '', location.pathname);
}

function notice(message) {
  const node = $('#notice');
  node.hidden = false;
  node.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { node.hidden = true; }, 3800);
}

function modal(contents) {
  dialog.innerHTML = ui.closeButton + contents;
  dialog.showModal();
}

function iconButton(action, label, icon) {
  const node = $(`.tools [data-action="${action}"]`);
  node.innerHTML = ui.icon(icon, 20);
  node.title = label;
  node.setAttribute('aria-label', label);
}

function tools() {
  iconButton('help', 'How to play', 'help');
  iconButton('sound', sounds.enabled ? 'Mute' : 'Play sound', sounds.enabled ? 'sound' : 'mute');
  const full = !!document.fullscreenElement;
  iconButton('fullscreen', full ? 'Exit full screen' : 'Full screen', full ? 'contract' : 'fullscreen');
  $('[data-action="fullscreen"]').hidden = !document.fullscreenEnabled;
  quieten();
}

function showNavigation(screen) {
  const html = ui.navigation(screen, game?.host, game?.host && !game.solo);
  // Replacing an unchanged button could swallow a tap on it.
  if (html !== navigation) $('#nav').innerHTML = navigation = html;
}

// One place makes sound, so twenty phones don't play it out of step: the TV, or the host if there is no TV.
function quieten() {
  sounds.muted = !tv && (game ? hadTv || !(game.host || game.solo) : !!joinPin);
  $('[data-action="sound"]').hidden = !window.AudioContext || sounds.quiet;
}

function show() {
  if (dialog.open) dialog.close();
  $('#notice').hidden = true;
  const screen = game?.phase ?? (joinPin ? 'profile' : 'home');
  document.body.dataset.screen = screen;
  showNavigation(screen);
  stage.classList.remove('still');
  stage.innerHTML = shown = game ? screens[screen](game, settings) : tv ? ui.waitingTv(idleLink) : joinPin ? ui.profile(joinPin, draft) : ui.home(location.protocol !== 'https:');
  if (tv) ui.fitRoster();
  quieten();
  window.scrollTo(0, 0);
  if (matchMedia('(pointer:fine)').matches) {
    $('#answer-form input, #profile-form input')?.focus({ preventScroll: true });
  }
}

function updateClock() {
  if (game?.phase !== 'question') return;
  const left = Math.max(0, deadline - performance.now());
  const timer = $('#timer');
  const shown = Math.ceil(left / 1000);
  if (shown !== second && shown > 0 && shown <= 5) sounds.play('tick');
  second = shown;
  timer.querySelector('b').textContent = shown;
  timer.style.setProperty('--remaining', `${left / (game.seconds * 10)}%`);
  timer.classList.toggle('hurry', left <= 5000);
}

// On the TV: time left while no game is on, then the whole screen for the last minute, game or not.
function updateNewYear() {
  if (!newYear) return;
  const left = newYear.at - performance.now();
  const node = $('#new-year');
  const full = left <= 60000 && left > -90000;
  node.hidden = !full && (game || left < 0 || left > 86400000);
  if (node.hidden) return;
  if (left > 0) node.textContent = full ? Math.ceil(left / 1000) : ui.timeLeft(left, newYear.year);
  else if (!node.querySelector('h1')) node.innerHTML = ui.happyNewYear(newYear.year);
  node.classList.toggle('full', full);
}

// The person running the game can put a message on the TV. The rest of the screen moves down for it.
function showBanner(text) {
  const node = $('#banner');
  if (node.textContent === text) return;
  node.textContent = text;
  node.hidden = !text;
  let size = 84;
  do node.style.fontSize = `${size}px`; while (node.scrollHeight > node.clientHeight && (size -= 4) > 20);
}

// Under the field of a number question.
function showReading() {
  const node = $('#reading');
  if (node) node.textContent = ui.reading($('#answer-form input').value, game.unit);
}

// Without the entrance or going back to the top.
function redraw() {
  const typing = $('#answer-form input');
  const focused = typing && typing === document.activeElement;
  stage.classList.add('still');
  stage.innerHTML = shown = screens[game.phase](game, settings);
  const field = typing && $('#answer-form input');
  if (!field) return;
  field.value = typing.value;
  showReading();
  if (focused) field.focus({ preventScroll: true });
}

function update(next) {
  const same = game?.pin === next.pin && game.phase === next.phase && game.turn === next.turn;
  const wasPlaying = !!game?.me;
  const hadAnswer = !!game?.me?.answer;
  // The admin switched between the public join link and the Wi-Fi one, or took over from this host.
  const changed = same && (game.link !== next.link || game.host !== next.host);
  game = next;
  hadTv ||= !!game.onTv;
  quieten();
  showNavigation(game.phase);
  if (!same && game.phase !== 'lobby') sounds.play(game.phase);
  else if (game.me?.answer && !hadAnswer) sounds.play('locked');
  if (!same || wasPlaying !== !!game.me) {
    show();
  } else if (changed) {
    if (dialog.open) dialog.close();
    redraw();
    if (tv) ui.fitRoster();
  } else if (game.phase === 'lobby') {
    $('.roster').innerHTML = ui.roster(game);
    $('#player-count').textContent = game.size;
    if (tv) ui.fitRoster();
    if (game.host) $('#settings button').disabled = !game.roster.some(p => p.online);
  } else if (game.phase === 'question') {
    // Don't replace a focused answer field when another player locks in.
    ui.updateRound(game);
  } else {
    // The admin changed the points or accepted an answer: show that in place, without the entrance again.
    if (screens[game.phase](game) !== shown) redraw();
  }
  if (game.phase === 'question') {
    deadline = performance.now() + game.endsAt - game.now;
    updateClock();
  }
  connectionStatus(game.hostOnline ? '' : 'Waiting for the host to reconnect...');
}

function goHome() {
  localStorage.removeItem(sessionKey);
  joinPin = null;
  game = null;
  hadTv = false;
  connectionStatus('');
  show();
}

function reportError({ action, message }) {
  if (action === 'resume') {
    const wasPlaying = !!game;
    goHome();
    if (pendingPin !== null) lookUpInvite();
    // A game left over from another day is nothing to report.
    if (!wasPlaying) return;
  }
  // A second tap on an answer that already counted.
  if (action === 'answer' && (game?.me?.answer || game?.me?.pick)) return;
  const form = action === 'answer' ? $('#answer-form') : action === 'lookup' ? $('#pin-form') : ['join', 'playToo'].includes(action) ? $('#profile-form') : null;
  if (form) {
    const error = form.querySelector('.error');
    error.hidden = false;
    error.textContent = message;
    form.querySelector('input').select();
  } else {
    notice(message);
  }
}

function send(type, data = {}) {
  if (socket.readyState !== WebSocket.OPEN) {
    notice('Still connecting. Please try again in a moment.');
    return;
  }
  socket.send(JSON.stringify({ type, ...data }));
}

function connectionStatus(text) {
  $('#connection').hidden = !text;
  $('#connection').textContent = text;
}

function lookUpInvite() {
  send('lookup', { pin: pendingPin });
  pendingPin = null;
}

function connect() {
  clearTimeout(retry);
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${protocol}://${location.host}/live`);
  socket.onopen = () => {
    const saved = localStorage.getItem(sessionKey);
    // They may have been missing only because the connection was.
    ui.missing.clear();
    if (tv) send('tv');
    else if (saved) send('resume', JSON.parse(saved));
    else if (pendingPin !== null) lookUpInvite();
    connectionStatus('');
  };
  socket.onclose = event => {
    if (event.code === 4000) return connectionStatus('This game is open in another tab. Reload to play here.');
    connectionStatus('Reconnecting to the game...');
    retry = setTimeout(connect, 1200);
  };
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.newYear) newYear = { year: msg.newYear.year, at: performance.now() + msg.newYear.at - msg.now };
    if (tv && 'banner' in msg) {
      sounds.volume = msg.volume;
      showBanner(msg.banner);
    }
    switch (msg.type) {
      case 'session':
        localStorage.setItem(sessionKey, JSON.stringify({ pin: msg.pin, token: msg.token }));
        break;
      case 'found':
        joinPin = msg.pin;
        show();
        break;
      case 'state':
        update(msg);
        break;
      case 'idle':
        idleLink = msg.link;
        goHome();
        break;
      case 'error':
        reportError(msg);
        break;
      case 'left':
        goHome();
        if (msg.message) notice(msg.message);
        break;
    }
  };
}

async function copyInvite() {
  const link = game.link;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(link);
      notice('Invite link copied');
      return;
    } catch (error) {
      if (error.name !== 'NotAllowedError') throw error;
    }
  }
  modal(`<h2 id="dialog-title">Copy invite link</h2><input type="text" aria-label="Invite link" readonly value="${ui.escapeText(link)}">`);
  dialog.querySelector('input').select();
}

document.addEventListener('input', event => {
  if (event.target.id === 'pin') event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6);
  if (event.target.name === 'name') draft.name = event.target.value;
  const error = event.target.form?.querySelector('.error');
  if (error) error.hidden = true;
  showReading();
});

// Tapping thousand, million or billion leaves the phone's keyboard as it is.
document.addEventListener('mousedown', event => {
  if (event.target.closest('[data-action=magnitude]')) event.preventDefault();
});

document.addEventListener('change', event => {
  if (event.target.name === 'avatar') {
    draft.avatar = event.target.value;
    // The host's dialog has none.
    if ($('.preview')) $('.preview').innerHTML = ui.avatar(draft.avatar, 'moving');
  }
  if (event.target.form?.id !== 'settings') return;
  const { name, value } = event.target;
  settings[name] = name === 'pack' ? value : Number(value);
});

// These events don't bubble, so catch them on the way down.
document.addEventListener('error', ({ target }) => {
  if (target.matches?.('.avatar img')) ui.replaceMissing(target);
}, true);

document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  switch (form.id) {
    case 'pin-form':
      if (data.pin.length !== 6) return reportError({ action: 'lookup', message: 'Enter a 6-digit game PIN.' });
      send('lookup', data);
      break;
    case 'profile-form':
      if (game?.host) send('playToo', data);
      else send('join', { ...data, pin: joinPin });
      break;
    case 'settings':
      send('start', settings);
      break;
    case 'answer-form':
      send('answer', { turn: game.turn, text: data.answer.trim() });
      break;
  }
});

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  const action = button?.dataset.action;
  switch (action) {
    case 'sound':
      sounds.toggle();
      tools();
      break;
    case 'fullscreen':
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        notice("This browser won't go full screen.");
      }
      break;
    case 'back': goHome(); break;
    case 'close': dialog.close(); break;
    case 'help': modal(ui.help()); break;
    case 'host': case 'solo': send('create', { solo: action === 'solo' }); break;
    case 'copy': await copyInvite(); break;
    case 'playToo':
      modal(ui.profile(game.pin, draft, true));
      dialog.querySelector(':checked').scrollIntoView({ block: 'center' });
      dialog.querySelector('input').focus();
      break;
    case 'exit':
      if (game.phase === 'podium') send('leave');
      else modal(ui.leavePrompt(game.host));
      break;
    case 'leave': case 'addBot': case 'watch': case 'again': send(action); break;
    case 'showOnTv':
      send(action);
      notice('Connecting to the TV. This can take half a minute.');
      break;
    case 'reveal': case 'next': send(action, { turn: game.turn }); break;
    case 'magnitude': {
      const field = $('#answer-form input');
      if (!/\d/.test(field.value)) return field.focus();
      field.value = `${field.value.replace(/[a-z\s]+$/i, '')} ${button.textContent}`;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      break;
    }
  }
});

// Browsers require a gesture before they will start an audio context.
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('[data-action="sound"]')) sounds.unlock();
});
document.addEventListener('keydown', () => sounds.unlock());
document.addEventListener('fullscreenchange', tools);
// A phone that wakes up can hold a dead connection that still looks open, so make a new one.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !game || tv || socket.readyState === WebSocket.CONNECTING) return;
  socket.onclose = socket.onmessage = null;
  socket.close();
  connect();
});
setInterval(() => {
  updateClock();
  updateNewYear();
}, 120);
tools();
if (tv) {
  document.body.classList.add('tv');
  // Laid out for 1280x720, which is what most TVs report. Scale it for the ones that don't.
  const fit = () => { document.documentElement.style.zoom = innerHeight / 720; };
  fit();
  document.documentElement.style.scrollbarGutter = 'auto';
  addEventListener('resize', fit);
  document.fonts.ready.then(ui.fitRoster);
  // Chromecasts let a page play sound without a tap. A TV's own browser may need one press of OK.
  if (!sounds.enabled) sounds.toggle();
  sounds.unlock();
}
show();
connect();
