# Word2Face

Turn an English word into a 3D-render of a human face.

## Word vectors

Use the pretrained Google News Word2Vec model, which contains 300-dimensional embeddings for 3 million words and phrases. For this project, take the first 50,000 entries in source order that match `[A-Za-z]+(?:[-'][A-Za-z]+)*` in full. Preserve capitalization and allow internal hyphens or apostrophes. Trim input and prefer an exact match. If there is no exact match, use the first case-insensitive match in source order. [Vocabulary and vectors on Hugging Face](https://huggingface.co/small-text/word2vec-google-news-300/tree/db1c0ec90f4f3a288234eb310fcc133462c3a310)

Across the 50,000 extracted raw embeddings, the observed values span **−2.453125 to 2.84375**.

## Head model

Render **Google GNM Head v3.0** with Three.js. Start from the mean head and vary its 170 shape controls (`head_000` through `head_169`) within **−2.5 to +2.5**. Keep expression, pose, and the separate eye and dental controls at zero. [Model weights](https://huggingface.co/google/gnm-v3)

## Mapping a word to a face

The first issue that we face (no pun intended) relates to dimensionality. Google's Word2Vec provides us with a 300-dim vector for each word. What we would love is to map each dimension to a head feature. Unfortunately, we can't directly do that. Google GNM Head only supports 170 shape controls. To solve this problem we use PCA to reduce the 300-dim vector to a 170-dim vector

1. **Fit PCA.** Normalize each of the 50,000 word vectors to unit length. Compute their mean vector `μ` and subtract it from each unit vector so the vocabulary mean becomes zero. Fit PCA to these centered vectors. Keep the 170 unit-length PCA axes that capture the most variance, ordered from highest to lowest. For each axis, find the weight with the largest absolute value. If that weight is negative, flip the sign of all 300 weights.
2. **Project one word onto the PCA axes (300 → 170).** Take the word’s centered vector from step 1. Its dot product with each of the 170 PCA axes gives one score per axis.
3. **Set the head controls (170 → 170).** Now we have a 170-dimensional vector for each word.

   **Which control does each PCA score drive?** We use the first score for `head_000`, the second for `head_001`, and so on. This pairing is a design choice.

   **How do we map the values in each word’s vector after PCA to the range we use for the head model (−2.5 to +2.5)?** We scale each dimension separately. For each PCA axis, we take the absolute values of its scores across all 50,000 words and use their 95th percentile as the cutoff. We scale linearly so that zero leaves the control neutral, the positive cutoff gives +2.5, and the negative cutoff gives −2.5. Scores beyond either cutoff give the corresponding limit.

**Example.** For the word `king`, four of the 170 scores map to the following face controls under per-axis scaling. Use the full-precision weights for portraits and transformations. The table displays them to two decimal places.

| PCA axis | Score for `king` | Axis cutoff | Face control | Control weight (approx.) |
| --- | ---: | ---: | --- | ---: |
| PC1 | +0.1399 | 0.3528 | `head_000` | +0.99 |
| PC2 | +0.1379 | 0.2502 | `head_001` | +1.38 |
| PC3 | +0.0860 | 0.2574 | `head_002` | +0.84 |
| PC56 | −0.1520 | 0.1205 | `head_055` | −2.50 |

For PC1, the control weight is `2.5 × 0.1399 / 0.3528 ≈ 0.99`.

For PC56, the 95th-percentile cutoff means that about 95% of words score between −0.1205 and +0.1205. The PCA score for `king` is −0.1520, placing it among the roughly 5% outside that interval. Scaling gives `2.5 × (−0.1520 / 0.1205) ≈ −3.15`, so we cap the weight for `head_055` at −2.50.

## Neighbours

To find the neighbours of a word, we rank the other 49,999 words by cosine similarity to the selected word, using the original 300-dimensional Word2Vec vectors before PCA. Words whose vectors point in more similar directions rank higher. If two words have exactly the same cosine similarity, the word that appears earlier in the original Google News Word2Vec vocabulary ranks first. We keep the top ten for each word.

## Transformation from x to y

Use the unit vectors `u_x` and `u_y` for words `x` and `y` from step 1, before centering. The straight line between them is `v(t) = (1 − t) × u_x + t × u_y`, where `t` runs from 0 to 1.

To get the face at any point, subtract the vocabulary mean `μ` directly from `v(t)`, project onto the 170 fitted PCA axes, and apply the same per-axis scaling and clipping as for a vocabulary word. Halfway from `king` to `queen`, the face therefore comes from the average of their two normalized word vectors.

## Algebra

**Word algebra** accepts `a ± b` or `a ± b ± c`. Combine the unit word vectors before centering, without normalizing the result again. Subtract the vocabulary mean once, project onto the same PCA axes, then apply the usual per-axis scaling and clipping. Display the expression as the portrait label; the resulting vector need not correspond to a vocabulary word.
