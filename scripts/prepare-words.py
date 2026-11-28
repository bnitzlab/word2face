"""Prepare Word2Face assets from the pinned Google News vocab.txt and vectors.bin.npz."""
import argparse
import gzip
import hashlib
import json
from itertools import islice
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np


SOURCE = "https://huggingface.co/small-text/word2vec-google-news-300/tree/db1c0ec90f4f3a288234eb310fcc133462c3a310"
WORD_COUNT = 50_000
DIMENSIONS = 300
CONTROLS = 170
NEIGHBORS = 10
WORD = re.compile(r"[A-Za-z]+(?:[-'][A-Za-z]+)*")
WORDS_SHA256 = "8030866ddd447c1f15f566e37f890c62e08e9c00fb69dd1be8bb65a6a3bf3769"
RAW_VECTORS_SHA256 = "977f57581629d4f5bcb4bfc5fa33093c39e180643ced69a039c414288bbdb461"


def read_source(vocabulary_path, vectors_path):
    with vocabulary_path.open(encoding="utf-8") as vocabulary:
        entries = ((row, line.rstrip("\n")) for row, line in enumerate(vocabulary))
        selected = list(islice(((row, word) for row, word in entries if WORD.fullmatch(word)), WORD_COUNT))
    if len(selected) != WORD_COUNT:
        raise ValueError("Too few eligible words in the source vocabulary.")
    rows, words = zip(*selected)
    labels = (json.dumps(words, separators=(",", ":")) + "\n").encode()
    if hashlib.sha256(labels).hexdigest() != WORDS_SHA256:
        raise ValueError("Expected the vocabulary from the pinned Google News release.")

    # Only read as far as the last selected row in the archive's 3.6 GB matrix.
    with ZipFile(vectors_path) as archive, archive.open("vectors.npy") as member:
        if np.lib.format.read_magic(member) != (1, 0):
            raise ValueError("Unexpected vectors.npy version.")
        shape, fortran_order, dtype = np.lib.format.read_array_header_1_0(member)
        if shape != (3_000_000, DIMENSIONS) or fortran_order or dtype != np.dtype("<f4"):
            raise ValueError("Unexpected vectors.npy layout.")
        count = (rows[-1] + 1) * DIMENSIONS
        prefix = np.frombuffer(member.read(count * dtype.itemsize), dtype=dtype, count=count)
        vectors = prefix.reshape(-1, DIMENSIONS)[list(rows)]
    if hashlib.sha256(vectors).hexdigest() != RAW_VECTORS_SHA256:
        raise ValueError("Expected the word vectors from the pinned Google News release.")
    return labels, vectors.astype(np.float64)


def pca(unit_vectors):
    mean = unit_vectors.mean(axis=0)
    centered = unit_vectors - mean
    eigenvalues, axes = np.linalg.eigh(centered.T @ centered)
    axes = axes[:, ::-1][:, :CONTROLS]
    largest = np.abs(axes).argmax(axis=0)
    axes *= np.sign(axes[largest, np.arange(CONTROLS)])
    scores = centered @ axes
    cutoffs = np.percentile(np.abs(scores), 95, axis=0)
    retained = eigenvalues[-CONTROLS:].sum() / eigenvalues.sum()
    return scores.astype("<f4"), cutoffs, retained, mean @ axes


def nearest_words(unit_vectors):
    result = np.empty((WORD_COUNT, NEIGHBORS), dtype="<u2")
    for start in range(0, WORD_COUNT, 128):
        batch = unit_vectors[start:start + 128]
        similarities = batch @ unit_vectors.T
        for local, row in enumerate(similarities):
            word = start + local
            row[word] = -np.inf
            threshold = np.partition(row, -NEIGHBORS)[-NEIGHBORS]
            # Keep every tie at the threshold. Stable sorting retains source order.
            candidates = np.flatnonzero(row >= threshold)
            order = np.argsort(-row[candidates], kind="stable")
            result[word] = candidates[order[:NEIGHBORS]]
    return result


def pack_embeddings(raw_vectors):
    bits = raw_vectors.astype("<f4").view("<u4")
    if np.any(bits & 0xffff):
        raise ValueError("Source embeddings no longer round-trip through bfloat16.")
    bf16 = (bits >> 16).astype("<u2")
    planes = (bf16 >> 8).astype("u1").tobytes() + bf16.astype("u1").tobytes()
    return gzip.compress(planes, compresslevel=6, mtime=0)


def build(vocabulary, vectors, output):
    labels, raw_vectors = read_source(vocabulary, vectors)
    embeddings = pack_embeddings(raw_vectors)
    unit_vectors = raw_vectors / np.linalg.norm(raw_vectors, axis=1, keepdims=True)
    scores, cutoffs, retained, projected_mean = pca(unit_vectors)
    neighbors = nearest_words(unit_vectors)
    manifest = {
        "model": "Google News Word2Vec",
        "source": SOURCE,
        "originalProject": "https://code.google.com/archive/p/word2vec/",
        "licenseFile": "LICENSE.txt",
        "wordCount": WORD_COUNT,
        "dimensions": DIMENSIONS,
        "controls": CONTROLS,
        "vocabulary": "First 50,000 ASCII single-word entries in source order, preserving capitalization and allowing internal hyphens and apostrophes.",
        "projection": "L2-normalize each embedding, center across the vocabulary, project onto the top 170 principal components, orient each component's largest-magnitude loading positively.",
        "controlScale": "For each axis, divide the PCA score by its 95th percentile of absolute scores, clip to [-1, 1], and multiply by 2.5.",
        "scalePerAxis": cutoffs.tolist(),
        "projectedMean": projected_mean.tolist(),
        "varianceRetained": float(retained),
        "format": "scores.bin contains 50,000 rows of 170 unclipped PCA scores in words.json order, stored as little-endian float32.",
        "wordsSha256": WORDS_SHA256,
        "scoresSha256": hashlib.sha256(scores).hexdigest(),
        "neighborsPerWord": NEIGHBORS,
        "neighborsFormat": "neighbors.bin stores ten little-endian uint16 vocabulary indices per word, ranked by cosine similarity of the original 300-dimensional embeddings within this vocabulary. The query word is excluded and ties use vocabulary order.",
        "neighborsSha256": hashlib.sha256(neighbors).hexdigest(),
        "embeddingsFormat": "embeddings.bin.gz stores the original 50,000 by 300 word vectors losslessly as bfloat16, in words.json order, with the high-byte plane followed by the low-byte plane, gzip compressed. Normalize each word vector to unit length before algebra and cosine search.",
        "embeddingsSha256": hashlib.sha256(embeddings).hexdigest(),
    }
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output) as temporary:
        staging = Path(temporary)
        (staging / "words.json").write_bytes(labels)
        scores.tofile(staging / "scores.bin")
        neighbors.tofile(staging / "neighbors.bin")
        (staging / "embeddings.bin.gz").write_bytes(embeddings)
        (staging / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        for name in ("words.json", "scores.bin", "neighbors.bin", "embeddings.bin.gz", "manifest.json"):
            (staging / name).replace(output / name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vocabulary", type=Path, help="vocab.txt")
    parser.add_argument("vectors", type=Path, help="vectors.bin.npz")
    parser.add_argument("output", type=Path, nargs="?", default=Path("public/words"))
    args = parser.parse_args()
    build(args.vocabulary, args.vectors, args.output)
