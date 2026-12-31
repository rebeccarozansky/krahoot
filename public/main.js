import * as ui from './views.js';
import * as order from './order.js';
import { Sounds } from './music.js';
import * as match from './match.js';
import { avatars, clock, durations, packs, parseNumber } from './rules.js';

const $ = selector => document.querySelector(selector);
const stage = $('main');
const dialog = $('dialog');
const sounds = new Sounds();
const screens = { lobby: ui.lobby, survey: ui.survey, question: ui.question, results: ui.results, podium: ui.podium };
const sessionKey = 'krahoot-session';
const params = new URLSearchParams(location.search);
const invite = params.get('pin');
// The TV only watches: it has no buttons, and shows whichever game the server puts on it.
const tv = params.has('tv');
const settings = { mode: 'classic', length: 10, seconds: durations[1], pack: packs[0] };
// Random, so that a party isn't forty of the same cat.
const draft = { name: '', avatar: avatars[Math.floor(Math.random() * avatars.length)] };
let game, shown, idleLink, socket, pendingPin = invite, joinPin, noticeTimer, deadline, navigation, retry, second, hadTv = false;
// What this phone sent, or is about to, until the server says it has it: the answers of the survey, and a choice.
let secret, picked, reconnected;
const surveyKey = 'krahoot-survey';
// The seat someone pressed Leave on and can have back, and whether they were asked if they meant it.
let seat, asking, connectedAt = 0, heardAt = 0;
// The last thing sent, until the server says anything at all. And why this phone lost its seat, for the next screen.
let unheard, unheardTimer, lostSeat;

// Scanning the code again, or opening the page in a new tab, gives people their seat back.
if (invite !== null) {
  const { pin } = JSON.parse(localStorage.getItem(sessionKey) ?? '{}');
  if (pin !== invite) localStorage.removeItem(sessionKey);
}

// Until they are in, the PIN stays in the address: phones reload pages that were in the background for a while.
function useInvite() {
  pendingPin = null;
  if (invite !== null && location.search) history.replaceState(null, '', location.pathname);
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
  const html = asking ? ui.leaveQuestion() : ui.navigation(screen, game?.host, game?.host && !game.solo);
  document.body.classList.toggle('asking', !!asking);
  // Replacing an unchanged button could swallow a tap on it.
  if (html !== navigation) $('#nav').innerHTML = navigation = html;
}

// One place makes sound, so twenty phones don't play it out of step: the TV, or the host if there is no TV.
function quieten() {
  sounds.muted = !tv && (game ? hadTv || !(game.host || game.solo) : !!joinPin);
  $('[data-action="sound"]').hidden = !window.AudioContext || sounds.quiet;
}

function stopAsking() {
  clearTimeout(asking);
  asking = null;
}

function show() {
  if (dialog.open) dialog.close();
  stopAsking();
  $('#notice').hidden = true;
  const screen = game?.phase ?? (joinPin ? 'profile' : 'home');
  document.body.dataset.screen = screen;
  showNavigation(screen);
  stage.classList.remove('still');
  stage.innerHTML = shown = game ? screens[screen](game, settings) : tv ? ui.waitingTv(idleLink) : joinPin ? ui.profile(joinPin, draft) : seat ? ui.rejoin(seat) : ui.home(location.protocol !== 'https:');
  if (tv) ui.fitRoster();
  quieten();
  window.scrollTo(0, 0);
  if (matchMedia('(pointer:fine)').matches) {
    $('#answer-form input, #profile-form input, #survey-form input')?.focus({ preventScroll: true });
  }
}

