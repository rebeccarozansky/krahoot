// Put it in order: its screens, and what this phone has tapped so far.
import { board, doubled, endButton, escapeText, fit, icon, lateLine, meLine, ordinal, plural, proceed, score, scoreRow, timer } from './views.js';

const draftKey = 'krahoot-order';
// { key, places, sent }. A place is the number of an item, or null. In localStorage, so that it is still there
// after a reload, or in a new tab when someone scans the code again.
let draft;

export const places = () => draft.places;

// Puts what this phone has into the state, unless the server has it already.
export function recall(state) {
  if (state.mode !== 'order' || state.phase !== 'question' || !state.me) {
    if (draft) localStorage.removeItem(draftKey);
    draft = null;
    return;
  }
  const key = `${state.pin}/${state.turn}/${state.me.id}`;
  if (draft?.key !== key) {
    const saved = JSON.parse(localStorage.getItem(draftKey) ?? '{}');
    draft = saved.key === key ? saved : { key, places: state.options.map(() => null), sent: false };
  }
  if (state.me.order) Object.assign(draft, { places: state.me.order, sent: true });
}

const save = () => localStorage.setItem(draftKey, JSON.stringify(draft));

// In the first empty place, or out of the place it has. Whether anything changed.
export function place(state, item) {
  if (!draft || draft.sent || state.phase !== 'question') return false;
  const { places } = draft;
  const at = places.indexOf(item);
  if (at >= 0) places[at] = null;
  else places[places.indexOf(null)] = item;
  save();
  return true;
}

// Whether there was something to lock in.
export function lock(state) {
  if (!draft || draft.sent || state.phase !== 'question' || draft.places.every(item => item === null)) return false;
  draft.sent = true;
  save();
  return true;
}

// Locked in here, but the server hasn't said so yet.
export const unheard = state => !!draft?.sent && !state.me?.order;

export function unlock(state) {
  if (!unheard(state)) return false;
  draft.sent = false;
  save();
  return true;
}

const ends = s => `<p class="order-ends"><b>1</b><span>${escapeText(s.from)}</span><i aria-hidden="true"></i><span>${escapeText(s.to)}</span><b>${s.options.length}</b></p>`;
const wait = i => `style="--turn:${i}"`;

export function question(s) {
  const mine = s.me ? draft.places : [];
  const left = mine.filter(item => item === null).length;
  const locked = s.me && draft.sent;
  return `<section class="round order-round q${s.number % 3} ${locked ? 'is-locked' : ''} ${s.double ? 'is-double' : ''}">
    <div class="question-info">
      <b>Question ${s.number} of ${s.rounds}</b>
      <b><span id="answers">${s.locked} of ${s.size}</span> answered</b>
      ${lateLine(s)}
      ${timer(s)}
    </div>
    <div class="question-card">
      <h1 style="${fit(s.prompt)}">${escapeText(s.prompt)}</h1>
      ${s.double ? `<p class="hint">${doubled(s)}</p>` : ''}
    </div>
    ${ends(s)}
    <div class="order-items">${s.options.map((text, i) => {
      const at = mine.indexOf(i);
      const inside = `<span style="${fit(text)}">${escapeText(text)}</span>`;
      if (!s.me) return `<div class="order-item item-${i}">${inside}</div>`;
      return `<button type="button" class="order-item item-${i}" data-action="place" data-item="${i}" aria-pressed="${at >= 0}" ${locked ? 'disabled' : ''}
        aria-label="${escapeText(text)}${at >= 0 ? `, ${ordinal(at + 1)}` : ''}"><b class="order-place">${at >= 0 ? at + 1 : ''}</b>${inside}</button>`;
    }).join('')}</div>
    ${!s.me ? '' : locked ? `<p class="order-done" role="status">${icon('check', 26)} Locked in</p>`
      : `<button type="button" class="button primary" data-action="lockOrder" ${left ? 'disabled' : ''}>${
        left === mine.length ? `Start with: ${escapeText(s.from)}` : left ? `${left} more to tap` : 'Lock in'}</button>
      <p class="order-undo">Tap one again to take it back.</p>`}
    <div class="question-footer">${meLine(s, `${score(s.me?.score ?? 0)} pts`)}${endButton(s)}</div>
  </section>`;
}

function note(s) {
  const { pick, place } = s.me;
  return `<div class="result-note order-note ${pick?.points ? `got-${pick.exact}` : 'missed'}">
    <p class="order-suspense">Here comes the right order</p>
    <div class="order-verdict">
      <strong style="--chars:${score(pick?.points ?? 0).length + 1}">+${score(pick?.points ?? 0)}</strong>
      <p><b>${!pick ? 'No answer' : pick.exact === s.right.length ? 'All four right!' : `${pick.exact || 'None'} in the right place`}</b>${
        pick?.bonus ? `<br>Includes ${score(pick.bonus)} for speed` : ''}</p>
      <p>You are <b>#${place} of ${s.size}</b></p>
    </div>
  </div>`;
}

// The right order comes in one at a time, then how many had it, then the scores. See --turn in order.css.
export function results(s) {
  const last = s.number === s.rounds;
  return `<section class="results order-results">
    ${s.me ? note(s) : ''}
    <h1 class="page-title">Question ${s.number} of ${s.rounds} ${doubled(s)}</h1>
    <p class="subheading" style="${fit(s.prompt)}">${escapeText(s.prompt)}</p>
    <ol class="order-answer">${s.right.map((item, i) => {
      const at = s.me?.pick ? s.me.pick.order.indexOf(item) : -1;
      return `<li class="order-item item-${item}" ${wait(i)}><b class="order-place">${i + 1}</b>
        <span style="${fit(s.options[item])}">${escapeText(s.options[item])}${s.me?.pick
          ? `<small>${at === i ? 'You had it right' : at < 0 ? 'You left it out' : `You said ${ordinal(at + 1)}`}</small>` : ''}</span>
        <strong>${escapeText(s.shown[i])}</strong></li>`;
    }).join('')}</ol>
    <p class="order-perfect" ${wait(4)}>${!s.answered ? 'Nobody answered this time'
      : s.perfect ? `<b>${s.perfect}</b> of ${plural(s.answered, 'person', 'people')} had all four right`
      : 'Nobody had all four right'}</p>
    ${board('totals', 'Total scores', s.leaders.map((p, i) => scoreRow(p, i, s)))}
    ${proceed(s, last)}
  </section>`;
}
