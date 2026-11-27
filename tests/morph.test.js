import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeformer } from '../src/gnm-deform.js';
import { createHeadMorph } from '../src/portrait.js';

test('word-vector morphs interpolate before clipping, including on replay', () => {
  // The first three head controls move a single vertex along x, y, and z.
  const controls = 170;
  const basis = new Int16Array(controls * 3);
  basis[0] = basis[4] = basis[8] = 1;
  const model = {
    restPositions: new Float32Array(3),
    scales: new Float32Array(controls).fill(1),
    basis,
  };
  const cutoffs = new Float64Array(controls).fill(1);
  cutoffs.set([2, 0.5, 4]);
  const source = { scores: new Float32Array(controls), cutoffs };
  const target = { scores: new Float32Array(controls), cutoffs };
  source.scores.set([4, -1.5, -2]);
  target.scores.set([0, 1.5, 2]);

  // x crosses the positive cutoff, y crosses both, and z stays inside its cutoffs.
  const expected = [
    [0.25, [2.5, -2.5, -0.625]],
    [0.5, [2.5, 0, 0]],
    [0.75, [1.25, 2.5, 0.625]],
    [1, [0, 2.5, 1.25]],
  ];
  const deform = createDeformer(model);
  const positions = model.restPositions.slice();
  for (let play = 0; play < 2; play++) {
    const sample = createHeadMorph(source, target, deform, positions);
    assert.deepEqual([...positions], [2.5, -2.5, -1.25]);
    for (const [t, vertex] of expected) {
      sample(t);
      assert.deepEqual([...positions], vertex);
    }
  }
});
