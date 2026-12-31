import { avatars, creatures, crunchy, durations, formatNumber, has, lengths, memes, modes, nameLimit, packs, parseNumber, picture, placePoints, tiers } from './rules.js';
import * as order from './order.js';
import * as match from './match.js';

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

export const score = points => points.toLocaleString('en-US');
const formatPin = pin => `${pin.slice(0, 3)} ${pin.slice(3)}`;
// An address too long for its line breaks after a dot.
const address = link => escapeText(new URL(link).host).replaceAll('.', '.<wbr>');
export const button = (action, label, style = 'button primary') =>
  `<button type="button" class="${style}" data-action="${action}">${label}</button>`;

// Pictures that didn't load.
export const missing = new Set();

// `use`: 'moving' where one big avatar shows, 'lazy' in the picker.
export function avatar(type, use = '') {
  if (creatures.includes(type)) {
    return `<span class="avatar ${type}" aria-hidden="true"><svg viewBox="0 0 100 100"><use href="/avatars.svg#${type}"/></svg></span>`;
  }
  const still = picture(type);
  const moves = use === 'moving' && has(memes, type) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const src = [...moves ? [picture(type, true)] : [], still].find(file => !missing.has(file));
  if (!src) return avatar(creatures[avatars.indexOf(type) % creatures.length]);
  // The still shows until the moving one is there.
  return `<span class="avatar photo" aria-hidden="true"${src === still ? '' : ` style="background:url(${still}) center/cover"`}><img src="${src}" alt=""
    width="256" height="256" data-type="${type}" data-use="${use}" ${use === 'lazy' ? 'loading="lazy" decoding="async"' : ''}></span>`;
}

// The still instead of the moving one, or else a sea creature.
export function replaceMissing(img) {
  missing.add(img.getAttribute('src'));
  img.parentElement.outerHTML = avatar(img.dataset.type, img.dataset.use);
}

// Sizes for text that fills its block: --fit from the amount of text, --word from the longest word, --line for all of it
// on one line (M and W are wide).
const width = text => text.length + (text.match(/[mw]/gi)?.length ?? 0) * .45;
export const fit = text => `--fit:${(1 / Math.sqrt(Math.max(text.length, 5))).toFixed(3)};--word:${
  (1 / Math.max(4, ...text.split(/[\s-]+/).map(width))).toFixed(3)};--line:${(1 / Math.max(4, width(text))).toFixed(3)}`;

// The o's of the logo. Every step of the scale has a pair, looking its own way.
export const eyes = (i = 0) => {
  const [x, y] = [[7, 6], [-8, 4], [6, -8], [-6, -7]][i % 4];
  // The blink is on the outside: Chrome can't animate a drawing without redrawing the page for every frame.
  return `<span class="eyes" aria-hidden="true"><svg viewBox="0 0 124 60"><g fill="#fff"><circle cx="30" cy="30" r="30"/><circle cx="94" cy="30" r="30"/></g>
    <g fill="#17091f"><circle cx="${30 + x}" cy="${30 + y}" r="14"/><circle cx="${94 + x}" cy="${30 + y}" r="14"/></g></svg></span>`;
};

