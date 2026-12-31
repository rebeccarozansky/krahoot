import { avatars, creatures, crunchy, durations, formatNumber, lengths, memes, nameLimit, packs, parseNumber, picture, placePoints, tiers } from './rules.js';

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
// An address too long for its line breaks after a dot.
const address = link => escapeText(new URL(link).host).replaceAll('.', '.<wbr>');
const button = (action, label, style = 'button primary') =>
  `<button type="button" class="${style}" data-action="${action}">${label}</button>`;

// Pictures that didn't load.
export const missing = new Set();

// `use`: 'moving' where one big avatar shows, 'lazy' in the picker.
export function avatar(type, use = '') {
  if (creatures.includes(type)) {
    return `<span class="avatar ${type}" aria-hidden="true"><svg viewBox="0 0 100 100"><use href="/avatars.svg#${type}"/></svg></span>`;
  }
  const still = picture(type);
  const moves = use === 'moving' && Object.hasOwn(memes, type) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const src = [...moves ? [picture(type, true)] : [], still].find(file => !missing.has(file));
  if (!src) return avatar(creatures[avatars.indexOf(type) % creatures.length]);
  // The still shows until the moving one is there.
  return `<span class="avatar" aria-hidden="true"${src === still ? '' : ` style="background:url(${still}) center/cover"`}><img src="${src}" alt=""
    width="256" height="256" data-type="${type}" data-use="${use}" ${use === 'lazy' ? 'loading="lazy" decoding="async"' : ''}></span>`;
}

// The still instead of the moving one, or else a sea creature.
export function replaceMissing(img) {
  missing.add(img.getAttribute('src'));
  img.parentElement.outerHTML = avatar(img.dataset.type, img.dataset.use);
}

// Sizes for text that fills its block: --fit from the amount of text, --word from the longest word (M and W are wide).
const fit = text => `--fit:${(1 / Math.sqrt(Math.max(text.length, 5))).toFixed(3)};--word:${
  (1 / Math.max(4, ...text.split(/[\s-]+/).map(word => word.length + (word.match(/[mw]/gi)?.length ?? 0) * .45))).toFixed(3)}`;

// The o's of the logo. Every step of the scale has a pair, looking its own way.
const eyes = (i = 0) => {
  const [x, y] = [[7, 6], [-8, 4], [6, -8], [-6, -7]][i % 4];
  return `<svg class="eyes" viewBox="0 0 124 60" aria-hidden="true"><g fill="#fff"><circle cx="30" cy="30" r="30"/><circle cx="94" cy="30" r="30"/></g>
    <g fill="#17091f"><circle cx="${30 + x}" cy="${30 + y}" r="14"/><circle cx="${94 + x}" cy="${30 + y}" r="14"/></g></svg>`;
};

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
    <h1><img src="/logo.svg" alt="Krahoot"></h1>
    ${link ? `<div class="tv-start">
      <img src="/qr/home" alt="" class="qr">
      <p>To start a game, open <strong>${escapeText(new URL(link).host)}</strong></p>
    </div>` : ''}
    ${avatar('Puffer')}
  </section>`;
}

// Only people on the Wi-Fi can start games.
export function home(canHost) {
  return `<section class="hero">
    <div class="intro">
      <h1><img src="/logo.svg" alt="Krahoot"></h1>
      <p class="tagline">Rarer answers. Bigger scores.</p>
    </div>
    <div class="join-panel">
      <form id="pin-form">
        <input type="text" id="pin" aria-label="Game PIN" name="pin" placeholder="Game PIN"
          inputmode="numeric" autocomplete="off" enterkeyhint="go" maxlength="7">
        <p class="error" role="alert" hidden></p>
        <button class="button primary">Join game</button>
      </form>
      ${canHost ? `<div class="other-ways">
        ${button('host', 'Host a game', 'button secondary')}
        ${button('solo', 'Play solo', 'button secondary')}
      </div>` : ''}
    </div>
    ${avatar('Puffer')}
  </section>`;
}

const choices = (title, group, chosen) => `<div role="group" aria-label="${title}">
  <h2 aria-hidden="true">${title}</h2>
  <div class="avatar-options">${Object.entries(group).map(([type, label]) => `
    <label><input type="radio" name="avatar" value="${type}" aria-label="${escapeText(label)}" ${type === chosen ? 'checked' : ''}>
    ${avatar(type, 'lazy')}</label>`).join('')}</div>