// The color that runs out is one long animation, which the browser moves by itself. Without motion it goes by --remaining.
let drained;
function drain(timer, left) {
  if (drained?.timer === timer && drained.deadline === deadline || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  drained?.bar.cancel();
  const duration = game.seconds * 1000;
  const bar = timer.animate([{ transform: 'none' }, { transform: 'translateX(-100%)' }], { duration, fill: 'both', pseudoElement: '::after' });
  bar.currentTime = duration - left;
  drained = { timer, deadline, bar };
}

function updateClock() {
  if (!['question', 'survey'].includes(game?.phase)) {
    // Left running without anything to show, it would still wake the page for every frame.
    drained?.bar.cancel();
    drained = null;
    return;
  }
  const left = Math.max(0, deadline - performance.now());
  const timer = $('#timer');
  const shown = Math.ceil(left / 1000);
  if (shown !== second && shown > 0 && shown <= 5) sounds.play('tick');
  second = shown;
  const digits = timer.querySelector('b');
  // Only when it changes: this runs eight times a second, and a TV is slow.
  if (digits.textContent !== clock(shown)) {
    digits.textContent = clock(shown);
    timer.style.setProperty('--remaining', `${left / (game.seconds * 10)}%`);
  }
  drain(timer, left);
  timer.classList.toggle('hurry', left <= 5000);
  if (game.mode === 'match') match.tick(game, left);
  // Better half a survey than none.
  if (left < 1500 && game.draft && !game.draft.done) finishSurvey();
  if (left < 1500) lockOrder();
}

// The person running the game can put a message on the TV. The rest of the screen moves down for it.
function showBanner(text) {
  const node = $('#banner');
  if (node.textContent === text) return;
  node.textContent = text;
  node.hidden = !text;
  document.body.classList.toggle('with-banner', !!text);
  let size = 84;
  do node.style.fontSize = `${size}px`; while (node.scrollHeight > node.clientHeight && (size -= 4) > 20);
}

// Under the field of a number question.
function showReading() {
  const node = $('#reading');
  if (node) node.textContent = ui.reading($('#answer-form input').value, game.unit);
}

function showStart() {
  const note = ui.missingPlayers(game, settings.mode);
  $('#start-note').textContent = note;
  $('#settings button').disabled = !!note;
}

// Without the entrance or going back to the top.
function redraw() {
  const typing = $('#answer-form input');
  const focused = typing && typing === document.activeElement;
  stage.classList.add('still');
  stage.innerHTML = shown = screens[game.phase](game, settings);
  if (tv) ui.fitRoster();
  const field = typing && $('#answer-form input');
  if (!field) return;
  field.value = typing.value;
  showReading();
  if (focused) field.focus({ preventScroll: true });
}

// Changes only what differs, so a button under someone's finger stays the same button.
function morph(node, next) {
  if (node.nodeName !== next.nodeName) return node.replaceWith(next);
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.data !== next.data) node.data = next.data;
    return;
  }
  for (const { name } of [...node.attributes]) if (!next.hasAttribute(name)) node.removeAttribute(name);
  for (const { name, value } of next.attributes) if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  const [old, children] = [[...node.childNodes], [...next.childNodes]];
  old.slice(children.length).forEach(child => child.remove());
  children.forEach((child, i) => old[i] ? morph(old[i], child) : node.append(child));
}

function repaint() {
  const next = document.createElement('main');
  next.innerHTML = shown = screens[game.phase](game, settings);
  morph(stage.firstElementChild, next.firstElementChild);
  updateClock();
}

// Adds what this phone knows and the server doesn't yet.
function recall(state) {
  order.recall(state);
  if (state.phase === 'survey' && state.me) {
    // With who they are: someone else can take over this phone in the middle of it.
    const key = `${state.pin}/${state.turn}/${state.me.id}`;
    if (secret?.key !== key) {
      const saved = JSON.parse(sessionStorage.getItem(surveyKey) ?? '{}');
      // The clock behind `at` started again with the page.
      secret = saved.key === key ? { ...saved, at: undefined } : { key, step: 0, answers: {}, text: '', done: false };
    }
    if (state.me.surveyed) secret.done = true;
    state.draft = secret;
  } else {
    secret = null;
    sessionStorage.removeItem(surveyKey);
  }
  if (picked && (state.phase !== 'question' || state.turn !== picked.turn || !state.me || state.me.choice === picked.choice)) picked = null;
  if (picked) {
    picked.before = state.me.choice;
    state.me.choice = picked.choice;
  }
}

function sendChoice() {
  const sent = picked;
  // Without a connection it goes out as soon as there is one. No word back means that this one is dead.
  if (socket.readyState !== WebSocket.OPEN) return;
  send('answer', { turn: sent.turn, choice: sent.choice });
  setTimeout(() => { if (picked === sent) wake(); }, 4000);
}

// Put it in order: what is there so far, even if the time ran out before all four were.
function lockOrder() {
  if (!order.lock(game)) return;
  sounds.play('locked');
  repaint();
  sendOrder();
}

function sendOrder() {
  if (socket.readyState !== WebSocket.OPEN) return;
  const { turn } = game;
  send('answer', { turn, order: order.places() });
  setTimeout(() => { if (game?.turn === turn && order.unheard(game)) wake(); }, 4000);
}

