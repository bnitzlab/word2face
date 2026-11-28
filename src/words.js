const HEAD_COMPONENTS = 170;
const EMBEDDING_DIMENSIONS = 300;
const NEIGHBORS_PER_WORD = 10;
const SCORE_ROW_BYTES = HEAD_COMPONENTS * Float32Array.BYTES_PER_ELEMENT;
let vocabularyPromise;
let neighborIndexPromise;
let embeddingsPromise;

function dataUrl(name) {
  return new URL((import.meta.env?.BASE_URL ?? './') + 'words/' + name, document.baseURI);
}

async function loadVocabulary() {
  const [wordsFile, manifestFile] = await Promise.all([
    fetch(dataUrl('words.json')),
    fetch(dataUrl('manifest.json')),
  ]);
  if (!wordsFile.ok || !manifestFile.ok) throw new Error('Vocabulary download failed.');
  const [words, manifest] = await Promise.all([wordsFile.json(), manifestFile.json()]);
  const cutoffs = manifest.scalePerAxis;
  const projectedMean = manifest.projectedMean;
  if (!Array.isArray(words) || words.length !== manifest.wordCount || !words.length ||
      manifest.controls !== HEAD_COMPONENTS || !Array.isArray(cutoffs) || cutoffs.length !== HEAD_COMPONENTS ||
      !cutoffs.every(value => Number.isFinite(value) && value > 0) ||
      !Array.isArray(projectedMean) || projectedMean.length !== HEAD_COMPONENTS ||
      !projectedMean.every(Number.isFinite)) {
    throw new Error('Invalid vocabulary data.');
  }
  const rows = new Map();
  const foldedRows = new Map();
  for (const [row, word] of words.entries()) {
    rows.set(word, row);
    const folded = word.toLowerCase();
    if (!foldedRows.has(folded)) foldedRows.set(folded, row);
  }
  return {
    words,
    rows,
    foldedRows,
    fullScores: null,
    cutoffs,
    projectedMean,
  };
}

async function loadScores(vocabulary, row) {
  const start = row * HEAD_COMPONENTS;
  if (!vocabulary.fullScores) {
    const first = row * SCORE_ROW_BYTES;
    const last = first + SCORE_ROW_BYTES - 1;
    const total = vocabulary.words.length * SCORE_ROW_BYTES;
    const response = await fetch(dataUrl('scores.bin'), { headers: { Range: `bytes=${first}-${last}` } });
    if (!response.ok) throw new Error('Could not load word scores. Try again.');
    const packed = await response.arrayBuffer();
    if (response.status === 206) {
      if (response.headers.get('Content-Range') !== `bytes ${first}-${last}/${total}` ||
          packed.byteLength !== SCORE_ROW_BYTES) throw new Error('Invalid word score row.');
      return new Float32Array(packed);
    }
    // Static hosts that ignore byte ranges send the full table. Reuse it for later lookups.
    if (packed.byteLength !== total) throw new Error('Invalid word score table.');
    vocabulary.fullScores = new Float32Array(packed);
  }
  return vocabulary.fullScores.subarray(start, start + HEAD_COMPONENTS);
}

function getVocabulary() {
  vocabularyPromise ??= loadVocabulary().catch(() => {
    vocabularyPromise = undefined;
    throw new Error('Could not load the vocabulary. Try again.');
  });
  return vocabularyPromise;
}

function findRow({ rows, foldedRows }, word) {
  const row = rows.get(word) ?? foldedRows.get(word.toLowerCase());
  if (row === undefined) throw new Error('Word outside the 50,000-word vocabulary.');
  return row;
}

export async function lookupWord(text) {
  const word = text.trim();
  if (!word || /\s/u.test(word)) throw new Error('Enter one word.');

  const vocabulary = await getVocabulary();
  const row = findRow(vocabulary, word);
  return { word: vocabulary.words[row], scores: await loadScores(vocabulary, row), cutoffs: vocabulary.cutoffs };
}

export async function calculateAlgebra(texts, operators) {
  const terms = [];
  for (let index = 0; index < texts.length; index++) {
    if (index === 2 && !texts[index].trim()) continue;
    const sign = index === 0 ? 1 : operators[index - 1] === '-' ? -1 : 1;
    try {
      terms.push({ ...await lookupWord(texts[index]), sign });
    } catch (error) {
      error.termIndex = index;
      throw error;
    }
  }
  const { cutoffs, projectedMean } = await getVocabulary();
  const signSum = terms.reduce((sum, term) => sum + term.sign, 0);
  // Undo each term's centering, combine, then subtract the vocabulary mean once.
  const scores = Float32Array.from(projectedMean, (mean, axis) =>
    terms.reduce((sum, term) => sum + term.sign * term.scores[axis], (signSum - 1) * mean));
  const word = terms.map((term, index) =>
    (index === 0 ? '' : term.sign === 1 ? ' + ' : ' − ') + term.word).join('');
  return { word, scores, cutoffs, isAlgebra: true, terms: terms.map(({ word, sign }) => ({ word, sign })) };
}