</div>`;

// `draft` is the name and avatar so far, so that they survive drawing this again.
export function profile(pin, draft, host = false) {
  return `<form id="profile-form" class="profile">
    <h1 id="${host ? 'dialog-title' : 'join-title'}">${host ? 'Play as host' : 'Join game'}</h1>
    ${host ? '' : `<p class="muted">Game PIN: ${formatPin(pin)}</p>
      <div class="preview">${avatar(draft.avatar, 'moving')}</div>`}
    <input name="name" type="text" value="${escapeText(draft.name)}" placeholder="Your nickname" maxlength="${nameLimit}" aria-label="Your nickname"
      required autocomplete="off" enterkeyhint="go">
    <fieldset>
      <legend>Choose your avatar</legend>
      <div class="choices">${choices('Crunchy', crunchy, draft.avatar)}${choices('Memes', memes, draft.avatar)}</div>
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

// On the TV everyone has to be in view: the biggest of nine sizes that still fits.
export function fitRoster() {
  const node = document.querySelector('.roster');
  if (!node) return;
  let size = 0;
  do node.dataset.size = size; while (node.scrollHeight > node.clientHeight && ++size < 9);
}

export function lobby(s, settings) {
  return `<section class="lobby">
    <h1 class="page-title">${s.solo ? 'Solo game' : s.host || s.tv ? 'Game lobby' : "You're in!"}</h1>
    ${s.link ? `<div class="invitation">
      <div class="pin-details">
        <p>Scan the code, or go to <strong>${address(s.link)}</strong></p>
        <div class="game-pin"><span>Game PIN</span><b>${formatPin(s.pin)}</b></div>
        ${button('copy', `${icon('copy', 17)} Copy invite link`, 'text-button')}
      </div>
      <img src="/qr/${s.pin}?${new URL(s.link).host}" alt="Scan to join game ${s.pin}" class="qr">
    </div>` : `<p class="subheading">${s.solo ? 'Beat five bots with your rarest answers.' : `Game PIN: ${formatPin(s.pin)}`}</p>`}
    ${s.me && !s.host ? `<div class="me">${avatar(s.me.avatar, 'moving')}${name(s.me)}</div>` : ''}
    <div class="guest-panel">
      <div class="roster-heading">
        <h2>Players <span id="player-count">${s.size}</span></h2>
        ${s.host && !s.solo ? `<div class="roster-actions">
          ${button('addBot', `${icon('plus', 16)} Add bot`, 'soft-button')}
          ${s.me ? button('watch', 'Spectate', 'soft-button') : button('playToo', 'Play too', 'soft-button')}
        </div>` : ''}
      </div>
      <div class="roster" aria-live="polite">${roster(s)}</div>
      ${s.host ? `<form id="settings" class="settings">
        <select name="pack" aria-label="Kind of questions">${options(packs, settings.pack)}</select>
        <select name="length" aria-label="Number of questions">${options(lengths, settings.length, 'questions')}</select>
        <select name="seconds" aria-label="Seconds per question">${options(durations, settings.seconds, 'seconds')}</select>
        <button class="button primary" ${s.roster.some(p => p.online) ? '' : 'disabled'}>Start game</button>
      </form>` : '<p class="waiting muted">Waiting for the host to start</p>'}
    </div>
  </section>`;
}

const scale = (label, steps) => `<div class="scale" role="group" aria-label="${label}">${steps.map(([name, points], i) => `
    <div class="tier t${i}">
      <b>${name}</b><strong>${points}</strong>${eyes(i)}
    </div>`).join('')}</div>`;

const rarityScale = double => scale('Points per rarity', tiers.map(tier => [tier.name, `+${score(tier.points * (double ? 2 : 1))}`]));

const suffixes = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
const ordinals = new Intl.PluralRules('en', { type: 'ordinal' });
const ordinal = n => `${n}${suffixes[ordinals.select(n)]}`;

// Number questions: the same steps, for places. The lowest one is everybody from fifth down.
const placeScale = double => scale('Points per place', [
  ['5th on', `${score(100 * (double ? 2 : 1))}+`],
  ...[3, 2, 1, 0].map(place => [ordinal(place + 1), `+${score(placePoints(place) * (double ? 2 : 1))}`]),
]);
// The color of a place is the color of its step.
const placeTier = place => Math.max(0, 4 - place);
const distance = off => off ? `off by ${formatNumber(off)}` : 'Exactly right';

// How a guess is understood while it is being typed, which also shows a zero too many.
export function reading(text, unit) {
  if (!text.trim()) return unit;
  const value = parseNumber(text);
  return value === undefined ? 'Type just a number, like 2.5 million' : `${formatNumber(value)} ${unit}`;
}

