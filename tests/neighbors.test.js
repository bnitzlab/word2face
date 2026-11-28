import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { calculateAlgebra, getNeighbors, lookupWord } from '../src/words.js';

test('algebra neighbours match the original 300-dimensional vectors', async t => {
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  globalThis.document = { baseURI: 'https://word2face.test/' };
  t.after(() => {
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
  });
  let embeddingRequests = 0;
  globalThis.fetch = async url => {
    const filename = url.pathname.split('/').at(-1);
    if (filename === 'embeddings.bin.gz' && ++embeddingRequests === 1) return new Response('', { status: 503 });
    return new Response(await readFile(new URL('../public/words/' + filename, import.meta.url)));
  };

  const kingNeighbors = ['kings', 'queen', 'monarch', 'prince', 'sultan', 'ruler', 'princes', 'throne', 'royal', 'kingdom'];
  assert.deepEqual(await getNeighbors('king'), kingNeighbors);
  assert.deepEqual(await getNeighbors(await lookupWord('king')), kingNeighbors);

  // Expected rankings were calculated independently from the pinned source with NumPy.
  const cases = [
    [['king', 'man', 'woman'], ['-', '+'], ['queen', 'monarch', 'princess', 'prince', 'kings', 'queens', 'sultan', 'monarchy', 'throne', 'royal']],
    [['king', 'queen', ''], ['+', '+'], ['monarch', 'kings', 'princess', 'queens', 'prince', 'royal', 'princes', 'throne', 'royals', 'ruler']],
    [['king', 'man', ''], ['-', '+'], ['kings', 'queen', 'monarch', 'kingdom', 'princes', 'monarchy', 'sultan', 'throne', 'royal', 'thrones']],
    [['king', 'man', 'woman'], ['-', '-'], ['kings', 'kingdom', 'ceo', 'thrones', 'kingdoms', 'princes', 'mailto', 'yearend', 'royalty', 'md']],
    [['king', 'man', 'man'], ['-', '+'], kingNeighbors],
  ];
  const first = await calculateAlgebra(cases[0][0], cases[0][1]);
  assert.equal(embeddingRequests, 0, 'Ordinary words and algebra portraits must not download the vector table');
  await assert.rejects(getNeighbors(first), /Could not load word vectors/);
  for (const [words, operators, expected] of cases) {
    const result = await calculateAlgebra(words, operators);
    assert.deepEqual(await getNeighbors(result), expected, result.word);
  }
  assert.equal(embeddingRequests, 2, 'Retry a failed download and reuse the successful vector table');
  const zero = await calculateAlgebra(['king', 'king', ''], ['-', '+']);
  await assert.rejects(getNeighbors(zero), /zero vector/);

  // Some static hosts label the .gz response with Content-Encoding; fetch decodes it.
  const { getNeighbors: decodedNeighbors } = await import('../src/words.js?decoded-response');
  globalThis.fetch = async url => {
    const filename = url.pathname.split('/').at(-1);
    const data = await readFile(new URL('../public/words/' + filename, import.meta.url));
    return filename === 'embeddings.bin.gz'
      ? new Response(gunzipSync(data), { headers: { 'Content-Encoding': 'gzip' } })
      : new Response(data);
  };
  assert.deepEqual(await decodedNeighbors(first), cases[0][2]);
});
