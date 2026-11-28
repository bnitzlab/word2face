import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateAlgebra, lookupWord } from '../src/words.js';

test('algebra matches arithmetic before centering and preserves unclipped scores', async t => {
  const controls = 170;
  const words = ['king', 'man', 'woman'];
  const unit = [[0.6, 0.8, 0], [0, 0.6, 0.8], [1, 0, 0]];
  const mean = Array.from({ length: controls }, (_, axis) =>
    unit.reduce((sum, vector) => sum + (vector[axis] ?? 0), 0) / unit.length);
  const packed = Float32Array.from(words.flatMap((_, row) =>
    mean.map((value, axis) => (unit[row][axis] ?? 0) - value)));
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  globalThis.document = { baseURI: 'https://word2face.test/' };
  t.after(() => {
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async url => {
    if (url.pathname.endsWith('words.json')) return Response.json(words);
    if (url.pathname.endsWith('manifest.json')) return Response.json({
      controls, wordCount: words.length, scalePerAxis: mean.map(() => 0.2), projectedMean: mean,
    });
    assert.ok(url.pathname.endsWith('scores.bin'));
    return new Response(packed.buffer);
  };

  for (const operators of [['+', '+'], ['+', '-'], ['-', '+'], ['-', '-']]) {
    for (const count of [2, 3]) {
      const texts = [words[0], words[1], count === 3 ? words[2] : '  '];
      const result = await calculateAlgebra(texts, operators);
      const signs = [1, ...operators.map(operator => operator === '+' ? 1 : -1)];
      for (let axis = 0; axis < controls; axis++) {
        const expected = unit.slice(0, count).reduce((sum, vector, row) =>
          sum + signs[row] * (vector[axis] ?? 0), -mean[axis]);
        assert.ok(Math.abs(result.scores[axis] - expected) < 1e-7,
          `${texts.join(', ')} with ${operators.join(', ')} on axis ${axis}`);
      }
      assert.equal(result.isAlgebra, true);
      assert.ok(result.scores.some(score => Math.abs(score) > 0.2), 'Arithmetic must precede clipping');
      assert.equal(result.word.split(' ').length, count * 2 - 1);
    }
  }

  const identity = await calculateAlgebra([' KING ', 'man', 'man'], ['-', '+']);
  const king = await lookupWord('king');
  assert.equal(identity.word, 'king − man + man');
  for (let axis = 0; axis < controls; axis++) {
    assert.ok(Math.abs(identity.scores[axis] - king.scores[axis]) < 1e-7);
  }
  const zero = await calculateAlgebra(['king', 'king', ''], ['-', '+']);
  for (let axis = 0; axis < controls; axis++) {
    assert.ok(Math.abs(zero.scores[axis] + mean[axis]) < 1e-7);
  }
  await assert.rejects(calculateAlgebra(['king', 'missing', ''], ['-', '+']),
    error => error.termIndex === 1 && /vocabulary/.test(error.message));
  await assert.rejects(calculateAlgebra(['king', 'man', 'two words'], ['-', '+']),
    error => error.termIndex === 2 && error.message === 'Enter one word.');
});
