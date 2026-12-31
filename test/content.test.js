import test from 'node:test';
import assert from 'node:assert/strict';
import { survey } from '../survey.js';
import { trivia } from '../trivia.js';
import { statements } from '../statements.js';
import { closest, normalize, questions } from '../questions.js';

const count = (list, key) => list.reduce((sum, item) => ({ ...sum, [key(item)]: (sum[key(item)] ?? 0) + 1 }), {});
const unique = list => assert.equal(new Set(list.map(text => text.toLowerCase())).size, list.length);
const link = item => assert.match(item.source, /^https:\/\/\S+$/, item.source);

test('survey items are complete and age comes first', () => {
  assert.equal(survey[0].id, 'age');
  assert.deepEqual(survey[0].stats.map(stat => stat.of), ['average', 'highest', 'lowest']);
  unique(survey.map(item => item.id));
  unique(survey.flatMap(item => [item.prompt, ...item.stats.map(stat => stat.prompt)]));
  for (const { id, kind, prompt, unit, min, max, stats, bot } of survey) {
    assert.ok(prompt.length <= 70 && unit && min < max && stats.length, id);
    for (const stat of stats) {
      assert.ok(stat.prompt.length <= 110 && stat.unit, stat.prompt);
      assert.ok((kind === 'yesno' ? ['yes'] : ['average', 'highest', 'lowest', 'total']).includes(stat.of), id);
    }
    if (kind === 'yesno') assert.ok(bot > 0 && bot < 1, id);
    else assert.ok(kind === 'number' && min <= bot[0] && bot[0] < bot[1] && bot[1] <= max, id);
  }
});

test('trivia has 12 questions a level, four options and one right answer', () => {
  assert.deepEqual(count(trivia, item => item.level), { 1: 12, 2: 12, 3: 12, 4: 12, 5: 12 });
  assert.ok(trivia.filter(item => item.topic === 'North Carolina').length >= 12);
  unique(trivia.map(item => item.prompt));
  for (const item of trivia) {
    link(item);
    assert.ok(item.topic && item.prompt.length <= 110, item.prompt);
    assert.equal(item.options.length, 4, item.prompt);
    unique(item.options);
    for (const option of item.options) assert.ok(option && option.length <= 28, option);
    assert.ok(Number.isInteger(item.correct) && item.correct >= 0 && item.correct < 4, item.prompt);
  }
  assert.deepEqual(count(trivia, item => item.correct), { 0: 15, 1: 15, 2: 15, 3: 15 });
});

test('statements are 20 a level and half true at every level', () => {
  assert.equal(statements.length, 60);
  unique(statements.map(item => item.text));
  for (const level of [1, 2, 3]) {
    assert.deepEqual(count(statements.filter(item => item.level === level), item => item.true), { true: 10, false: 10 });
  }
  for (const item of statements) {
    link(item);
    assert.ok(item.topic && item.text.length <= 90 && item.fact && item.fact.length <= 110, item.text);
  }
});

// Everything on a list has to be reachable as people really type it, and answered with itself.
test('answers count however they are typed', () => {
  const find = (prompt, text) => {
    const question = questions.find(q => q.prompt.includes(prompt));
    return (question.answers.get(normalize(text)) ?? closest(question, normalize(text)))?.text;
  };
  for (const [prompt, text, answer] of [
    ['an emoji', '😂', 'Laughing crying'], ['an emoji', '😂😂😂', 'Laughing crying'], ['an emoji', '👍🏽', 'Thumbs up'], ['an emoji', '❤️', 'Heart'],
    ['an emoji', 'Skull 💀', 'Skull'], ['an emoji', '🤷🏾‍♀️', 'Shrug'], ['dog breed', 'Beagle dog', 'Beagle'], ['dog breed', ' beagles 🐶 ', 'Beagle'],
    ['dog breed', 'poodels', 'Poodle'], ['dog breed', 'huskies', 'Husky'], ['a card game', 'The Uno card game', 'Uno'], ['a card game', 'Go-Fish', 'Go Fish'],
    ['NBA team', 'Lakers', 'Los Angeles Lakers'], ['NBA team', 'laker', 'Los Angeles Lakers'], ['a pasta', 'Mac + cheese', 'Mac and cheese'],
    ['a pasta', 'Mac & Cheese', 'Mac and cheese'], ['a board game', 'monoply', 'Monopoly'], ['uses a ball', 'baskeball', 'Basketball'],
  ]) assert.equal(find(prompt, text), answer, text);
});

test('every answer on a list finds itself, and a slip never finds another', () => {
  const wrong = [];
  for (const q of questions) {
    assert.ok(q.groups.flat().length >= 25, q.prompt);
    for (const answer of q.groups.flat()) {
      assert.equal(q.answers.get(normalize(answer.text)), answer, answer.text);
      if (q.strict || !/^[a-z]{8,}$/i.test(answer.text)) continue;
      const word = normalize(answer.text);
      const slip = word.slice(0, 4) + word.slice(5);
      const found = q.answers.has(slip) ? undefined : closest(q, slip);
      if (found && found !== answer) wrong.push(`${answer.text}: ${slip} is ${found.text}`);
    }
  }
  // Without its S, Kingstown is the town of King.
  assert.deepEqual(wrong.filter(text => !text.startsWith('Kingstown')), []);
});
