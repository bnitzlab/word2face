import {
  BufferAttribute, BufferGeometry, DirectionalLight, DynamicDrawUsage,
  HemisphereLight, MathUtils, Mesh, MeshStandardMaterial, PerspectiveCamera,
  Scene, WebGLRenderer,
} from 'three';
import { createDeformer } from './gnm-deform.js';

const surfaceColors = {
  skin: 0xaaaaa8, lips: 0x969693, sclera: 0xbdbdb9, iris: 0x646461,
  pupil: 0x252525, teeth: 0xd6d6d0, gums: 0x737371, tongue: 0x898986,
  eyeExterior: 0xffffff,
};

const SOURCE_HOLD_MS = 250;
const MORPH_MS = 2600;

export function createPortrait(canvas, model) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);

  const geometry = new BufferGeometry();
  const positions = new BufferAttribute(model.restPositions.slice(), 3);
  positions.setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  geometry.setIndex(new BufferAttribute(model.indices, 1));
  const materials = model.groups.map(({ name, start, count }, index) => {
    geometry.addGroup(start, count, index);
    return new MeshStandardMaterial({
      color: surfaceColors[name], roughness: 0.92, flatShading: true,
      ...(name === 'eyeExterior' && { transparent: true, opacity: 0.06, depthWrite: false }),
    });
  });
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const mesh = new Mesh(geometry, materials);
  mesh.frustumCulled = false;

  const key = new DirectionalLight(0xffffff, 2.55);
  key.position.set(-0.85, 1.4, 1.7);
  const rim = new DirectionalLight(0xffffff, 0.85);
  rim.position.set(1.5, 0.7, -0.75);
  const scene = new Scene();
  scene.add(mesh, key, rim, new HemisphereLight(0xffffff, 0x61615e, 0.7));

  // Frame the face from the rest mesh so edits, including translations, stay visible.
  const { min, max } = geometry.boundingBox;
  const headHeight = (max.y - min.y) * 0.78;
  const headWidth = (max.x - min.x) * 0.8;
  const centerY = max.y - headHeight * 0.44;
  const centerZ = (min.z + max.z) / 2;
  const distance = headHeight * 3.4;
  const camera = new PerspectiveCamera(20, 1, distance * 0.05, distance * 5);
  camera.position.set(0, centerY, centerZ + distance);
  camera.lookAt(0, centerY, centerZ);

  const deform = createDeformer(model);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let morph = null;
  let frame = 0;
  let disposed = false;

  function render(now) {
    frame = 0;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height || disposed) return;
    if (morph && morph.startedAt !== null) {
      const t = reducedMotion.matches ? 1 : MathUtils.clamp((now - morph.startedAt - SOURCE_HOLD_MS) / MORPH_MS, 0, 1);
      if (t === 1) {
        positions.array.set(morph.to);
        morph.onFinish?.();
        morph = null;
      } else if (t > 0) {
        const mix = t * t * (3 - 2 * t);
        for (let i = 0; i < positions.array.length; i++) {
          positions.array[i] = morph.from[i] + (morph.to[i] - morph.from[i]) * mix;
        }
      }
      positions.needsUpdate = true;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      renderer.setSize(width, height, false);
    }
    camera.aspect = width / height;
    const visibleHeight = Math.max(headHeight * 1.1, headWidth * 1.18 / camera.aspect);
    camera.fov = MathUtils.radToDeg(2 * Math.atan(visibleHeight / (2 * distance)));
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    if (morph) {
      morph.startedAt ??= performance.now();
      invalidate();
    }
  }

  function invalidate() {
    if (!disposed && !frame) frame = requestAnimationFrame(render);
  }
  const observer = new ResizeObserver(invalidate);
  observer.observe(canvas);
  canvas.addEventListener('webglcontextrestored', invalidate);
  invalidate();

  return {
    update(values, fromValues, onFinish) {
      morph = null;
      if (fromValues && !reducedMotion.matches) {
        // The head model is linear, so blending its two meshes also blends all 170 shape weights.
        deform(fromValues, positions.array);
        const from = positions.array.slice();
        const to = new Float32Array(from.length);
        deform(values, to);
        morph = { from, to, startedAt: null, onFinish };
      } else {
        deform(values, positions.array);
        onFinish?.();
      }
      positions.needsUpdate = true;
      invalidate();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      morph = null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('webglcontextrestored', invalidate);
      geometry.dispose();
      materials.forEach(material => material.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
