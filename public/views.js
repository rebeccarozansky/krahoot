import { avatars, durations, lengths, nameLimit, packs, tiers } from './rules.js';

const paths = {
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.4 9a2.7 2.7 0 1 1 4.2 2.25Q12 12 12 13.7M12 17h.01"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/><path d="M16 8q4 4 0 8M19 4.7q7 7.3 0 14.6"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/><path d="m16 9 6 6m0-6-6 6"/>',
  fullscreen: '<path d="M3.5 9V4H9M15 4h5.5v5M20.5 15v5H15M9 20H3.5v-5"/>',
  contract: '<path d="M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4"/>',
  back: '<path d="M20 12H5m7-7-7 7 7 7"/>',
  close: '<path d="M5 5l14 14M19 5 5 19"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  check: '<path d="m4 12 5.5 5.5L20 6.5" stroke-width="3.2"/>',
  tv: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5q0-2-2-2H5Q3 3 3 5v9q0 2 2 2"/>',
  bot: '<rect x="3" y="7" width="18" height="13" rx="4"/><path d="M12 7V3M10 3h4M8.5 12v2m7-2v2M1 12v3m22-3v3"/>',
};

export const icon = (name, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"
  fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;

export const escapeText = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const score = points => points.toLocaleString('en-US');
const formatPin = pin => `${pin.slice(0, 3)} ${pin.slice(3)}`;
const button = (action, label, style = 'button primary') =>
  `<button type="button" class="${style}" data-action="${action}">${label}</button>`;

function avatar(type) {
  return `<span class="avatar" aria-hidden="true"><svg viewBox="0 0 100 100"><use href="/avatars.svg#${type}"/></svg></span>`;
}

function name(player) {
  return `<span class="player-name">${escapeText(player.name)}</span>${player.bot
    ? `<span title="Bot" class="bot-icon" role="img" aria-label="Bot">${icon('bot', 16)}</span>` : ''}`;
}

export function navigation(screen, host, canCast) {
  if (screen === 'home') return button('help', `${icon('help')} How to play`, 'tool');
  if (screen === 'profile') return button('back', `${icon('back')} Back`, 'tool');
  const label = host && screen !== 'podium' ? 'End game' : 'Leave';
  return button('exit', `${icon('close', 18)} ${label}`, 'tool')
    + (canCast ? button('showOnTv', `${icon('tv', 20)} <span>Show on TV</span>`, 'tool show-on-tv') : '');
}

export function waitingTv(link) {
  return `<section class="hero">
    <div class="intro"><h1><img src="/logo.svg" alt="Krahoot"></h1></div>
    ${link ? `<div class="panel tv-start">
      <img src="/qr/home" alt="" class="qr">
      <p>To start a game, open<br><strong>${escapeText(new URL(link).host)}</strong></p>
    </div>` : ''}
  </section>`;
}

export function home() {
  return `<section class="hero">
    <div class="intro">
      <h1><img src="/logo.svg" alt="Krahoot"></h1>
      <p class="tagline">Rarer answers. Bigger scores.</p>
    </div>
    <div class="panel join-panel">
      <form id="pin-form">
        <input type="text" id="pin" aria-label="Game PIN" name="pin" placeholder="Game PIN"
          inputmode="numeric" autocomplete="off" enterkeyhint="go" maxlength="7">
        <p class="error" role="alert" hidden></p>
        <button class="button primary">Join game</button>
      </form>
      <div class="other-ways">
        ${button('host', 'Host a game', 'button secondary')}
        ${button('solo', 'Play solo', 'button secondary')}
      </div>
    </div>
  </section>`;
}

export function profile(pin, host = false) {
  return `<form id="profile-form" class="profile${host ? '' : ' panel'}">
    <h1 id="${host ? 'dialog-title' : 'join-title'}">${host ? 'Play as host' : 'Join game'}</h1>
    ${host ? '' : `<p class="muted">Game PIN: ${formatPin(pin)}</p>`}
    <input name="name" type="text" placeholder="Your nickname" maxlength="${nameLimit}" aria-label="Your nickname"
      required autocomplete="off" enterkeyhint="go">
    <fieldset>
      <legend>Choose your avatar</legend>
      <div class="avatar-options">${avatars.map((type, index) => `
        <label><input type="radio" name="avatar" value="${type}" aria-label="${type}" ${index ? '' : 'checked'}>
        ${avatar(type)}</label>`).join('')}</div>
    </fieldset>
    <p class="error" role="alert" hidden></p>
    <button class="button primary">${host ? 'Play too' : 'Join game'}</button>
  </form>`;
}

const options = (values, selected, unit = '') => values.map(value =>
  `<option value="${value}" ${selected === value ? 'selected' : ''}>${value} ${unit}</option>`).join('');

export function roster(s) {
  return s.size ? s.roster.map(p => `
    <div class="player-chip ${p.id === s.me?.id ? 'you' : ''} ${!p.online ? 'offline' : ''}">
      ${avatar(p.avatar)}${name(p)}${!p.online ? '<small>Offline</small>' : ''}
    </div>`).join('') : '<p class="muted waiting">Waiting for players</p>';
}

export function lobby(s, settings) {
  return `<section class="lobby">
    <h1 class="page-title">${s.solo ? 'Solo game' : s.host || s.tv ? 'Game lobby' : "You're in!"}</h1>
    ${s.link ? `<div class="panel invitation">
      <div class="pin-details">
        <p>Join at <strong>${escapeText(new URL(s.link).host)}</strong></p>
        <div class="game-pin"><span>Game PIN</span><b>${formatPin(s.pin)}</b></div>
        ${button('copy', `${icon('copy', 17)} Copy invite link`, 'text-button')}
      </div>
      <img src="/qr/${s.pin}" alt="Scan to join game ${s.pin}" class="qr">
    </div>` : `<p class="subheading">${s.solo ? 'Beat five bots with your rarest answers.' : `Game PIN: ${formatPin(s.pin)}`}</p>`}
    <div class="panel guest-panel">
      <div class="roster-heading">
        <h2>Players <span id="player-count">${s.size}</span></h2>
        ${s.host && !s.solo ? `<div class="roster-actions">
          ${button('addBot', `${icon('plus', 16)} Add bot`, 'soft-button')}
          ${s.me ? button('watch', 'Spectate', 'soft-button') : button('playToo', 'Play too', 'soft-button')}
        </div>` : ''}
      </div>
      <div class="roster" aria-live="polite">${roster(s)}</div>
      ${s.host ? `<form id="settings" class="settings">
        <select name="pack" aria-label="Questions about">${options(packs, settings.pack)}</select>
        <select name="length" aria-label="Number of questions">${options(lengths, settings.length, 'questions')}</select>
        <select name="seconds" aria-label="Seconds per question">${options(durations, settings.seconds, 'seconds')}</select>
        <button class="button primary" ${s.roster.some(p => p.online) ? '' : 'disabled'}>Start game</button>
      </form>` : '<p class="waiting muted">Waiting for the host to start</p>'}
    </div>
  </section>`;
}

function rarityScale() {
  return `<div class="scale" aria-label="Points per rarity">${tiers.map((tier, i) => `
    <div class="tier t${i}">
      <b>${tier.name}</b><strong>+${score(tier.points)}</strong>
    </div>`).join('')}</div>`;
}

function answerArea(s) {
  if (!s.me) return '<p class="muted waiting">Waiting for answers on player devices</p>';
  if (s.me.answer) return `<p class="locked">${icon('check')} Locked in: ${escapeText(s.me.answer)}</p>`;
  return `<form id="answer-form">
    <input name="answer" type="text" aria-label="Your answer" placeholder="Type your answer" maxlength="80"
      enterkeyhint="send" autocomplete="off" autocorrect="off" spellcheck="false" required>
    <button class="button primary">Lock in</button>
    <p class="error" role="alert" hidden></p>
  </form>`;
}

export function question(s) {
  return `<section class="round">
    <div class="question-info">
      <b>Question ${s.number} of ${s.rounds}</b>
      <span id="timer" role="timer" aria-label="Seconds remaining"><b>${s.seconds}</b></span>
      <b><span id="answers">${s.locked}/${s.size}</span> answered</b>
    </div>
    <div class="panel question-card">
      <h1>${escapeText(s.prompt)}</h1>
      <div id="answer-area">${answerArea(s)}</div>
    </div>
    ${rarityScale()}
    <div class="question-footer">
      ${s.me ? `<div class="my-score">${avatar(s.me.avatar)} ${name(s.me)} <b>${score(s.me.score)} pts</b></div>` : ''}
      ${s.host ? button('reveal', 'End question', 'tool') : ''}
    </div>
    ${s.tv ? `<p class="late">Just arrived? Join at <b>${escapeText(new URL(s.link).host)}</b> with PIN <b>${formatPin(s.pin)}</b></p>` : ''}
  </section>`;
}

export function updateRound(s) {
  document.querySelector('#answers').textContent = `${s.locked}/${s.size}`;
  if (s.me?.answer && document.querySelector('#answer-form')) {
    document.querySelector('#answer-area').innerHTML = answerArea(s);
  }
}

function board(title, players, me, rare = false) {
  return `<section class="panel board">
    <h2>${title}</h2>
    ${players.length ? `<ol>${players.map((p, i) => `
      <li class="row ${p.id === me?.id ? 'you' : ''}">
        <span class="rank">${i + 1}</span>${avatar(p.avatar)}
        <div class="row-details"><span>${name(p)}</span>${rare ? `<b ${p.text.length > 18 ? 'class="long"' : ''}>${escapeText(p.text)}</b>` : ''}</div>
        ${rare ? `<div class="gain tier t${p.tier}">${tiers[p.tier].name}<strong>+${score(p.points)}</strong></div>`
          : `<b class="points">${score(p.score)} <small>pts</small></b>`}
      </li>`).join('')}</ol>` : '<p class="muted no-answers">No answers locked in this time.</p>'}
  </section>`;
}

export function results(s) {
  const last = s.number === s.rounds;
  const pick = s.me?.pick;
  return `<section class="results">
    <h1 class="page-title">Round ${s.number} results</h1>
    <p class="subheading">${escapeText(s.prompt)}</p>
    <div class="boards">
      ${board('Total scores', s.leaders, s.me)}
      ${board('Rarest answers', s.rarest, s.me, true)}
    </div>
    <div class="result-note">
      ${s.me ? `<span>Your answer: <b>${pick ? `${escapeText(pick.text)}, ${tiers[pick.tier].name} +${score(pick.points)}` : 'No answer +0'}</b></span>` : ''}
      ${s.me ? `<span>You are <b>#${s.me.place} of ${s.size}</b></span>` : ''}
      ${pick?.text === s.example ? '' : `<span>Legendary answer: <b>${escapeText(s.example)}</b></span>`}
    </div>
    ${s.host ? button('next', `${last ? 'Show podium' : 'Next question'}`, 'button primary proceed')
      : '<p class="waiting">Waiting for the host</p>'}
  </section>`;
}

function podiumStep(player, place) {
  if (!player) return '';
  return `<li class="step place-${place}" aria-label="Place ${place}">
    ${avatar(player.avatar)}
    <span class="winner-name">${name(player)}</span>
    <div class="stand"><b>${place}</b><strong>${score(player.score)} pts</strong></div>
  </li>`;
}

function confetti() {
  const pieces = Array.from({ length: 48 }, (_, i) => `<i style="left:${(19 * i) % 100}%;--delay:${i % 13 * .22}s;--color:var(--confetti-${i % 4})"></i>`).join('');
  return `<div class="confetti" aria-hidden="true">${pieces}</div>`;
}

export function timeLeft(ms, year) {
  const s = Math.ceil(ms / 1000);
  const two = n => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)} until ${year}`;
}

export function happyNewYear(year) {
  return `${confetti()}<h1>Happy New Year!</h1><b>${year}</b>`;
}

export function podium(s) {
  const [first, second, third, ...others] = s.leaders;
  return `${confetti()}
    <section class="podium">
      <h1 class="page-title">Final podium</h1>
      <ol class="steps">${podiumStep(second, 2)}${podiumStep(first, 1)}${podiumStep(third, 3)}</ol>
      <div class="runners">${others.map((p, i) =>
        `<div><b>${i + 4}</b> ${avatar(p.avatar)}${name(p)}<strong>${score(p.score)} pts</strong></div>`).join('')}</div>
      ${s.me ? `<p class="placement">You finished <strong>#${s.me.place}</strong> with <strong>${score(s.me.score)} pts</strong></p>` : ''}
      ${s.host ? button('again', `Play again`, 'button primary proceed')
        : '<p class="waiting">Waiting for the host</p>'}
    </section>`;
}

export const closeButton = `<button class="close-dialog" data-action="close" aria-label="Close">${icon('close')}</button>`;

export function help() {
  return `<h2 id="dialog-title">How to play</h2>
    <div class="instructions">
      <p><b>Get together.</b> Share the game PIN or QR code with players on the same Wi-Fi. Use Play too to join as host, or play solo against five bots.</p>
      <p><b>Think of a rare answer.</b> Type one answer before time runs out. If it's not on the game's list, try again!</p>
      ${rarityScale()}
      <p><b>Rarity earns points.</b> Each answer has a preset value. Matching answers earn the same points. Speed only breaks ties.</p>
      <p>After each round, see the five highest totals and five rarest answers. Highest total wins!</p>
    </div>
    ${button('close', 'Got it')}`;
}

export function leavePrompt(host) {
  return `<h2 id="dialog-title">${host ? 'End the game?' : 'Leave the game?'}</h2>
    <p class="muted">${host ? 'This will close the game for everyone.' : 'You will leave this game and return home.'}</p>
    <div class="confirm">${button('close', 'Cancel', 'button secondary')}
    ${button('leave', host ? 'End game' : 'Leave game')}</div>`;
}
