import test from 'node:test';
import assert from 'node:assert/strict';
import { isWord, parseSpelling } from '../src/services/ai/spelling.js';

test('spelling accepts single words in different scripts', () => {
  for (const word of ["don't", 'naïve', 'well-known', 'می‌روم']) assert.ok(isWord(word));
  for (const word of ['', 'two words', '\\cite', 'a'.repeat(121)]) assert.ok(!isWord(word));
});

test('corrections and alternatives are distinct, bounded words', () => {
  const response = JSON.stringify({ correction: 'images',
    alternatives: ['images', 'imags', 'frames', 'frames', 'two words', '\\input{x}', 'photos', 'pictures', 'extra'] });
  assert.deepEqual(parseSpelling(response, 'imags'), { correction: 'images', alternatives: ['frames', 'photos', 'pictures'] });
  assert.deepEqual(parseSpelling('{"correction":null,"alternatives":[]}', 'images'), { correction: null, alternatives: [] });
});

test('invalid model output cannot be mistaken for a successful check', () => {
  for (const response of ['OK', '{}', '{"correction":"two words","alternatives":[]}']) {
    assert.throws(() => parseSpelling(response, 'word'), /invalid spelling/);
  }
});
