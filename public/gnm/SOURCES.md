The browser geometry is derived from [Google GNM Head v3.0](https://huggingface.co/google/gnm-v3/tree/main/v3_0) under the [Apache License 2.0](LICENSE.txt). The source file has SHA-256 `61d78bbfb4ad8e0b38495804a4caef3214d3df00f8c3f68761e63b41ce3747eb`.

The pack contains the neutral mesh, its material groups and the 170 original head-shape directions in model order (`head_000` through `head_169`). Each direction stores signed 16-bit vertex offsets and a scale factor. The browser multiplies those offsets by the editable head-shape weights and adds them to the neutral mesh.

Regenerate from the workspace root using Python 3.11+ and NumPy.

```sh
python scripts/prepare-gnm.py /path/to/gnm_head.npz
```
