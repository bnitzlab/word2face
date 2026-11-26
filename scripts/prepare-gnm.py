"""Pack Google's 170 GNM Head v3.0 head-shape modes for the browser."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np

MODEL_HASH = "61d78bbfb4ad8e0b38495804a4caef3214d3df00f8c3f68761e63b41ce3747eb"
HEAD_MODES = 170


def material_groups(model):
    triangles = model["triangles"]
    regions = dict(zip(model["vertex_group_names"], model["vertex_groups"], strict=True))
    def inside(name):
        return (regions[name][triangles] > 0.5).all(axis=1)
    def majority(weights):
        return ((weights[triangles] > 0.5).sum(axis=1) >= 2)
    skin = inside("skin")
    eye = inside("eye_interiors")
    lips = skin & majority(np.maximum(regions["upper_lip"], regions["lower_lip"]))
    iris = eye & majority(regions["irises"])
    pupil = iris & majority(regions["pupils"])
    masks = {"skin": skin & ~lips, "lips": lips, "sclera": eye & ~iris, "iris": iris & ~pupil,
             "pupil": pupil, "teeth": inside("teeth"), "gums": inside("gums"),
             "tongue": inside("tongue"), "eyeExterior": inside("eye_exteriors")}
    assert np.all(np.sum(list(masks.values()), axis=0) == 1)
    groups, sections, start = [], [], 0
    for name, mask in masks.items():
        section = triangles[mask].reshape(-1)
        groups.append({"name": name, "start": start, "count": section.size})
        sections.append(section)
        start += section.size
    return groups, np.concatenate(sections)


def build(source, output):
    with source.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != MODEL_HASH:
            raise ValueError("Expected the official GNM Head v3.0 file.")
    output.mkdir(exist_ok=True, parents=True)
    payload = bytearray()
    def append(values, dtype):
        array = np.ascontiguousarray(values, dtype=dtype)
        payload.extend(bytes(-len(payload) % array.dtype.itemsize))
        span = [len(payload), array.size]
        payload.extend(array.tobytes())
        return span

    with np.load(source, allow_pickle=False) as model:
        rest = model["template_vertex_positions"]
        assert len(rest) < 65536
        names = [f"head_{i:03d}" for i in range(HEAD_MODES)]
        if list(model["identity_names"][:HEAD_MODES]) != names:
            raise ValueError("Unexpected head-shape component order.")
        groups, indices = material_groups(model)
        directions = model["vertex_identity_basis"][:HEAD_MODES]
        scales = np.max(np.abs(directions), axis=(1, 2)) / 32767
        assert np.all(scales > 0)
        arrays = {
            "restPositions": append(rest, "<f4"),
            "indices": append(indices, "<u2"),
            "scales": append(scales, "<f4"),
            "basis": append(np.rint(directions / scales[:, None, None]), "<i2"),
        }
        controls = [
            dict(id=name, label=f"Head {i:03d}", group="Head shape", min=-3, max=3, step=0.01)
            for i, name in enumerate(names)
        ]
        manifest = dict(version="3.0", controls=controls, groups=groups,
                        arrays=arrays, bytes=len(payload))
    (output / "head.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")
    (output / "head.bin.gz").write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path, nargs="?", default=Path("public/gnm"))
    options = parser.parse_args()
    build(options.model, options.output)
