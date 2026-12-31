// Find your match, on phones and on the TV. The rest of the page is in views.js.
import { avatar, board, button, escapeText, eyes, fit, icon, lateLine, meLine, name, plural, proceed, score, scoreRow, timer } from './views.js';

const promise = 'Only a match sees what you both picked. Nobody sees the rest.';
const time = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

// Whoever has no phone in hand, the TV or a host who only watches, sees how far they are.
export function survey(s) {
  return s.draft ? surveyCard(s) : `<section class="round survey-wait match">
    <div class="question-info"><b>Get ready</b>${lateLine(s)}${timer(s)}</div>
    <h1>Find your match</h1>
    <p>Tap a few quick answers on your phone.</p>
    <p>${promise} You can skip any question.</p>
    <div class="done-count"><strong>${s.locked}</strong> <span>of ${s.size} done</span>${eyes()}</div>
    <div class="question-footer">${s.host ? button('reveal', 'Start matching', 'tool') : ''}</div>
  </section>`;
}

function surveyCard(s) {
  const { step, done } = s.draft;
  const item = s.survey[step];
  return `<section class="round survey match ${done ? 'done' : ''}">
    <div class="question-info">
      <b>${done ? 'Find your match' : `Question ${step + 1} of ${s.survey.length}`}</b>
      <b><span id="answers">${s.locked} of ${s.size}</span> done</b>
      ${timer(s)}
    </div>
    ${done ? `<div class="survey-item">
      ${eyes()}
      <h1 style="${fit('Looking for your match')}">Looking for your match</h1>
      <p class="hint">In a moment you'll see who it is. Then go and find them.</p>
    </div>` : `<p class="promise">${promise}</p>
    <div class="survey-item">
      <h1 style="${fit(item.prompt)}">${escapeText(item.prompt)}</h1>
      <div class="picks-list">${item.options.map((option, i) =>
        `<button type="button" class="button" data-action="pick" data-choice="${i}">${escapeText(option)}</button>`).join('')}</div>
      <div class="survey-ways">
        ${step ? button('previous', `${icon('back', 18)} Back`, 'soft-button') : '<span></span>'}
        ${button('skip', 'Skip this one', 'soft-button')}
      </div>
    </div>`}
    ${s.host ? `<div class="question-footer">${button('reveal', 'Start matching', 'tool')}</div>` : ''}
  </section>`;
}

const inCommon = list => list.length ? `<p>You have this in common:</p><ul>${list.map(text => `<li>${escapeText(text)}</li>`).join('')}</ul>`
  : '<p>Nothing in common yet. Find three things when you meet.</p>';

const person = mate => `<div class="mate">
    <div class="mate-who">${avatar(mate.avatar, 'moving')}<h1 style="${fit(mate.name)}">${escapeText(mate.name)}</h1></div>
    ${mate.away ? '<p class="mate-away">Their phone is asleep. If it stays that way, you get someone new.</p>' : ''}
    <div class="in-common">${inCommon(mate.common)}</div>
  </div>`;

const news = { moved: 'Your match had to go. Here is a new one.', joined: 'Someone joined you. Find either one.' };

