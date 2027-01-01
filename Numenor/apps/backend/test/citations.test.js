// "Ask AI which source fits": node --test test/citations.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePicks, rankSources } from '../src/services/ai/citations.js';

test('only keys of the list are kept, once each', () => {
  const keys = new Set(['a', 'b']);
  assert.deepEqual(parsePicks('Sure:\n```json\n[{"key":"b","reason":"fits"},{"key":"invented"},{"key":"b"},"a"]\n```', keys),
    [{ key: 'b', reason: 'fits' }, { key: 'a', reason: '' }]);
  assert.deepEqual(parsePicks('[]', keys), []);
  assert.throws(() => parsePicks('I do not know.', keys));
});

test('a long bibliography is cut to the closest sources', () => {
  const sources = Array.from({ length: 300 }, (_, i) => ({ key: `k${i}`, title: `Unrelated topic number ${i}` }));
  sources.push({ key: 'vaswani2017attention', title: 'Attention Is All You Need' });
  const shown = rankSources('The Transformer relies on attention [CITE HERE].', sources, 50);
  assert.equal(shown.length, 50);
  assert.equal(shown[0].key, 'vaswani2017attention');
});
