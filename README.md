# Word2Face

[Open Word2Face](https://bnitzlab.github.io/word2face/).

Click **+** in any quadrant. **Enter a word** shows its portrait. **Choose a neighbour of** lists neighbours of a word or algebra result on the board. Click one to see its portrait. **From x to y** lets you type two words and press ↵ to morph between their faces. Click the replay button beside the two words to watch again. **Word algebra** combines two or three words with + or − and shows the resulting vector’s portrait. Leave the third word blank for a two-word expression. Click × to clear it.

## Run

Use Node 22.12+ or Node 24.

```sh
npm ci
npm run dev
```

GitHub Actions tests, builds, and deploys the site to GitHub Pages on every push to `main`.
