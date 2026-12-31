import { readFileSync } from 'node:fs';

// Team trivia questions of your own, about people you know. They are in own.json, which isn't in the repository:
// { "name": "Smith", "questions": [{ "prompt": "Who is the oldest?", "options": ["Ann", "Bob"], "correct": 0 }] }
// Two to four options each, and `correct` counts from 0.
function load() {
  try {
    const { name, questions } = JSON.parse(readFileSync(new URL('./own.json', import.meta.url), 'utf8'));
    const fine = typeof name === 'string' && name && questions.length && questions.every(({ prompt, options, correct }) =>
      typeof prompt === 'string' && options.length >= 2 && options.length <= 4 && options.every(o => typeof o === 'string') && options[correct]);
    if (!fine) throw new Error('something is missing in it');
    return { name, questions };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('own.json:', error.message);
    return { name: null, questions: [] };
  }
}

export const own = load();
