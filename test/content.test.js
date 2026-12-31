import test from 'node:test';
import assert from 'node:assert/strict';
import { survey } from '../survey.js';
import { trivia } from '../trivia.js';
import { statements } from '../statements.js';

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
