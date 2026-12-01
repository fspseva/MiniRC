// WebGL (three.js) view of a track layout: a real perspective camera orbiting the track (by default 75° field of
// view, 30° above it, one turn every 3 s), a soft key light with shadows, an edge light that follows the camera,
// reflections, a foam texture on the tiles, a glow (bloom) and a shadow on the floor. Every look parameter comes from
// render-settings.js, one complete set per module system (endoTRAX and Kyosho each look best with their own light),
// so the Track Lab can tune each and the app can use what was tuned.
// Built from the same pieces as the isometric drawing (track-3d.js). three.js is vendored in public/vendor (works
// offline); pages that use this module map 'three' to it with an import map.
import * as THREE from 'three';
import { EffectComposer } from '/vendor/three-addons/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/three-addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/three-addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/vendor/three-addons/postprocessing/OutputPass.js';
import { pieces } from '/layout/track-3d.js';
import { deriveModules, BRANDS } from '/layout/track-layout.js';
import { cleanRender } from '/layout/render-settings.js';
import { racingLine } from '/layout/track-path.js';
import { tileJoints } from '/layout/part-icons.js';

const rad = (d) => (d * Math.PI) / 180;

/** Procedural foam texture on the brand's tile colour: fine grain plus a few lighter flecks. */
function foamTexture(hex, grain, flecks, seed) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = hex;
  g.fillRect(0, 0, 256, 256);
  let s = seed;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const img = g.getImageData(0, 0, 256, 256), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * grain + (rnd() < flecks ? grain * 1.2 : 0);
    for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, d[i + k] + n));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Plan polygon (cm, y down) → prism standing on the track plane: y up, plan y mapped to −z. */
function prismGeometry(poly, z0, z1) {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y))), { depth: z1 - z0, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, z0, 0);
  return geo;
}
function flatGeometry(poly, y) {
  const geo = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, yy]) => new THREE.Vector2(x, yy))));
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return geo;
}

/** Soft studio light for reflections, built once (a few bright panels in a dark room). */
function studioEnvironment(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x101012);
  const panel = (w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
  };
  panel(6, 2, 0, 6, 0, 6);
  panel(2, 6, -7, 3, 2, 2.5);
  panel(2, 6, 7, 3, -2, 1.5);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(room, 0.04).texture;
  pmrem.dispose();
  return env;
}

/** Camera modes: orbit around the track, or fly along the racing line (low: heat opening, high: results). */
export const MODES = ['spin', 'low', 'high'];

/** Shots of the automatic cuts, in order (they repeat). */
const SHOTS = { low: ['chase', 'trackside', 'overhead', 'chase', 'finish'], high: ['chase', 'wide', 'trackside'] };

/**
 * Creates the view inside `container` (an element sized by CSS).
 * Returns { setLayout(layout), setSettings(settings), setMode(mode), start(), stop(), snapshot() → PNG data URL, dispose() }.
 * Without a loop to follow (a drawing that isn't closed), the fly-over modes fall back to the orbit.
 */
