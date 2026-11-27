const HEAD_COMPONENTS = 170;
const NEIGHBORS_PER_WORD = 10;
const SCORE_ROW_BYTES = HEAD_COMPONENTS * Float32Array.BYTES_PER_ELEMENT;
let vocabularyPromise;
let neighborIndexPromise;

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
  if (!Array.isArray(words) || words.length !== manifest.wordCount || !words.length ||
      manifest.controls !== HEAD_COMPONENTS || !Array.isArray(cutoffs) || cutoffs.length !== HEAD_COMPONENTS ||
      !cutoffs.every(value => Number.isFinite(value) && value > 0)) {
    throw new Error('Invalid vocabulary data.');
  }
  return {
    words,
    rows: new Map(words.map((word, row) => [word, row])),
    fullScores: null,
    cutoffs,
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

export async function lookupWord(text) {
  const word = text.trim().toLowerCase();
  if (!word || /\s/u.test(word)) throw new Error('Enter one word.');

  const vocabulary = await getVocabulary();
  const row = vocabulary.rows.get(word);
  if (row === undefined) throw new Error('Word outside the 50,000-word vocabulary.');
  return { word, scores: await loadScores(vocabulary, row), cutoffs: vocabulary.cutoffs };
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

export async function getNeighbors(text) {
  const { words, rows } = await getVocabulary();
  const row = rows.get(text.trim().toLowerCase());
  if (row === undefined) throw new Error('Word outside the 50,000-word vocabulary.');
  neighborIndexPromise ??= loadNeighborIndex(words.length).catch(error => {
    neighborIndexPromise = undefined;
    throw error;
  });
  const data = await neighborIndexPromise;
  const first = row * NEIGHBORS_PER_WORD;
  return Array.from({ length: NEIGHBORS_PER_WORD }, (_, i) =>
    words[data.getUint16((first + i) * 2, true)]);
}