function sendSurvey() {
  const sent = secret;
  if (socket.readyState !== WebSocket.OPEN) return;
  send('survey', { turn: game.turn, answers: sent.answers });
  setTimeout(() => { if (secret === sent && !game?.me?.surveyed) wake(); }, 4000);
}

function vote(choice) {
  // A true or false answer is final.
  if (game.phase !== 'question' || game.me.choice === choice || game.mode === 'last' && game.me.choice != null) return;
  picked = { turn: game.turn, choice, before: game.me.choice };
  game.me.choice = choice;
  sounds.play('locked');
  repaint();
  sendChoice();
}

function showSurvey() {
  sessionStorage.setItem(surveyKey, JSON.stringify(secret));
  repaint();
  const field = $('#survey-form input');
  if (!field) return;
  field.value = secret.text;
  field.focus({ preventScroll: true });
}

function surveyNumber() {
  const { min, max } = game.survey[secret.step];
  const value = parseNumber(secret.text);
  return value >= min && value <= max ? value : undefined;
}

function answerSurvey(value) {
  // The second half of a double tap would answer the next one too.
  if (secret.done || performance.now() - secret.at < 300) return;
  secret.answers[game.survey[secret.step].id] = value;
  if (secret.step === game.survey.length - 1) finishSurvey();
  else moveSurvey(1);
}