const doubled = s => s.double ? '<mark>Double points</mark> ' : '';

function answerArea(s) {
  if (!s.me) return '<p class="muted waiting">Waiting for answers on player devices</p>';
  if (s.me.answer) {
    const answer = s.unit ? `${s.me.answer} ${s.unit}` : s.me.answer;
    return `<p class="locked">${eyes(1)}${icon('check')} Locked in <b style="${fit(answer)}">${escapeText(answer)}</b></p>`;
  }
  if (s.unit) return `<form id="answer-form" class="guess">
    <input name="answer" type="text" aria-label="Your guess, in ${escapeText(s.unit)}" aria-describedby="reading" placeholder="Your guess"
      maxlength="80" enterkeyhint="send" autocomplete="off" autocorrect="off" spellcheck="false" required>
    <p id="reading" role="status">${escapeText(s.unit)}</p>
    <div class="magnitudes">${['thousand', 'million', 'billion'].map(word => button('magnitude', word, 'soft-button')).join('')}</div>
    <button class="button primary">Lock in</button>
    <p class="error" role="alert" hidden></p>
  </form>`;
  return `<form id="answer-form">
    <input name="answer" type="text" aria-label="Your answer" placeholder="Type your answer" maxlength="80"
      enterkeyhint="send" autocomplete="off" autocorrect="off" spellcheck="false" required>
    <button class="button primary">Lock in</button>
    <p class="error" role="alert" hidden></p>
  </form>`;
}

export function question(s) {
  return `<section class="round q${s.number % 3}${s.unit ? ' numbers' : ''}">
    <div class="question-info">
      <b>Question ${s.number} of ${s.rounds}</b>
      <b><span id="answers">${s.locked}/${s.size}</span> answered</b>
      ${s.tv ? `<p class="late">Join at <b>${address(s.link)}</b><br>with PIN <b>${formatPin(s.pin)}</b></p>` : ''}
      <span id="timer" role="timer" aria-label="Seconds remaining"><b>${s.seconds}</b></span>
    </div>
    <div class="question-card">
      <h1 style="${fit(s.prompt)}">${escapeText(s.prompt)}</h1>
      <p class="hint">${doubled(s)}${s.unit ? 'Closest guess gets the most points. Same guess, same points.'
        : 'Say the same as someone else and you split the points.'}</p>
      <div id="answer-area">${answerArea(s)}</div>
    </div>
    ${s.unit ? placeScale(s.double) : rarityScale(s.double)}
    <div class="question-footer">
      ${s.me ? `<div class="my-score">${avatar(s.me.avatar)} ${name(s.me)} <b>${score(s.me.score)} pts</b></div>` : ''}
      ${s.host ? button('reveal', 'End question', 'tool') : ''}
    </div>
  </section>`;
}

export function updateRound(s) {
  const answers = document.querySelector('#answers');
  const text = `${s.locked}/${s.size}`;
  if (answers.textContent !== text && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    answers.animate([{ transform: 'scale(1.2)' }, { transform: 'none' }], 250);
  }
  answers.textContent = text;
  // The admin can change scores at any time.
  if (s.me) document.querySelector('.my-score > b').textContent = `${score(s.me.score)} pts`;
  if (s.me?.answer && document.querySelector('#answer-form')) {
    document.querySelector('#answer-area').innerHTML = answerArea(s);
  }
}

function board(kind, title, rows, empty) {
  return `<section class="board ${kind}">
    <h2>${title}</h2>
    ${rows.length ? `<ol>${rows.join('')}</ol>` : `<p class="no-answers">${eyes()}${empty}</p>`}
  </section>`;
}

const scoreRow = (p, i, s) => `
  <li class="row ${p.id === s.me?.id ? 'you' : ''}">
    <span class="rank">${i + 1}</span>${avatar(p.avatar)}
    <div class="row-details"><span>${name(p)}</span></div>
    <b class="points">${score(p.score)} <small>pts</small></b>
  </li>`;

const answerRow = (p, i, s) => `
  <li class="row answer t${s.unit ? placeTier(p.place) : p.tier} ${p.id === s.me?.id || (p.guess ?? p.text) === (s.me?.pick?.guess ?? s.me?.pick?.text) ? 'you' : ''}" style="--wait:${(s.rarest.length - 1 - i) * .35}s">
    <div class="row-details">
      <span>${avatar(p.avatar)}${name(p)}${p.others ? ` <span class="others">and ${p.others} ${p.others === 1 ? 'other' : 'others'}</span>` : ''}</span>
      <b style="${fit(p.text)}">${escapeText(p.text)}</b>
    </div>
    <div class="gain">${s.unit ? distance(p.off) : tiers[p.tier].name}<strong>+${score(p.points)}${p.others && !s.unit ? ' <small>each</small>' : ''}</strong></div>
  </li>`;

