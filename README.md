# Word2Face

Click **+** in any quadrant and enter a word to see its face. The next **+** offers **Enter a word** or **Choose a neighbour of**. Select a placed word, then click a neighbour to watch the source face morph into that neighbour in the new quadrant. Click a portrait’s name to replace it or × to clear its slot.

The 50,000-word vocabulary has ten neighbours per word, ranked by cosine similarity in 300-dimensional Word2Vec space. Each portrait uses the word’s 170 Google GNM head-shape dimensions.

## Run

Use Node 22.12+ or Node 24.

```sh
npm ci
npm run dev
```

To serve a production build, use `npm run build` followed by `npm run preview`.

[Geometry source and preparation](public/gnm/SOURCES.md) · [Word vector data](public/words/manifest.json)