async function loadEmbeddings(wordCount) {
  const response = await fetch(dataUrl('embeddings.bin.gz'));
  if (!response.ok) throw new Error('Could not load word vectors. Try again.');
  // Fetch already decodes gzip when the host supplies Content-Encoding.
  const unpacked = response.headers.get('Content-Encoding') === 'gzip'
    ? response.body : response.body.pipeThrough(new DecompressionStream('gzip'));
  const packed = new Uint8Array(await new Response(unpacked).arrayBuffer());
  const coordinates = wordCount * EMBEDDING_DIMENSIONS;
  if (packed.length !== coordinates * 2) throw new Error('The word vectors and vocabulary do not match.');
  const vectors = new Float32Array(coordinates);
  const bits = new Uint32Array(vectors.buffer);
  // The source weights are exactly representable as bfloat16, stored in two byte planes.
  for (let index = 0; index < coordinates; index++) {
    bits[index] = (packed[index] << 24) | (packed[coordinates + index] << 16);
  }
  const norms = new Float64Array(wordCount);
  for (let row = 0; row < wordCount; row++) {
    const start = row * EMBEDDING_DIMENSIONS;
    let squared = 0;
    for (let axis = 0; axis < EMBEDDING_DIMENSIONS; axis++) squared += vectors[start + axis] ** 2;
    norms[row] = Math.sqrt(squared);
    if (!Number.isFinite(norms[row]) || !norms[row]) throw new Error('Invalid word vectors.');
  }
  return { vectors, norms };
}

async function getAlgebraNeighbors(source, { words, rows }) {
  embeddingsPromise ??= loadEmbeddings(words.length).catch(error => {
    embeddingsPromise = undefined;
    throw error;
  });
  const { vectors, norms } = await embeddingsPromise;
  const query = new Float64Array(EMBEDDING_DIMENSIONS);
  const excluded = new Set();
  for (const { word, sign } of source.terms) {
    const row = rows.get(word);
    excluded.add(row);
    const start = row * EMBEDDING_DIMENSIONS;
    for (let axis = 0; axis < EMBEDDING_DIMENSIONS; axis++) {
      query[axis] += sign * vectors[start + axis] / norms[row];
    }
  }
  if (Math.hypot(...query) < 1e-12) {
    throw new Error('The result is a zero vector. Try a different expression to find neighbours.');
  }
  const best = [];
  for (let row = 0; row < words.length; row++) {
    if (excluded.has(row)) continue;
    const start = row * EMBEDDING_DIMENSIONS;
    let similarity = 0;
    for (let axis = 0; axis < EMBEDDING_DIMENSIONS; axis++) similarity += query[axis] * vectors[start + axis];
    // The query norm is constant across candidates, so it cannot change their ranking.
    similarity /= norms[row];
    if (best.length === NEIGHBORS_PER_WORD && similarity <= best[best.length - 1].similarity) continue;
    const position = best.findIndex(candidate => similarity > candidate.similarity);
    best.splice(position === -1 ? best.length : position, 0, { row, similarity });
    if (best.length > NEIGHBORS_PER_WORD) best.pop();
  }
  return best.map(({ row }) => words[row]);
}

async function loadNeighborIndex(wordCount) {
  const response = await fetch(dataUrl('neighbors.bin'));
  if (!response.ok) throw new Error('Could not load neighbours. Try again.');
  const data = new DataView(await response.arrayBuffer());
  if (data.byteLength !== wordCount * NEIGHBORS_PER_WORD * 2) {
    throw new Error('The neighbour index and vocabulary do not match.');
  }
  return data;
}

export async function getNeighbors(source) {
  const vocabulary = await getVocabulary();
  if (source.isAlgebra) return getAlgebraNeighbors(source, vocabulary);
  const { words } = vocabulary;
  const text = typeof source === 'string' ? source : source.word;
  const row = findRow(vocabulary, text.trim());
  neighborIndexPromise ??= loadNeighborIndex(words.length).catch(error => {
    neighborIndexPromise = undefined;
    throw error;
  });
  const data = await neighborIndexPromise;
  const first = row * NEIGHBORS_PER_WORD;
  return Array.from({ length: NEIGHBORS_PER_WORD }, (_, i) =>
    words[data.getUint16((first + i) * 2, true)]);
}
