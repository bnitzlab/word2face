const HEAD_COMPONENTS = 170;
const HEAD_SCALE = 2.5;
const NEIGHBORS_PER_WORD = 10;
// Decode each signed byte exactly as the word projection does, including Float32 rounding.
const nativeWeight = Float32Array.from({ length: 256 }, (_, i) =>
  Math.fround((i - 128) / 127) * HEAD_SCALE);
let vocabularyPromise;
let neighborIndexPromise;

function dataUrl(name) {
  const base = new URL((import.meta.env?.BASE_URL ?? './') + 'words/', document.baseURI);
  return new URL(name, base);
}

async function loadVocabulary() {
  const [wordsFile, controlsFile] = await Promise.all([
    fetch(dataUrl('words.json')),
    fetch(dataUrl('controls.bin')),
  ]);
  if (!wordsFile.ok || !controlsFile.ok) throw new Error('Vocabulary download failed.');
  const [words, packed] = await Promise.all([wordsFile.json(), controlsFile.arrayBuffer()]);
  if (!Array.isArray(words) || !words.length || packed.byteLength !== words.length * HEAD_COMPONENTS) {
    throw new Error('Invalid vocabulary data.');
  }
  return {
    words,
    rows: new Map(words.map((word, row) => [word, row])),
    controls: new Int8Array(packed),
  };
}

function getVocabulary() {
  vocabularyPromise ??= loadVocabulary().catch(() => {
    vocabularyPromise = undefined;
    throw new Error('Could not load the vocabulary. Try again.');
  });
  return vocabularyPromise;
}

function weightsForRow(controls, row) {
  const start = row * HEAD_COMPONENTS;
  return Float32Array.from(controls.subarray(start, start + HEAD_COMPONENTS),
    value => nativeWeight[128 + value]);
}

export async function lookupWord(text) {
  const word = text.trim().toLowerCase();
  if (!word || /\s/u.test(word)) throw new Error('Enter one word.');

  const { rows, controls } = await getVocabulary();
  const row = rows.get(word);
  if (row === undefined) throw new Error('Word outside the 50,000-word vocabulary.');
  return { word, weights: weightsForRow(controls, row) };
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