function moveSurvey(by) {
  const { id, kind } = game.survey[secret.step += by];
  Object.assign(secret, { at: performance.now(), error: '', text: kind === 'number' ? String(secret.answers[id] ?? '') : '' });
  showSurvey();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('.survey-item').animate([{ transform: `translateX(${by * 60}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }
}

function finishSurvey() {
  const { id, kind } = game.survey[secret.step];
  if (kind === 'number' && !(id in secret.answers) && surveyNumber() !== undefined) secret.answers[id] = surveyNumber();
  Object.assign(secret, { done: true, error: '' });
  showSurvey();
  sounds.play('locked');
  sendSurvey();
}

// Phones go dark after half a minute without a touch, and a question can take longer. Only https pages may do this.
let awake;
function stayAwake() {
  if (tv || !navigator.wakeLock || document.hidden) return;
  if (!['survey', 'question', 'results'].includes(game?.phase)) {
    awake?.then(lock => lock?.release());
    awake = null;
    return;
  }
  if (awake) return;
  const mine = awake = navigator.wakeLock.request('screen').catch(() => {});
  mine.then(lock => {
    const gone = () => { if (awake === mine) awake = null; };
    if (lock) lock.onrelease = gone;
    else gone();
  });
}
// Safari wants a tap before the first time, and none after that.
let mayStayAwake = tv;
function askToStayAwake() {
  if (mayStayAwake) return;
  mayStayAwake = true;
  navigator.wakeLock?.request('screen').then(lock => { lock.release(); stayAwake(); }, () => {});
}

function update(next) {
  // An answer that was typed and sent, but went nowhere.
  let typed = unheard?.type === 'answer' && unheard.text && unheard;
  // Find your match: a wrong code that did get there. A second time would cost another try.
  if (['triesLeft', 'pausedUntil'].some(key => game?.me?.[key] !== next.me?.[key])) typed = null;
  const same = game?.pin === next.pin && game.phase === next.phase && game.turn === next.turn;
  const wasPlaying = !!game?.me;
  const more = same && next.size >= game.size;
  const hadAnswer = !!game?.me?.answer;
  // The admin switched between the public join link and the Wi-Fi one, or took over from this host.
  const changed = same && (game.link !== next.link || game.host !== next.host);
  recall(next);
  game = next;
  seat = null;
  useInvite();
  if (reconnected && picked) sendChoice();
  if (reconnected && secret?.done && !game.me.surveyed) sendSurvey();
  if (reconnected && typed?.turn === game.turn && game.me && !game.me.answer) send('answer', typed);
  if (reconnected && order.unheard(game)) sendOrder();
  reconnected = false;
  hadTv ||= !!game.onTv;
  stayAwake();
  quieten();
  showNavigation(game.phase);
  if (!same && game.phase !== 'lobby') sounds.play(game.phase === 'survey' ? 'question' : game.phase);
  else if (game.me?.answer && !hadAnswer) sounds.play('locked');
  if (!same || wasPlaying !== !!game.me) {
    show();
  } else if (game.phase === 'survey' || game.phase === 'question' && (game.options || game.mode === 'match')) {
    if (changed && dialog.open) dialog.close();
    repaint();
  } else if (changed) {
    if (dialog.open) dialog.close();
    redraw();
  } else if (game.phase === 'lobby') {
    // Only what changed, so that nobody's picture loads again.
    const roster = $('.roster');
    const next = roster.cloneNode();
    next.innerHTML = ui.roster(game);
    morph(roster, next);
    $('#player-count').textContent = game.size;
    if (tv) ui.fitRoster(more);
    if (game.host) showStart();
  } else if (game.phase === 'question') {
    // Don't replace a focused answer field when another player locks in.
    ui.updateRound(game);
  } else {
    // The admin changed the points or accepted an answer: show that in place, without the entrance again.
    if (screens[game.phase](game) !== shown) redraw();
  }
  if (['question', 'survey'].includes(game.phase)) {
    const end = performance.now() + game.endsAt - game.now;
    // The same moment, give or take what the message needed to get here.
    if (!(same && Math.abs(end - deadline) < 150)) deadline = end;
    updateClock();
  }
  connectionStatus(game.hostOnline ? '' : 'Waiting for the host to reconnect...');
}

// They pressed Leave, so nothing brings them back by itself, but one tap does.
function leaveSeat() {
  const session = JSON.parse(localStorage.getItem(sessionKey));
  seat = { pin: game.pin, ...game.me };
  goHome();
  localStorage.setItem(sessionKey, JSON.stringify({ ...session, left: true }));
}

function rejoin() {
  // Another tab may have given it up.
  const { pin, token } = JSON.parse(localStorage.getItem(sessionKey) ?? '{}');
  localStorage.setItem(sessionKey, JSON.stringify({ pin, token }));
  send('resume', { pin, token });
}

function goHome() {
  localStorage.removeItem(sessionKey);
  joinPin = null;
  game = null;
  unheard = null;
  stayAwake();
  hadTv = false;
  connectionStatus('');
  show();
}

function reportError({ action, message, taken }) {
  if (action === 'resume') {
    // Someone came in under their name on another device. The game goes on, so they can too.
    if (taken) {
      const { pin } = JSON.parse(localStorage.getItem(sessionKey) ?? '{}');
      seat = null;
      goHome();
      lostSeat = message;
      pendingPin = pin;
      return lookUpInvite();
    }
    const wasPlaying = !!(game || seat);
    seat = null;
    goHome();
    if (pendingPin !== null) {
      // They scanned the code of a game they were in, so this is about that one.
      lostSeat = "You're no longer in this game, but you can join again.";
      lookUpInvite();
    }
    // A game left over from another day is nothing to report.
    if (!wasPlaying) return;
  }
  if (action === 'lookup') pendingPin = lostSeat = null;
  // A second tap on an answer that already counted.
  if (action === 'answer' && (game?.me?.answer || game?.me?.pick)) return;
  if (action === 'answer' && game?.mode === 'order') {
    // Refused, or it had counted already.
    if (!order.unlock(game)) return;
    repaint();
  }
  if (action === 'answer' && picked) {
    game.me.choice = picked.before;
    picked = null;
    repaint();
  }
  if (action === 'survey' && secret && !game.me.surveyed) {
    Object.assign(secret, { done: false, step: 0, text: '' });
    showSurvey();
  }
  // "Is this you?" was too late.
  if (action === 'join' && dialog.open) dialog.close();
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
  const message = { type, ...data };
  // Getting into a game, or answering a question, goes out by itself once there is a connection: see onopen and update.
  const later = ['lookup', 'join'].includes(type) || type === 'answer' && data.text;
  if (later) unheard = message;
  if (socket.readyState !== WebSocket.OPEN) {
    if (later || type === 'resume') connectionStatus('Connecting...');
    else notice('Still connecting. Try again in a moment.');
    return;
  }
  socket.send(JSON.stringify(message));
  // Everything gets some answer. If not, this connection is dead, even if it still looks open.
  clearTimeout(unheardTimer);
  if (!tv) unheardTimer = setTimeout(wake, 4000);
}

function connectionStatus(text) {
  $('#connection').hidden = !text;
  $('#connection').textContent = text;
}

function lookUpInvite() {
  // Without a connection, onopen does it.
  if (socket.readyState !== WebSocket.OPEN) return;
  send('lookup', { pin: pendingPin });
}

function connect() {
  clearTimeout(retry);
  connectedAt = performance.now();
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${protocol}://${location.host}/live`);
  const attempt = socket;
  setTimeout(() => { if (attempt.readyState === WebSocket.CONNECTING) attempt.close(); }, 6000);
  socket.onopen = () => {
    heardAt = performance.now();
    const saved = JSON.parse(localStorage.getItem(sessionKey));
    // They may have been missing only because the connection was.
    ui.missing.clear();
    reconnected = true;
    if (tv) send('tv');
    else if (saved) send(saved.left ? 'peek' : 'resume', { pin: saved.pin, token: saved.token });
    else if (['lookup', 'join'].includes(unheard?.type)) send(unheard.type, unheard);
    else if (pendingPin !== null) lookUpInvite();
    connectionStatus('');
  };
  socket.onclose = event => {
    if (event.code === 4000) return connectionStatus('This game is open in another tab. Reload to play here.');
    connectionStatus('Reconnecting...');
    // Not a hundred phones in the same instant.
    retry = setTimeout(connect, 800 + Math.random() * 800);
  };
  socket.onmessage = event => {
    heardAt = performance.now();
    const msg = JSON.parse(event.data);
    clearTimeout(unheardTimer);
    if (tv && 'banner' in msg) {
      const layout = document.body.className;
      sounds.volume = msg.volume;
      showBanner(msg.banner);
      // There is more or less room for the names now.
      if (document.body.className !== layout) ui.fitRoster();
    }
    switch (msg.type) {
      case 'session':
        localStorage.setItem(sessionKey, JSON.stringify({ pin: msg.pin, token: msg.token }));
        break;
      case 'found':
        pendingPin = null;
        // The PIN went out twice, and they may be typing a name by now.
        if (joinPin === msg.pin) break;
        joinPin = msg.pin;
        show();
        if (lostSeat) reportError({ action: 'join', message: lostSeat });
        lostSeat = null;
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
      case 'seat':
        // Only on the title screen: by now they may be typing a name.
        if (game || joinPin) break;
        pendingPin = null;
        // It is on the screen already, and drawing it again could swallow a tap.
        if (seat?.name === msg.name && seat.pin === msg.pin) break;
        seat = msg;
        show();
        break;
      case 'noSeat':
        if (msg.taken) {
          reportError({ ...msg, action: 'resume' });
          break;
        }
        localStorage.removeItem(sessionKey);
        if (seat) {
          seat = null;
          show();
          if (msg.message) notice(msg.message);
        }
        if (pendingPin !== null) lookUpInvite();
        break;
      case 'seatTaken':
        modal(ui.isThisYou(msg));
        seat = msg;
        break;
      case 'left':
        if (msg.rejoin && game?.me) leaveSeat();
        else goHome();
        if (msg.message) notice(msg.message);
        break;
    }
    unheard = null;
  };
}

async function copyInvite() {
  const link = game.link;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(link);
      notice('Link copied');
      return;
    } catch (error) {
      if (error.name !== 'NotAllowedError') throw error;
    }
  }
  modal(`<h2 id="dialog-title">Copy link</h2><input type="text" aria-label="Invite link" readonly value="${ui.escapeText(link)}">`);
  dialog.querySelector('input').select();
}

