# Word2Face

Click **+** in any quadrant. **Enter a word** shows its portrait. **Choose a neighbour of** lists neighbours of a word on the board. Click one to see its portrait. **From x to y** lets you type two words and press ↵ to morph between their faces. Hover over that quadrant to replay the transformation. Click × to clear it.

The 50,000-word vocabulary has ten neighbours per word, ranked by cosine similarity in 300-dimensional Word2Vec space. Each portrait uses the word’s 170 Google GNM head-shape dimensions.

## Run

Use Node 22.12+ or Node 24.

```sh
npm ci
npm run dev
```

To serve a production build, use `npm run build` followed by `npm run preview`.

[Geometry source and preparation](public/gnm/SOURCES.md) · [Word vector data](public/words/manifest.json)
