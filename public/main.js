import * as ui from './views.js';
import { Soundtrack } from './music.js';

const $ = selector => document.querySelector(selector);
const stage = $('main');
const dialog = $('dialog');
const music = new Soundtrack();
const screens = { lobby: ui.lobby, question: ui.question, results: ui.results, podium: ui.podium };
const sessionKey = 'krahoot-session';
const invite = new URLSearchParams(location.search).get('pin');
const settings = { length: 5, seconds: 30 };
let game, socket, pendingPin = invite, joinPin, noticeTimer, deadline;

if (invite !== null) {
  sessionStorage.removeItem(sessionKey);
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
  iconButton('sound', music.enabled ? 'Mute music' : 'Play music', music.enabled ? 'sound' : 'mute');
  const full = !!document.fullscreenElement;
  iconButton('fullscreen', full ? 'Exit full screen' : 'Full screen', full ? 'contract' : 'fullscreen');
  $('[data-action="fullscreen"]').hidden = !document.fullscreenEnabled;
  $('[data-action="sound"]').hidden = !window.AudioContext;
}

function show() {
  if (dialog.open) dialog.close();
  $('#notice').hidden = true;
  const screen = game?.phase ?? (joinPin ? 'profile' : 'home');
  document.body.dataset.screen = screen;
  $('#nav').innerHTML = ui.navigation(screen, game?.host);
  stage.innerHTML = game ? screens[screen](game, settings) : joinPin ? ui.profile(joinPin) : ui.home();
  music.change(screen);
  window.scrollTo(0, 0);
  if (matchMedia('(pointer:fine)').matches) {
    $('#answer-form input, #profile-form input')?.focus({ preventScroll: true });
  }
}

function updateClock() {
  if (game?.phase !== 'question') return;
  const left = Math.max(0, deadline - performance.now());
  const timer = $('#timer');
  timer.querySelector('b').textContent = Math.ceil(left / 1000);
  timer.style.setProperty('--remaining', `${left / (game.seconds * 10)}%`);
  timer.classList.toggle('hurry', left <= 5000);
}

function update(next) {
  const same = game?.phase === next.phase && game.turn === next.turn;
  const wasPlaying = !!game?.me;
  game = next;
  if (!same || wasPlaying !== !!game.me) {
    show();
  } else if (game.phase === 'lobby') {
    $('.roster').innerHTML = ui.roster(game);
    $('#player-count').textContent = game.size;
    if (game.host) $('#settings button').disabled = !game.roster.some(p => p.online);
  } else if (game.phase === 'question') {
    // Don't replace a focused answer field when another player locks in.
    ui.updateRound(game);
  }
  if (game.phase === 'question') {
    deadline = performance.now() + game.endsAt - game.now;
    updateClock();
  }
  connectionStatus(game.hostOnline ? '' : 'Waiting for the host to reconnect...');
}

function goHome() {
  sessionStorage.removeItem(sessionKey);
  joinPin = null;
  game = null;
  connectionStatus('');
  show();
}

function reportError({ action, message }) {
  if (action === 'resume') goHome();
  const form = action === 'answer' ? $('#answer-form') : ['join', 'playToo'].includes(action) ? $('#profile-form') : null;
  if (form) {
    const error = form.querySelector('.error');
    error.hidden = false;
    error.textContent = message;
    form.querySelector('input').select();
  } else {
    notice(message);
    if (action === 'lookup') $('#pin')?.select();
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

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${protocol}://${location.host}/live`);
  socket.onopen = () => {
    const saved = sessionStorage.getItem(sessionKey);
    if (saved) send('resume', JSON.parse(saved));
    else if (pendingPin !== null) {
      send('lookup', { pin: pendingPin });
      pendingPin = null;
    }
    connectionStatus('');
  };
  socket.onclose = () => {
    connectionStatus('Reconnecting to the game...');
    setTimeout(connect, 1200);
  };
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    switch (msg.type) {
      case 'session':
        sessionStorage.setItem(sessionKey, JSON.stringify({ pin: msg.pin, token: msg.token }));
        break;
      case 'found':
        joinPin = msg.pin;
        show();
        break;
      case 'state':
        update(msg);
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
  const error = event.target.form?.querySelector('.error');
  if (error) error.hidden = true;
});

document.addEventListener('change', event => {
  if (event.target.form?.id === 'settings') settings[event.target.name] = Number(event.target.value);
});

document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  switch (form.id) {
    case 'pin-form':
      if (data.pin.length !== 6) {
        $('#pin').focus();
        return notice('Enter a 6-digit game PIN.');
      }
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
  const action = event.target.closest('button')?.dataset.action;
  switch (action) {
    case 'sound':
      music.toggle();
      tools();
      break;
    case 'fullscreen':
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch (error) {
        notice(`Full screen unavailable: ${error.message}`);
      }
      break;
    case 'back': goHome(); break;
    case 'close': dialog.close(); break;
    case 'help': modal(ui.help()); break;
    case 'host': case 'solo': send('create', { solo: action === 'solo' }); break;
    case 'copy': await copyInvite(); break;
    case 'playToo':
      modal(ui.profile(game.pin, true));
      dialog.querySelector('input').focus();
      break;
    case 'exit':
      if (game.phase === 'podium') send('leave');
      else modal(ui.leavePrompt(game.host));
      break;
    case 'leave': case 'addBot': case 'watch': case 'again': send(action); break;
    case 'reveal': case 'next': send(action, { turn: game.turn }); break;
  }
});

// Browsers require a gesture before they will start an audio context.
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('[data-action="sound"]')) music.unlock();
});
document.addEventListener('keydown', () => music.unlock());
document.addEventListener('fullscreenchange', tools);
setInterval(updateClock, 120);
tools();
show();
connect();