document.addEventListener('input', event => {
  if (event.target.id === 'pin') {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6);
    // An iPhone's number pad has no Go, and can cover the button.
    if (event.target.value.length === 6) event.target.form.requestSubmit();
  }
  if (event.target.name === 'name') draft.name = event.target.value;
  const error = event.target.form?.querySelector('.error');
  if (error) error.hidden = true;
  if (event.target.form?.id === 'survey-form') {
    Object.assign(secret, { text: event.target.value, error: '' });
    repaint();
    return;
  }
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
    if ($('.preview')) $('.preview').innerHTML = ui.avatar(draft.avatar);
  }
  if (event.target.form?.id !== 'settings') return;
  const { name, value } = event.target;
  settings[name] = ['mode', 'pack'].includes(name) ? value : Number(value);
  showStart();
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
      // A double tap.
      if (unheard?.type === 'join' && socket.readyState === WebSocket.OPEN) break;
      if (game?.host) send('playToo', data);
      else send('join', { ...data, pin: joinPin });
      break;
    case 'settings':
      send('start', game.solo ? { ...settings, mode: 'classic' } : settings);
      break;
    case 'survey-form':
      if (surveyNumber() !== undefined) return answerSurvey(surveyNumber());
      secret.error = ui.surveyRange(game.survey[secret.step]);
      showSurvey();
      break;
    case 'answer-form':
      send('answer', { turn: game.turn, text: data.answer.trim() });
      // Right or wrong, the next code is another one.
      if (game.mode === 'match') form.reset();
      break;
  }
});

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  const action = button?.dataset.action;
  if (action !== 'sound') sounds.unlock();
  askToStayAwake();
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
    case 'back':
      // Left from "Is this you?", and not a seat this phone can have.
      seat = null;
      useInvite();
      goHome();
      break;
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
      if (game.host && game.phase !== 'podium') {
        modal(ui.endPrompt());
        break;
      }
      if (game.phase !== 'podium') {
        asking = setTimeout(() => {
          stopAsking();
          showNavigation(game?.phase);
        }, 6000);
        showNavigation(game.phase);
        break;
      }
      send('leave');
      break;
    case 'stay':
      stopAsking();
      showNavigation(game.phase);
      break;
    case 'rejoin': rejoin(); break;
    case 'someoneElse':
      localStorage.removeItem(sessionKey);
      pendingPin = seat.pin;
      seat = null;
      show();
      lookUpInvite();
      break;
    case 'itsMe':
      send('join', { pin: joinPin, name: seat.name, avatar: seat.avatar, back: true });
      break;
    case 'notMe':
      dialog.close();
      $('#profile-form [name=name]').select();
      break;
    case 'leave': case 'addBot': case 'watch': case 'again': send(action); break;
    case 'showOnTv':
      send(action);
      notice('Connecting to the TV. This can take half a minute.');
      break;
    case 'vote': vote(Number(button.dataset.choice)); break;
    case 'place':
      if (order.place(game, Number(button.dataset.item))) repaint();
      break;
    case 'lockOrder': lockOrder(); break;
    case 'yes': case 'no': answerSurvey(action === 'yes'); break;
    case 'pick': answerSurvey(Number(button.dataset.choice)); break;
    case 'skip': answerSurvey(null); break;
    case 'previous': moveSurvey(-1); break;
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
// On an iPhone the start of a touch isn't one yet, but the click after it is: see there.
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('[data-action="sound"]')) sounds.unlock();
});
document.addEventListener('keydown', () => sounds.unlock());
document.addEventListener('fullscreenchange', tools);
// A phone that wakes up can hold a dead connection that still looks open, so make a new one.
function wake() {
  if (document.hidden || socket.readyState === WebSocket.CONNECTING && performance.now() - connectedAt < 3000) return;
  // The server says something at least every 12 seconds.
  if (tv && socket.readyState === WebSocket.OPEN && performance.now() - heardAt < 30000) return;
  socket.onopen = socket.onclose = socket.onmessage = null;
  socket.close();
  connect();
}
document.addEventListener('visibilitychange', wake);
addEventListener('online', wake);
// After Back or a link the browser may keep this page as it was, and its connection with it. They aren't here, so hang up.
addEventListener('pagehide', () => {
  clearTimeout(retry);
  socket.onopen = socket.onclose = socket.onmessage = null;
  socket.close();
});
// It also fires when the page first loads.
addEventListener('pageshow', event => { if (event.persisted) wake(); });
setInterval(updateClock, 120);
tools();
if (tv) {
  document.body.classList.add('tv');
  // Laid out for 1280x720, which is what most TVs report. Scale it for the ones that don't.
  const fit = () => { document.documentElement.style.zoom = innerHeight / 720; };
  fit();
  document.documentElement.style.scrollbarGutter = 'auto';
  addEventListener('resize', fit);
  document.fonts.ready.then(ui.fitRoster);
  // Nobody touches a TV, so it has to notice by itself that its connection is dead.
  setInterval(() => { if (socket.readyState === WebSocket.OPEN) wake(); }, 5000);
  // Chromecasts let a page play sound without a tap. A TV's own browser may need one press of OK.
  if (!sounds.enabled) sounds.toggle();
  sounds.unlock();
  import('./receiver.js').then(({ stayOpen }) => stayOpen()).catch(() => {});
}
show();
connect();