export function name(player) {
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

// In place of the buttons at the top. "Stay" is where "Leave" was, so a double tap changes nothing.
export function leaveQuestion() {
  return `${button('stay', 'Stay', 'tool')}<p role="alert">Leave? You can come back.</p>${button('leave', 'Leave', 'tool')}`;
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

// After Leave: one tap and they have their seat again.
export function rejoin(seat) {
  return `<section class="hero back">
    <h1><img src="/logo.svg" alt="Krahoot"></h1>
    ${avatar(seat.avatar ?? 'Puffer', 'moving')}
    ${button('rejoin', seat.name ? `Rejoin as ${escapeText(seat.name)}` : 'Rejoin the game')}
    <p>Your place and your score are kept.</p>
    ${button('someoneElse', `${seat.name ? `Not ${escapeText(seat.name)}? ` : ''}Join as someone else`, 'soft-button')}
  </section>`;
}

export function isThisYou(seat) {
  return `<h2 id="dialog-title">Is this you?</h2>
    <div class="seat">${avatar(seat.avatar, 'moving')}
      <div><p class="winner-name" style="${fit(seat.name)}">${escapeText(seat.name)}</p>
      <p>is in this game, but away right now.</p></div></div>
    ${button('itsMe', "Yes, I'm back")}
    ${button('notMe', 'No, change name', 'button secondary')}`;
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
// `more`: people only came in since the last time, so nothing bigger will fit.
export function fitRoster(more) {
  const node = document.querySelector('.roster');
  if (!node) return;
  let size = more ? Number(node.dataset.size) || 0 : 0;
  do node.dataset.size = size; while (node.scrollHeight > node.clientHeight && ++size < 9);
}

const modeLines = {
  classic: 'Rarer answers score more',
  room: 'How well do you know everyone here?',
  teams: 'Each team votes on its answer',
  last: 'One wrong answer and you are out',
  order: 'Oldest to newest, smallest to biggest',
  match: 'Meet who you have the most in common with',
};

const modeChoice = chosen => `<fieldset class="modes">
    <legend>Choose a game</legend>
    ${Object.entries(modes).map(([mode, label]) => `<label>
      <input type="radio" name="mode" value="${mode}" ${mode === chosen ? 'checked' : ''}>
      <span><b>${label}</b> ${modeLines[mode]}</span></label>`).join('')}
  </fieldset>`;

const fewest = { classic: 1, room: 3, teams: 2, last: 2, order: 1, match: 4 };

// Why the chosen game can't start yet, or nothing.
export function missingPlayers(s, mode) {
  const here = s.roster.filter(p => p.online).length;
  if (s.solo || here >= fewest[mode]) return '';
  return `${modes[mode]} needs at least ${plural(fewest[mode], 'player', 'players')}. ${here ? `Only ${here} ${here === 1 ? 'is' : 'are'} here.` : 'Nobody is here yet.'}`;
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
    ${s.notice ? `<p class="lobby-notice" role="status">${escapeText(s.notice)}</p>` : ''}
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
        ${s.solo ? '' : modeChoice(settings.mode)}
        <select name="pack" aria-label="Kind of questions">${options(packs, settings.pack)}</select>
        <select name="length" aria-label="Number of questions">${options(lengths, settings.length, 'questions')}</select>
        <select name="seconds" aria-label="Seconds per question">${options(durations, settings.seconds, 'seconds')}</select>
        <p id="start-note" role="status">${missingPlayers(s, settings.mode)}</p>
        <button class="button primary" ${missingPlayers(s, settings.mode) ? 'disabled' : ''}>Start game</button>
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
export const ordinal = n => `${n}${suffixes[ordinals.select(n)]}`;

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

export const doubled = s => s.double ? '<mark>Double points</mark> ' : '';

function answerArea(s) {
  if (!s.me) return '<p class="muted waiting">Waiting for answers on player devices</p>';
  if (s.me.answer) {
    const answer = s.unit ? `${s.me.answer} ${s.unit}` : s.me.answer;
    return `<p class="locked">${eyes(1)}${icon('check')} Locked in <b style="${fit(answer)}">${escapeText(answer)}</b></p>`;
  }
  // About the people here only the unread emails get that high.
  const words = !s.people ? ['thousand', 'million', 'billion'] : s.unit === 'emails' ? ['thousand'] : [];
  if (s.unit) return `<form id="answer-form" class="guess">
    <input name="answer" type="text" aria-label="Your guess, in ${escapeText(s.unit)}" aria-describedby="reading" placeholder="Your guess"
      maxlength="80" enterkeyhint="send" autocomplete="off" autocorrect="off" spellcheck="false" required>
    <p id="reading" role="status">${escapeText(s.unit)}</p>
    ${words.length ? `<div class="magnitudes">${words.map(word => button('magnitude', word, 'soft-button')).join('')}</div>` : ''}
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

export const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const lateLine = s => s.tv ? `<p class="late">Join at <b>${address(s.link)}</b><br>with PIN <b>${formatPin(s.pin)}</b></p>` : '';
export const timer = s => `<span id="timer" role="timer" aria-label="Seconds remaining"><b>${s.seconds}</b></span>`;
export const endButton = s => s.host ? button('reveal', 'End question', 'tool') : '';
export const meLine = (s, text) => s.me ? `<div class="my-score">${avatar(s.me.avatar)} ${name(s.me)} <b>${text}</b></div>` : '';

export const surveyRange = ({ min, max }) => `Enter a number from ${formatNumber(min)} to ${formatNumber(max)}`;

// Guess the room, before the questions. Whoever has no phone in hand, the TV or a host who only watches, sees how far they are.
export function survey(s) {
  if (s.mode === 'match') return match.survey(s);
  return s.draft ? surveyCard(s) : `<section class="round survey-wait">
    <div class="question-info"><b>Guess the room</b>${lateLine(s)}${timer(s)}</div>
    <h1>Secret survey</h1>
    <p>Answer on your phone.</p>
    <p>Nobody sees your answers. Only totals for the whole room are shown.</p>
    <div class="done-count"><span class="eyes-shut">${eyes()}</span><strong>${s.locked}</strong> <span>of ${s.size} done</span></div>
    <div class="question-footer">${s.host ? button('reveal', 'End survey', 'tool') : ''}</div>
  </section>`;
}

function surveyCard(s) {
  const { step, done, error, text } = s.draft;
  const item = s.survey[step];
  return `<section class="round survey ${done ? 'done' : ''}">
    <div class="question-info">
      <b>${done ? 'Secret survey' : `Secret survey, ${step + 1} of ${s.survey.length}`}</b>
      <b><span id="answers">${s.locked} of ${s.size}</span> done</b>
      ${timer(s)}
    </div>
    ${done ? `<div class="survey-item">
      <span class="eyes-shut">${eyes()}</span>
      <h1>Your secrets are safe</h1>
      <p class="hint">Next, everyone guesses the room's totals. Waiting for the others.</p>
    </div>` : `<div class="survey-item">
      <h1 style="${fit(item.prompt)}">${escapeText(item.prompt)}</h1>
      ${item.kind === 'number' ? `<form id="survey-form" novalidate>
        <input name="value" type="text" inputmode="decimal" value="${escapeText(text)}" placeholder="Your number" aria-label="${escapeText(item.prompt)}"
          aria-describedby="survey-note" maxlength="12" autocomplete="off" enterkeyhint="next">
        <button class="button primary">Next</button>
        <p id="survey-note" role="status" class="${error ? 'error' : ''}">${error || `${escapeText(item.unit)}, ${formatNumber(item.min)} to ${formatNumber(item.max)}`}</p>
      </form>` : `<div class="yes-no">${button('yes', 'Yes', 'button')}${button('no', 'No', 'button')}</div>`}
      <div class="survey-ways">
        ${step ? button('previous', `${icon('back', 18)} Back`, 'soft-button') : '<span></span>'}
        ${button('skip', 'Skip this one', 'soft-button')}
      </div>
    </div>`}
    <p class="secret">Your answers stay secret. Only the room's totals are shown.</p>
    ${s.host ? `<div class="question-footer">${button('reveal', 'End survey', 'tool')}</div>` : ''}
  </section>`;
}

const letters = 'ABCD';
const teamName = team => `${escapeText(team.name)} team`;
const myTeam = s => s.teams.find(team => team.id === s.me?.team);
const worth = s => `<mark>Worth ${score(s.worth)}</mark>`;

function teamPanels(s) {
  const results = s.phase === 'results';
  return `<ul class="team-panels">${s.teams.map(team => `<li class="team-${team.id} ${team.size ? '' : 'empty'} ${team.id === s.me?.team ? 'you' : ''}">
      <b class="team-name">${escapeText(team.name)}</b>
      <strong>${score(team.score)}</strong>
      ${results ? `<span class="gained ${team.gained ? '' : 'none'}">${team.gained ? `+${score(team.gained)}` : '+0'}</span>`
        : `<span class="voted" style="--share:${team.size ? team.locked / team.size : 0}">${team.size ? `${team.locked} of ${team.size} voted` : 'Nobody here'}</span>`}
    </li>`).join('')}</ul>`;
}

function teamQuestion(s) {
  const team = myTeam(s);
  const votes = s.me?.votes ?? [0, 0, 0, 0];
  const most = Math.max(...votes, 1);
  const chosen = s.me?.choice;
  return `<section class="round ${team ? `my-team team-${team.id}` : 'team-show'}">
    <div class="question-info">
      ${team ? `<b class="team-name">${teamName(team)}</b>` : ''}
      <b>Question ${s.number} of ${s.rounds}</b>
      ${worth(s)}
      ${lateLine(s)}
      ${timer(s)}
    </div>
    <div class="question-card"><h1 style="${fit(s.prompt)}">${escapeText(s.prompt)}</h1></div>
    <div class="options">${s.options.map((option, i) => {
      const inside = `<b class="letter">${letters[i]}</b><span style="${fit(option)}">${escapeText(option)}</span>`;
      return team ? `<button type="button" class="option" data-action="vote" data-choice="${i}" aria-pressed="${chosen === i}" style="--share:${votes[i] / most}">
        ${inside}<b class="count" aria-label="${plural(votes[i], 'vote', 'votes')} in your team">${votes[i] || ''}</b></button>` : `<div class="option">${inside}</div>`;
    }).join('')}</div>
    ${team ? `<p class="hint">${chosen == null ? "Tap an answer. Your team's top pick is the one that counts."
      : `You voted ${letters[chosen]}. Tap another to switch, until time is up.`}</p>` : teamPanels(s)}
    <div class="question-footer">${meLine(s, `${s.me?.score} right`)}${endButton(s)}</div>
  </section>`;
}

// Builds up, on the TV and on the phones alike: what each team said, then the right answer, then the points. See .reveal in style.css.
function teamResults(s) {
  const last = s.number === s.rounds;
  const team = myTeam(s);
  const said = team && (team.choice == null ? 'Nobody on your team voted' : `Your team said <b>${letters[team.choice]}, ${escapeText(s.options[team.choice])}</b>`);
  return `<section class="results team-results reveal">
    ${team ? `<div class="result-note team-${team.id}">
      <p class="team-name">${teamName(team)}</p>
      <p>${said}</p>
      <div class="verdict">
        <strong style="--chars:${score(team.gained).length + 1}">+${score(team.gained)}</strong>
        <p><b>${team.right ? 'Right!' : `${team.choice == null ? 'It was' : "Wrong. It's"} ${letters[s.correct]}, ${escapeText(s.options[s.correct])}`}</b>${
          s.me.choice != null && (s.me.choice === s.correct) !== !!team.right ? `<br>${team.right ? 'You voted for something else.' : 'You had it right yourself.'}` : ''}</p>
      </div>
    </div>` : ''}
    <h1 class="page-title">Question ${s.number} of ${s.rounds} ${worth(s)}</h1>
    <p class="subheading" style="${fit(s.prompt)}">${escapeText(s.prompt)}</p>
    <ul class="options">${s.options.map((option, i) => `<li class="option ${i === s.correct ? 'right' : 'wrong'}">
      <b class="letter">${i === s.correct ? icon('check', 30) : letters[i]}</b><span style="${fit(option)}">${escapeText(option)}${i === s.correct ? '<small>Right answer</small>' : ''}</span>
      <span class="picks">${s.teams.map((t, order) => t.choice === i ? `<b class="team-${t.id}" style="--order:${order}">${escapeText(t.name)}</b>` : '').join('')}</span>
    </li>`).join('')}</ul>
    ${teamPanels(s)}
    ${proceed(s, last)}
  </section>`;
}

export const proceed = (s, last, next = 'question') => `${s.host ? button('next', last ? 'Show podium' : `Next ${next}`, 'button primary proceed') : ''}
  ${s.auto ? `<p class="waiting">${last ? 'The podium' : `The next ${next}`} is coming</p>` : s.host ? '' : '<p class="waiting">Waiting for the host</p>'}`;

const standing = alive => `<strong>${alive}</strong> <span>still in</span>`;

// Also for someone who comes back and wasn't there when it happened.
const whyOut = ({ wentOut }) => !wentOut ? 'You joined after the start'
  : `${wentOut.missed ? 'No answer to' : 'Wrong on'} statement ${wentOut.number}`;

function lastQuestion(s) {
  const chosen = s.me?.choice;
  return `<section class="round last-round ${s.me && !s.me.alive ? 'is-out' : ''}">
    <div class="question-info">
      <b>Statement ${s.number}</b>
      <b><span id="answers">${s.locked}/${s.size}</span> answered</b>
      ${lateLine(s)}
      ${timer(s)}
    </div>
    ${s.me ? `<p class="fate"><b>${s.me.alive ? "You're in" : "You're out"}</b> ${s.me.alive ? `${s.alive} of ${s.started} left` : whyOut(s.me)}</p>` : ''}
    <div class="question-card"><h1 style="${fit(s.prompt)}">${escapeText(s.prompt)}</h1></div>
    <div class="last-foot">
      ${s.me ? '' : `<p class="alive-count">${standing(s.alive)}</p>`}
      <div class="true-false">${s.options.map((option, i) => s.me ? `<button type="button" class="button side-${i}" data-action="vote" data-choice="${i}"
          aria-pressed="${chosen === i}" ${chosen == null || chosen === i ? '' : 'disabled'}>${chosen === i ? icon('check', 34) : ''}${option}</button>`
        : `<b class="side-${i}">${option}</b>`).join('')}</div>
    </div>
    ${s.me ? `<p class="hint">${chosen == null ? `${s.me.alive ? '' : 'Keep playing for fun. '}One tap, and it is final.` : `Locked in: ${s.options[chosen]}.`}</p>` : ''}
    ${s.host ? `<div class="question-footer">${endButton(s)}</div>` : ''}
  </section>`;
}

function fateNote(s) {
  const { me } = s;
  const right = me.choice === s.correct;
  const [title, line] = me.alive ? ["You're in", right ? `Right. ${plural(s.alive, 'player is', 'players are')} still in.` : "Everyone still in got it wrong, so nobody goes out."]
    : me.out ? ["You're out", `${me.choice == null ? 'No answer in time' : 'Wrong this time'}. Keep playing for fun, there's more to guess.`]
    : [right ? 'Right!' : me.choice == null ? 'No answer' : 'Wrong', `You're out. ${whyOut(me)}. Keep playing for fun.`];
  return `<div class="result-note ${me.alive ? 'safe' : me.out ? 'just-out shut' : right ? '' : 'shut'}">
    <p>${me.choice == null ? "You didn't answer" : `You said <b>${s.options[me.choice]}</b>`}</p>
    <div class="verdict">${eyes()}<strong style="--chars:${title.length}">${title}</strong><p>${line}</p></div>
  </div>`;
}

const chips = players => players.map(p => `<div class="player-chip">${avatar(p.avatar)}${name(p)}</div>`).join('');

function lastResults(s) {
  return `<section class="results last-results reveal">
    ${s.me ? fateNote(s) : ''}
    <div class="fact">
      <h1 class="page-title">Statement ${s.number}</h1>
      <p class="subheading" style="${fit(s.prompt)}">${escapeText(s.prompt)}</p>
      <p class="answer-word side-${s.correct}"><b>${s.options[s.correct]}</b></p>
      <p class="why">${escapeText(s.fact)}</p>
    </div>
    <p class="alive-count">${standing(s.alive)}</p>
    <div class="out">
      <h2>${s.out.length ? `${s.out.length} just went out` : s.spared ? 'Everyone missed it, so nobody goes out' : 'Nobody went out'}</h2>
      ${s.out.length ? `<div class="roster ${s.out.length > 20 ? 'faces' : ''}">${chips(s.out)}</div>` : ''}
    </div>
    ${proceed(s, s.over, 'statement')}
  </section>`;
}

export function question(s) {
  if (s.mode === 'match') return match.question(s);
  if (s.mode === 'teams') return teamQuestion(s);
  if (s.mode === 'last') return lastQuestion(s);
  if (s.mode === 'order') return order.question(s);
  return `<section class="round q${s.number % 3}${s.unit ? ' numbers' : ''}">
    <div class="question-info">
      <b>Question ${s.number} of ${s.rounds}</b>
      <b><span id="answers">${s.locked}/${s.size}</span> answered</b>
      ${s.tv ? `<p class="late">Join at <b>${address(s.link)}</b><br>with PIN <b>${formatPin(s.pin)}</b></p>` : ''}
      <span id="timer" role="timer" aria-label="Seconds remaining"><b>${s.seconds}</b></span>
    </div>
    <div class="question-card">
      <h1 style="${fit(s.prompt)}">${escapeText(s.prompt)}</h1>
      <p class="hint">${doubled(s)}${s.people ? `From ${plural(s.people, 'person', 'people')} here. ` : ''}${s.unit ? s.people ? 'Closest guess gets the most points.' : 'Closest guess gets the most points. Same guess, same points.'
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

export function board(kind, title, rows, empty) {
  return `<section class="board ${kind}">
    <h2>${title}</h2>
    ${rows.length ? `<ol class="${rows.length > 3 ? 'many' : ''}">${rows.join('')}</ol>` : `<p class="no-answers">${eyes()}${empty}</p>`}
  </section>`;
}

export const scoreRow = (p, i, s) => `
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
  if (s.mode === 'match') return match.results(s);
  if (s.mode === 'teams') return teamResults(s);
  if (s.mode === 'last') return lastResults(s);
  if (s.mode === 'order') return order.results(s);
  const last = s.number === s.rounds;
  return `<section class="results${s.unit ? ' numbers' : ''}">
    ${s.me ? resultNote(s) : ''}
    <h1 class="page-title">Round ${s.number} results ${doubled(s)}</h1>
    <p class="subheading" style="${fit(s.prompt)}">${escapeText(s.prompt)}</p>
    ${s.unit ? `<p class="truth" style="--chars:${Math.max(4, formatNumber(s.truth).length)}"><b>${formatNumber(s.truth)}</b> ${escapeText(s.unit)}${s.people ? ` <small>from ${plural(s.people, 'person', 'people')}</small>` : ''}</p>` : ''}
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

const finish = s => s.host ? button('again', 'Play again', 'button primary proceed') : '<p class="waiting">Waiting for the host</p>';

function teamPodium(s) {
  const placed = s.teams.map(team => ({ ...team, place: 1 + s.teams.filter(other => other.score > team.score).length }));
  const winners = placed.filter(team => team.place === 1);
  const [first, second, third, fourth] = placed;
  const mine = placed.find(team => team.id === s.me?.team);
  return `<section class="podium team-podium">
      ${confetti()}
      <h1 class="page-title">${winners.length > 1 ? "It's a tie" : `${teamName(first)} wins`}</h1>
      <ol class="steps">${[third, first, second, fourth].filter(Boolean).map(team => `<li class="step place-${team.place} team-${team.id}" aria-label="Place ${team.place}">
        ${eyes(team.place - 1)}
        <div class="stand"><span class="winner-name" style="${fit(team.name)}">${escapeText(team.name)}</span><b>${team.place}</b><strong>${score(team.score)} pts</strong></div>
      </li>`).join('')}</ol>
      ${s.star ? `<div class="star">${avatar(s.star.avatar, 'moving')}<div><p>Star player</p><p class="winner-name" style="${fit(s.star.name)}">${escapeText(s.star.name)}</p>
        <p>${s.star.score} of ${s.rounds} right</p></div></div>` : ''}
      ${mine ? `<p class="placement">Your team, ${escapeText(mine.name)}, finished <strong>#${mine.place}</strong>. You got <strong>${s.me.score} right</strong>.</p>` : ''}
      ${finish(s)}
    </section>`;
}

function lastPodium(s) {
  const [winner] = s.winners;
  const alone = s.winners.length === 1;
  const others = s.leaders.filter(p => !s.winners.some(w => w.id === p.id));
  return `<section class="podium last-podium ${alone ? 'alone' : ''}">
      ${confetti()}
      ${alone ? `<div class="survivor">${avatar(winner.avatar, 'moving')}<h1 class="page-title"><span class="winner-name" style="${fit(winner.name)}">${escapeText(winner.name)}</span> is the last one standing</h1></div>`
        : `<h1 class="page-title">${s.winners.length ? `${s.winners.length} last ones standing` : 'Nobody is left'}</h1>
      <div class="roster" data-winners="${Math.min(s.winners.length, 9)}">${chips(s.winners)}</div>`}
      ${others.length ? `<div class="lasted"><h2>Lasted longest</h2><ol>${others.slice(0, 4).map(p => `<li>${avatar(p.avatar)}${name(p)}<b>${plural(p.survived, 'statement', 'statements')}</b></li>`).join('')}</ol></div>` : ''}
      ${s.me ? `<p class="placement">${s.winners.some(w => w.id === s.me.id) ? 'You made it to the end!' : `You lasted <strong>${plural(s.me.survived, 'statement', 'statements')}</strong>. ${whyOut(s.me)}.`}</p>` : ''}
      ${finish(s)}
    </section>`;
}

export function podium(s) {
  if (s.mode === 'teams') return teamPodium(s);
  if (s.mode === 'last') return lastPodium(s);
  const [first, second, third, ...others] = s.leaders;
  return `<section class="podium">
      ${confetti()}
      <h1 class="page-title">Final podium</h1>
      <ol class="steps">${podiumStep(second, 2)}${podiumStep(first, 1)}${podiumStep(third, 3)}</ol>
      <div class="runners">${others.map((p, i) =>
        `<div><b>${i + 4}</b> ${avatar(p.avatar)}${name(p)}<strong>${score(p.score)} pts</strong></div>`).join('')}</div>
      ${s.me ? `<p class="placement">You finished <strong>#${s.me.place}</strong> with <strong>${score(s.me.score)} pts</strong></p>` : ''}
      ${s.me?.met?.length ? match.met(s.me.met) : ''}
      ${finish(s)}
    </section>`;
}

export const closeButton = `<button class="close-dialog" data-action="close" aria-label="Close">${icon('close')}</button>`;

export function help() {
  return `<h2 id="dialog-title">How to play</h2>
    <div class="instructions">
      <p><b>Get together.</b> Scan the QR code on the TV, or type in the game PIN.</p>
      <p>The host picks the game.</p>
      <p><b>${modes.room}.</b> Answer a short secret survey about yourself, then guess the numbers for everyone here, like the average age. Only totals are shown.</p>
      <p><b>${modes.teams}.</b> You're put in a team. Everyone votes on the same question, and your team's top pick is its answer. Later questions are worth more.</p>
      <p><b>${modes.last}.</b> True or false? One wrong answer and you're out, but you can keep playing for fun. The last player left wins.</p>
      <p><b>${modes.order}.</b> Tap four things in order, first to last. You get 250 points for each one in the right place, and up to 200 more for speed if all four are.</p>
      <p><b>${modes.match}.</b> Tap a few quick answers, then look for the person you have the most in common with. Type in the code on their phone, and you both score.</p>
      <p><b>${modes.classic}.</b> The rarer your answer, the more it's worth. Here is how that one works:</p>
      <p><b>Type a rare answer.</b> Everyone gets the same prompt, like "Name something that beeps." The rarer your answer, the more it's worth. If it's not on the list, try another.</p>
      <p><b>Be the only one.</b> Say the same as someone else and you split the points.</p>
      ${rarityScale()}
      <p><b>Or guess a number.</b> Some questions ask how many. The closest guess gets 1,000 points, the next closest 900, and so on. The same guess gets the same points, with no splitting.</p>
      <p><b>Finish strong.</b> The last question is worth double points. The highest total wins, and speed only decides equal totals.</p>
    </div>
    ${button('close', 'Got it')}`;
}

export function endPrompt() {
  return `<h2 id="dialog-title">End the game?</h2>
    <p class="muted">This will close the game for everyone.</p>
    <div class="confirm">${button('close', 'Cancel', 'button secondary')}
    ${button('leave', 'End game')}</div>`;
}