export function createTrackView(container, initial, initialMode = 'spin') {
  let S = cleanRender(initial);            // { endotrax: {...}, kyosho: {...} }
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;   // honours shadow.radius (softness)
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(renderer);
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 1, 100000);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x2a2a30, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  const rim = new THREE.DirectionalLight(0xdfe8ff, 1);   // edge light: from behind the track, opposite the camera
  scene.add(hemi, sun, sun.target, rim, rim.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.35 }));
  floor.rotateX(-Math.PI / 2);
  floor.receiveShadow = true;
  scene.add(floor);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0, 0.4, 0.85);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let group = null, layout = null, center = new THREE.Vector3(), R = 100, raf = 0, t0 = performance.now(), running = false;
  let mode = MODES.includes(initialMode) ? initialMode : 'spin';
  let line = null, lineLen = 0, T = 33;    // racing line (CatmullRomCurve3, cm), its length, tile size
  const textures = new Map();
  let tileMat = null, barMats = new Map(), seams = null;
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function clear() {
    if (!group) return;
    group.traverse((o) => o.geometry?.dispose());
    scene.remove(group);
    group = null;
  }
  /** The settings of the track's module system. */
  const cur = () => S[layout?.brand] ?? S.endotrax;
  function tileTexture() {
    const brand = BRANDS[layout.brand] ?? BRANDS.endotrax, m = cur();
    const k = `${layout.brand}|${m.grain}|${m.flecks}`;
    if (!textures.has(k)) {
      const t = foamTexture(brand.colors.tile, m.grain, m.flecks, 7 + layout.brand.length);
      t.repeat.set(1 / brand.tileCm, 1 / brand.tileCm);   // shape UVs are in cm: one texture per tile
      textures.set(k, t);
    }
    return textures.get(k);
  }
  /** Material values that can change without rebuilding the meshes. */
  function applyMaterials() {
    if (!tileMat) return;
    const m = cur();
    tileMat.map = tileTexture();
    tileMat.roughness = m.tileRoughness;
    tileMat.needsUpdate = true;
    if (seams) {
      // strength 0–1 fades the seam in; 1–2 also darkens it toward black
      const k = m.seamStrength ?? 0.3;
      seams.visible = !!m.seams && k > 0;
      seams.material.opacity = Math.min(1, k);
      seams.material.color.set((BRANDS[layout.brand] ?? BRANDS.endotrax).colors.seam).multiplyScalar(1 - Math.max(0, k - 1) * 0.85);
    }
    for (const mat of barMats.values()) {
      mat.roughness = m.barrierRoughness;
      mat.clearcoat = m.gloss;
      mat.clearcoatRoughness = 0.25;
    }
  }

  function build() {
    clear();
    if (!layout) return;
    const derived = deriveModules(layout);
    if (!derived.bounds) return;
    const brand = BRANDS[layout.brand] ?? BRANDS.endotrax;
    T = brand.tileCm;
    const pts = racingLine(layout);
    line = pts ? new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x * T, 0, -y * T)), true, 'centripetal') : null;
    lineLen = line ? line.getLength() : 0;
    const P = pieces(layout, derived);
    group = new THREE.Group();
    tileMat = new THREE.MeshStandardMaterial({ metalness: 0 });
    barMats = new Map();
    const barMat = (color) => {
      if (!barMats.has(color)) barMats.set(color, new THREE.MeshPhysicalMaterial({ color, metalness: 0 }));
      return barMats.get(color);
    };
    for (const t of P.tiles) {
      const m = new THREE.Mesh(prismGeometry(t.poly, -P.tileThick, 0), tileMat);
      m.receiveShadow = true;
      group.add(m);
    }
    for (const f of P.finish) {
      const m = new THREE.Mesh(flatGeometry(f.poly, 0.06), new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.8 }));
      m.receiveShadow = true;
      group.add(m);
    }
    // the clip holes on top of each straight barrier (two per piece), like on the real ones
    const holeGeo = new THREE.CircleGeometry(brand.barrierCm * 0.22, 20).rotateX(-Math.PI / 2);
    const holeMats = new Map();
    const holeMat = (color) => {
      if (!holeMats.has(color)) {
        // darker than a light barrier, lighter than a dark one, so the holes read on both
        const c = new THREE.Color(color), light = c.getHSL({}).l > 0.4;
        holeMats.set(color, new THREE.MeshStandardMaterial({ color: light ? c.multiplyScalar(0.35) : c.lerp(new THREE.Color(0xffffff), 0.3), roughness: 0.95, metalness: 0 }));
      }
      return holeMats.get(color);
    };
    for (const b of P.bars) {
      const top = b.h * cur().heightScale;
      const m = new THREE.Mesh(prismGeometry(b.poly, 0, top), barMat(b.color));
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      if (b.src?.list !== 'straights') continue;
      const xs = b.poly.map((q) => q[0]), ys = b.poly.map((q) => q[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const along = x1 - x0 > y1 - y0;
      for (const f of [0.25, 0.75]) {
        const hole = new THREE.Mesh(holeGeo, holeMat(b.color));
        hole.position.set(along ? x0 + (x1 - x0) * f : (x0 + x1) / 2, top + 0.02, -(along ? (y0 + y1) / 2 : y0 + (y1 - y0) * f));
        hole.receiveShadow = true;
        group.add(hole);
      }
    }
    // the puzzle joints between tiles, drawn just above the tile tops (shown with the "Tile seams" setting)
    const seamPts = [];
    for (const line of tileJoints(layout, derived)) for (let k = 1; k < line.length; k++) {
      seamPts.push(line[k - 1][0], 0.08, -line[k - 1][1], line[k][0], 0.08, -line[k][1]);
    }
    const seamGeo = new THREE.BufferGeometry();
    seamGeo.setAttribute('position', new THREE.Float32BufferAttribute(seamPts, 3));
    seams = new THREE.LineSegments(seamGeo, new THREE.LineBasicMaterial({ color: brand.colors.seam, transparent: true, opacity: 0.9 }));
    group.add(seams);
    scene.add(group);
    applyMaterials();
    const b = derived.bounds;
    const w = (b.x1 - b.x0) * T, h = (b.y1 - b.y0) * T;
    center.set(((b.x0 + b.x1) / 2) * T, 0, -((b.y0 + b.y1) / 2) * T);
    R = Math.hypot(w, h) / 2;
    floor.scale.set(R * 8, R * 8, 1);
    floor.position.set(center.x, -P.tileThick - 0.05, center.z);
    applyScene();
  }

  /** Lights, camera lens, shadows, glow: everything that doesn't need new meshes. */
  function applyScene() {
    renderer.toneMappingExposure = cur().exposure;
    hemi.intensity = cur().ambient;
    scene.environmentIntensity = cur().reflections;
    sun.intensity = cur().key;
    sun.shadow.radius = cur().softness;
    const ka = rad(cur().keyAngle), kh = rad(cur().keyHeight);
    sun.position.set(center.x + Math.sin(ka) * Math.cos(kh) * R * 2, Math.sin(kh) * R * 2, center.z + Math.cos(ka) * Math.cos(kh) * R * 2);
    sun.target.position.copy(center);
    Object.assign(sun.shadow.camera, { left: -R * 1.3, right: R * 1.3, top: R * 1.3, bottom: -R * 1.3, near: 1, far: R * 6 });
    sun.shadow.camera.updateProjectionMatrix();
    rim.intensity = cur().rim;
    floor.material.opacity = cur().floorShadow;
    floor.visible = cur().floorShadow > 0;
    bloom.strength = cur().bloom;
    bloom.radius = cur().bloomRadius;
    bloom.threshold = cur().bloomThreshold;
    syncBackground();
  }
  /** With the glow on the image is composed opaque, so paint the container's own colour behind the track. */
  function syncBackground() {
    scene.background = cur().bloom > 0 ? new THREE.Color(getComputedStyle(container).backgroundColor) : null;
  }

  function place(ms) {
    if (mode !== 'spin' && line) fly(ms / 1000); else orbit(ms);
    // the edge light stays behind the track as seen from the camera, low, so the barriers' edges catch it
    const ra = Math.atan2(camera.position.x - center.x, camera.position.z - center.z) + Math.PI, rh = rad(cur().rimHeight);
    rim.position.set(center.x + Math.sin(ra) * Math.cos(rh) * R * 2, Math.sin(rh) * R * 2 + 1, center.z + Math.cos(ra) * Math.cos(rh) * R * 2);
    rim.target.position.copy(center);
  }
  function lens(fov) {
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
  function orbit(ms) {
    lens(cur().fov);
    camera.up.set(0, 1, 0);
    const turn = cur().spin && !reduced() ? ((ms / 1000) % cur().turnSeconds) / cur().turnSeconds : 0;
    const a = rad(cur().azimuth) + turn * Math.PI * 2, e = rad(cur().elevation);
    const dist = (R / Math.tan(rad(cur().fov) / 2)) * cur().distance;
    camera.position.set(center.x + dist * Math.cos(e) * Math.sin(a), dist * Math.sin(e), center.z + dist * Math.cos(e) * Math.cos(a));
    camera.lookAt(center);
  }
  /** Point of the racing line `d` cm after the finish line (wraps around). */
  const at = (d) => line.getPointAt((((d % lineLen) + lineLen) % lineLen) / lineLen);
  const tangent = (d) => line.getTangentAt((((d % lineLen) + lineLen) % lineLen) / lineLen);
  /** Horizontal unit vector to the right of the travel direction at `d`. */
  const side = (d) => { const t = tangent(d); return new THREE.Vector3(-t.z, 0, t.x).normalize(); };

  /** Fly along the racing line: a camera following an imaginary car that drives the lap at a steady speed. */
  function fly(sec) {
    const m = cur(), p = mode, t = reduced() ? 0 : sec;
    const speed = m[`${p}Speed`] * T, height = m[`${p}Height`] * T, ahead = m[`${p}Ahead`] * T;
    lens(m[`${p}Fov`]);
    const car = t * speed;                                   // where the imaginary car is (cm along the line)
    let shot = 'chase', from = 0, k = 0;
    if (m[`${p}Cuts`]) {
      const len = m[`${p}Shot`];
      k = Math.floor(t / len);
      shot = SHOTS[p][k % SHOTS[p].length];
      from = (k + 0.5) * len * speed;                         // the car passes this point halfway through the shot
      if (shot === 'finish') from = Math.ceil(((k + 0.25) * len * speed) / lineLen) * lineLen;   // next finish crossing
      if (shot === 'finish' && from > (k + 1) * len * speed) shot = 'trackside';   // not crossing it in this shot
    }
    const look = at(car + ahead);
    camera.up.set(0, 1, 0);
    if (shot === 'chase') {
      camera.position.copy(at(car)).setY(height);
      camera.lookAt(look);
      // lean into the curve ahead, like a plane banking
      const t1 = tangent(car), t2 = tangent(car + ahead);
      const turn = Math.atan2(new THREE.Vector3().crossVectors(t1, t2).y, t1.dot(t2));
      camera.rotateZ(Math.max(-1, Math.min(1, turn / (Math.PI / 2))) * rad(m[`${p}Bank`]));
      return;
    }
    const sideSign = k % 2 ? 1 : -1;
    const anchor = at(from);
    if (shot === 'trackside' || shot === 'finish') {
      // standing beside the track, low, the car passes by
      const off = (shot === 'finish' ? 1.8 : 2.2) * T;
      camera.position.copy(anchor).addScaledVector(side(from), off * sideSign).setY(Math.max(0.3 * T, height * 0.5));
      if (shot === 'finish') camera.position.addScaledVector(tangent(from), -1.5 * T);
      camera.lookAt(at(car + 0.6 * T));
    } else if (shot === 'overhead') {
      // high above a point of the lap, looking down at the car
      camera.position.copy(anchor).addScaledVector(side(from), T * sideSign).setY(Math.max(4 * T, height * 3));
      camera.lookAt(at(car));
    } else if (shot === 'wide') {
      // far and high, the whole track in view, turning with the car
      const dir = at(car).sub(center).setY(0).normalize();
      camera.position.copy(center).addScaledVector(dir, -R * 1.2).setY(Math.max(R * 1.1, height * 1.5));
      camera.lookAt(at(car).lerp(center, 0.5));
    }
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    const px = renderer.getPixelRatio();
    if (renderer.domElement.width !== Math.round(w * px) || renderer.domElement.height !== Math.round(h * px)) {
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }
  function draw(now = performance.now()) {
    resize();
    place(now - t0);
    if (cur().bloom > 0) composer.render(); else renderer.render(scene, camera);
  }
  function frame(now) {
    if (!running) return;
    draw(now);
    raf = requestAnimationFrame(frame);
  }
  const ro = new ResizeObserver(() => draw());
  ro.observe(container);

  return {
    setLayout(l) { layout = l; build(); draw(); },
    setSettings(next) {
      const before = cur().heightScale;
      S = cleanRender(next);
      if (cur().heightScale !== before) build(); else { applyMaterials(); applyScene(); }
      draw();
    },
    settings: () => structuredClone(S),
    /** 'spin' | 'low' | 'high'. Changing it starts again from the finish line. */
    setMode(m) { if (!MODES.includes(m)) return; mode = m; t0 = performance.now(); draw(); },
    mode: () => mode,
    /** True when the drawing has a loop to fly along. */
    canFly: () => !!line,
    /** Call after changing the container's background colour. */
    refreshBackground() { syncBackground(); draw(); },
    start() { if (running) return; running = true; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    snapshot() { draw(); return renderer.domElement.toDataURL('image/png'); },
    dispose() { this.stop(); ro.disconnect(); clear(); composer.dispose?.(); renderer.dispose(); container.replaceChildren(); },
  };
}