// The first thing on a player's own phone: what they got.
function resultNote(s) {
  const pick = s.me.pick;
  return `<div class="result-note ${pick ? `t${s.unit ? placeTier(pick.place) : pick.tier}` : ''} ${pick?.points ? '' : 'missed'}">
    ${eyes()}
    <strong style="--chars:${score(pick?.points ?? 0).length + 1}">+${score(pick?.points ?? 0)}</strong>
    <p>${!pick ? s.unit ? 'No guess' : 'No answer'
      : s.unit ? `Your guess: <b>${escapeText(pick.text)}</b><br><b>${pick.place ? `${ordinal(pick.place + 1)} closest` : 'Closest'}</b>, ${distance(pick.off).replace('E', 'e')}`
      : `Your answer: <b>${escapeText(pick.text)}</b> (${tiers[pick.tier].name})`}</p>
    <p>You are <b>#${s.me.place} of ${s.size}</b>${s.unit ? ' overall' : ''}</p>
  </div>`;
}

export function results(s) {
  const last = s.number === s.rounds;
  return `<section class="results${s.unit ? ' numbers' : ''}">
    ${s.me ? resultNote(s) : ''}
    <h1 class="page-title">Round ${s.number} results ${doubled(s)}</h1>
    <p class="subheading" style="${fit(s.prompt)}">${escapeText(s.prompt)}</p>
    ${s.unit ? `<p class="truth" style="--chars:${Math.max(4, formatNumber(s.truth).length)}"><b>${formatNumber(s.truth)}</b> ${escapeText(s.unit)}</p>` : ''}
    <div class="boards">
      ${board('main', s.unit ? 'Closest guesses' : 'Best answers', s.rarest.map((p, i) => answerRow(p, i, s)),
        s.unit ? 'No guesses this time.' : 'No answers locked in this time.')}
      ${board('totals', 'Total scores', s.leaders.map((p, i) => scoreRow(p, i, s)))}
    </div>
    ${!s.example || s.me?.pick?.text === s.example ? '' : `<p class="example">Legendary answer: <b>${escapeText(s.example)}</b></p>`}
    ${s.host ? button('next', last ? 'Show podium' : 'Next question', 'button primary proceed') : ''}
    ${s.auto ? `<p class="waiting">${last ? 'The podium' : 'The next question'} is coming</p>`
      : s.host ? '' : '<p class="waiting">Waiting for the host</p>'}
  </section>`;
}

function podiumStep(player, place) {
  if (!player) return '';
  return `<li class="step place-${place}" aria-label="Place ${place}">
    ${avatar(player.avatar, 'moving')}
    <div class="stand"><span class="winner-name" style="${fit(player.name)}">${name(player)}</span><b>${place}</b><strong>${score(player.score)} pts</strong></div>
  </li>`;
}

function confetti() {
  const pieces = Array.from({ length: 36 }, (_, i) => `<i style="left:${(19 * i) % 100}%;--delay:${i % 13 * .22}s;--color:var(--confetti-${i % 4})"></i>`).join('');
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
  return `<section class="podium">
      ${confetti()}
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
      <p><b>Get together.</b> Scan the QR code on the TV, or type in the game PIN.</p>
      <p><b>Type a rare answer.</b> Everyone gets the same prompt, like "Name something that beeps." The rarer your answer, the more it's worth. If it's not on the list, try another.</p>
      <p><b>Be the only one.</b> Say the same as someone else and you split the points.</p>
      ${rarityScale()}
      <p><b>Or guess a number.</b> Some questions ask how many. The closest guess gets 1,000 points, the next closest 900, and so on. The same guess gets the same points, with no splitting.</p>
      <p><b>Finish strong.</b> The last question is worth double points. The highest total wins, and speed only decides equal totals.</p>
    </div>
    ${button('close', 'Got it')}`;
}

export function leavePrompt(host) {
  return `<h2 id="dialog-title">${host ? 'End the game?' : 'Leave the game?'}</h2>
    <p class="muted">${host ? 'This will close the game for everyone.' : 'You will lose your points.'}</p>
    <div class="confirm">${button('close', 'Cancel', 'button secondary')}
    ${button('leave', host ? 'End game' : 'Leave game')}</div>`;
}
