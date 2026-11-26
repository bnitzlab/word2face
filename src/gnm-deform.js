export function unpackModel(meta, buffer) {
  if (buffer.byteLength !== meta.bytes) throw new Error('The head model is incomplete.');
  const view = (Type, [offset, count]) => new Type(buffer, offset, count);
  const { arrays } = meta;
  return {
    controls: meta.controls,
    groups: meta.groups,
    restPositions: view(Float32Array, arrays.restPositions),
    indices: view(Uint16Array, arrays.indices),
    scales: view(Float32Array, arrays.scales),
    basis: view(Int16Array, arrays.basis),
  };
}

async function fetchModel() {
  const directory = new URL(import.meta.env.BASE_URL + 'gnm/', document.baseURI);
  async function get(file) {
    const response = await fetch(new URL(file, directory));
    if (!response.ok) throw new Error('Could not load the head model.');
    return response;
  }
  const [meta, packed] = await Promise.all([
    get('head.json').then(response => response.json()),
    get('head.bin.gz').then(response => response.arrayBuffer()),
  ]);
  const bytes = new Uint8Array(packed);
  if (bytes[0] !== 31 || bytes[1] !== 139) return unpackModel(meta, packed);
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return unpackModel(meta, await new Response(stream).arrayBuffer());
}

let modelPromise;
export function loadModel() {
  modelPromise ??= fetchModel().catch(error => {
    modelPromise = undefined;
    throw error;
  });
  return modelPromise;
}

export function createDeformer(model) {
  // Each portrait keeps its own accumulated positions. A slider movement applies
  // one weighted mode to the mesh even after a word initializes all 170 modes.
  const positions = Float64Array.from(model.restPositions);
  const previous = new Float64Array(model.controls.length);
  return function deform(values, outPositions) {
    if (values.length !== previous.length || outPositions.length !== positions.length) {
      throw new Error('Unexpected head model dimensions.');
    }
    for (let mode = 0; mode < values.length; mode++) {
      const delta = values[mode] - previous[mode];
      if (delta === 0) continue;
      const gain = delta * model.scales[mode];
      const start = mode * positions.length;
      for (let i = 0; i < positions.length; i++) {
        positions[i] += gain * model.basis[start + i];
      }
      previous[mode] = values[mode];
    }
    outPositions.set(positions);
  };
}