function looking(s) {
  const { mates, code, triesLeft, pausedUntil } = s.me;
  if (!mates.length) return `<div class="nobody">${eyes()}<h1>Nobody is free right now</h1><p>You get a match as soon as somebody is.</p></div>`;
  return `<p class="match-title">${news[s.me.news] ?? (mates.length > 1 ? 'You are a group of three. Find either one.' : 'Go and find')}</p>
    <div class="mates ${mates.length > 1 ? 'two' : ''}">${mates.map(person).join('')}</div>
    <div class="codes">
      <p>Your code<b>${code}</b></p>
      <form id="answer-form" novalidate>
        <label for="their-code">Their code</label>
        <input id="their-code" name="answer" type="text" inputmode="numeric" maxlength="2" placeholder="??" autocomplete="off" enterkeyhint="send" required>
        <button class="button primary">Found!</button>
        <p class="error" role="alert" hidden></p>
      </form>
      <p id="tries" role="status" data-until="${pausedUntil}">${triesLeft < 3 ? `That's not their code. ${triesLeft ? `${plural(triesLeft, 'try', 'tries')} left.` : ''}` : ''}</p>
    </div>`;
}

function foundThem(s) {
  const { found, mates, code } = s.me;
  const waiting = mates.filter(mate => !mate.found);
  return `<div class="match-found">
      ${avatar(found.avatar, 'moving')}
      <h1 style="${fit(found.name)}">You found ${escapeText(found.name)}</h1>
      <strong>+${score(found.points)}</strong>
    </div>
    ${waiting.length ? `<p class="match-title">${waiting.map(mate => escapeText(mate.name)).join(' and ')} still has to find you. Your code is <b>${code}</b>.</p>` : ''}
    <div class="in-common">${inCommon(found.common)}</div>
    <p class="hint">Keep talking until the next round. What else do you have in common?</p>`;
}

const count = ({ found, of }) => `<strong>${found}</strong> <span>of ${plural(of, 'pair', 'pairs')} found</span>`;

const meeting = ({ people, elapsed }) => `<li>${people.map(p => avatar(p.avatar)).join('')}
    <span>${people.map(p => `<span class="player-name">${escapeText(p.name)}</span>`).join(' and ')}</span><b>${time(elapsed)}</b></li>`;

export function question(s) {
  const info = `<div class="question-info">
      <b>Round ${s.number} of ${s.rounds}</b>
      ${s.me ? `<b><span id="answers">${s.pairs.found} of ${s.pairs.of}</span> pairs</b>` : ''}
      ${lateLine(s)}${timer(s)}
    </div>`;
  const footer = `<div class="question-footer">${meLine(s, `${score(s.me?.score ?? 0)} pts`)}${s.host ? button('reveal', 'End round', 'tool') : ''}</div>`;
  if (s.me?.mates) return `<section class="round match finding ${s.me.found ? 'is-found' : ''}">${info}${s.me.found ? foundThem(s) : looking(s)}${footer}</section>`;
  return `<section class="round match match-show">${info}
    <h1>Find your match</h1>
    <ol class="match-steps">
      <li>Your phone shows who you match with.</li>
      <li>Find them in the room.</li>
      <li>Type in the code on their phone.</li>
    </ol>
    <div class="match-foot">
      <p class="pair-count">${count(s.pairs)}</p>
      <ul class="meetings">${s.latest.map(meeting).join('')}</ul>
    </div>
    ${footer}
  </section>`;
}

function resultNote({ me, size }) {
  return `<div class="result-note ${me.found ? 't1' : 'missed'}">
    ${eyes()}
    <strong style="--chars:${score(me.found?.points ?? 0).length + 1}">+${score(me.found?.points ?? 0)}</strong>
    <p>${me.found ? `You found <b>${escapeText(me.found.name)}</b>` : me.mates?.length ? `You were looking for <b>${me.mates.map(mate => escapeText(mate.name)).join(' and ')}</b>. Say hi anyway!` : 'No match this time'}</p>
    <p>You are <b>#${me.place} of ${size}</b></p>
  </div>`;
}

export function results(s) {
  const last = s.number === s.rounds;
  const { found } = s.pairs;
  return `<section class="results match-results">
    ${s.me ? resultNote(s) : ''}
    <h1 class="page-title">Round ${s.number} of ${s.rounds}</h1>
    <p class="pair-total"><strong>${found}</strong> <span>${found === 1 ? 'pair' : 'pairs'} found each other</span></p>
    <div class="boards">
      <section class="board main">${s.fastest.length ? `<h2>Fastest</h2><ul class="meetings">${s.fastest.map(meeting).join('')}</ul>` : ''}
        ${s.hellos > found ? `<p class="hellos">${plural(s.hellos, 'pair has', 'pairs have')} met in this game so far.</p>` : ''}</section>
      ${board('totals', 'Total scores', s.leaders.map((p, i) => scoreRow(p, i, s)))}
    </div>
    ${proceed(s, last, 'round')}
  </section>`;
}

// At the end, on each phone.
export const met = people => `<div class="met"><h2>You met</h2><div class="roster">${people.map(p =>
  `<div class="player-chip">${avatar(p.avatar)}${name(p)}</div>`).join('')}</div></div>`;

// The pause after too many wrong codes. `left` is what remains of the round, in milliseconds.
export function tick(game, left) {
  const node = document.querySelector('#tries');
  if (!node?.dataset?.until) return;
  const seconds = Math.ceil((Number(node.dataset.until) - (game.endsAt - left)) / 1000);
  const paused = seconds > 0;
  for (const field of document.querySelectorAll('#answer-form input, #answer-form button')) field.disabled = paused;
  if (paused) node.textContent = `Too many wrong codes. Wait ${seconds} seconds, or let them type in yours.`;
  else if (Number(node.dataset.until)) node.textContent = 'You can try once more.';
}

// People carry their phone around the room. One that goes dark loses its connection, and then its match.
// Browsers only allow this on an https page.
let lock;
export async function stayAwake(on) {
  if (!on) {
    lock?.then(sentinel => sentinel?.release());
    lock = null;
    return;
  }
  if (lock || document.hidden || !globalThis.navigator?.wakeLock) return;
  const mine = lock = navigator.wakeLock.request('screen').catch(() => null);
  const sentinel = await mine;
  const again = () => { if (lock === mine) lock = null; };
  // Refused, or let go because the page was hidden: the next message tries again.
  if (sentinel) sentinel.addEventListener('release', again);
  else again();
}
