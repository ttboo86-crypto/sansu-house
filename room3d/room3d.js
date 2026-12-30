// Real 3D room (PWA only). CP1: draws the room that index.html already knows (floor, walls, windows/door/stairs,
// wall art, furniture boxes, emoji/picture standees) with Three.js. It reads a plain snapshot made by index.html
// (room3dSnap) and never touches the save data. The camera angle follows the app's own turn angle (FS.th), so the
// existing turn buttons / drag / snapping keep working. Game coords (x, y = floor, z = up) -> three (X = x, Y = z, Z = y).
import * as THREE from './three.module.min.js';

const col = c => new THREE.Color(c);
const tint = (c, k) => { const o = col(c), t = k < 0 ? 0 : 1; o.r += (t - o.r) * Math.abs(k); o.g += (t - o.g) * Math.abs(k); o.b += (t - o.b) * Math.abs(k); return o; };

export function createRoom3D(host, imgs, opts = {}) {
  // wrap = canvas + zoom buttons (+ speech/pop overlays); the app shows, hides and re-attaches the box (api.canvas).
  const wrap = document.createElement('div');
  wrap.className = 'room3dbox';
  wrap.style.cssText = 'position:absolute;inset:0;overflow:hidden';
  const canvas = document.createElement('canvas');
  canvas.className = 'room3d';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:' + (opts.touch || 'none');
  wrap.appendChild(canvas);
  host.appendChild(wrap);
  let renderer; // no WebGL on this device: leave nothing on top of the picture room
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); } catch (err) { wrap.remove(); throw err; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; // redrawn only when something moved (see render), not at every frame of the doll's idle sway
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 200); // near = 1: with .1 the depth was too coarse in the 10-tile room, and the board behind the wallpaper flickered through while turning
  scene.add(new THREE.HemisphereLight(0xfffaf3, 0xf6dfd2, 1.95));
  const fill = new THREE.DirectionalLight(0xfff2ec, .8); fill.target.position.set(0, 0, -1); camera.add(fill, fill.target); fill.position.set(0, 0, 0); scene.add(camera); // from where we look: no grey faces on her or on the furniture
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.15); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.0006; sun.shadow.radius = 4; scene.add(sun); scene.add(sun.target);
  let dead = false; // set by destroy(): pictures and reactions that end later must not touch the old view
  const alive = () => !dead && !renderer.getContext().isContextLost();
  let world = null, sig = '', sigObj = null, size = [0, 0], zoom = 1, shadowAt = 0, shadowDirty = true, wasTurning = false, petFlat = false;
  const ZMIN = 1, ZMAX = 3.2; // the widest room (10 tiles) can be seen as close as the 8-tile one could
  const setZoom = z => { const n = Math.max(ZMIN, Math.min(ZMAX, z)); if (Math.abs(n - zoom) > 1e-4) { zoom = n; draw(); } };
  const mkBtn = (txt, right, bottom, fn, label) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.setAttribute('aria-label', label);
    b.style.cssText = 'position:absolute;right:' + right + 'px;' + (bottom < 0 ? 'top:10px;' : 'bottom:' + bottom + 'px;') + 'width:44px;height:44px;border:0;border-radius:50%;background:#fffdfa;box-shadow:0 4px 0 #e3a9b8,inset 0 0 0 2px #f7d6dc;font:900 24px/1 sans-serif;color:#553f4c;display:grid;place-items:center;padding:0;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent';
    ['pointerdown', 'pointerup', 'click'].forEach(t => b.addEventListener(t, e => e.stopPropagation()));
    b.addEventListener('click', fn); wrap.appendChild(b); return b;
  };
  mkBtn('\uFF0B', 64, -1, () => setZoom(zoom * 1.35), 'おおきく');
  mkBtn('\uFF0D', 12, -1, () => setZoom(zoom / 1.35), 'ちいさく');
  canvas.addEventListener('wheel', e => { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)); }, { passive: false });
  // two-finger pinch (touch events: they keep their target even though the app captures the first pointer for turning)
  let pinch = null;
  const dist2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  if (opts.holdsThing) canvas.addEventListener('touchstart', e => { const t = e.touches[0]; if (e.touches.length === 1 && opts.holdsThing(t.clientX, t.clientY)) e.preventDefault(); }, { passive: false }); // a finger on a thing to move: the page does not scroll
  canvas.addEventListener('touchstart', e => { if (e.touches.length === 2) { pinch = { d: dist2(e.touches), z: zoom }; if (opts.onPinch) opts.onPinch(); e.preventDefault(); } }, { passive: false });
  canvas.addEventListener('touchmove', e => { if (pinch && e.touches.length === 2) { e.preventDefault(); setZoom(pinch.z * dist2(e.touches) / (pinch.d || 1)); } }, { passive: false });
  const endPinch = e => { if (pinch && e.touches.length < 2) { pinch = null; if (opts.onPinch) opts.onPinch(true); } };
  canvas.addEventListener('touchend', endPinch); canvas.addEventListener('touchcancel', endPinch);
  let over = null; // while arranging: the floor grid and the green / red patch under the dragged thing
  // the device took the graphics away (or gave them back): the app builds a new view, see viewTrouble in index.html
  canvas.addEventListener('webglcontextlost', () => { if (!dead && opts.onLost) opts.onLost(); });
  canvas.addEventListener('webglcontextrestored', () => { if (dead) return; shadowDirty = true; draw(); });
  const texCache = new Map();

  // things marked `keep` (the furniture models, built once and shared) stay
  const dispose = g => g.traverse(o => { if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (!m.userData.keep) m.dispose(); }); });
  // one friendly palette: pastel-ify the app's colours, and warm the near-black ones (piano, bed frames) into soft walnut
  // (everything lands in one range: bright, soft, never neon, never black)
  // Lightness is judged as the eye sees it (sRGB). A colour written '!#rrggbb' is used exactly as it is (eyes, piano keys, wheels).
  const soft = c => { if (c[0] === '!') return col(c.slice(1)); const o = col(c), h = {}; o.getHSL(h, THREE.SRGBColorSpace); if (h.l < .42 && h.s < .26) o.setHSL(.075, .42, .74, THREE.SRGBColorSpace); else o.setHSL(h.h, Math.min(.78, h.s * .85), Math.max(.66, Math.min(.95, h.l * .62 + .34)), THREE.SRGBColorSpace); return o; };
  // ---- felt: every thing gets the same woolly surface (the design seat's felt tile, laid on in world space so the weave is the same size on a bed and on a pencil) and a soft fuzzy edge
  // The canvas has its final size from the start: a texture that was already sent to the graphics chip must not change its size (WebGL refuses the new picture, and what is drawn with it is up to the device).
  const FELT = 128, feltCv = document.createElement('canvas'); feltCv.width = feltCv.height = FELT; { const g = feltCv.getContext('2d'); g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, FELT, FELT); }
  const feltTex = new THREE.CanvasTexture(feltCv); feltTex.wrapS = feltTex.wrapT = THREE.RepeatWrapping; feltTex.anisotropy = 4;
  { const im = new Image(); im.onload = () => { const c = feltCv, g = c.getContext('2d'); g.clearRect(0, 0, FELT, FELT); g.drawImage(im, 0, 0, FELT, FELT); const d = g.getImageData(0, 0, FELT, FELT), px = d.data; let sum = 0; for (let i = 0; i < px.length; i += 4) sum += px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11; const mean = sum / (px.length / 4);
    for (let i = 0; i < px.length; i += 4) { const L = px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11, v = Math.max(.62, Math.min(1, .93 + (L - mean) / 255 * 2.4)) * 255; px[i] = px[i + 1] = px[i + 2] = v; } g.putImageData(d, 0, 0); feltTex.needsUpdate = true; draw(); };
    im.src = new URL('./tex/felt-cream.png', import.meta.url).href; }
  const felt = (m, k = .7, fuzz = .2) => {
    if (m.transparent) return m;
    m.userData.felt = true;
    m.onBeforeCompile = sh => {
      sh.uniforms.tFelt = { value: feltTex }; sh.uniforms.uFeltK = { value: k }; sh.uniforms.uFuzz = { value: fuzz };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform sampler2D tFelt; uniform float uFeltK; uniform float uFuzz;\nfloat feltAt(vec3 p, vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z); return texture2D(tFelt, p.zy * 2.4).r * w.x + texture2D(tFelt, p.xz * 2.4).r * w.y + texture2D(tFelt, p.xy * 2.4).r * w.z; }')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, feltAt(vWP, normalize(vWN)), uFeltK);')
        .replace('#include <opaque_fragment>', 'float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.4); outgoingLight += uFuzz * rimF * vec3(1.0, 0.96, 0.9);\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'felt1'; return m;
  };
  const loader = new THREE.TextureLoader(), urlOf = n => new URL('./tex/' + n, import.meta.url).href;
  // one texture per picture and size, shared by every rebuild of the room
  const fileTexs = new Map(), fileTex = (n, rx, ry) => { const key = n + rx + ',' + ry; if (!fileTexs.has(key)) fileTexs.set(key, fileTex0(n, rx, ry)); return fileTexs.get(key); };
  const fileTex0 = (n, rx, ry) => { const t = loader.load(urlOf(n), () => { t.userData.ok = true; (t.userData.wait || []).forEach(fn => fn()); t.userData.wait = null; draw(); }); t.userData.wait = []; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 4; return t; };
  const walnut = fileTex('frame-walnut.png', .5, .5);
  // A picture that has not arrived yet (or never does) must not be drawn: walls would be see-through and show the wooden board behind them, and the whole room looked brown.
  // Until then the surface has a plain colour of its own.
  const papered = (m, t, base, done) => { const use = () => { m.map = t; m.color.set('#ffffff'); if (done) done(m); m.needsUpdate = true; }; if (t.userData.ok) use(); else { m.color = col(base); if (t.userData.wait) t.userData.wait.push(use); } return m; };
  const light = (m, k) => { m.color.setRGB(k * 1.03, k, k * .95); m.emissive = col('#e8b386').multiplyScalar(.36); return m; }, woodMat = () => papered(new THREE.MeshLambertMaterial(), walnut, '#e9c49a', m => light(m, 1.45)); // the same wood, as light honey
  // a box whose edges and corners are all round and shaded smoothly (w = x, d = z, h = y; R = how round): the faces stay flat
  const roundedGeo = (w, d, h, R = .12) => {
    const r = Math.min(R, w / 2.02, d / 2.02, h / 2.02), s = small ? (r < .055 || small === 2 ? 1 : 2) : r < .03 ? 1 : r < .07 ? 2 : 3, seg = 2 * s + 1, g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg), P = g.attributes.position, Q = g.attributes.normal, H = [w / 2 - r, h / 2 - r, d / 2 - r], a = .5 / seg, v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      const p = [P.getX(i), P.getY(i), P.getZ(i)], k = p.map(q => Math.max(0, Math.abs(q) - a) / (.5 - a)), big = k.map(q => q > .999);
      v.set(...k.map((q, j) => (big[j] ? 1 : Math.tan(q * Math.PI / 4)) * Math.sign(p[j]))).normalize();
      P.setXYZ(i, H[0] * Math.sign(p[0]) + v.x * r, H[1] * Math.sign(p[1]) + v.y * r, H[2] * Math.sign(p[2]) + v.z * r); Q.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeBoundingSphere(); return g;
  };
  const box = (x0, y0, z0, x1, y1, z1, c, op, edge, mat) => {
    const w = x1 - x0, d = y1 - y0, h = z1 - z0;
    const m = new THREE.Mesh(roundedGeo(w, d, h), mat || felt(new THREE.MeshLambertMaterial({ color: soft(c), transparent: !!op && op < 1, opacity: op || 1 })));
    m.castShadow = m.receiveShadow = !(op && op < 1);
    m.position.set(x0 + w / 2, z0 + h / 2, y0 + d / 2);
    m.userData.baseY = m.position.y;
    return m;
  };
  const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  // a point on a wall: wall letter + position along it (a) + height (z) -> three XYZ; inward = the room side
  const wallPt = (wall, a, z, N, off = 0) => wall === 'B' ? [a, z, off] : wall === 'F' ? [a, z, N - off] : wall === 'L' ? [off, z, a] : [N - off, z, a];
  const wallPanel = (wall, a0, a1, z0, z1, N, color, off, tex) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(a1 - a0, z1 - z0), tex ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ color: col(color), side: THREE.DoubleSide }));
    const [x, y, z] = wallPt(wall, (a0 + a1) / 2, (z0 + z1) / 2, N, off); m.position.set(x, y, z);
    m.rotation.y = wall === 'B' ? 0 : wall === 'F' ? Math.PI : wall === 'L' ? Math.PI / 2 : -Math.PI / 2;
    return m;
  };
  const imgTex = key => {
    if (texCache.has(key)) return texCache.get(key);
    const v = imgs[key]; if (!v) return null; const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; const im = new Image(); im.onload = () => { t.image = im; t.needsUpdate = true; draw(); }; im.src = v[2];
    texCache.set(key, t); return t;
  };
  const emojiTex = em => {
    const k = 'e:' + em; if (texCache.has(k)) return texCache.get(k);
    const t = canvasTex(160, 160, (g, W, H) => { g.font = '120px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(em, W / 2, H / 2 + 6); });
    texCache.set(k, t); return t;
  };

  const glowTex = canvasTex(8, 64, (g, W, H) => { const r = g.createLinearGradient(0, 0, 0, H); r.addColorStop(0, 'rgba(255,214,130,.95)'); r.addColorStop(.12, 'rgba(255,224,160,.55)'); r.addColorStop(1, 'rgba(255,230,180,0)'); g.fillStyle = r; g.fillRect(0, 0, W, H); });
  const haloTex = canvasTex(64, 64, (g, W, H) => { const r = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2); r.addColorStop(0, 'rgba(255,226,150,.75)'); r.addColorStop(.4, 'rgba(255,214,130,.3)'); r.addColorStop(1, 'rgba(255,214,130,0)'); g.fillStyle = r; g.fillRect(0, 0, W, H); });
  const skyTexs = {}, skyTex = night => skyTexs[night] || (skyTexs[night] = canvasTex(128, 128, (g, W, H) => { const q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, night ? '#4a5596' : '#9bdcff'); q.addColorStop(1, night ? '#8f8fd0' : '#eafaff'); g.fillStyle = q; g.fillRect(0, 0, W, H); const dot = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    if (night) { for (const [x, y] of [[20, 30], [50, 16], [80, 52], [34, 72], [108, 88], [16, 104]]) dot(x, y, 2.6, '#fff6c8'); dot(96, 28, 15, '#fff1b0'); dot(89, 24, 13, '#525d9e'); } else { for (const [x, y, r] of [[30, 56, 13], [46, 50, 17], [62, 57, 12], [88, 92, 11], [102, 86, 15], [116, 93, 11]]) dot(x, y, r, '#ffffff'); } }));
  const signTexCache = new Map();
  const signTex = lv => { if (signTexCache.has(lv)) return signTexCache.get(lv); const t = canvasTex(256, 96, (g, W, H) => { g.fillStyle = '#fff6e4'; g.fillRect(0, 0, W, H); g.fillStyle = '#6b4a30'; g.font = '900 64px "Zen Maru Gothic",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('LV.' + lv, W / 2, H / 2 + 4); }); signTexCache.set(lv, t); return t; };
  // a box lying along a wall: a0..a1 along it, z0..z1 up, t thick, as [x0, y0, z0, x1, y1, z1] in game coords (x, y floor, z up)
  const wallBox = (w, a0, a1, z0, z1, t, N) => w === 'B' ? [a0, 0, z0, a1, t, z1] : w === 'F' ? [a0, N - t, z0, a1, N, z1] : w === 'L' ? [0, a0, z0, t, a1, z1] : [N - t, a0, z0, N, a1, z1];
  const wallYaw = w => w === 'B' ? 0 : w === 'F' ? Math.PI : w === 'L' ? Math.PI / 2 : -Math.PI / 2;
  // ---- what belongs to the walls, with real thickness (origin: the middle of its lower edge on the wall, y up, z into the room)
  const STAIR = .74; // how far the way down reaches into the room
  const PIECE = {
    win(g, w, h) {
      const c = '!#fffaf2', t = .09; for (const s of [-1, 1]) g.add(pill(t, h + .16, .13, c, s * (w / 2 + .02), h / 2, .055, .04)); for (const y of [-.02, h + .02]) g.add(pill(w + .13, t, .13, c, 0, y, .055, .04));
      g.add(pill(.045, h, .06, c, 0, h / 2, .04, .02)); g.add(pill(w, .045, .06, c, 0, h / 2, .04, .02)); g.add(pill(w + .24, .07, .24, '#fbe3c4', 0, -.09, .12, .035)); // frame, bars, sill
      g.add(tube([-w / 2 - .12, h + .13, .16], [w / 2 + .12, h + .13, .16], .026, '#f0c48a')); for (const s of [-1, 1]) g.add(ball(.05, '#ffd98a', s * (w / 2 + .13), h + .13, .16));
      for (const s of [-1, 1]) { // a curtain: soft folds that hang from the rod and are gathered by a ribbon
        for (let i = 0; i < 4; i++) { const x0 = s * (w / 2 + .05 - i * .085), x1 = s * (w / 2 + .05 - i * .05); g.add(tube([x0, h + .15, .155 + (i % 2) * .02], [x1, h * .42, .15 + (i % 2) * .015], .055, i % 2 ? '#ffd3de' : '#ffb9ca')); g.add(tube([x1, h * .44, .15 + (i % 2) * .015], [s * (w / 2 + .07 - i * .07), .02, .155 + (i % 2) * .02], .052, i % 2 ? '#ffd3de' : '#ffb9ca')); }
        g.add(pill(.27, .07, .17, '#fff0c4', s * (w / 2 - .02), h * .43, .155, .03)); g.add(ball(.04, '#ff9fb8', s * (w / 2 - .02), h * .43, .25)); }
      for (let i = 0; i < Math.round(w / .16); i++) { const n = Math.round(w / .16); g.add(ball(.085, i % 2 ? '#ffd3de' : '#ffb9ca', -w / 2 + (i + .5) * w / n, h + .06, .16, 1, .9, .5)); }
    },
    door(g, w, h) {
      const c = '#f0c08a'; for (const s of [-1, 1]) g.add(pill(.11, h + .06, .16, '#fbe3c4', s * (w / 2 + .01), h / 2 + .03, .07, .05)); g.add(pill(w + .15, .12, .16, '#fbe3c4', 0, h + .03, .07, .05));
      g.add(pill(w - .1, h - .03, .09, c, 0, h / 2, .045, .04)); g.add(pill(w - .32, .7, .05, '#fbd7a6', 0, .52, .09, .025)); // the leaf and its panel
      for (const s of [-1, 1]) g.add(pill(.055, .47, .06, '!#fffaf2', s * .225, 1.34, .1, .025)); for (const y of [1.13, 1.55]) g.add(pill(.5, .055, .06, '!#fffaf2', 0, y, .1, .025)); g.add(pill(.035, .4, .05, '!#fffaf2', 0, 1.34, .1, .015));
      g.add(ball(.055, '#ffd34d', w / 2 - .17, .92, .14)); g.add(mesh(heartGeo(.1, .03), '#ff9fb8', 0, .56, .13)); g.add(pill(w * .86, .035, .34, '#a8e6d0', 0, .02, .24, .015)); // knob, heart, door mat
    },
    up(g, w, h) { // six steps along the wall, a hand rail in front, and the opening they lead to
      const n = 6, sw = w / n, d = .5; g.add(pill(w - .02, h - .04, .04, '!#cbbdea', 0, h / 2, .012, .015)); for (const s of [-1, 1]) g.add(pill(.1, h + .04, .12, '#fbe3c4', s * (w / 2 + .01), h / 2 + .02, .05, .04)); g.add(pill(w + .13, .11, .12, '#fbe3c4', 0, h + .03, .05, .04));
      for (let i = 0; i < n; i++) { const t = (i + 1) * .235, x = w / 2 - (i + .5) * sw; g.add(pill(sw + .012, t, d - .04, i % 2 ? '#f6d3a4' : '#f0c48a', x, t / 2, d / 2 + .02, .02)); g.add(pill(sw + .035, .06, d + .03, '#ff9fb8', x + .012, t + .01, d / 2 + .02, .028)); }
      const y0 = .235, y1 = n * .235, xa = w / 2 - sw * .5, xb = -w / 2 + sw * .5; for (let i = 0; i < n; i += 1) { const x = w / 2 - (i + .5) * sw, y = (i + 1) * .235; g.add(tube([x, y, d], [x, y + .36, d], .022, '!#fffaf2')); }
      g.add(tube([xa, y0 + .38, d], [xb, y1 + .38, d], .038, '#c9b0f5')); g.add(ball(.065, '#ffd34d', xa, y0 + .4, d)); g.add(ball(.065, '#ffd34d', xb, y1 + .4, d));
    },
    down(g, w, h) { // a real hole in the floor with steps going down, a rail round it
      const n = 5, sw = w / n, d = STAIR; g.add(pill(w, .02, d, '!#8d6d5c', 0, -.41, d / 2, .005));
      for (let i = 0; i < n; i++) { const top = -.05 - i * .085, x = w / 2 - (i + .5) * sw; g.add(pill(sw + .01, .42 + top, d - .02, ['#f6d3a4', '#efc593', '!#dfb384', '!#c89c74', '!#ab8263'][i], x, (top - .42) / 2, d / 2, .015)); g.add(pill(sw + .03, .04, d - .01, ['#ff9fb8', '!#f095ac', '!#de879d', '!#c4788c', '!#a5667a'][i], x + .01, top, d / 2, .018)); }
      const rail = (a, b, k) => { for (let i = 0; i <= k; i++) { const x = a[0] + (b[0] - a[0]) * i / k, z = a[1] + (b[1] - a[1]) * i / k; g.add(tube([x, 0, z], [x, .5, z], .022, '!#fffaf2')); } g.add(tube([a[0], .5, a[1]], [b[0], .5, b[1]], .036, '#c9b0f5')); for (const p of [a, b]) g.add(ball(.06, '#ffd34d', p[0], .53, p[1])); };
      rail([w / 2 - .02, d + .02], [-w / 2 - .02, d + .02], 5); rail([-w / 2 - .02, d + .02], [-w / 2 - .02, .06], 3);
    },
    flags(g, N) { // a cord that sags between its loops, with little cloth pennants on it
      const k = Math.round(N / 1.6), cs = ['#ff9fb8', '#ffe08a', '#9cc7ff', '#a5e3a8', '#c9b0f5']; let c = 0;
      for (let i = 0; i < k; i++) { const a = -N / 2 + .12 + i * (N - .24) / k, w = (N - .24) / k, pt = t => [a + w * t, -.07 - .13 * Math.sin(t * Math.PI), .13]; for (let j = 0; j < 4; j++) g.add(tube(pt(j / 4), pt((j + 1) / 4), .013, '!#fffaf2')); g.add(ball(.045, '#ffd98a', a, -.07, .12));
        for (const t of [.2, .5, .8]) { const p = pt(t), sh = new THREE.Shape(); sh.moveTo(-.12, 0); sh.lineTo(.12, 0); sh.quadraticCurveTo(.03, -.2, 0, -.24); sh.quadraticCurveTo(-.03, -.2, -.12, 0); const geo = new THREE.ExtrudeGeometry(sh, { depth: .02, bevelEnabled: true, bevelThickness: .016, bevelSize: .016, bevelSegments: 1, curveSegments: 2 }); const m = mesh(geo, cs[c++ % 5], p[0], p[1] - .02, p[2] - .01); m.rotation.z = (t - .5) * -.35; g.add(m); } }
      g.add(ball(.045, '#ffd98a', N / 2 - .12, -.07, .12));
    },
    star(g) { g.add(mesh(starGeo(.13, .05), '#ffe27a', 0, 0, 0)); }
  };
  function pieceOf(t, w, h) { const key = 'p:' + t + w + ',' + h; if (!modelCache.has(key)) { const g = new THREE.Group(); small = 2; try { PIECE[t](g, w, h); } finally { small = false; } modelCache.set(key, bake(g)); } return modelCache.get(key).clone(true); }

  // ---- small felt props (replace the flat emoji pictures); each is built about 1 unit tall at the origin ----
  const PROP_K = { '\u{1F33B}': 1.05, '\u{1F3D3}': 1 };
  const PROPS = {
    '\u{1F33F}': g => { // a rounded pot with earth; every leaf grows on its own stem out of the earth
      g.add(cyl(.2, .15, .22, '#e07a5f', 0, .11, 0)); const rim = ring(.195, .03, '#eb947c', 0, .215, 0); rim.rotation.x = Math.PI / 2; g.add(rim); g.add(cyl(.18, .18, .02, '#b98a66', 0, .215, 0));
      const leaf = (x0, z0, x, y, z, r, c) => { g.add(tube([x0, .2, z0], [x, y, z], .022, '#6fbf7f')); const l = ball(r, c, x, y + r * .7, z, .62, 1.15, .34); l.rotation.y = -Math.atan2(z, x) ; l.rotation.z = -Math.hypot(x, z) * 1.6; g.add(l); };
      for (const [a, y, d] of [[.2, .5, .24], [1.45, .44, .22], [2.7, .52, .23], [3.95, .42, .23], [5.2, .48, .22]]) leaf(Math.cos(a) * .06, Math.sin(a) * .06, Math.cos(a) * d, y, Math.sin(a) * d, .16, '#7ccf8a');
      g.add(tube([0, .2, 0], [0, .66, 0], .026, '#6fbf7f')); for (const a of [.8, 2.9, 5]) { const l = ball(.13, '#8fdc9a', Math.cos(a) * .09, .74, Math.sin(a) * .09, .6, 1.15, .36); l.rotation.y = -a; l.rotation.z = -.42; g.add(l); } },
    '\u{1F33B}': g => { g.add(cyl(.2, .15, .2, '#e8b04a', 0, .1, 0)); g.add(tube([0, .15, 0], [0, .6, 0], .035, '#7ccf8a')); g.add(ball(.1, '#8fdc9a', .1, .35, 0, 1.6, .5, .8)); const hd = new THREE.Group(); hd.position.set(0, .68, 0); hd.rotation.x = -1.1; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, pt = ball(.1, '#ffd34d', Math.cos(a) * .26, Math.sin(a) * .26, 0, 1.5, 1, .6); pt.rotation.z = a; hd.add(pt); } hd.add(cyl(.2, .2, .1, '#a9643b', 0, 0, .04, 20).rotateX(Math.PI / 2)); g.add(hd); },
    '\u270F': g => { const b = new THREE.Group(); b.add(mesh(new THREE.CylinderGeometry(.07, .07, .62, 6), '#ffd34d', 0, 0, 0)); b.add(mesh(new THREE.ConeGeometry(.07, .18, 10), '#f4d6a8', 0, -.4, 0)); b.add(mesh(new THREE.ConeGeometry(.025, .06, 8), '#6b4a30', 0, -.48, 0)); b.add(cyl(.075, .075, .08, '#f2a0b0', 0, .34, 0, 12)); b.rotation.z = Math.PI / 2 - .25; b.position.set(0, .1, 0); g.add(b); },
    '\u{1F420}': g => { g.position.y = .15; g.add(ball(.34, '#ff9f68', 0, .5, 0, 1.25, .85, .6)); const t = ball(.2, '#ffb48a', -.42, .5, 0, .8, 1, .25); t.rotation.z = .5; g.add(t); g.add(ball(.14, '#ffd0b0', .02, .78, 0, 1, .8, .25)); g.add(ball(.05, '#ffffff', .27, .56, .17)); g.add(ball(.025, '#3a2a20', .29, .56, .2)); },
    '\u{1F3AE}': g => { g.add(ball(.4, '#7e87b8', 0, .3, 0, 1.2, .5, .75)); g.add(ball(.17, '#7e87b8', -.38, .2, 0, 1, .7, 1)); g.add(ball(.17, '#7e87b8', .38, .2, 0, 1, .7, 1)); g.add(cyl(.05, .05, .06, '#fff3e0', -.3, .5, 0, 10)); g.add(ball(.05, '#ff7b7b', .28, .52, .1)); g.add(ball(.05, '#7bd88f', .36, .52, -.02)); g.add(ball(.05, '#ffd34d', .2, .52, -.02)); },
    '\u{1F986}': g => { g.add(ball(.36, '#ffe066', 0, .35, 0, 1.15, .9, .95)); g.add(ball(.22, '#ffe066', .26, .72, 0)); g.add(ball(.15, '#ffa94d', .5, .66, 0, 1, .55, 1.1)); g.add(ball(.03, '#3a2a20', .36, .78, .17)); g.add(ball(.03, '#3a2a20', .36, .78, -.17)); },
    '\u{1F373}': g => { g.add(cyl(.45, .38, .14, '#8d8fa8', 0, .1, 0, 28)); g.add(cyl(.34, .34, .02, '#ffffff', 0, .17, 0, 28)); g.add(ball(.13, '#ffd34d', 0, .19, 0, 1, .4, 1)); g.add(tube([.4, .12, 0], [.95, .12, 0], .05, '#e8b04a')); },
    '\u{1F52D}': g => { for (const a of [0, 2.1, 4.2]) g.add(tube([0, .55, 0], [Math.cos(a) * .35, .02, Math.sin(a) * .35], .03, '#c9a27a')); const t = new THREE.Group(); t.add(cyl(.12, .12, .8, '#eef0f4', 0, 0, 0, 20)); t.add(cyl(.17, .15, .22, '#7ec8e3', 0, .45, 0, 20)); t.add(cyl(.07, .07, .2, '#6c7bb8', 0, -.45, 0, 16)); t.rotation.z = -1.15; t.position.set(0, .62, 0); g.add(t); },
    '\u{1F392}': g => { const R = (w, d, h, c, x, y, z) => mesh(roundedGeo(w, d, h), c, x, y, z); g.add(R(.95, .5, .8, '#f06a6a', 0, .42, 0)); g.add(R(.99, .54, .42, '#f58a8a', 0, .62, .02)); g.add(R(.5, .08, .24, '#ffd34d', 0, .56, .3)); g.add(ball(.05, '#ffffff', 0, .56, .35)); g.add(R(.3, .14, .3, '#e45858', -.32, .2, .28)); g.add(R(.3, .14, .3, '#e45858', .32, .2, .28)); g.add(ring(.2, .045, '#e45858', 0, .86, 0)); g.children[g.children.length - 1].scale.set(1, .7, 1); },
    '\u{1F393}': g => { g.add(cyl(.22, .26, .26, '#5a6aa8', 0, .13, 0, 18)); const b = mesh(roundedGeo(.9, .9, .08, .04), '#6c7bb8', 0, .32, 0); b.rotation.y = Math.PI / 4; g.add(b); g.add(tube([0, .35, 0], [.3, .35, .3], .02, '#ffd34d')); g.add(ball(.06, '#ffd34d', .32, .22, .32, 1, 1.5, 1)); },
    '\u2B50': g => { const sh = new THREE.Shape(), R = .5, r = .24; for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r : R; i ? sh.lineTo(Math.cos(a) * q, Math.sin(a) * q) : sh.moveTo(Math.cos(a) * q, Math.sin(a) * q); } sh.closePath(); const geo = new THREE.ExtrudeGeometry(sh, { depth: .16, bevelEnabled: true, bevelThickness: .08, bevelSize: .06, bevelSegments: 4 }); geo.translate(0, 0, -.08); const m = mesh(geo, '#ffd34d', 0, .5, 0); g.add(m); },
    '\u{1F380}': g => { g.add(ball(.28, '#f58ab4', -.3, .35, 0, 1.2, 1, .5)); g.add(ball(.28, '#f58ab4', .3, .35, 0, 1.2, 1, .5)); g.add(ball(.12, '#e0679a', 0, .35, .02)); g.add(tube([-.06, .28, 0], [-.2, -.1, 0], .06, '#f58ab4')); g.add(tube([.06, .28, 0], [.2, -.1, 0], .06, '#f58ab4')); g.position.y = .25; },
    cake: g => { g.add(cyl(.5, .52, .3, '#ffd9a0', 0, .15, 0, 28)); g.add(cyl(.53, .53, .09, '#fffaf2', 0, .34, 0, 28)); g.add(cyl(.35, .37, .28, '#ff9ebb', 0, .54, 0, 24)); g.add(cyl(.38, .38, .08, '#fffaf2', 0, .72, 0, 24)); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.add(ball(.07, '#fffaf2', Math.cos(a) * .5, .34, Math.sin(a) * .5)); } for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; g.add(ball(.07, '#ff4d6d', Math.cos(a) * .27, .79, Math.sin(a) * .27, 1, 1.1, 1)); } g.add(ball(.12, '#ff4d6d', 0, .8, 0, 1, 1.15, 1)); g.add(cyl(.03, .03, .2, '#5ec4e8', 0, .94, 0, 8)); g.add(ball(.05, '#ffb347', 0, 1.07, 0, 1, 1.5, 1)); },
  };
  // A model is built once: its felt pieces are joined into one mesh (few draw calls), and every copy shares it.
  function bake(g) {
    g.updateMatrixWorld(true); const pos = [], nor = [], clr = [], idx = [], gone = [], v = new THREE.Vector3(), nm = new THREE.Matrix3();
    const walk = o => { if (o !== g && (o.name === 'swing' || o.name.startsWith('mv-'))) return; if (o.isMesh && o.material.userData.felt && o.material.side === THREE.FrontSide && !o.material.emissive.getHex()) {
      const G = o.geometry, P = G.attributes.position, Q = G.attributes.normal, base = pos.length / 3, c = o.material.color; nm.getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(Q, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); clr.push(c.r, c.g, c.b); }
      if (G.index) for (let i = 0; i < G.index.count; i++) idx.push(base + G.index.getX(i)); else for (let i = 0; i < P.count; i++) idx.push(base + i);
      gone.push(o); } o.children.forEach(walk); };
    walk(g); gone.forEach(o => { o.parent.remove(o); o.geometry.dispose(); o.material.dispose(); });
    if (idx.length) { const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); G.setAttribute('color', new THREE.Float32BufferAttribute(clr, 3)); G.setIndex(idx); const m = new THREE.Mesh(G, felt(new THREE.MeshLambertMaterial({ vertexColors: true }))); m.castShadow = m.receiveShadow = true; g.add(m); }
    g.traverse(o => { if (o !== g && o.name === 'swing' && !o.userData.baked) { o.userData.baked = true; const p = o.position.clone(), up = o.parent; up.remove(o); o.position.set(0, 0, 0); bake(o); o.position.copy(p); up.add(o); } });
    g.traverse(o => { if (o.geometry) o.geometry.userData.keep = true; if (o.material) o.material.userData.keep = true; }); return g;
  }
  const modelCache = new Map();
  function modelOf(id, set = MODELS) { const key = (set === MODELS ? 'm:' : 'w:') + id; if (!modelCache.has(key)) { const g = new THREE.Group(); small = true; try { if (set[id]) set[id](g); } finally { small = false; } modelCache.set(key, bake(g)); } return modelCache.get(key).clone(true); }
  function addParts(grp, parts) {
    for (const p of parts) {
      if (p.t === 'b') { const bx = box(p.x0, p.y0, p.z0, p.x1, p.y1, p.z1, p.c, p.op, false); bx.userData.id = p.id; grp.add(bx); continue; }
      if (p.t === 'm') { const g = modelOf(p.m); const k = Math.min(p.w, p.d); g.scale.setScalar(k * (p.m === 'xmas' ? 1.05 : 1)); g.position.set(p.cx, p.z || 0, p.cy); g.rotation.y = -(p.r || 0) * Math.PI / 2; g.userData.id = p.id; g.userData.baseY = 0; grp.add(g); continue; }
      const pb = PROPS[p.em] || PROPS[String(p.em).replace(/\uFE0F/g, '')]; if (pb) { const g = new THREE.Group(); pb(g); g.scale.setScalar(p.s * .9 * (PROP_K[p.em] || 1)); g.position.set(p.cx, p.z0, p.cy); g.rotation.y = -.5; g.userData.id = p.id; g.userData.baseY = p.z0; grp.add(g); const bl0 = new THREE.Mesh(new THREE.CircleGeometry(Math.max(.18, p.s * .3), 20), new THREE.MeshBasicMaterial({ color: 0x3a2a20, transparent: true, opacity: .2, depthWrite: false })); bl0.rotation.x = -Math.PI / 2; bl0.position.set(p.cx, p.z0 + .012, p.cy); grp.add(bl0); continue; }
      const isImg = p.t === 'i', tex = isImg ? imgTex(p.em) : emojiTex(p.em); if (!tex) continue;
      const h = isImg ? p.s * (64 * .7) / 34 : p.s * .9, ar = isImg && imgs[p.em] ? imgs[p.em][0] / imgs[p.em][1] : 1, w = h * ar;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, alphaTest: .05 }));
      sp.center.set(.5, 0); sp.scale.set(w, h, 1); sp.position.set(p.cx, p.z0, p.cy); sp.userData.id = p.id; sp.userData.baseY = sp.position.y; grp.add(sp);
      const bl = new THREE.Mesh(new THREE.CircleGeometry(Math.max(.18, w * .32), 20), new THREE.MeshBasicMaterial({ color: 0x3a2a20, transparent: true, opacity: .22, depthWrite: false })); bl.rotation.x = -Math.PI / 2; bl.position.set(p.cx, p.z0 + .012, p.cy); grp.add(bl);
    }
  }
  function build(S) {
    const grp = new THREE.Group(), N = S.N, WH = S.WH, walls = {};
    // floor slab + top
    grp.add(box(-.2, -.2, -.45, N + .2, N + .2, S.features.some(f => f.t === 'down') ? -.42 : 0, '#8a6444', 1, 0, woodMat()));
    { const d = S.features.find(f => f.t === 'down'); if (d) for (const [x0, y0, x1, y1] of [[STAIR, -.2, N + .2, N + .2], [-.2, -.2, STAIR, d.a0], [-.2, d.a1, STAIR, N + .2]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, .44, y1 - y0), woodMat()); m.receiveShadow = true; m.position.set((x0 + x1) / 2, -.22, (y0 + y1) / 2); grp.add(m); } }
    const wood = S.floor.pat === 'wood', down = S.features.find(f => f.t === 'down');
    const topMat = papered(new THREE.MeshLambertMaterial(), fileTex(S.floor.key === 'wood' || !S.floor.key ? 'floor-wood.png' : 'floor-' + S.floor.key + '.webp', 1 / 3, 1 / 3), wood ? '#efcfa4' : S.floor.base, wood ? m => light(m, 1.2) : null);
    // the way down is a real hole: the board and the floor are laid round it
    const areas = down ? [[STAIR, 0, N, N], [0, 0, STAIR, down.a0], [0, down.a1, STAIR, N]] : [[0, 0, N, N]];
    for (const [x0, y0, x1, y1] of areas) { const G = new THREE.PlaneGeometry(x1 - x0, y1 - y0), uv = G.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, x0 + uv.getX(i) * (x1 - x0), N - (y0 + (1 - uv.getY(i)) * (y1 - y0))); const top = new THREE.Mesh(G, topMat); top.receiveShadow = true; top.rotation.x = -Math.PI / 2; top.position.set((x0 + x1) / 2, .003, (y0 + y1) / 2); grp.add(top); }
    // four walls: each is a group, shown only when the camera is in front of it (the near ones are cut away like the picture room)
    for (const w of ['B', 'L', 'R', 'F']) {
      const g = new THREE.Group();
      const len = N;
      const sl = wallPanel(w, 0, len, 0, WH, N, S.wall.base, 0.001); papered(sl.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), fileTex(!S.wall.key || S.wall.key === 'cream' ? 'wallpaper-cream.png' : 'wall-' + S.wall.key + '.webp', len / 3, WH / 3), S.wall.base); sl.receiveShadow = true; g.add(sl);
      const wm = () => woodMat();
      // the wooden board stands .02 behind the wallpaper: two faces nearly in one place flicker
      const cap = w === 'B' ? box(-.2, -.2, -.45, N + .2, -.02, WH + .06, 0, 1, 0, wm()) : w === 'L' ? box(-.2, 0, -.45, -.02, N + .2, WH + .06, 0, 1, 0, wm()) : w === 'F' ? box(-.2, N + .02, -.45, N + .2, N + .2, WH + .06, 0, 1, 0, wm()) : box(N + .02, -.2, -.45, N + .2, N + .2, WH + .06, 0, 1, 0, wm());
      cap.userData.cap = true; g.add(cap);
      walls[w] = g; grp.add(g);
    }
    for (const f of S.features) { // windows, the door and the stairs stand out of the wall (built once, see PIECE)
      const g = walls[f.wall]; if (!g) continue;
      const w = f.a1 - f.a0, h = f.z1 - f.z0, stairs = f.t === 'up' || f.t === 'down', m = pieceOf(f.t, +w.toFixed(3), +h.toFixed(3)), [x, y, z] = wallPt(f.wall, (f.a0 + f.a1) / 2, f.z0, N, 0);
      m.position.set(x, y, z); m.rotation.y = wallYaw(f.wall); if (stairs) m.userData.stairs = f.t === 'up' ? 2 : 1; g.add(m); // tapping the stairs changes the floor
      if (f.t === 'win') g.add(wallPanel(f.wall, f.a0, f.a1, f.z0, f.z1, N, '#ffffff', .012, skyTex(!!f.night)));
      if (f.t === 'door') g.add(wallPanel(f.wall, (f.a0 + f.a1) / 2 - .2, (f.a0 + f.a1) / 2 + .2, f.z0 + 1.16, f.z0 + 1.52, N, '#ffffff', .1, skyTex(!!f.night)));
    }
    // ---- decorations (the picture room's trimmings, redone in the warm diorama way) ----
    const lv = S.lv || 1, warm = '#ffd98a';
    const strip = (w, g) => { // a soft light strip along the top of the wall + its glow on the wall
      const [x0, y0, z0] = wallPt(w, 0, WH - .1, N, .05), [x1, y1] = wallPt(w, N, WH - .1, N, .05);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(N, .5), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: .95 }));
      const [cx, cy, cz] = wallPt(w, N / 2, WH - .25, N, .045); m.position.set(cx, cy, cz); m.rotation.y = w === 'B' ? 0 : w === 'F' ? Math.PI : w === 'L' ? Math.PI / 2 : -Math.PI / 2; g.add(m);
    };
    const skirt = (w, g) => { const t = .09, h = .22, a = wallBox(w, 0, N, 0, h, t, N); g.add(box(a[0], a[1], a[2], a[3], a[4], a[5], '#8a6444', 1, 0, woodMat())); };
    const sign = (w, g) => { // the LV plaque stands on top of the wall's frame, so it can never cover a picture or a window (render shows only one)
      const z0 = WH + .1, z1 = WH + .5, hw = .55, s = new THREE.Group();
      s.add(wallPanel(w, N / 2 - hw - .05, N / 2 + hw + .05, z0 - .04, z1 + .04, N, '#8a6444', -.08)); s.add(wallPanel(w, N / 2 - hw, N / 2 + hw, z0, z1, N, '#fff', -.07, signTex(lv)));
      g.add(s); g.userData.sign = s;
    };
    const flags = (w, g) => { const m = pieceOf('flags', N, 0), [x, y, z] = wallPt(w, N / 2, WH, N, 0); m.position.set(x, y, z); m.rotation.y = wallYaw(w); g.add(m); };
    const spark = g => { for (const a of [2.8, N * .5, N - 2.8]) { const [x, y, z3] = wallPt(w2(g), a, WH - .44, N, .17), m = pieceOf('star', 0, 0); m.position.set(x, y, z3); m.rotation.y = wallYaw(w2(g)); g.add(m); } };
    const w2 = g => g.userData.wall;
    for (const w of ['B', 'L', 'R', 'F']) {
      const g = walls[w]; g.userData.wall = w;
      strip(w, g); skirt(w, g); sign(w, g);
      if (lv >= 9) flags(w, g);
      if (lv >= 10) spark(g);
    }
    for (const q of S.wallArt) {
      const g = walls[q.wall]; if (!g) continue;
      if (WALLM[q.art]) { const m = modelOf(q.art, WALLM), [x, y, z] = wallPt(q.wall, q.a + q.w / 2, q.z + q.h / 2, N, .03); m.position.set(x, y, z); m.rotation.y = q.wall === 'B' ? 0 : q.wall === 'F' ? Math.PI : q.wall === 'L' ? Math.PI / 2 : -Math.PI / 2; m.userData.id = q.id; m.userData.baseY = y; g.add(m); continue; }
      const t = q.img ? imgTex(q.img) : null;
      const bb = wallBox(q.wall, q.a - .07, q.a + q.w + .07, q.z - .07, q.z + q.h + .07, .06, N), bk = box(bb[0], bb[1], bb[2], bb[3], bb[4], bb[5], '#fff1dc', 1, false); bk.userData.id = q.id; bk.userData.baseY = bk.position.y; g.add(bk);
      const wp = wallPanel(q.wall, q.a, q.a + q.w, q.z, q.z + q.h, N, q.color || '#d6dbe2', .075, t); wp.userData.id = q.id; wp.userData.baseY = wp.position.y; g.add(wp);
    }
    addParts(grp, S.parts);
    for (const l of S.lights || []) { const p = new THREE.PointLight(0xffd98a, 6, 4, 1.6); p.position.set(l.x, l.z + .25, l.y); grp.add(p); const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.set(1.1, 1.1, 1); h.position.set(l.x, l.z + .3, l.y); grp.add(h); }
    grp.userData.walls = walls; grp.userData.N = N;
    return grp;
  }

  const WHs = S => S.WH;
  const fitCache = new Map(); // distance at which the whole room (walls and frame) fills ~92% of the picture, worked out once per room size and aspect
  function fitDist(N, WH, aspect) {
    const key = N + '|' + WH + '|' + aspect.toFixed(2); if (fitCache.has(key)) return fitCache.get(key);
    const c = new THREE.Vector3(N / 2, WH * .3, N / 2), az = Math.PI / 4, el = 33 * Math.PI / 180, cam = new THREE.PerspectiveCamera(28, aspect, .1, 200), pts = [];
    for (const x of [-.2, N + .2]) for (const z of [-.2, N + .2]) for (const y of [-.45, WH + .06]) pts.push(new THREE.Vector3(x, y, z));
    let lo = 2, hi = 80;
    for (let i = 0; i < 22; i++) {
      const dd = (lo + hi) / 2; cam.position.set(c.x + Math.cos(el) * Math.sin(az) * dd, c.y + Math.sin(el) * dd, c.z + Math.cos(el) * Math.cos(az) * dd); cam.lookAt(c); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      const m = Math.max(...pts.map(p => { const v = p.clone().project(cam); return Math.max(Math.abs(v.x), Math.abs(v.y)); }));
      if (m > .97) lo = dd; else hi = dd;
    }
    fitCache.set(key, hi); return hi;
  }
  // ---- the pet (しまちゃん) lives outside the rebuilt world: the app moves it every few frames (setPet), depth comes from the z-buffer
  const petGrp = new THREE.Group(); scene.add(petGrp);
  // ---- shared little builders for the doll and the models
  const lam = (c, o) => felt(new THREE.MeshLambertMaterial(Object.assign({ color: soft(c) }, o || {})), .85, .2);
  const mesh = (geo, c, x, y, z, o) => { const m = new THREE.Mesh(geo, lam(c, o)); m.position.set(x || 0, y || 0, z || 0); m.castShadow = m.receiveShadow = true; return m; };
  let small = false; // (2 = the pieces on the walls: always far away, so fewer still)
  // building furniture: its little balls (knobs, leaves, wheels) are a few pixels on the screen, so they are made of fewer faces
  const ball = (r, c, x, y, z, sx, sy, sz) => { const q = small ? r * Math.max(1, sx || 1, sy || 1, sz || 1) * (small === 2 ? .6 : 1) : 9, m = mesh(new THREE.SphereGeometry(r, ...(q < .035 ? [7, 5] : q < .06 ? [9, 6] : q < .13 ? [12, 8] : q < .22 ? [16, 11] : small ? [20, 14] : [24, 18])), c, x, y, z); m.scale.set(sx || 1, sy || 1, sz || 1); return m; };
  const cyl = (rt, rb, h, c, x, y, z, seg, open) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 24, 1, !!open), c, x, y, z, open ? { side: THREE.DoubleSide } : null);
  const ring = (R, r, c, x, y, z) => mesh(new THREE.TorusGeometry(R, r, ...(small ? [r < .04 ? 6 : 8, R < .15 ? 18 : 28] : [10, 32])), c, x, y, z);
  const tube = (a, b, r, c) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), m = mesh(new THREE.CapsuleGeometry(r, Math.max(.001, d.length() - 2 * r), ...(small === 2 ? r < .02 ? [1, 4] : [1, 7] : small ? r < .05 ? [2, 7] : [3, 9] : [4, 10])), c); m.position.copy(A).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return m; };
  // ---- しまちゃん as a 3D doll (front = +z, stands on y = 0, about 1 unit tall before scaling)
  // Her face is drawn in plain unlit colours, so the eyes stay dark and shiny in any light. setFace picks one of the looks:
  // open / happy (^ ^) / sleep / tight (> <) / dizzy (@ @) / sad, and opens the beak (mouth 0..1).
  const INKC = 0x33283a, plain = c => new THREE.MeshBasicMaterial({ color: c });
  const dot = (r, c, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), plain(c)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };
  function makeEye(er, sx, ink) {
    const e = new THREE.Group(), L = {}; const add = (k, ...ms) => { L[k] = new THREE.Group(); L[k].add(...ms); L[k].visible = k === 'open'; e.add(L[k]); };
    add('open', dot(er, ink, 0, 0, 0, 1, 1.18, .5), dot(er * .6, 0x5d4a78, 0, -er * .5, er * .2, 1, .62, .5), dot(er * .34, 0xffffff, er * .26, er * .46, er * .42, 1, 1, .5), dot(er * .15, 0xffffff, -er * .34, -er * .3, er * .44, 1, 1, .5));
    const arc = (up) => { const m = new THREE.Mesh(new THREE.TorusGeometry(er * .92, er * .23, 8, 18, Math.PI), plain(INKC)); m.position.y = up ? -er * .35 : er * .3; if (!up) m.rotation.z = Math.PI; return m; };
    add('happy', arc(true)); add('sleep', arc(false));
    const bar = a => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(er * .2, er * 1.25, 4, 8), plain(INKC)); m.position.y = a * er * .42; m.rotation.z = Math.PI / 2 + a * sx * .5; return m; }; add('tight', bar(1), bar(-1));
    const pts = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 4.2, q = er * (.12 + i / 40 * 1.05); pts.push(new THREE.Vector3(Math.cos(a) * q, Math.sin(a) * q, 0)); } add('dizzy', new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, er * .15, 6), plain(INKC)));
    e.userData.looks = L; return e;
  }
  function setFace(P, look, mouth = 0) {
    const k = look === 'sad' ? 'open' : look; if (P.look !== look) { P.look = look; P.eyes.forEach(e => { for (const n in e.userData.looks) e.userData.looks[n].visible = n === k; }); P.brows.forEach(b => { b.m.rotation.z = b.rz + (look === 'sad' ? -b.s * .55 : 0); }); P.cheeks.forEach(c => c.scale.set(look === 'happy' ? 1.25 : 1, look === 'happy' ? .85 : .7, .4)); }
    P.mouth.visible = mouth > .05; P.mouth.scale.set(1, Math.max(.05, mouth), .5); P.beak.position.y = P.beakY + mouth * P.r * .035;
  }
  function smudge(P) { for (const [x, y] of [[-.55, .42], [.6, .5], [.18, -.52]]) { const m = ball(P.r * .13, '!#c09a78', ...P.on(x, y, -.012), 1.3, .85, .35); P.body.add(m); } }
  function makeDoll(st) {
    const root = new THREE.Group(), body = new THREE.Group(), P = { root, body, eyes: [], wings: [], brows: [], cheeks: [], tail: null, stage: st };
    root.add(body);
    const egg = st === 0, r = [.34, .3, .36, .39, .41][st], cy = egg ? .43 : r * .98, kx = egg ? 1 : 1.04, ky = egg ? 1.28 : 1.02, white = egg ? '!#fff6e8' : '!#fffefb'; P.r = r;
    const torso = ball(r, white, 0, cy, 0, kx, ky, 1); torso.material.emissive = col(egg ? '#4d4844' : '#6a6668'); body.add(torso); // a lift so she stays white under the warm light
    // a point on the front of the body, a little proud of the surface
    const on = P.on = (ax, ay, lift) => { const x = ax * r, y = ay * r, z = Math.sqrt(Math.max(0, 1 - (ax / kx) ** 2 - (ay / ky) ** 2)) * r; return [x, cy + y, z + (lift || 0)]; };
    const aim = (m, ax, ay) => { m.rotation.order = 'YXZ'; m.rotation.y = Math.asin(Math.max(-1, Math.min(1, ax / kx))) * .85; m.rotation.x = -Math.asin(Math.max(-1, Math.min(1, ay / ky))) * .8; return m; };
    const fy = egg ? .12 : .16, er = r * (egg ? .12 : st === 1 ? .19 : .17);
    for (const sx of [-1, 1]) {
      const e = makeEye(er, sx, egg ? INKC : 0x262a4d); e.position.set(...on(sx * .4, fy, er * .12)); aim(e, sx * .4, fy); body.add(e); P.eyes.push(e);
      const ck = dot(r * (egg ? .15 : .175), 0xffa9bf, ...on(sx * .66, fy - .27, -.004), 1, .7, .4); aim(ck, sx * .66, fy - .27); body.add(ck); P.cheeks.push(ck);
      const by = fy + .33, br = new THREE.Mesh(new THREE.CapsuleGeometry(r * (egg ? .028 : .038), r * .12, 4, 8), plain(egg ? 0xcdb9a6 : 0xa99ca6)); const bg = aim(new THREE.Group(), sx * .4, by); bg.position.set(...on(sx * .4, by, .006)); br.rotation.z = Math.PI / 2 + sx * -.22; bg.add(br); body.add(bg); P.brows.push({ m: br, rz: br.rotation.z, s: sx });
      if (egg) continue;
      const w = new THREE.Group(); w.position.set(sx * r * .96, cy + r * .12, 0); const wm = ball(r * .34, '!#fbf0dc', sx * r * .06, -r * .2, .01, .4, 1.05, .95); wm.material.emissive = col('#38332f'); w.add(wm);
      for (const [fz, fl, tw] of [[.15, .2, -.3], [0, .29, 0], [-.15, .2, .3]]) { const q = new THREE.Group(); q.position.set(sx * r * .06, -r * .28, fz * r); q.rotation.x = tw; const f = ball(r * .2, '!#c3abe4', 0, -r * fl, 0, .44, 1.2, .86); f.material.emissive = col('#2a2436'); q.add(f); w.add(q); }
      body.add(w); P.wings.push({ g: w, s: sx });
      body.add(ball(r * .1, '!#ffab5e', sx * r * .3, .032, r * .42, 1.1, .6, 1.2)); for (const a of [-.55, 0, .55]) { const toe = ball(r * .062, '!#ffab5e', sx * r * .3 + Math.sin(a) * r * .17, .026, r * .42 + Math.cos(a) * r * .19, .95, .7, 1.7); toe.rotation.y = a; body.add(toe); }
    }
    const my = fy - .19; P.beak = dot(r * .085, egg ? 0xf0a860 : 0x3d3140, ...on(0, my, r * .03), egg ? 1.15 : 1.45, .75, 1); body.add(P.beak); P.beakY = P.beak.position.y;
    P.mouth = dot(r * .1, 0xf07088, ...on(0, my - .13, r * .005)); P.mouth.visible = false; body.add(P.mouth);
    if (egg) {
      for (const [ax, ay, c] of [[-.45, .82, '#c9b0f5'], [.35, .95, '#ffb8cc'], [.7, .45, '#a8e0f5'], [-.72, -.35, '#ffe08a'], [.5, -.7, '#ffb8cc'], [-.15, -.85, '#a5e3a8'], [0, .62, '#ffe08a']]) body.add(ball(.05, c, ...on(ax, ay, -.012), 1, 1, .5));
      for (const [x, y, z, c] of [[.26, .6, -.15, '#c9b0f5'], [-.25, .55, -.18, '#ffb8cc'], [0, .4, -.32, '#a8e0f5']]) body.add(ball(.05, c, x, y, z)); setFace(P, 'open', 0); return P;
    }
    { const hy = -.44, ht = aim(mesh(heartGeo(r * .125, r * .035), '!#ffa9bf', ...on(0, hy, r * (st === 3 ? .15 : .012))), 0, st === 3 ? -.1 : hy); ht.material.emissive = col('#40282c'); body.add(ht); P.heart = ht; } // the pink heart on her chest
    const tl = r * (.75 + st * .12), tail = new THREE.Group(); tail.position.set(0, cy - r * .25, -r * .85);
    tail.add(ball(tl / 2, white, 0, 0, -tl / 2, .42, .26, 1)); tail.add(ball(tl * .32, '!#6d6075', 0, -.03, -tl * .66, .34, .18, 1)); tail.rotation.x = .38; body.add(tail); P.tail = tail;
    if (st < 3) for (const [x, rz] of st === 1 ? [[-.2, .5], [0, 0], [.2, -.5]] : [[-.1, .4], [.1, -.4]]) { const t = ball(r * .09, st === 1 ? '#ffe9a8' : '!#fffefb', x * r, cy + r * 1.03, 0, .5, 1.7, .5); t.rotation.z = rz; body.add(t); }
    if (st === 3) { const sc = ring(r * .94, r * .1, '!#b9a4e2', 0, cy - r * .4, 0); sc.rotation.x = Math.PI / 2; sc.scale.set(1.04, 1, 1.15); body.add(sc); const end = mesh(roundedGeo(r * .26, r * .12, r * .44, .04), '!#b9a4e2', r * .47, cy - r * .64, r * .82); end.rotation.set(.35, .5, .16); body.add(end); end.add(mesh(starGeo(r * .07, .008), '!#fff3c0', 0, -r * .08, r * .08)); }
    if (st === 4) {
      const prof = [[1.2, -.62], [1.17, -.45], [1.12, -.2], [1.07, .05], [1, .28], [.96, .34]].map(([a, b]) => new THREE.Vector2(a * r, b * r)), cape = mesh(new THREE.LatheGeometry(prof, 28, Math.PI * .64, Math.PI * .72), '!#b79be6', 0, cy, 0, { side: THREE.DoubleSide }); cape.scale.x = kx; body.add(cape); P.cape = cape;
      const crown = new THREE.Group(); crown.position.set(0, cy + r * .93, -r * .06); crown.rotation.x = -.12; crown.add(cyl(r * .36, r * .32, r * .2, '!#ffd35a', 0, r * .08, 0, 20, true)); const rm = ring(r * .33, r * .045, '!#ffc23a', 0, 0, 0); rm.rotation.x = Math.PI / 2; crown.add(rm);
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; crown.add(mesh(new THREE.ConeGeometry(r * .1, r * .24, 12), '!#ffd35a', Math.sin(a) * r * .33, r * .27, Math.cos(a) * r * .33)); crown.add(ball(r * .045, '!#fff3c0', Math.sin(a) * r * .33, r * .41, Math.cos(a) * r * .33)); }
      crown.add(ball(r * .07, '!#ff7f9f', 0, r * .09, r * .36)); body.add(crown); P.crown = crown;
    }
    setFace(P, 'open', 0); return P;
  }
  // ---- little things that float around her: hearts, stars, notes, z z z, puffs of dust, drops
  const fxGrp = new THREE.Group(); scene.add(fxGrp); const fxList = [], fxTexs = {};
  const fxTex = k => fxTexs[k] || (fxTexs[k] = canvasTex(64, 64, g => { g.translate(32, 32); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 7;
    const paint = c => { g.stroke(); g.fillStyle = c; g.fill(); }; g.beginPath();
    if (k === 'heart') { g.moveTo(0, 20); g.bezierCurveTo(-34, -4, -18, -28, 0, -10); g.bezierCurveTo(18, -28, 34, -4, 0, 20); paint('#ff7f9f'); }
    else if (k === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 11 : 24; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); paint('#ffcf4a'); }
    else if (k === 'note' || k === 'z') { g.font = '900 ' + (k === 'z' ? 46 : 52) + 'px "Zen Maru Gothic","Fredoka",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const c = k === 'z' ? 'Z' : '\u266A'; g.strokeText(c, 0, 2); g.fillStyle = k === 'z' ? '#8fa8f0' : '#a98de0'; g.fillText(c, 0, 2); }
    else if (k === 'drop') { g.moveTo(0, -22); g.quadraticCurveTo(20, 4, 0, 20); g.quadraticCurveTo(-20, 4, 0, -22); paint('#7fcdf5'); }
    else { g.arc(0, 0, 20, 0, 7); g.fillStyle = 'rgba(255,244,226,.85)'; g.fill(); } }));
  function emit(k, x, y, z, o = {}) { if (fxList.length > 36) return; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: fxTex(k), transparent: true, depthWrite: false })); sp.position.set(x, y, z); fxGrp.add(sp); fxList.push({ sp, t: 0, life: o.life || 1.2, vx: o.vx || 0, vy: o.vy === undefined ? .55 : o.vy, vz: o.vz || 0, g: o.g || 0, s: o.s || .2, sway: o.sway || 0, ph: Math.random() * 6 }); }
  function stepFx(dt) { for (let i = fxList.length - 1; i >= 0; i--) { const f = fxList[i]; f.t += dt; const k = f.t / f.life; if (k >= 1) { fxGrp.remove(f.sp); f.sp.material.dispose(); fxList.splice(i, 1); continue; } f.vy -= f.g * dt; f.sp.position.x += (f.vx + Math.sin(f.t * 5 + f.ph) * f.sway) * dt; f.sp.position.y += f.vy * dt; f.sp.position.z += f.vz * dt; const q = f.s * Math.min(1, k * 6) * (1 - Math.max(0, k - .7)); f.sp.scale.set(q, q, 1); f.sp.material.opacity = Math.min(1, (1 - k) * 3); } }
  function clearFx() { for (const f of fxList) { fxGrp.remove(f.sp); f.sp.material.dispose(); } fxList.length = 0; if (bowl) bowl.visible = false; }
  const burst = (k, n, x, y, z, o = {}) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + Math.random(); emit(k, x, y, z, { ...o, vx: Math.cos(a) * (o.sp || .7), vz: Math.sin(a) * (o.sp || .7) }); } };
  let bowl = null; // her rice bowl (care screen)
  function showBowl(x, z, yaw, left, meal = 0, at = 9) { if (!bowl) { bowl = new THREE.Group(); bowl.add(cyl(.2, .12, .15, '#ff9fb8', 0, .085, 0, 28)); bowl.add(ring(.2, .018, '!#ffffff', 0, .16, 0).rotateX(Math.PI / 2)); const rice = ball(.18, '!#fffefb', 0, .16, 0, 1, .8, 1); rice.name = 'rice'; rice.material.emissive = col('#403b37'); const food = [rice, new THREE.Group(), new THREE.Group()];
      for (const [a, b, c, s] of [[-.075, .19, .04, 1], [.075, .19, .05, 1], [0, .2, -.07, 1], [0, .29, .01, .95]]) { food[1].add(ball(.075 * s, '!#ff6f7f', a, b, c, 1, 1.12, 1)); food[1].add(ball(.034, '!#8ed08a', a, b + .078 * s, c, 1.3, .45, 1.3)); }
      for (let i = 0; i < 3; i++) food[2].add(cyl(.165, .165, .045, i % 2 ? '!#f3c98b' : '!#eab872', 0, .175 + i * .05, 0, 28)); food[2].add(mesh(roundedGeo(.075, .075, .04, .012), '!#fff2b0', .01, .315, 0)); food[2].add(ball(.035, '!#ff6f7f', -.07, .315, .05));
      food.forEach((f, i) => { if (i) { f.name = 'food' + i; bowl.add(f); } }); bowl.add(rice); bowl.add(mesh(heartGeo(.045, .01), '!#fff0c0', 0, .09, .175)); petGrp.add(bowl); } bowl.visible = true; const fall = at < .32 ? 1 - (at / .32) ** 2 : at < .6 ? Math.sin((at - .32) / .28 * Math.PI) * .09 : 0; bowl.position.set(x, fall * 1.1, z); bowl.rotation.y = yaw;
    ['rice', 'food1', 'food2'].forEach((n, i) => { const f = bowl.getObjectByName(n); f.visible = i === meal && left > .01; if (i) f.scale.set(1, .2 + .8 * left, 1), f.position.y = .03 * (1 - left); else f.scale.set(1, .15 + .65 * left, 1); }); }
  let pet = null, petObj = null;
  const blobTex = canvasTex(64, 64, (g, W, H) => { const r = g.createRadialGradient(W / 2, H / 2, 2, W / 2, H / 2, W / 2); r.addColorStop(0, 'rgba(58,42,32,.55)'); r.addColorStop(1, 'rgba(58,42,32,0)'); g.fillStyle = r; g.fillRect(0, 0, W, H); });
  let camYaw = Math.PI / 4;
  // ---- her bath (care screen): a tub around the doll, foam, a shower and a towel. P.bath = seconds since she was asked in.
  let bathObj = null;
  function makeBath(st, h) {
    const g = new THREE.Group(), top = [.86, .59, .71, .76, .8][st] * h * .92, water = .08 + top * .25, rim = water + .09, R = Math.max(.5, top * .72);
    const oval = o => { o.scale.z *= .78; return o; };
    g.add(oval(cyl(R, R * .84, rim - .06, '#ffffff', 0, (rim + .06) / 2, 0, 40, true))); g.add(oval(cyl(R * .84, R * .84, .03, '#dcecf7', 0, .07, 0, 40)));
    const lip = ring(R, .045, '#bfe0f5', 0, rim, 0); lip.rotation.x = Math.PI / 2; lip.scale.y = .78; g.add(lip);
    const w = oval(mesh(new THREE.CylinderGeometry(R * .97, R * .97, .02, 40), '#79c8ee', 0, water, 0, { transparent: true, opacity: .72 })); w.castShadow = false; g.add(w);
    for (const [x, z] of [[-.6, -.45], [.6, -.45], [-.6, .45], [.6, .45]]) g.add(ball(.07, '#f6c640', x * R, .05, z * R));
    const foamAt = (a, k, y, r) => ball(r, '#ffffff', Math.sin(a) * R * k, y, Math.cos(a) * R * k * .78);
    const rimFoam = new THREE.Group(), headFoam = new THREE.Group(), bubbles = new THREE.Group(), rain = new THREE.Group(), towel = new THREE.Group();
    for (let i = 0; i < 12; i++) rimFoam.add(foamAt(i * .53 + .3, .82, water + .02, .055 + (i % 3) * .022));
    for (const [x, y, z, r] of [[0, 1, 0, .13], [-.13, .95, .06, .09], [.14, .94, .04, .1], [-.05, .97, .14, .08], [.07, 1.06, -.04, .08]]) headFoam.add(ball(r * h * .8, '#ffffff', x * h * .9, .08 + top * y, z * h));
    for (let i = 0; i < 9; i++) bubbles.add(ball(.03 + (i % 3) * .014, '#d9f3ff', 0, 0, 0));
    for (let i = 0; i < 18; i++) rain.add(ball(.028, '#4fb6e8', 0, 0, 0, 1, 2.2, 1));
    const head = .08 + top + .5; rain.userData.head = head;
    const shower = new THREE.Group(); shower.add(cyl(.16, .1, .09, '#c9d3dd', 0, head, 0, 24)); shower.add(tube([0, head + .03, 0], [-.45, head + .2, 0], .028, '#c9d3dd'));
    const cloth = mesh(new THREE.SphereGeometry(top * .57, 32, 16, 0, Math.PI * 2, 0, Math.PI * .31), '#ff9fc0', 0, 0, 0, { side: THREE.DoubleSide }); towel.add(cloth); // wider than her head, so it sits on top of it
    const hem = ring(top * .57 * Math.sin(Math.PI * .31), top * .035, '#ffffff', 0, top * .57 * Math.cos(Math.PI * .31), 0); hem.rotation.x = Math.PI / 2; towel.add(hem);
    for (const x of [-1, 1]) towel.add(ball(top * .11, '#ff9fc0', x * top * .5, top * .22, 0, .55, 1.7, .9)); // the two ends hang down
    const duck = new THREE.Group(); duck.add(ball(.11, '#ffd93b', 0, 0, 0, 1.25, .85, 1)); duck.add(ball(.07, '#ffd93b', .07, .11, 0)); duck.add(ball(.032, '#ff8a3d', .14, .1, 0, 1.4, .6, 1)); duck.position.set(R * .66, water + .05, R * .26);
    g.add(rimFoam, headFoam, bubbles, rain, shower, towel, duck);
    return { g, key: st + '|' + h, top, water, rim, R, rimFoam, headFoam, bubbles, rain, shower, towel, duck };
  }
  function bathPose(P, h) { // moves the bath things and says where she is: { y, ahead (towards the camera), tilt, flap }
    const t = P.bath, s = performance.now() / 1000;
    if (!bathObj || bathObj.key !== P.stage + '|' + h) { endBath(); bathObj = makeBath(P.stage, h); petGrp.add(bathObj.g); }
    const B = bathObj, IN = 1.3, sit = .17;
    B.g.position.set(P.x, 0, P.y); B.g.rotation.y = camYaw;
    B.headFoam.visible = t > 1.7 && t < 3.9; B.bubbles.visible = t >= 1.3 && t < 3.9; B.rain.visible = B.shower.visible = t >= 3.9 && t < 5.6; B.towel.visible = t >= 5.6; B.rimFoam.visible = t < 5.6;
    B.bubbles.children.forEach((b, i) => { const k = (s * .55 + i / 9) % 1, a = i * 2.4; b.position.set(Math.sin(a) * B.R * .8, B.water + k * 1.1, Math.cos(a) * B.R * .5); b.scale.setScalar(1 - k * .5); });
    B.rain.children.forEach((b, i) => { const k = (s * 1.7 + i * .137) % 1, a = i * 2.4, r = .05 + (i % 3) * .07; b.position.set(Math.sin(a) * r, B.rain.userData.head - .05 - k * (B.rain.userData.head - B.water - .15), Math.cos(a) * r); });
    B.duck.position.y = B.water + .05 + Math.sin(s * 3) * .015;
    let y = sit, ahead = 0, tilt = 0, flap = 0;
    if (t < IN) { // a big hop over the rim, from in front
      const k = Math.min(1, t / .95); ahead = (1 - k) * (B.R + .35); y = sit * k + Math.sin(k * Math.PI) * (B.rim + .45); flap = Math.abs(Math.sin(s * 18)) * 1.1;
      if (t >= .95) y = sit - Math.sin((t - .95) / (IN - .95) * Math.PI) * .1; // plop
    } else if (t < 3.9) { tilt = Math.sin(s * 7) * .16; flap = Math.abs(Math.sin(s * 8)) * .35; }
    else if (t < 5.6) { tilt = Math.sin(s * 14) * .07; }
    else { y = sit + .05 + Math.abs(Math.sin(s * 7)) * .12; flap = .3; }
    B.towel.position.set(0, y + B.top * .5, 0); B.towel.rotation.z = Math.sin(s * 11) * .12; // she is being rubbed dry
    return { y, ahead, tilt, flap };
  }
  function endBath() { if (!bathObj) return; dispose(bathObj.g); petGrp.remove(bathObj.g); bathObj = null; }
  // Where she is while riding a play thing, for each of the ways she plays with it (v = 0, 1, …):
  // { u, v (tiles from its centre, v = its front), z, hu, hv (where she faces), lean, flap, spin, flip (tumble about her middle), tilt, squash, shut, swing, twist }
  const mix = (a, b, k) => a + (b - a) * k, smooth = k => k * k * (3 - 2 * k), TAU = Math.PI * 2;
  function ridePose(kind, s, way, amp, land) {
    if (kind === 'tramp') return trampPose(s, way);
    if (kind === 'swing') return way === 3 ? jumpPose(s, land) : swingPose(s, way, amp);
    return slidePose(s, way);
  }
  function trampPose(s, way) {
    const at = (z, o) => ({ u: 0, v: 0, z: .22 + z, ...o });
    if (way === 1) { // a small bounce, then a big one with a somersault
      const q = s % 1.5;
      if (q < .45) { const h = Math.sin(q / .45 * Math.PI); return at(h * .3, { flap: h * .6, squash: 1 - (1 - h) * .14 }); }
      const k = (q - .45) / 1.05, h = Math.sin(k * Math.PI);
      return at(h * 1.05, { flap: .35, flip: smooth(Math.min(1, Math.max(0, (k - .12) / .76))) * TAU });
    }
    if (way === 2) { // higher and higher: small, middle, BIG
      let q = s % 1.95, i = 0; const T = [.45, .6, .9], H = [.3, .65, 1.2];
      while (q > T[i]) q -= T[i++];
      const h = Math.sin(q / T[i] * Math.PI);
      return at(h * H[i], { flap: h * (i + 1) * .45, squash: 1 - Math.max(0, .35 - h) * .5, shut: i === 2 && h > .8 });
    }
    const k = Math.abs(Math.sin(s * 4.6)); // bouncing, with a turn now and then
    return at(k * .7, { flap: k * 1.1, spin: (s % 4.1) > 3.42 ? ((s % 4.1) - 3.42) / .68 * TAU : 0 });
  }
  const swingAngle = (s, way, amp) => way === 2 ? 0 : Math.sin(s * (way === 1 ? 3.1 : 2.8)) * amp * Math.min(1, s / (way === 1 ? 2.4 : 1.2));
  const swingTwist = s => s < 2.2 ? smooth(s / 2.2) * TAU * 2 : s < 3.8 ? (1 - ((s - 2.2) / 1.6) ** 2) * TAU * 2 : 0; // wound up slowly, let go fast
  function jumpPose(s, land) { // swing, leap off the front, land, hop back on
    const q = s % 3.5, a = q < 3.1 ? Math.sin(q * 3.3) * .55 * Math.min(1, q / .8) * Math.max(0, 1 - Math.max(0, q - 1.9) / 1.1) : 0;
    const base = { hu: 0, hv: 1, swing: a, twist: 0 };
    if (q < 1.9) { const b = { ...base, u: 0, v: 1.2 * Math.sin(a), z: 1.55 - 1.2 * Math.cos(a), lean: -a * .7, flap: .2 };
      if (s > 3.5 && q < .4) { const k = q / .4; b.v = mix(land, b.v, k); b.z = mix(0, b.z, k) + Math.sin(k * Math.PI) * .5; } // back onto the seat
      return b; }
    if (q < 2.7) { const t = (q - 1.9) / .8; return { ...base, u: 0, v: mix(0, land, t), z: mix(.35, 0, t) + Math.sin(t * Math.PI) * .85, flap: 1.3, lean: .25 }; }
    return { ...base, u: 0, v: land, z: Math.abs(Math.sin((q - 2.7) * Math.PI * 2.5)) * .18, flap: q < 3.2 ? .9 : .2, shut: q < 3.2 };
  }
  function swingPose(s, way, amp) {
    if (way === 2) { // twisting the ropes, spinning back, then dizzy
      const tw = swingTwist(s), dizzy = s >= 3.8 ? Math.sin(s * 7) * .3 * Math.max(0, 1 - (s - 3.8) / 2.6) : 0;
      return { u: 0, v: 0, z: .35, hu: 0, hv: 1, spin: tw, twist: tw, swing: 0, tilt: dizzy, shut: s >= 3.8, flap: s > 2.2 && s < 3.8 ? .9 : .15 };
    }
    const a = swingAngle(s, way, amp), big = way === 1;
    if (way === 4) { const back = smooth(Math.min(1, Math.max(0, (s - .7) / .8))); return { u: 0, v: 1.2 * Math.sin(a), z: 1.55 - 1.2 * Math.cos(a), hu: 0, hv: 1, lean: -a * .5, flip: -1.25 * back, flap: .15 + back * .7, swing: a, twist: 0 }; } // leaning right back to look at the sky
    return { u: 0, v: 1.2 * Math.sin(a), z: 1.55 - 1.2 * Math.cos(a), hu: 0, hv: 1, lean: -a * (big ? .95 : .7), flap: big ? .25 + Math.abs(a) * 1.1 : .15, shut: big && a > .55, swing: a, twist: 0 };
  }
  function slidePose(s, way) { // climb, wait at the top, go down, cheer
    const q = s % 3.6;
    if (way === 4) { // up the slide itself, step by step, then whoosh back down
      if (q < 1.7) { const k = q / 1.7; return { u: mix(.85, -.42, k), v: 0, z: mix(.14, .7, k) + Math.abs(Math.sin(k * Math.PI * 5)) * .06, hu: -1, hv: 0, lean: .35, tilt: Math.sin(k * Math.PI * 5) * .16, flap: .6 }; }
      if (q < 2.1) return { u: -.42, v: 0, z: .7, hu: -1, hv: 0, flap: .9 };
      if (q < 2.7) { const k = ((q - 2.1) / .6) ** 2; return { u: mix(-.42, .85, k), v: 0, z: mix(.7, .14, k), hu: -1, hv: 0, lean: .3, flap: 1.3, shut: true }; }
      return { u: .85, v: 0, z: .14 + Math.abs(Math.sin((q - 2.7) * Math.PI * 2)) * .2, hu: -1, hv: 0, flap: .3 };
    }
    if (q < 1.2) { const k = q / 1.2; return { u: mix(-1.0, -.56, k), v: 0, z: mix(0, .7, k) + Math.abs(Math.sin(k * Math.PI * 3)) * .07, hu: 1, hv: 0 }; }
    if (q < 1.7) return { u: -.5, v: 0, z: .7, hu: 1, hv: 0, flap: .2, lean: way === 2 ? (q - 1.2) * 2.6 : 0 };
    if (q < 2.6) {
      const t = (q - 1.7) / .9;
      if (way === 1) return { u: mix(-.42, .85, t), v: 0, z: mix(.7, .14, t), hu: 1, hv: 0, flip: t * TAU * 2, flap: .2, shut: true }; // head over heels
      const k = t * t;
      if (way === 3) return { u: mix(-.42, .85, k), v: 0, z: mix(.7, .14, k), hu: 1, hv: 0, spin: k * TAU * 3, flap: 1.3 }; // spinning like a top
      if (way === 2) return { u: mix(-.42, .85, k), v: 0, z: mix(.6, .08, k), hu: 1, hv: 0, flip: 1.3, flap: 1.2 }; // on her tummy, head first
      return { u: mix(-.42, .85, k), v: 0, z: mix(.7, .14, k), hu: 1, hv: 0, lean: -.3, flap: 1 };
    }
    const k = q - 2.6, hop = Math.abs(Math.sin(k * Math.PI * 2));
    if (way === 1) return { u: .85, v: 0, z: .14, tilt: Math.sin(k * 14) * .32 * (1 - k), shut: k < .6 }; // giddy at the bottom
    if (way === 2) return { u: .85, v: 0, z: .08 + hop * .05, hu: 1, hv: 0, flip: 1.3 * Math.max(0, 1 - k / .6), tilt: Math.sin(k * 18) * .18, flap: .8 }; // a wiggle, then up
    return { u: .85, v: 0, z: .14 + hop * .25, flap: Math.abs(Math.sin(k * Math.PI * 6)) };
  }
  // How far the swing may go: less when a wall is close in front of or behind it.
  function swingAmp(R) {
    const N = lastSnap ? lastSnap.N : 8, room = R.r % 2 ? Math.min(R.x, N - R.x) : Math.min(R.y, N - R.y);
    return Math.max(.45, Math.min(R.v === 1 ? .9 : .55, Math.asin(Math.min(1, room / 1.2))));
  }
  // Where she lands after jumping off: in front, but inside the room.
  function swingLand(R) {
    const N = lastSnap ? lastSnap.N : 8, ahead = [N - R.y, R.x, R.y, N - R.x][R.r]; // the front turns with the swing
    return Math.max(.3, Math.min(1.2, ahead - .35));
  }
  function rideAt(P) {
    const R = P.ride, el = (performance.now() - R.t0) / 1000, end = R.dur / 1000, IN = .5, OUT = .5;
    const s = Math.max(0, el - IN), o = ridePose(R.kind, s, R.v || 0, swingAmp(R), swingLand(R));
    const turnR = (u, v) => { for (let i = 0; i < R.r; i++) [u, v] = [-v, u]; return [u, v]; };
    const [du, dv] = turnR(o.u, o.v), face = o.hu === undefined ? null : turnR(o.hu, o.hv);
    let x = R.x + du, y = R.y + dv, z = o.z;
    const k = el < IN ? el / IN : el > end - OUT ? Math.max(0, (end - el) / OUT) : 1; // hop on from the floor, hop back off
    if (k < 1) { x = P.x + (x - P.x) * k; y = P.y + (y - P.y) * k; z = z * k + Math.sin(k * Math.PI) * .35; }
    return { x, y, z, face, lean: (o.lean || 0) * k, flip: k < 1 ? 0 : o.flip || 0, tilt: (o.tilt || 0) * k, squash: k < 1 ? 1 : o.squash || 1, shut: !!o.shut, flap: o.flap || 0, spin: (o.spin || 0) * (k < 1 && el > end - OUT ? k : 1), k };
  }
  function moveSwing() { // the seat swings with her; still when she is not on it
    if (!world) return;
    const R = pet && pet.ride;
    world.userData.swings.forEach(o => { const on = R && R.kind === 'swing' && o.parent.userData.id === R.id, q = on ? ridePose('swing', Math.max(0, (performance.now() - R.t0) / 1000 - .5), R.v || 0, swingAmp(R), swingLand(R)) : null; o.rotation.x = q ? -q.swing : 0; o.rotation.y = q ? q.twist : 0; o.updateMatrix(); });
  }
  function applyPet() {
    moveSwing();
    if (!pet) return;
    if (!petObj || petObj.stage !== pet.stage + (pet.dirty ? 'd' : '')) {
      if (petObj) { dispose(petObj.doll.root); petGrp.remove(petObj.doll.root); petGrp.remove(petObj.bl); }
      const doll = makeDoll(pet.stage); doll.root.userData.id = '__shima';
      if (pet.dirty) smudge(doll);
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); bl.rotation.x = -Math.PI / 2;
      petGrp.add(doll.root); petGrp.add(bl); petObj = { stage: pet.stage + (pet.dirty ? 'd' : ''), doll, bl, yaw: camYaw };
    }
    const now = performance.now(), t = now / 1000, P = pet, O = petObj, D = O.doll, h = P.h || 1.2, dt = Math.min(.1, Math.max(.001, (now - (O.last || now - 33)) / 1000)); O.last = now;
    if (O.anim !== P.anim) { O.anim = P.anim; O.at = now; O.ev = 0; } const at = (now - O.at) / 1000; // seconds in this action
    const S1 = Math.sin, up = x => Math.abs(S1(x)), ease = k => k * k * (3 - 2 * k), bump = (x, a, b) => x < a || x > b ? 0 : S1((x - a) / (b - a) * Math.PI);
    let off = 0, rx = 0, rz = 0, sy = 1, fl = 0, fr = 0, look = 'open', mouth = 0, turn = 0, spin = 0, wag = 2.4; const wings = v => { fl = fr = v; }, every = (s, fn) => { const n = Math.floor(at / s); if (n >= O.ev) { O.ev = n + 1; fn(n); } };
    const A = P.still ? 'still' : P.anim, head = [.88, .6, .73, .78, .92][P.stage] * h; let bowlOn = false; // still (the egg in the room): no movement at all
    const near = (k, o) => emit(k, P.x + (Math.random() - .5) * .5, head * .85, P.y + (Math.random() - .5) * .5, o);
    if (A === 'walk') { off = up(t * 9) * .07; rz = S1(t * 9) * .1; wings(.12 + up(t * 9) * .22); wag = 12; rx = .06; }
    else if (A === 'hop') { off = up(t * 5.4) * .34; wings(off * 3.2); look = 'happy'; mouth = .8; wag = 14; }
    else if (A === 'love') { const ln = P.lean || 0, bl = !!P.bliss; rz = S1(t * (bl ? 2.4 : 5)) * (bl ? .09 : .13) - ln * .2; turn = ln * .25; off = bl ? 0 : up(t * 5) * .06; sy = bl ? .93 + S1(t * 2.4) * .02 : 1; wings(bl ? .12 : .45 + S1(t * 11) * .25); look = 'happy'; mouth = bl ? .25 : .6; wag = 16; every(bl ? .17 : .28, () => near('heart', { s: .2, sway: .5 })); }
    else if (A === 'cheer') { const k = at % .9 / .9; off = S1(k * Math.PI) * .55; turn = S1(k * TAU) * .35; rz = S1(k * TAU) * .12; wings(1.1 + S1(at * 26) * .4); look = 'happy'; mouth = 1; wag = 18; every(.45, () => burst('star', 4, P.x, head * .7, P.y, { vy: 1.3, g: 2.2, s: .17, life: .9 })); }
    else if (A === 'eat') if (at < .6) { look = 'open'; mouth = 1; wings(.6 + S1(at * 30) * .4); off = bump(at, .1, .5) * .12; bowlOn = true; } else if (at > 3.1) { const k = (at - 3.1) / .9; off = up(k * Math.PI) * .22; wings(.9 + S1(at * 24) * .4); look = 'happy'; mouth = .8; wag = 18; bowlOn = true; every(.3, () => near('heart', { s: .2, sway: .5 })); } else { const q = (at - .6) % .8, d = ease(bump(q, 0, .42)); rx = d * .5; sy = 1 + (q > .42 ? S1((q - .42) * 34) * .035 : 0); look = q > .42 ? 'happy' : 'open'; mouth = q < .16 ? .9 : q > .42 ? .15 + up(q * 17) * .35 : .2; wings(.1 + d * .25); wag = 12; bowlOn = true; every(.8, n => { if (n) burst('dust', 3, P.x + S1(O.yaw) * .5, .3, P.y + Math.cos(O.yaw) * .5, { vy: .8, g: 2.5, s: .06, sp: .3, life: .6 }); }); }
    else if (A === 'peck') { const d = bump(at % .7, 0, .35); rx = d * .5; wings(d * .3); look = at % 1.4 > 1 ? 'happy' : 'open'; mouth = d * .4; }
    else if (A === 'roll') { rz = S1(t * 4) * .75; off = up(t * 4) * .08; look = 'happy'; mouth = .7; wings(.5); }
    else if (A === 'dance') { const b = at * 2.2, k = at % 3.6; rz = S1(b * Math.PI) * .22; off = up(b * Math.PI) * .13; fl = .5 + S1(b * Math.PI) * .7; fr = .5 - S1(b * Math.PI) * .7; spin = k > 2.7 ? ease((k - 2.7) / .9) * TAU : 0; look = k > 2.7 ? 'happy' : up(b * .8) > .6 ? 'happy' : 'open'; mouth = .5; wag = 14; every(.5, () => near('note', { s: .22, sway: .8 })); }
    else if (A === 'look') { turn = S1(at * 1.7) * .55; rz = S1(at * 1.7) * .13; rx = -.12; mouth = .35 + up(at * 1.7) * .3; wings(.05); every(1.3, () => near('star', { s: .15 })); }
    else if (A === 'think') { rz = .2 * Math.min(1, at * 5); look = 'sad'; fr = .95; every(.8, () => near('drop', { vy: .15, s: .13, life: .8 })); }
    else if (A === 'rub') { wings(-.35 - S1(t * 7) * .22); rx = .12; rz = S1(t * 2) * .05; look = 'sad'; }
    else if (A === 'sleep') { sy = .88 + S1(t * 1.7) * .045; rz = .07 + S1(t * .85) * .03; look = 'sleep'; wings(-.08); wag = .6; every(1.5, () => emit('z', P.x + .22, head * .9, P.y, { vx: .16, vy: .32, s: .22, life: 2.4, sway: .3 })); }
    else if (!A) { // resting: breathing, a tilt of the head, a look around, a flutter, a little hop
      const c = (t + P.stage) % 11; sy = 1 + S1(t * 2.4) * .018; rz = ease(bump(c, 2, 4)) * .17 - ease(bump(c, 7.8, 9.4)) * .15; turn = S1((c - 5) * 2.6) * bump(c, 5, 7.4) * .5; const f = bump(c, 4.1, 4.8); wings(f * (.5 + S1(t * 26) * .4)); off = f * .05 + bump(c, 9.7, 10.1) * .16 + bump(c, 10.1, 10.45) * .1; if (c > 9.6 && c < 10.7) { look = 'happy'; mouth = .5; } }
    if (P.still && P.anim === 'rub') look = 'sad';
    // walking: she faces where she goes; otherwise she turns to whoever is looking (still: she keeps facing the front of the room)
    if (P.still) O.yaw = Math.PI / 4;
    const want = P.still ? O.yaw : A === 'walk' ? Math.atan2(P.hx, P.hy) : camYaw, diff = Math.atan2(S1(want - O.yaw), Math.cos(want - O.yaw)), dy = diff * (1 - Math.exp(-dt * 7)); O.yaw += dy; rz -= Math.max(-.16, Math.min(.16, dy / dt * .035));
    let px = P.x, py = P.y, pz = (P.z || 0) + off, size = h, flip = 0;
    if (A !== 'bath') endBath();
    if (A === 'bath' && P.bath !== null && P.bath !== undefined) { const q = bathPose(P, h); px += S1(camYaw) * q.ahead; py += Math.cos(camYaw) * q.ahead; pz = q.y; rz = q.tilt; wings(q.flap); const b = P.bath; look = b < 1.3 ? 'open' : b < 3.9 ? 'happy' : b < 5.6 ? 'tight' : 'happy'; mouth = b < 1.3 ? 1 : b < 3.9 ? .3 : b < 5.6 ? 0 : .7; if (b > 5.8) every(.4, () => near('star', { s: .18 })); }
    else if (A === 'ride' && P.ride) {
      const q = rideAt(P), m = rideLook(P.ride, now); px = q.x; py = q.y; pz = q.z; rx = q.lean; flip = q.flip; rz = q.tilt; sy = q.squash; wings(q.flap); spin = q.spin; size = h * (1 - .28 * q.k); // a little smaller so she fits on it
      look = m[0]; mouth = m[1]; wag = 12; if (q.k === 1) every(m[2] ? .5 : .9, () => emit(m[2] || 'note', px + (Math.random() - .5) * .6, pz + head * .75, py + (Math.random() - .5) * .6, { s: .18, sway: .5 }));
      if (q.face) O.yaw = Math.atan2(q.face[0], q.face[1]);
    }
    // weight: she stretches while she flies and is squashed for a moment when she lands
    const vz = (pz - (O.pz === undefined ? pz : O.pz)) / dt; O.pz = pz; O.air = off > .03; if (O.vz < -.9 && vz > -.2 && now - (O.land || 0) > 160) { O.land = now; O.hit = Math.min(.24, -O.vz * .085); if (O.hit > .13) burst('dust', 5, px, pz + .05, py, { vy: .22, s: .12, sp: .55, life: .5 }); } O.vz = vz;
    const la = (now - (O.land || -1e9)) / 1000; sy *= 1 + Math.min(.13, Math.abs(vz) * .035); if (la < .6) sy *= 1 - O.hit * Math.exp(-la * 8) * Math.cos(la * 19); const sx = 1 / Math.sqrt(sy);
    D.root.position.set(px, pz, py); D.root.rotation.y = O.yaw + spin + turn; D.root.scale.setScalar(size * .92);
    // a tumble turns about her middle, not her feet
    const mid = [.43, .29, .35, .38, .4][P.stage];
    D.body.rotation.set(rx + flip, 0, rz); D.body.scale.set(sx, sy, sx); D.body.position.set(0, mid * (Math.cos(rx) - Math.cos(rx + flip)), mid * (S1(rx) - S1(rx + flip)));
    if (P.asleep && A !== 'bath' && A !== 'ride') { look = 'sleep'; mouth = 0; }
    const bl = (t + P.stage * .7) % 4.6, blink = !P.still && (look === 'open' || look === 'sad') ? bl < .12 || (bl > .26 && bl < .36) : false; setFace(D, look, mouth); D.eyes.forEach(e => { e.scale.y = blink ? .12 : 1; e.scale.x = 1; });
    D.wings.forEach(w => { w.g.rotation.z = w.s * (.12 + (w.s < 0 ? fl : fr) + Math.max(0, -vz) * .12); });
    if (D.tail) { D.tail.rotation.y = S1(t * wag) * .26; D.tail.rotation.x = .38 - Math.max(-.35, Math.min(.35, vz * .12)); }
    if (D.crown) D.crown.position.y = .41 * 1.91 + Math.max(0, Math.min(.05, -vz * .02));
    if (bowlOn) showBowl(px + S1(O.yaw) * .52, py + Math.cos(O.yaw) * .52, O.yaw, Math.max(0, 1 - Math.max(0, at - .6) / 2.4), P.meal || 0, at); else if (bowl) bowl.visible = false;
    stepFx(dt);
    const ground = 1 - Math.min(.45, pz * .5); O.bl.scale.set(h * .8 * ground, h * .8 * ground, 1); O.bl.position.set(px, (P.z || 0) + .015, py); O.bl.visible = A !== 'bath' && !(A === 'ride' && P.ride);
  }
  // Her face on the play things -> [look, mouth, what floats up]
  function rideLook(R, now) {
    const s = Math.max(0, (now - R.t0) / 1000 - .5), v = R.v || 0;
    if (R.kind === 'tramp') { if (v === 1) { const q = s % 1.5; return q < .45 ? ['open', .4] : q < 1.2 ? ['tight', .6, 'star'] : ['happy', 1, 'star']; } if (v === 2) return s % 1.95 > 1.05 ? ['happy', 1, 'star'] : ['open', .6]; return Math.sin(s * 9.2) > 0 ? ['happy', .9] : ['open', .5]; }
    if (R.kind === 'swing') { if (v === 1) return Math.sin(s * 3.1) > .3 ? ['happy', 1, 'star'] : ['open', .7]; if (v === 2) return s < 2.2 ? ['open', .2] : s < 3.8 ? ['tight', .7, 'star'] : ['dizzy', .4, 'star']; if (v === 3) { const q = s % 3.5; return q < 1.9 ? ['open', .4] : q < 2.7 ? ['open', 1, 'star'] : ['happy', .9, 'star']; } if (v === 4) return s % 3 > 2 ? ['happy', .4, 'star'] : ['open', .5, 'star']; return Math.sin(s * 1.4) > 0 ? ['happy', .5] : ['open', .4]; }
    const q = s % 3.6; if (v === 4) return q < 1.7 ? ['tight', .1, 'drop'] : q < 2.1 ? ['happy', .8, 'star'] : q < 2.7 ? ['open', 1] : ['happy', .7, 'star'];
    if (q < 1.2) return ['open', .2]; if (q < 1.7) return ['happy', .5]; if (q < 2.6) return v === 1 || v === 3 ? ['tight', .7, 'star'] : ['open', 1, 'star']; return v === 1 || v === 3 ? ['dizzy', .4, 'star'] : ['happy', 1, 'heart'];
  }
  // ---- the five things that are only pictures in the flat room, built in 3D (local space: centred on their tiles, y up, 1 = one tile)
  // ---- furniture, rebuilt round and puffy (same local space as the models below: centred on its tiles, front = +z)
  const pill = (w, h, d, c, x, y, z, R) => mesh(roundedGeo(w, d, h, R || .16), c, x || 0, y || 0, z || 0);
  const flat = (w, h, tex, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true })); m.position.set(x, y, z); return m; }; // a printed surface (screen, mirror, picture)
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const glow = (m, c, k = .6) => { m.material.emissive = col(c).multiplyScalar(k); return m; };
  const heartGeo = (R, dep) => { const sh = new THREE.Shape(); sh.moveTo(0, -.9 * R); sh.bezierCurveTo(-1.5 * R, .1 * R, -.9 * R, 1.15 * R, 0, .45 * R); sh.bezierCurveTo(.9 * R, 1.15 * R, 1.5 * R, .1 * R, 0, -.9 * R); const g = new THREE.ExtrudeGeometry(sh, { depth: dep, bevelEnabled: true, bevelThickness: R * .28, bevelSize: R * .22, bevelSegments: small && R < .2 ? 2 : 5, curveSegments: small && R < .2 ? 7 : 14 }); g.translate(0, 0, -dep / 2); return g; };
  const starGeo = (R, dep) => { const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? R * .55 : R; i ? sh.lineTo(Math.cos(a) * q, Math.sin(a) * q) : sh.moveTo(Math.cos(a) * q, Math.sin(a) * q); } sh.closePath(); const g = new THREE.ExtrudeGeometry(sh, { depth: dep, bevelEnabled: true, bevelThickness: R * .2, bevelSize: R * .16, bevelSegments: small ? 2 : 4 }); g.translate(0, 0, -dep / 2); return g; };
  const legs4 = (g, x, z, h, c, r = .06) => { for (const a of [-1, 1]) for (const b of [-1, 1]) g.add(tube([a * x, 0, b * z], [a * x * .96, h, b * z * .96], r, c)); };
  const half = (g, fn) => { const q = new THREE.Group(); q.scale.setScalar(.5); fn(q); g.add(q); }; // for 2 x 2 things: written in tiles, scaled back by addParts
  const face = (g, x, y, z, k = 1) => { for (const a of [-1, 1]) { g.add(ball(.026 * k, '!#5a4658', x + a * .085 * k, y, z, 1, 1.15, .5)); g.add(ball(.03 * k, '!#ffaac0', x + a * .155 * k, y - .045 * k, z - .005, 1, .65, .4)); } const m = mesh(new THREE.TorusGeometry(.028 * k, .008 * k, 6, 12, Math.PI), '!#5a4658', x, y - .02 * k, z + .004); m.rotation.z = Math.PI; g.add(m); };
  const mirrorTex = canvasTex(128, 160, (g, W, H) => { g.save(); g.beginPath(); g.ellipse(W / 2, H / 2, W / 2 - 1, H / 2 - 1, 0, 0, 7); g.clip(); const q = g.createLinearGradient(0, 0, W, H); q.addColorStop(0, '#c9efff'); q.addColorStop(.55, '#eafaff'); q.addColorStop(1, '#ffe3f1'); g.fillStyle = q; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineCap = 'round'; for (const [x, w] of [[34, 13], [58, 6]]) { g.lineWidth = w; g.beginPath(); g.moveTo(x, 84); g.lineTo(x + 44, 32); g.stroke(); } g.restore(); });
  const birdOn = (g, x, y, r) => { const dot = (a, b, q, c) => { g.fillStyle = c; g.beginPath(); g.arc(a, b, q, 0, 7); g.fill(); }; dot(x, y, r, '#ffffff'); for (const a of [-1, 1]) { dot(x + a * r * .4, y - r * .05, r * .13, '#3a2f3f'); dot(x + a * r * .62, y + r * .22, r * .14, '#ffb3c6'); } dot(x, y + r * .16, r * .08, '#3a2f3f'); };
  const hills = (g, W, H) => { const q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, '#8fdcff'); q.addColorStop(1, '#e6f9ff'); g.fillStyle = q; g.fillRect(0, 0, W, H); [['#ff9fb4', 0], ['#ffd27a', 1], ['#a5e3a8', 2], ['#9cc7ff', 3]].forEach(([c, i]) => { g.strokeStyle = c; g.lineWidth = H * .055; g.beginPath(); g.arc(W * .5, H * .86, H * (.66 - i * .055), Math.PI, 0); g.stroke(); }); g.fillStyle = '#a8e6a1'; g.beginPath(); g.ellipse(W * .3, H * 1.06, W * .5, H * .3, 0, 0, 7); g.fill(); g.fillStyle = '#8fdc95'; g.beginPath(); g.ellipse(W * .85, H * 1.08, W * .45, H * .3, 0, 0, 7); g.fill(); };
  const tvTex = canvasTex(256, 168, (g, W, H) => { rr(g, 0, 0, W, H, 30); g.clip(); hills(g, W, H); birdOn(g, W * .5, H * .7, H * .2); g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(24, 0); g.lineTo(84, 0); g.lineTo(30, H * .6); g.lineTo(0, H * .6); g.closePath(); g.fill(); });
  const picTex = canvasTex(256, 192, (g, W, H) => { rr(g, 0, 0, W, H, 16); g.clip(); hills(g, W, H); birdOn(g, W * .27, H * .76, H * .12); });
  const WALLM = {
    pic(g) { g.add(pill(.96, .76, .07, '#ffd9a8', 0, 0, 0)); g.add(flat(.78, .585, picTex, 0, 0, .05)); for (const [x, y] of [[-.43, .33], [.43, .33], [-.43, -.33], [.43, -.33]]) g.add(ball(.05, '#ff9fb8', x, y, .04)); },
    clock(g) { const d = cyl(.4, .4, .07, '!#fffaf0', 0, 0, 0, 40); d.rotation.x = Math.PI / 2; g.add(d); g.add(ring(.38, .055, '#ff9fb8', 0, 0, .02)); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.add(ball(i % 3 ? .014 : .027, i % 3 ? '#c9b8e8' : '#8fb8f0', Math.sin(a) * .29, Math.cos(a) * .29, .045, 1, 1, .5)); }
      g.add(tube([0, 0, .06], [-.115, .08, .06], .02, '!#7a6a8c')); g.add(tube([0, 0, .065], [.12, .19, .065], .015, '!#7a6a8c')); g.add(ball(.032, '#ffd34d', 0, 0, .07)); face(g, 0, -.12, .045, .8); for (const x of [-.24, .24]) g.add(ball(.1, '#ffc0d0', x, .36, 0, 1, .8, .5)); },
    mirror(g) { const q = new THREE.Group(); q.scale.set(1, 1.22, 1); q.add(ring(.41, .06, '#ffd27a', 0, 0, .02)); g.add(q); g.add(flat(.8, .98, mirrorTex, 0, 0, .025)); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; g.add(ball(.05, i % 2 ? '#ffc0d0' : '#fff0c8', Math.sin(a) * .44, Math.cos(a) * .53, .035)); } g.add(mesh(heartGeo(.09, .03), '#ff8fae', 0, .56, .05)); },
    medal(g) { for (const a of [-1, 1]) { const b = pill(.17, .46, .05, a < 0 ? '#ff9fb8' : '#8fc8ff', a * .1, .27, 0); b.rotation.z = a * -.3; g.add(b); } const d = cyl(.29, .29, .08, '#ffd34d', 0, -.14, .03, 36); d.rotation.x = Math.PI / 2; g.add(d); g.add(ring(.28, .04, '#ffe48a', 0, -.14, .05)); g.add(mesh(starGeo(.16, .04), '!#fff6c8', 0, -.14, .09)); },
    heart(g) { g.add(mesh(heartGeo(.3, .06), '#ff8fae', 0, -.02, .04)); g.add(ball(.05, '!#fff0f4', -.15, .13, .16, 1.3, .9, .4)); face(g, .0, .0, .155, 1.1); }
  };
  const bedM = (frame, quilt, band) => g => half(g, q => {
    q.add(pill(1.9, 1.0, .2, frame, 0, .55, -.86, .1)); for (const x of [-.55, 0, .55]) q.add(ball(.33, frame, x, 1.02 + (x ? 0 : .08), -.86, 1, .7, .3)); q.add(mesh(heartGeo(.13, .04), '!#fff6ec', 0, .98, -.74));
    q.add(pill(1.9, .3, 1.8, frame, 0, .24, .04, .14)); for (const x of [-.8, .8]) for (const z of [-.7, .82]) q.add(ball(.11, frame, x, .08, z)); q.add(pill(1.8, .28, 1.72, '!#fffdf8', 0, .46, .04, .14));
    q.add(pill(1.05, .24, .46, '!#ffffff', 0, .68, -.5, .12)); q.add(pill(1.9, .26, 1.16, quilt, 0, .6, .36, .13)); q.add(pill(1.92, .16, .24, '!#fffaf0', 0, .69, -.16, .08));
    for (const x of [-.6, 0, .6]) for (const z of [.18, .6]) q.add(ball(.09, band, x + (z > .4 ? .0 : .3), .73, z, 1, .35, 1)); const st = mesh(starGeo(.17, .07), '#ffd34d', .62, .84, -.42); st.rotation.set(-.5, 0, .3); q.add(st);
  });
  const sofaM = (c, seat, cush) => g => {
    g.add(pill(1.84, .3, .84, c, 0, .24, .02, .14)); for (const x of [-.45, .45]) { g.add(pill(.88, .62, .3, c, x, .62, -.28, .15)); g.add(pill(.78, .2, .62, seat, x, .43, .12, .1)); }
    for (const x of [-.84, .84]) { const a = tube([x, .5, -.3], [x, .5, .36], .16, c); g.add(a); g.add(ball(.1, seat, x, .5, .44, 1, 1, .5)); } for (const x of [-.75, .75]) for (const z of [-.28, .32]) g.add(cyl(.06, .045, .12, '#f0c48a', x, .06, z, 12));
    const h = mesh(heartGeo(.17, .09), cush, -.42, .7, .02); h.rotation.x = -.25; g.add(h); const p = pill(.32, .32, .15, '#ffe08a', .48, .68, 0, .1); p.rotation.set(-.25, 0, .3); g.add(p);
  };
  const pianoM = (c, keyBlack, trim) => g => {
    g.add(pill(1.86, 1.08, .42, c, 0, .6, -.2, .13)); g.add(pill(1.92, .1, .5, trim, 0, 1.14, -.2, .05)); g.add(pill(1.86, .2, .46, c, 0, .56, .2, .09)); g.add(pill(1.62, .07, .3, '!#fffdf6', 0, .675, .23, .03));
    for (let i = 1; i < 11; i++) g.add(mesh(new THREE.BoxGeometry(.012, .012, .3), '!#d9cfe0', -.81 + i * .147, .712, .23)); for (const i of [1, 2, 4, 5, 6, 8, 9]) g.add(pill(.075, .07, .18, keyBlack, -.81 + i * .147, .725, .17, .02));
    for (const x of [-.84, .84]) { g.add(tube([x, .02, .34], [x, .5, .34], .06, c)); g.add(ball(.07, trim, x, .05, .34)); }
    g.add(pill(.62, .36, .04, '!#fffdf6', 0, .93, .05, .03)); for (const [x, y] of [[-.18, .9], [0, .95], [.17, .88]]) { g.add(ball(.036, '!#ff7f9f', x, y, .08, 1.25, 1, .5)); g.add(tube([x + .035, y, .085], [x + .035, y + .13, .085], .009, '!#ff7f9f')); }
    for (const x of [-.62, .62]) g.add(mesh(heartGeo(.09, .02), trim, x, .93, .03));
  };
  const chairM = (c, cu) => g => { legs4(g, .24, .24, .42, c); g.add(pill(.66, .12, .64, c, 0, .47, 0, .07)); g.add(pill(.54, .12, .5, cu, 0, .56, .02, .07)); for (const x of [-.24, .24]) g.add(tube([x, .48, -.26], [x, .86, -.29], .05, c)); g.add(ball(.36, c, 0, .98, -.29, 1, .72, .26)); g.add(mesh(heartGeo(.11, .03), cu, 0, .98, -.19)); };
  const tableM = (c, leg) => g => { legs4(g, .74, .28, .7, leg, .075); g.add(pill(1.86, .14, .88, c, 0, .75, 0, .09)); g.add(pill(.8, .14, .1, leg, 0, .64, .36, .05)); const n = pill(.5, .05, .36, '!#fffdf6', -.3, .85, .06, .03); n.rotation.y = .15; g.add(n); for (const z of [-.05, .04, .13]) { const l = mesh(new THREE.BoxGeometry(.34, .008, .018), '!#9cc7ff', -.3, .878, z); l.rotation.y = .15; g.add(l); }
    const p = new THREE.Group(); PROPS['\u270F'](p); p.scale.setScalar(.5); p.position.set(.16, .82, .12); p.rotation.y = .9; g.add(p); g.add(cyl(.09, .08, .17, '#ff9fb8', .6, .91, -.14)); for (const [x, c2] of [[-.035, '#ffd34d'], [.035, '#8fc8ff']]) g.add(tube([.6 + x, .92, -.14], [.6 + x * 2.2, 1.14, -.14], .022, c2)); };
  const booksM = (c, cs) => g => { g.add(pill(.96, 1.62, .1, c, 0, .83, -.42, .05)); for (const x of [-.45, .45]) g.add(pill(.1, 1.66, .42, c, x, .83, -.26, .05)); for (const y of [.08, .6, 1.12, 1.66]) g.add(pill(.98, .09, .44, c, 0, y, -.26, .045));
    [.13, .65, 1.17].forEach((y, k) => { let x = -.36; for (let i = 0; i < (k === 1 ? 3 : 5); i++) { const w = .1 + (i * 7 + k * 3) % 3 * .02, h = .3 + (i * 5 + k * 2) % 3 * .045, b = pill(w, h, .26, cs[(i + k * 2) % cs.length], x + w / 2, y + h / 2, -.23, .035); if (i === 4) { b.rotation.z = .16; b.position.x += .04; } g.add(b); x += w + .018; } });
    g.add(ball(.12, '!#fffdf8', .24, .76, -.2)); face(g, .24, .78, -.085, .55); const pot = new THREE.Group(); PROPS['\u{1F33F}'](pot); pot.scale.setScalar(.32); pot.position.set(-.2, 1.7, -.24); g.add(pot); };
  const tansuM = (c, dr) => g => { g.add(pill(.96, 1.26, .56, c, 0, .72, -.2, .14)); for (const x of [-.34, .34]) for (const z of [-.36, -.02]) g.add(ball(.075, c, x, .06, z)); for (const y of [.34, .72, 1.1]) { g.add(pill(.82, .32, .08, dr, 0, y, .08, .08)); for (const x of [-.18, .18]) g.add(ball(.042, '#ffffff', x, y, .14)); } const p = pill(.36, .12, .28, '#ffc0d0', -.18, 1.4, -.2, .06); g.add(p); g.add(ball(.09, '!#fffdf8', .24, 1.43, -.2)); face(g, .24, 1.45, -.115, .42); };
  const rugM = (rim, mid, dot) => g => half(g, q => { q.add(cyl(.9, .9, .045, rim, 0, .024, 0, 48)); for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2; q.add(ball(.12, rim, Math.sin(a) * .88, .02, Math.cos(a) * .88, 1, .25, 1)); } q.add(cyl(.72, .72, .02, mid, 0, .05, 0, 48)); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; q.add(ball(.07, dot, Math.sin(a) * .54, .058, Math.cos(a) * .54, 1, .12, 1)); } const h = mesh(heartGeo(.2, .01), dot, 0, .055, 0); h.scale.z = .15; h.rotation.x = -Math.PI / 2; q.add(h); });
  const lampM = star => g => { const c = star ? '#c9b0f5' : '#f0c48a'; g.add(cyl(.2, .24, .09, c, 0, .05, 0)); g.add(tube([0, .08, 0], [0, 1.2, 0], .035, c)); g.add(ball(.06, '#ff9fb8', 0, .32, 0));
    if (star) g.add(glow(mesh(starGeo(.33, .14), '#ffe27a', 0, 1.36, 0), '#ffcf4a', .45)); else { g.add(glow(cyl(.17, .32, .36, '#fff0b8', 0, 1.3, 0, 28), '#ffd76a', .4)); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.add(ball(.042, '#ff9fb8', Math.sin(a) * .31, 1.12, Math.cos(a) * .31)); } g.add(ball(.05, '#ff9fb8', 0, 1.51, 0)); } };
  const stand = (g, c) => { g.add(cyl(.34, .38, .12, c, 0, .07, 0, 28)); g.add(ring(.345, .035, '#fff4e0', 0, .12, 0).rotateX(Math.PI / 2)); };
  const onTop = (g, key, y, k, ry = 0) => { const q = new THREE.Group(); PROPS[key](q); q.scale.setScalar(k); q.position.y = y; const o = new THREE.Group(); o.add(q); o.rotation.y = ry; g.add(o); };
  const BOOKS = ['#ff9fb8', '#9cc7ff', '#ffe08a', '#a5e3a8', '#c9b0f5'];
  const FURN = {
    bed: bedM('#f2c08c', '#ff9fbd', '#ffe9a0'), bed_pink: bedM('!#fff3f6', '#ffb0cb', '#a8e6f5'),
    sofa: sofaM('#ff9fb4', '#ffd9e2', '#ff7f9f'), sofa_pink: sofaM('#ffbcd6', '#fff0f5', '#c9b0f5'),
    piano: pianoM('!#a08fc8', '!#66557f', '#ffd98a'), piano_white: pianoM('!#fff3f7', '!#a58fc0', '#ffc0d6'),
    chair: chairM('#f0bb80', '#ff9fb8'), chair_mint: chairM('#8fe0c0', '#fff0b8'), table: tableM('#f5c48a', '#e8ac70'), table_lav: tableM('#c9b0f5', '#b59ae8'),
    books: booksM('#f0bb80', BOOKS), books_pastel: booksM('!#fff3e0', BOOKS), tansu: tansuM('#f0bb80', '#fbdcae'), tansu_lemon: tansuM('#ffe88a', '!#fff8d6'),
    rug: rugM('#8fdcea', '#d9f6fa', '#ffffff'), rug_pink: rugM('#ff9fc0', '#ffe3ee', '#ffffff'), lamp: lampM(false), plamp: lampM(true),
    tv(g) {
      g.add(pill(1.86, .36, .62, '#f2c08c', 0, .28, 0, .13)); for (const x of [-.74, .74]) for (const z of [-.2, .2]) g.add(tube([x, .02, z], [x * .95, .16, z], .05, '#e8ac70')); for (const x of [-.45, .45]) { g.add(pill(.78, .22, .06, '#fbdcae', x, .29, .31, .06)); g.add(ball(.04, '#ffffff', x, .29, .36)); }
      g.add(pill(1.42, .92, .36, '#ff9fb8', 0, .93, -.02, .17)); g.add(pill(1.1, .74, .06, '!#fff3e6', -.1, .93, .15, .06)); g.add(flat(1.0, .655, tvTex, -.1, .93, .2)); for (const y of [1.1, .92]) g.add(ball(.06, '#ffe08a', .57, y, .17, 1, 1, .6)); for (const y of [.74, .68]) g.add(tube([.52, y, .17], [.62, y, .17], .012, '!#fff3e6'));
      for (const a of [-1, 1]) { g.add(tube([a * .05, 1.38, -.02], [a * .26, 1.68, -.02], .018, '#c9b0f5')); g.add(ball(.05, '#ffe08a', a * .26, 1.7, -.02)); }
    },
    fish(g) {
      g.add(pill(.82, .42, .74, '#f2c08c', 0, .25, 0, .12)); g.add(mesh(heartGeo(.09, .02), '#ff9fb8', 0, .26, .38)); g.add(pill(.76, .07, .68, '!#ffe9c0', 0, .5, 0, .03));
      for (const [x, z, k] of [[-.24, -.12, 1], [-.14, -.18, .7], [.27, -.16, .85]]) g.add(ball(.07, '#8fe0a8', x, .55 + .15 * k, z, .5, 2.2 * k, .5)); g.add(ball(.07, '#ffb8c8', .1, .55, .16)); g.add(ball(.05, '#c9b0f5', .2, .55, .2));
      const fs = (x, y, z, c, k, d) => { const q = new THREE.Group(); q.add(ball(.13, c, 0, 0, 0, 1.2, .95, .7)); const t = ball(.08, c, -.17, 0, 0, .8, 1.2, .3); q.add(t); q.add(ball(.026, '!#3a2f3f', .085, .025, .08)); q.add(ball(.01, '!#ffffff', .095, .036, .1)); q.position.set(x, y, z); q.rotation.y = d; q.scale.setScalar(k); g.add(q); }; fs(.06, .82, .1, '!#ff8a42', 1.25, -.2); fs(-.14, .69, .16, '!#ffcf2e', .85, 2.9);
      for (const [x, y, k] of [[.22, .86, .022], [.24, .94, .016], [-.05, .9, .014]]) g.add(ball(k, '!#ffffff', x, y, .1)); const w = new THREE.Mesh(roundedGeo(.78, .7, .56, .12), new THREE.MeshLambertMaterial({ color: col('#a8e6ff'), transparent: true, opacity: .18, depthWrite: false })); w.position.y = .78; g.add(w); const lip = pill(.82, .05, .74, '!#ffffff', 0, 1.07, 0, .025); lip.material.transparent = true; lip.material.opacity = .5; lip.material.userData.felt = false; lip.castShadow = false; g.add(lip);
    },
    bath(g) {
      const o = m => { m.scale.x = 2.05; return m; }; g.add(o(cyl(.44, .35, .42, '!#fff6fa', 0, .32, 0, 44))); const lip = ring(.43, .05, '#ffb3cb', 0, .54, 0); lip.rotation.x = Math.PI / 2; lip.scale.x = 2.05; g.add(lip); g.add(o(cyl(.4, .4, .02, '#9be0fa', 0, .535, 0, 44)));
      for (const x of [-.58, .58]) for (const z of [-.22, .22]) g.add(ball(.08, '#ffd34d', x, .08, z)); for (const [x, z, k] of [[-.62, 0, .13], [-.5, .14, .1], [-.48, -.13, .11], [-.36, .02, .09], [.66, -.1, .08], [-.7, .12, .07]]) g.add(ball(k, '!#ffffff', x, .58, z)); onTop(g, '\u{1F986}', .54, .3, -.5); g.children[g.children.length - 1].position.x = .36;
      g.add(tube([.84, .5, 0], [.84, .84, 0], .035, '#ffd34d')); g.add(tube([.84, .84, 0], [.64, .82, 0], .035, '#ffd34d'));
    },
    kitchen(g) {
      g.add(pill(1.9, .74, .72, '#a8e6d0', 0, .42, -.08, .12)); g.add(pill(1.96, .1, .82, '!#fff8ec', 0, .84, -.06, .05)); for (const x of [-.62, -.12]) { g.add(pill(.44, .5, .06, '!#eafaf3', x, .42, .29, .07)); g.add(ball(.035, '#ffd34d', x + .15, .5, .34)); }
      g.add(pill(.72, .54, .07, '!#fff8ec', .54, .42, .29, .07)); g.add(pill(.5, .28, .04, '!#ffc98a', .54, .37, .33, .06)); for (const x of [.36, .54, .72]) g.add(ball(.035, '#ff9fb8', x, .6, .34)); g.add(cyl(.2, .2, .03, '!#8f86a8', .54, .9, -.08, 28)); onTop(g, '\u{1F373}', .9, .42, .6); g.children[g.children.length - 1].position.set(.54, 0, -.08);
      g.add(pill(.52, .03, .4, '!#b8dff0', -.5, .885, -.05, .015)); g.add(tube([-.5, .88, -.3], [-.5, 1.14, -.3], .03, '#c9b0f5')); g.add(tube([-.5, 1.14, -.3], [-.5, 1.1, -.12], .03, '#c9b0f5')); g.add(ball(.08, '#ff8a8a', -.08, .95, -.2)); g.add(ball(.075, '#ffd34d', .06, .95, -.16));
    },
    dresser(g) {
      g.add(pill(.96, .62, .56, '#c9b0f5', 0, .4, -.2, .12)); for (const x of [-.36, .36]) for (const z of [-.38, -.04]) g.add(ball(.06, '#ffd34d', x, .06, z)); for (const y of [.27, .52]) { g.add(pill(.8, .2, .06, '!#f6f0ff', 0, y, .08, .06)); g.add(ball(.036, '#ffd34d', 0, y, .13)); }
      const q = new THREE.Group(); q.scale.set(1, 1.16, 1); q.position.set(0, 1.16, -.34); q.add(ring(.33, .05, '#ffc0d6', 0, 0, 0)); g.add(q); g.add(flat(.64, .75, mirrorTex, 0, 1.16, -.325)); const b = new THREE.Group(); PROPS['\u{1F380}'](b); b.scale.setScalar(.34); b.position.set(0, 1.4, -.28); g.add(b);
      g.add(cyl(.06, .07, .13, '#ffb8cc', -.3, .78, -.12, 16)); g.add(ball(.035, '#ffd34d', -.3, .87, -.12)); g.add(cyl(.05, .05, .1, '#a8e0f5', -.15, .76, -.06, 16)); g.add(ball(.07, '#fff0b8', .3, .76, -.1));
    },
    plant(g) { onTop(g, '\u{1F33F}', 0, 1.15); face(g, 0, .13, .215, 1); }, sunflower(g) { onTop(g, '\u{1F33B}', 0, 1.25, .35); face(g, 0, .13, .235, .9); },
    game(g) { // a round little game machine that stands up and smiles from its screen
      g.add(pill(.62, .86, .24, '!#8fdcc8', 0, .5, 0, .11)); g.add(pill(.7, .1, .4, '!#ffe9c0', 0, .05, 0, .045));
      g.add(pill(.5, .38, .05, '!#fffaf2', 0, .68, .115, .05)); g.add(pill(.42, .3, .03, '!#5b4a86', 0, .68, .14, .04)); for (const x of [-.09, .09]) g.add(ball(.026, '!#fff3a8', x, .7, .16, 1, 1.3, .5)); g.add(tube([-.04, .635, .16], [.04, .635, .16], .012, '!#fff3a8')); for (const x of [-.155, .155]) g.add(ball(.026, '!#ff9fb8', x, .65, .157, 1.2, .8, .4));
      g.add(pill(.17, .058, .05, '!#fffaf2', -.15, .34, .13, .02)); g.add(pill(.058, .17, .05, '!#fffaf2', -.15, .34, .13, .02)); g.add(ball(.05, '!#ff8fae', .2, .38, .13, 1, 1, .6)); g.add(ball(.05, '!#ffd34d', .1, .3, .13, 1, 1, .6)); for (const x of [-.05, .05]) g.add(pill(.07, .022, .03, '!#6fbfae', x, .18, .125, .01));
    }, scope(g) { onTop(g, '\u{1F52D}', 0, 1.25, .5); g.add(mesh(starGeo(.1, .04), '#ffd34d', .3, .08, .3)); },
    cake(g) { g.add(cyl(.42, .42, .08, '#a5e8d0', 0, .5, 0, 36)); g.add(cyl(.06, .08, .44, '#8fdcc0', 0, .25, 0)); g.add(cyl(.22, .26, .06, '#8fdcc0', 0, .04, 0, 28)); for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; g.add(ball(.06, '!#fffaf2', Math.sin(a) * .41, .49, Math.cos(a) * .41, 1, .9, .7)); } onTop(g, 'cake', .54, .52); },
    randoseru(g) { stand(g, '#ffe08a'); onTop(g, '\u{1F392}', .12, .72, -.35); }, hat(g) { stand(g, '#c9b0f5'); onTop(g, '\u{1F393}', .12, .85, .3); },
  };
  // a part that moves by itself when the thing is touched (see MOVES): built round its own turning point, joined into one mesh like the rest
  const mover = (g, kind, x, y, z, fn) => { const q = new THREE.Group(); fn(q); bake(q); q.name = 'mv-' + kind; q.position.set(x, y, z); g.add(q); return q; };
  const cone = (r, h, c, x, y, z, seg = 24) => { const p = [[0, 0], [r * .82, 0], [r * .97, h * .03], [r, h * .09], [r * .93, h * .19], [r * .5, h * .62], [r * .16, h * .95], [r * .07, h * .995], [0, h]].map(q => new THREE.Vector2(...q)); return mesh(new THREE.LatheGeometry(p, seg), c, x, y, z); }; // a soft cone: round rim, round tip
  const MODELS = {
    ...FURN,
    sh_tramp(g) {
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.add(tube([Math.sin(a) * .34, 0, Math.cos(a) * .34], [Math.sin(a) * .38, .18, Math.cos(a) * .38], .03, '#b9c2cc')); }
      const rim = ring(.4, .055, '#5fc8ee', 0, .2, 0); rim.rotation.x = Math.PI / 2; g.add(rim); g.add(cyl(.37, .37, .025, '#8f9bd6', 0, .2, 0, 32)); { const s = mesh(starGeo(.15, .004), '#ffd166', 0, .212, 0); s.rotation.x = -Math.PI / 2; s.scale.z = .3; g.add(s); }
    },
    sh_swing(g) {
      for (const x of [-.5, .5]) { for (const z of [-.36, .36]) { g.add(tube([x, .05, z], [x * .94, 1.55, 0], .055, '#6fd3b6')); g.add(ball(.075, '#ffe08a', x, .06, z, 1, .8, 1)); } g.add(tube([x * .97, .62, -.2], [x * .97, .62, .2], .035, '#a8e6d0')); }
      g.add(tube([-.56, 1.56, 0], [.56, 1.56, 0], .065, '#6fd3b6')); for (const x of [-.56, .56]) g.add(ball(.095, '#ffd34d', x, 1.56, 0)); const h = mesh(heartGeo(.12, .05), '#ff9fb8', 0, 1.66, 0); g.add(h);
      const sw = new THREE.Group(); sw.name = 'swing'; sw.position.y = 1.55; g.add(sw);
      for (const x of [-.25, .25]) { sw.add(tube([x, 0, 0], [x, -1.2, 0], .022, '#f0c48a')); sw.add(ball(.045, '#ffd34d', x, -.05, 0)); sw.add(ball(.04, '#c9b0f5', x, -1.13, 0)); }
      sw.add(pill(.64, .1, .32, '#ff8fb8', 0, -1.23, 0, .05)); sw.add(pill(.4, .04, .2, '#ffd3e2', 0, -1.175, 0, .02));
    },
    sh_slide(g) {
      const c = '#b79cf0', tilt = Math.atan2(-.56, 1.16);
      for (const z of [-.23, .23]) { g.add(tube([-.95, .04, z], [-.72, .74, z], .048, c)); g.add(tube([-.4, .04, z], [-.4, .64, z], .048, c)); g.add(tube([-.74, .72, z], [-.74, 1.0, z], .038, c)); g.add(tube([-.74, 1.0, z], [-.3, .93, z], .042, '#ffd34d')); g.add(tube([-.3, .7, z], [-.3, .93, z], .038, c)); g.add(ball(.062, '#ffd34d', -.74, 1.01, z)); for (const x of [-.95, -.4]) g.add(ball(.065, '#ffe08a', x, .05, z, 1, .7, 1)); }
      for (const k of [.2, .4, .58]) g.add(pill(.12, .05, .46, '#ffd3e2', -.95 + .23 * k / .72, k, 0, .025)); // steps
      g.add(pill(.56, .1, .54, '#ffe27a', -.5, .65, 0, .05));
      const chute = new THREE.Group(); chute.position.set(.33, .385, 0); chute.rotation.z = tilt; g.add(chute);
      chute.add(pill(1.33, .07, .4, '#ff9fc0', 0, 0, 0, .035)); for (const z of [-.22, .22]) chute.add(tube([-.66, .055, z], [.64, .055, z], .052, '#ff7fa8'));
      g.add(pill(.26, .07, .4, '#ff9fc0', .94, .055, 0, .035)); for (const z of [-.22, .22]) { g.add(tube([.84, .11, z], [1.04, .09, z], .048, '#ff7fa8')); g.add(tube([.5, .04, z], [.5, .27, z], .042, c)); }
    },
    crown(g) {
      g.add(pill(.74, .2, .74, '#ff8fa6', 0, .11, 0, .1)); for (const x of [-.32, .32]) for (const z of [-.32, .32]) g.add(ball(.055, '#ffe08a', x, .11, z)); // a cushion with corner beads
      const gold = '#ffd34d'; g.add(cyl(.245, .225, .16, gold, 0, .3, 0, 36, true)); for (const [y, r] of [[.22, .232], [.375, .25]]) { const q = ring(r, .03, '#ffe48a', 0, y, 0); q.rotation.x = Math.PI / 2; g.add(q); }
      g.add(ball(.215, '#ff9fb8', 0, .32, 0, 1, .75, 1));
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, s = Math.sin(a), k = Math.cos(a); g.add(cone(.082, .2, gold, s * .247, .37, k * .247, 14)); g.add(ball(.045, '!#fff6d8', s * .247, .585, k * .247)); g.add(ball(.04, i % 2 ? '#8fc8ff' : '#ff7f9f', Math.sin(a + .52) * .25, .3, Math.cos(a + .52) * .25, 1, 1.2, 1)); }
    },
    fountain(g) {
      const stone = '#efe3cf', water = '#9ad8ee';
      g.add(cyl(.46, .5, .2, stone, 0, .1, 0, 32)); const rim = ring(.43, .05, '#f7eee0', 0, .21, 0); rim.rotation.x = Math.PI / 2; g.add(rim); g.add(cyl(.4, .4, .02, water, 0, .215, 0, 32));
      g.add(cyl(.09, .13, .42, stone, 0, .42, 0)); g.add(cyl(.27, .12, .12, stone, 0, .66, 0, 32)); g.add(cyl(.23, .23, .02, water, 0, .725, 0, 32)); g.add(cyl(.04, .06, .18, stone, 0, .8, 0)); g.add(ball(.075, '#bfe9f7', 0, .93, 0));
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; for (const [rr, y, sz] of [[.13, .9, .032], [.24, .76, .03], [.31, .54, .034], [.34, .32, .03]]) g.add(ball(sz, '#bfe9f7', Math.sin(a) * rr, y, Math.cos(a) * rr, 1, 1.5, 1)); }
    },
    xmas(g) {
      g.add(cyl(.2, .16, .2, '#ff9f8a', 0, .1, 0)); const q = ring(.2, .03, '#ffe08a', 0, .2, 0); q.rotation.x = Math.PI / 2; g.add(q); g.add(cyl(.065, .08, .18, '#c99a72', 0, .28, 0));
      for (const [r, h, y] of [[.46, .52, .32], [.37, .46, .62], [.27, .42, .89]]) { g.add(cone(r, h, '!#8fd9a4', 0, y, 0, 30)); for (let i = 0, n = Math.round(r * 26); i < n; i++) { const a = i / n * Math.PI * 2; g.add(ball(.05, '!#a6e6b6', Math.sin(a) * r * .95, y + h * .06, Math.cos(a) * r * .95, 1, .8, 1)); } } // scalloped, puffy layers
      g.add(mesh(starGeo(.15, .06), '#ffd24a', 0, 1.42, 0)); const cs = ['#ff8fa6', '#ffd34d', '#8fc8ff', '!#fffdf6', '#c9b0f5'];
      [[.4, .52, 6], [.315, .8, 5], [.22, 1.06, 4]].forEach(([r, y, n], k) => { for (let i = 0; i < n; i++) { const a = (i + k * .5) / n * Math.PI * 2; g.add(ball(.052, cs[(i + k) % 5], Math.sin(a) * r, y, Math.cos(a) * r)); } });
    },
    guitar(g) {
      const q = new THREE.Group(); q.rotation.x = -.16; q.rotation.y = Math.PI / 4; g.add(q); const wood = '#f2ab66', dk = '!#a5745a';
      const sh = new THREE.Shape(); sh.moveTo(0, -.25); sh.bezierCurveTo(.4, -.25, .32, .14, .16, .2); sh.bezierCurveTo(.13, .25, .24, .33, .19, .44); sh.bezierCurveTo(.14, .53, .06, .52, 0, .5); sh.bezierCurveTo(-.06, .52, -.14, .53, -.19, .44); sh.bezierCurveTo(-.24, .33, -.13, .25, -.16, .2); sh.bezierCurveTo(-.32, .14, -.4, -.25, 0, -.25); // one body with a waist
      const G = new THREE.ExtrudeGeometry(sh, { depth: .07, bevelEnabled: true, bevelThickness: .04, bevelSize: .035, bevelSegments: 4, curveSegments: 12 }); G.translate(0, .32, -.035); q.add(mesh(G, wood)); const G2 = new THREE.ExtrudeGeometry(sh, { depth: .01, bevelEnabled: true, bevelThickness: .008, bevelSize: 0, bevelSegments: 1, curveSegments: 12 }); G2.scale(.86, .86, 1); G2.translate(0, .335, .072); q.add(mesh(G2, '#ffcf94'));
      const hole = cyl(.08, .08, .02, dk, 0, .5, .085, 28); hole.rotation.x = Math.PI / 2; q.add(hole); q.add(ring(.09, .014, '!#fff3dc', 0, .5, .09)); q.add(pill(.2, .05, .04, dk, 0, .22, .095, .02));
      q.add(pill(.1, .66, .07, '#d99a6c', 0, 1.02, .05, .03)); for (let i = 0; i < 5; i++) q.add(pill(.09, .012, .012, '!#fff3dc', 0, .8 + i * .11, .09, .005)); q.add(pill(.18, .22, .08, '#c98a62', 0, 1.42, .04, .04));
      for (const x of [-.024, 0, .024]) q.add(tube([x, .23, .122], [x, 1.36, .095], .0045, '!#fffaf0')); for (const s of [-1, 1]) for (const y of [1.36, 1.46]) q.add(ball(.034, '#ffe08a', s * .115, y, .04)); q.add(mesh(heartGeo(.055, .01), '#ff8fae', .15, .24, .09));
      g.add(pill(.56, .1, .44, '#c9b0f5', 0, .05, 0, .05)); g.add(tube([0, .08, -.16], [0, .62, -.12], .035, '#c9b0f5'));
    },
    bike(g) {
      const frame = '#6fc7c0', y = .27, tyre = '!#8d84a6';
      for (const x of [-.3, .3]) { g.add(ring(.21, .055, tyre, x, y, 0)); g.add(ring(.155, .018, '!#fff6ec', x, y, 0)); g.add(ball(.055, '#ffd34d', x, y, 0, 1, 1, 1.3)); for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI + .3; g.add(tube([x - Math.cos(a) * .16, y - Math.sin(a) * .16, 0], [x + Math.cos(a) * .16, y + Math.sin(a) * .16, 0], .011, '!#fff6ec')); } }
      const R = [-.3, y, 0], C = [-.02, y, 0], S = [-.12, .56, 0], H = [.19, .56, 0], F = [.3, y, 0];
      for (const [a, b] of [[R, C], [R, S], [C, S], [S, H], [C, H], [H, F]]) g.add(tube(a, b, .042, frame));
      g.add(tube(S, [-.13, .66, 0], .03, '!#fff6ec')); g.add(pill(.27, .1, .19, '#ff8f9f', -.13, .69, 0, .05)); g.add(ball(.05, '#ffd34d', -.02, y, 0, 1, 1, 1.6)); for (const z of [-.1, .1]) g.add(pill(.1, .04, .08, tyre, -.02 + z * .5, y - Math.sign(z) * .07, z, .02));
      g.add(tube(H, [.16, .74, 0], .032, frame)); g.add(tube([.16, .74, -.17], [.16, .74, .17], .028, '!#fff6ec')); for (const z of [-.18, .18]) g.add(tube([.16, .74, z - .035], [.16, .74, z + .035], .042, '#ff8f9f')); g.add(ball(.035, '#ffd34d', .19, .79, .07));
      g.add(pill(.22, .17, .28, '#f2c99a', .36, .64, 0, .06)); g.add(pill(.25, .045, .31, '#ffe3bd', .36, .725, 0, .02)); g.add(ball(.07, '#ff9fb8', .36, .73, -.06)); g.add(ball(.06, '#ffe08a', .37, .735, .05)); // a basket with flowers
      g.add(tube([-.16, .25, .06], [-.2, .03, .17], .022, tyre));
    },
    // ---- goods that open after the 70th day; what moves by itself when touched is a mover
    hammock(g) {
      for (const s of [-1, 1]) { g.add(tube([s * .55, .06, 0], [s * .93, .98, 0], .055, '#f0c48a')); g.add(pill(.2, .1, .84, '#f0c48a', s * .56, .055, 0, .05)); g.add(ball(.08, '#ffd34d', s * .94, 1.0, 0)); } g.add(tube([-.56, .07, 0], [.56, .07, 0], .05, '#f0c48a'));
      mover(g, 'sway', 0, .98, 0, q => { const n = 11, cs = ['#ff9fb8', '!#fff3e0', '#9cd8f0', '!#fff3e0'], Y = x => -.62 + .5 * Math.pow(Math.abs(x) / .66, 2.2); for (let i = 0; i < n; i++) { const x = -.6 + i * .12, w = .66 - .1 * Math.pow(Math.abs(x) / .6, 2), dy = Y(x + .06) - Y(x - .06), m = pill(Math.hypot(.12, dy) + .025, .055, w, cs[i % 4], x, Y(x), 0, .027); m.rotation.z = Math.atan2(dy, .12); q.add(m); }
        for (const s of [-1, 1]) { for (const z of [-.24, -.08, .08, .24]) q.add(tube([s * .66, Y(.66), z], [s * .92, -.02, 0], .014, '!#fff3e0')); } const p = pill(.24, .12, .44, '#ffe08a', -.42, Y(-.42) + .1, 0, .06); p.rotation.z = -.5; q.add(p); q.add(mesh(heartGeo(.08, .03), '#ff8fae', .12, -.53, .1).rotateX(-1.3)); });
    },
    tent(g) { half(g, q => {
      const sh = new THREE.Shape(); sh.moveTo(-.86, .03); sh.quadraticCurveTo(-.42, .72, 0, 1.36); sh.quadraticCurveTo(.42, .72, .86, .03); sh.lineTo(.36, .03); sh.quadraticCurveTo(.16, .56, 0, .92); sh.quadraticCurveTo(-.16, .56, -.36, .03); sh.closePath();
      const back = new THREE.Shape(); back.moveTo(-.86, .03); back.quadraticCurveTo(-.42, .72, 0, 1.36); back.quadraticCurveTo(.42, .72, .86, .03); back.closePath(); const ex = (s, d, z, c) => { const G = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: .025, bevelSize: .025, bevelSegments: 2, curveSegments: 10 }); G.translate(0, 0, z); q.add(mesh(G, c)); };
      ex(sh, .05, .66, '#ffd98a'); ex(back, .03, -.72, '#ffc27a'); // the sides: two cloths from the ridge to the ground, front and back edge the same curve
      const side = s => { const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8, x = (1 - t) * (1 - t) * .86 + 2 * t * (1 - t) * .42, y = (1 - t) * (1 - t) * .03 + 2 * t * (1 - t) * .72 + t * t * 1.36; pts.push([s * x, y]); } for (let i = 0; i < 8; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], m = pill(Math.hypot(x1 - x0, y1 - y0) + .05, .055, 1.44, i % 2 ? '#ffb27a' : '#ffd98a', (x0 + x1) / 2, (y0 + y1) / 2, 0, .026); m.rotation.z = Math.atan2(y1 - y0, x1 - x0); q.add(m); } }; side(-1); side(1);
      q.add(tube([0, 1.4, -.74], [0, 1.4, .74], .05, '#ff9fb8')); for (const z of [-.76, .76]) q.add(ball(.075, '#ffd34d', 0, 1.42, z)); q.add(pill(1.5, .05, 1.3, '!#a8e6d0', 0, .03, 0, .025)); q.add(pill(.62, .12, .4, '#9cc7ff', .1, .1, -.25, .06)); q.add(ball(.13, '!#ffffff', -.28, .14, -.25, 1.2, .6, 1));
      for (const s of [-1, 1]) { const f = tube([s * .02, .95, .74], [s * .4, .2, .8], .055, '#fff0c4'); q.add(f); q.add(ball(.05, '#ff9fb8', s * .26, .5, .82)); q.add(tube([s * .8, .1, .78], [s * .95, .02, .9], .02, '!#fffaf2')); }
      q.add(glow(ball(.1, '#ffe27a', 0, .82, .2, 1, 1.15, 1), '#ffcf4a', .4)); q.add(tube([0, .9, .2], [0, 1.3, .2], .012, '!#c9a27a')); mover(q, 'lit', 0, .75, .2, h => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.set(2.4, 2.4, 1); h.add(s); }).visible = false;
    }); },
    ice(g) {
      g.add(pill(1.5, .72, .66, '#ffd3e2', 0, .5, 0, .1)); g.add(pill(1.62, .1, .8, '!#fffaf2', 0, .9, 0, .05)); for (let i = 0; i < 5; i++) g.add(pill(.14, .5, .04, i % 2 ? '#ff9fb8' : '!#fffaf2', -.5 + i * .25, .5, .335, .02));
      for (const s of [-1, 1]) { g.add(tube([s * .68, .9, -.28], [s * .68, 1.66, -.28], .035, '!#fffaf2')); g.add(tube([s * .68, .9, .28], [s * .68, 1.56, .28], .035, '!#fffaf2')); for (const z of [-.22, .22]) { const w = ring(.12, .045, '!#a58fc0', s * .52, .14, z * 1.7); g.add(w); g.add(ball(.05, '#ffd34d', s * .52, .14, z * 1.7)); } }
      for (let i = 0; i < 8; i++) { const m = pill(.215, .09, .98, i % 2 ? '#9cd8f0' : '!#fffaf2', -.735 + i * .21, 1.66, 0, .04); m.rotation.x = .12; g.add(m); g.add(ball(.105, i % 2 ? '#9cd8f0' : '!#fffaf2', -.735 + i * .21, 1.58, .49, 1, .75, .5)); }
      [['#ffb0cb', -.45], ['!#fff3cf', -.15], ['#a5e3c8', .15]].forEach(([c, x]) => { g.add(cyl(.12, .11, .08, '#c9b0f5', x, .97, -.05, 20)); g.add(ball(.115, c, x, 1.04, -.05)); }); g.add(cone(.09, .22, '#f0b878', .52, 1.17, .05).rotateX(Math.PI)); g.add(cyl(.08, .09, .05, '#c9b0f5', .52, .96, .05, 16)); 
      mover(g, 'pop', .52, 1.17, .05, q => { q.add(ball(.115, '#ffb0cb', 0, .06, 0)); q.add(ball(.1, '!#fff3cf', 0, .2, 0)); q.add(ball(.035, '#ff5f7f', 0, .31, 0)); });
      const c = cone(.14, .36, '#f0b878', 0, 2.1, .1); c.rotation.x = Math.PI; g.add(c); g.add(ball(.17, '#ff9fc0', 0, 2.13, .1)); g.add(ball(.05, '#ff5f7f', 0, 2.31, .1)); face(g, 0, 2.14, .265, .9);
    },
    train(g) { half(g, q => {
      q.add(cyl(.93, .95, .06, '#a5e3a8', 0, .03, 0, 48)); for (const r of [.62, .78]) { const t = ring(r, .018, '!#b9a9d6', 0, .085, 0); t.rotation.x = Math.PI / 2; q.add(t); } for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, m = pill(.26, .025, .06, '#f0c48a', Math.cos(a) * .7, .065, Math.sin(a) * .7, .012); m.rotation.y = -a; q.add(m); }
      q.add(cyl(.045, .055, .16, '#c99a72', -.12, .13, -.08)); q.add(cone(.24, .44, '!#8fd9a4', -.12, .18, -.08)); q.add(cone(.17, .32, '!#a6e6b6', .2, .1, .14)); q.add(pill(.26, .2, .22, '!#fff3e0', .08, .16, -.26, .03)); q.add(cone(.2, .16, '#ff9fb8', .08, .25, -.26)); for (const [x, z] of [[-.3, .22], [-.05, .34], [.34, -.1]]) q.add(ball(.04, '#ffd34d', x, .08, z));
      mover(q, 'round', 0, .1, 0, m => { const car = (a, fn) => { const c = new THREE.Group(); c.position.set(Math.cos(a) * .7, 0, Math.sin(a) * .7); c.rotation.y = -a - Math.PI / 2; fn(c); for (const x of [-.1, .1]) for (const z of [-.1, .1]) { const w = cyl(.055, .055, .035, '!#8d84a6', x, .055, z, 16); w.rotation.x = Math.PI / 2; c.add(w); } m.add(c); };
        car(0, c => { const b = cyl(.095, .095, .28, '#ff8f9f', .06, .19, 0, 20); b.rotation.z = Math.PI / 2; c.add(b); c.add(pill(.17, .26, .24, '#ff8f9f', -.11, .22, 0, .03)); c.add(pill(.22, .05, .28, '#ffd34d', -.11, .37, 0, .025)); c.add(cyl(.045, .03, .11, '#ffd34d', .14, .32, 0, 14)); c.add(ball(.06, '#ffd34d', .2, .19, 0, .6, 1, 1)); c.add(pill(.4, .05, .22, '!#a58fc0', 0, .1, 0, .025)); });
        [['#9cc7ff', '#ffe08a'], ['#ffe08a', '#ff9fb8'], ['#a5e3c8', '#c9b0f5']].forEach(([c1, c2], i) => car(-(i + 1) * .53, c => { c.add(pill(.32, .15, .23, c1, 0, .16, 0, .04)); c.add(ball(.075, c2, -.07, .25, 0)); c.add(ball(.075, c2, .07, .25, 0)); c.add(tube([.15, .1, 0], [.21, .1, 0], .018, '!#a58fc0')); })); });
    }); },
    dollhouse(g) {
      g.add(pill(1.66, .08, .84, '#a5e3a8', 0, .04, 0, .04)); g.add(pill(1.36, 1.02, .5, '!#fff3e0', 0, .58, -.06, .05)); g.add(pill(1.42, .05, .54, '#ffc0d0', 0, .6, -.06, .025));
      for (const s of [-1, 1]) { const m = pill(1.0, .1, .72, '#ff9fb8', s * .37, 1.32, -.06, .05); m.rotation.z = -s * .66; g.add(m); for (let i = 0; i < 4; i++) g.add(ball(.075, '#ffc0d0', s * (.7 - i * .19), 1.06 + i * .15 + .06, .3, 1, .8, .4)); }
      const sh = new THREE.Shape(); sh.moveTo(-.64, 0); sh.lineTo(.64, 0); sh.lineTo(0, .5); sh.closePath(); const G = new THREE.ExtrudeGeometry(sh, { depth: .44, bevelEnabled: false }); G.translate(0, 1.06, -.28); g.add(mesh(G, '!#fff3e0')); g.add(pill(.16, .34, .16, '#f0c48a', .42, 1.56, -.14, .03)); g.add(pill(.2, .06, .2, '#ffe08a', .42, 1.74, -.14, .03));
      const wins = [[-.42, .84], [.42, .84], [-.42, .33], [.42, .33], [0, 1.28]]; for (const [x, y] of wins) { g.add(pill(.3, .3, .06, '#c9b0f5', x, y, .19, .03)); g.add(pill(.22, .22, .05, '!#d8f0fb', x, y, .205, .02)); g.add(pill(.025, .22, .03, '!#fffaf2', x, y, .232, .01)); g.add(pill(.22, .025, .03, '!#fffaf2', x, y, .232, .01)); }
      g.add(pill(.3, .46, .08, '#9cc7ff', 0, .33, .19, .04)); g.add(ball(.026, '#ffd34d', .09, .32, .24)); g.add(mesh(heartGeo(.07, .02), '#ff8fae', 0, .84, .2)); for (const x of [-.6, -.3, .3, .6]) { g.add(ball(.09, '#8fdc9a', x, .13, .3)); g.add(ball(.04, x > 0 ? '#ffd34d' : '#ff9fb8', x, .2, .35)); }
      mover(g, 'lit', 0, 0, 0, q => { for (const [x, y] of wins) { const m = new THREE.Mesh(new THREE.PlaneGeometry(.2, .2), new THREE.MeshBasicMaterial({ color: 0xffe28a })); m.position.set(x, y, .25); q.add(m); const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.set(.7, .7, 1); h.position.set(x, y, .3); q.add(h); } }).visible = false;
    },
    merry(g) { half(g, q => {
      q.add(cyl(.9, .94, .12, '#c9b0f5', 0, .06, 0, 44)); const e = ring(.9, .04, '#ffd34d', 0, .12, 0); e.rotation.x = Math.PI / 2; q.add(e);
      q.add(cone(.98, .52, '#ff9fb8', 0, 1.36, 0, 40)); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; q.add(ball(.13, i % 2 ? '!#fffaf2' : '#ff8fae', Math.cos(a) * .9, 1.4, Math.sin(a) * .9, 1, .85, 1)); } q.add(ball(.09, '#ffd34d', 0, 1.92, 0));
      mover(q, 'spin', 0, .12, 0, m => { m.add(cyl(.2, .22, 1.24, '!#fff3e0', 0, .62, 0, 28)); for (const y of [.25, .62, 1]) { const r = ring(.215, .028, '#ffd34d', 0, y, 0); r.rotation.x = Math.PI / 2; m.add(r); } for (let i = 0; i < 5; i++) { const h = mesh(heartGeo(.07, .01), '#ff9fb8', Math.sin(i * 1.257) * .215, .82, Math.cos(i * 1.257) * .215); h.rotation.y = i * 1.257; m.add(h); }
        [['!#ffffff', '#ffb0cb'], ['#9cc7ff', '!#fff6d8'], ['#ffe08a', '#ff9fb8'], ['#a5e3c8', '#c9b0f5']].forEach(([c, mane], i) => { const a = i * Math.PI / 2, h = new THREE.Group(), y = i % 2 ? .44 : .34; h.position.set(Math.cos(a) * .6, y, Math.sin(a) * .6); h.rotation.y = -a - Math.PI / 2; m.add(tube([Math.cos(a) * .6, .02, Math.sin(a) * .6], [Math.cos(a) * .6, 1.26, Math.sin(a) * .6], .02, '#ffd34d'));
          h.add(ball(.15, c, 0, 0, 0, 1.35, .9, .8)); h.add(tube([.13, .04, 0], [.23, .23, 0], .065, c)); h.add(ball(.085, c, .28, .27, 0, 1.4, .85, .8)); for (const z of [-.03, .03]) h.add(ball(.026, c, .22, .36, z, .7, 1.4, .7)); for (let k = 0; k < 3; k++) h.add(ball(.05, mane, .19 - k * .045, .31 - k * .08, 0)); for (const z of [-1, 1]) h.add(ball(.014, '!#4a3a50', .31, .3, z * .06)); h.add(tube([-.18, .03, 0], [-.28, -.1, 0], .04, mane)); h.add(ball(.09, mane, -.01, .11, 0, 1.1, .45, 1)); for (const [x, z, t] of [[.11, .06, .1], [.11, -.06, .06], [-.12, .06, -.1], [-.12, -.06, -.06]]) h.add(tube([x, -.08, z], [x + t, -.25, z], .03, c)); m.add(h); }); });
    }); },
    planet(g) {
      g.add(cyl(.34, .38, .12, '#c9b0f5', 0, .06, 0, 36)); const r = ring(.34, .03, '#ffd34d', 0, .12, 0); r.rotation.x = Math.PI / 2; g.add(r); g.add(cyl(.05, .09, .3, '#c9b0f5', 0, .26, 0)); for (const s of [-1, 1]) { const t = mesh(new THREE.TorusGeometry(.36, .035, 10, 24, Math.PI / 2), '#ffd34d', 0, .74, 0); t.rotation.z = s > 0 ? -Math.PI / 2 : Math.PI; g.add(t); g.add(ball(.05, '#ffd34d', s * .36, .74, 0)); }
      mover(g, 'spin', 0, .74, 0, q => { q.add(ball(.3, '!#6f78c4', 0, 0, 0)); q.add(ring(.302, .016, '!#ffe9a8', 0, 0, 0).rotateX(Math.PI / 2)); for (let i = 0; i < 26; i++) { const y = 1 - (i + .5) / 13, R = Math.sqrt(1 - y * y), a = i * 2.4; q.add(ball(i % 5 ? .016 : .03, '!#fff3b8', Math.cos(a) * R * .3, y * .3, Math.sin(a) * R * .3)); } });
      g.add(mesh(starGeo(.09, .03), '#ffe27a', 0, .16, .36));
      mover(g, 'lit', 0, 1.05, 0, q => { for (let i = 0; i < 22; i++) { const a = i * 2.4, rr = .25 + (i % 7) * .13, y = .1 + ((i * 5) % 11) / 11 * .95, m = new THREE.Mesh(starGeo(.035 + (i % 3) * .012, .004), new THREE.MeshBasicMaterial({ color: i % 3 ? 0xfff0a8 : 0xffffff })); m.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr); m.rotation.y = a; q.add(m); } const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.set(2.2, 2.2, 1); h.position.y = .2; q.add(h); }).visible = false;
    },
    ferris(g) {
      g.add(pill(1.5, .1, .72, '#a5e3c8', 0, .05, 0, .05)); for (const z of [-.24, .24]) { for (const s of [-1, 1]) g.add(tube([s * .46, .1, z], [0, 1.16, z * .8], .045, '#c9b0f5')); g.add(ball(.08, '#ffd34d', 0, 1.16, z * .9)); } g.add(tube([0, 1.16, -.22], [0, 1.16, .22], .05, '#ffd34d'));
      const w = mover(g, 'wheel', 0, 1.16, 0, q => { for (const z of [-.11, .11]) { q.add(ring(.74, .03, '#ff9fb8', 0, 0, z)); q.add(ring(.3, .02, '#ffc0d0', 0, 0, z)); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; q.add(tube([0, 0, z], [Math.cos(a) * .74, Math.sin(a) * .74, z], .014, '!#fffaf2')); } } const s = mesh(starGeo(.14, .05), '#ffe27a', 0, 0, .16); q.add(s); for (let i = 0; i < 8; i++) { const a = (i + .5) * Math.PI / 4; q.add(ball(.035, '#ffe08a', Math.cos(a) * .74, Math.sin(a) * .74, .13)); } });
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, c = ['#ff9fb8', '#ffe08a', '#9cc7ff', '#a5e3a8'][i % 4], cab = mover(w, 'cab', Math.cos(a) * .74, Math.sin(a) * .74, 0, q => { q.add(pill(.2, .1, .2, c, 0, -.2, 0, .045)); q.add(pill(.22, .055, .22, c, 0, -.035, 0, .027)); for (const x of [-.08, .08]) for (const z of [-.08, .08]) q.add(tube([x, -.17, z], [x, -.03, z], .012, '!#fffaf2')); }); cab.userData.i = i; }
    },
    castle(g) { half(g, q => {
      const wall = '!#fff1f6', roof = ['#c9b0f5', '#ff9fb8', '#9cc7ff']; q.add(pill(1.86, .1, 1.7, '#a5e3a8', 0, .05, 0, .05)); q.add(pill(1.1, .72, .84, wall, 0, .46, -.06, .07)); for (let i = 0; i < 6; i++) q.add(pill(.13, .12, .13, '#ffd3e2', -.45 + i * .18, .86, .32, .03));
      q.add(pill(.62, .7, .56, wall, 0, 1.06, -.16, .07)); q.add(cone(.46, .62, roof[0], 0, 1.4, -.16, 28));
      const tower = (x, z, h, r, c) => { q.add(cyl(r, r * 1.08, h, wall, x, h / 2 + .06, z, 24)); q.add(cyl(r * 1.18, r * 1.1, .09, '#ffd3e2', x, h + .06, z, 24)); q.add(cone(r * 1.32, r * 2.5, c, x, h + .09, z, 24)); q.add(pill(r * .7, r * 1.0, .04, '!#ffe9a8', x, h * .72, z + r * .99, .03)); };
      tower(-.68, .34, .82, .2, roof[1]); tower(.68, .34, .82, .2, roof[1]); tower(-.62, -.5, 1.12, .2, roof[2]); tower(.62, -.5, 1.12, .2, roof[2]);
      const d = new THREE.Shape(); d.moveTo(-.17, 0); d.lineTo(.17, 0); d.lineTo(.17, .24); d.absarc(0, .24, .17, 0, Math.PI, false); d.closePath(); const G = new THREE.ExtrudeGeometry(d, { depth: .05, bevelEnabled: true, bevelThickness: .015, bevelSize: .02, bevelSegments: 2 }); G.translate(0, .1, .35); q.add(mesh(G, '#f0b878')); q.add(ball(.028, '#ffd34d', .09, .3, .44)); q.add(mesh(heartGeo(.09, .03), '#ff8fae', 0, .68, .38)); q.add(pill(.4, .04, .42, '#ffe3bd', 0, .1, .6, .02)); q.add(pill(.18, .24, .05, '!#ffe9a8', 0, 1.18, .125, .04));
      const flag = (x, y, z, c) => { q.add(tube([x, y - .06, z], [x, y + .24, z], .014, '#ffd34d')); mover(q, 'flag', x, y + .2, z, m => { const s = new THREE.Shape(); s.moveTo(0, .06); s.quadraticCurveTo(.1, .1, .22, 0); s.quadraticCurveTo(.1, -.02, 0, -.06); s.closePath(); m.add(mesh(new THREE.ExtrudeGeometry(s, { depth: .014, bevelEnabled: true, bevelThickness: .008, bevelSize: .008, bevelSegments: 1 }), c)); }); }; flag(0, 2.0, -.16, '#ff8fae'); flag(-.62, 1.7, -.5, '#ffd34d'); flag(.62, 1.7, -.5, '#ffd34d');
      mover(q, 'lit', 0, 0, 0, m => { for (const [x, y, z, s] of [[0, 1.18, .2, .9], [-.68, .6, .6, .7], [.68, .6, .6, .7], [0, 2.05, -.1, .8], [-.62, 1.75, -.4, .6], [.62, 1.75, -.4, .6]]) { const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.set(s, s, 1); h.position.set(x, y, z); m.add(h); } }).visible = false;
    }); },
    rocket(g) {
      g.add(cyl(.38, .42, .1, '#c9b0f5', 0, .05, 0, 32)); for (let i = 0; i < 5; i++) { const a = i * 1.257; g.add(mesh(starGeo(.05, .012), '#ffe27a', Math.cos(a) * .32, .11, Math.sin(a) * .32).rotateX(-Math.PI / 2)); }
      mover(g, 'float', 0, .1, 0, q => { const pt = [[0, .16], [.13, .16], [.2, .3], [.235, .55], [.22, .8], [.16, 1.02], [.08, 1.18], [0, 1.26]].map(p => new THREE.Vector2(...p)); q.add(mesh(new THREE.LatheGeometry(pt, 32), '!#fffaf2')); const nose = [[0, 1.0], [.168, 1.0], [.165, 1.02], [.085, 1.2], [0, 1.29]].map(p => new THREE.Vector2(...p)); q.add(mesh(new THREE.LatheGeometry(nose, 32), '#ff8fa6')); const b = ring(.228, .022, '#ffd34d', 0, .42, 0); b.rotation.x = Math.PI / 2; q.add(b);
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, sh = new THREE.Shape(); sh.moveTo(.16, .5); sh.quadraticCurveTo(.4, .4, .38, .06); sh.quadraticCurveTo(.28, .16, .16, .2); sh.closePath(); const G = new THREE.ExtrudeGeometry(sh, { depth: .04, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 2 }); G.translate(0, 0, -.02); const m = mesh(G, '#ff8fa6'); m.rotation.y = a; q.add(m); }
        const w = ring(.09, .025, '#ffd34d', 0, .74, .215); w.rotation.x = -.05; q.add(w); q.add(ball(.085, '!#9bdcff', 0, .74, .2, 1, 1, .45)); q.add(mesh(starGeo(.06, .02), '#ffe27a', 0, .5, .235)); q.add(cyl(.09, .12, .08, '!#a58fc0', 0, .13, 0, 20)); q.add(ball(.09, '!#ffb347', 0, .06, 0, 1, .9, 1)); q.add(ball(.05, '!#fff0a8', 0, .05, .05, 1, .9, 1)); });
    }
  };
  // What moves when a thing is touched: for each mover one step (t = seconds since the touch, k = 1 fading to 0 at the end). All end where they began.
  const EASE = k => k * k * (3 - 2 * k), MOVE_S = 4, MOVES = {
    sway: (o, t, k) => { o.rotation.x = Math.sin(t * 3) * .34 * k; }, spin: (o, t) => { o.rotation.y = EASE(t / MOVE_S) * Math.PI * 4; }, round: (o, t) => { o.rotation.y = -EASE(t / MOVE_S) * Math.PI * 4; },
    wheel: (o, t) => { o.rotation.z = EASE(t / MOVE_S) * Math.PI * 2; }, cab: (o, t) => { o.rotation.z = -EASE(t / MOVE_S) * Math.PI * 2; }, float: (o, t, k) => { o.position.y = o.userData.y0 + (1 - Math.cos(Math.min(1, t / MOVE_S) * Math.PI * 2)) * .3; o.rotation.y = Math.sin(t * 2) * .25 * k; },
    pop: (o, t) => { const q = t % 1.3 / 1.3; o.position.y = o.userData.y0 + (t < 3.9 ? Math.sin(q * Math.PI) * .7 : 0); o.rotation.y = t < 3.9 ? q * Math.PI * 2 : 0; }, flag: (o, t, k) => { o.rotation.y = Math.sin(t * 9 + o.position.x * 3) * .6 * k; }, lit: (o, t) => { o.visible = t < MOVE_S; }
  };
  const moving3 = new Map();
  function touchMove(id, objs) {
    if (moving3.has(id)) return; const parts = []; objs.forEach(r => r.traverse(o => { if (o.name.startsWith('mv-')) parts.push(o); })); if (!parts.length) return;
    parts.forEach(o => { if (o.userData.y0 === undefined) o.userData.y0 = o.position.y; }); const t0 = performance.now(), w0 = world; moving3.set(id, 1);
    (function step() { if (dead || world !== w0) { moving3.delete(id); return; } const t = Math.min(MOVE_S, (performance.now() - t0) / 1000), end = t >= MOVE_S; for (const o of parts) { const f = MOVES[o.name.slice(3)]; if (f) f(o, t, 1 - t / MOVE_S); if (end) { o.rotation.set(0, 0, 0); o.position.y = o.userData.y0; } o.updateMatrix(); } shadowDirty = true; draw(); if (end) moving3.delete(id); else requestAnimationFrame(step); })();
  }
  function setPet(P, later) { if (!P) clearFx(); pet = P; petGrp.visible = !!P; if (later) return; applyPet(); draw(); } // later: the app draws the room itself in a moment (it is being turned)
  let lastTh = 0, lastEl = opts.el || 33, lastSnap = null, bubble = null;
  function draw() { if (lastSnap && !dead) render(lastSnap, lastTh, lastEl); }
  function render(S, th, tilt = opts.el || 33, turning = false) { // tilt = degrees the camera looks down; turning = more pictures follow at once (see the shadows below)
    lastSnap = S; lastTh = th; lastEl = tilt; if (!alive()) return; // nothing can be built or drawn now; the app makes a new view
    const r = canvas.getBoundingClientRect(), w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
    if (size[0] !== w || size[1] !== h) { size = [w, h]; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    const s = S === sigObj ? sig : JSON.stringify([S.N, S.lv, S.wall, S.floor, S.features, S.wallArt, S.parts, S.lights]);
    let old = null; if (s !== sig) { if (world) { scene.remove(world); old = world; } world = build(S); world.userData.swings = []; world.traverse(o => { if (o.name === 'swing') world.userData.swings.push(o); }); settle(world); scene.add(world); sig = s; shadowDirty = true; } sigObj = S;
    // the app's angle th (0 = the original view, +th turns the room the same way as the picture room)
    const N = S.N, c = new THREE.Vector3(N / 2, S.WH * (opts.aim || .3), N / 2), az = (45 - th) * Math.PI / 180, el = tilt * Math.PI / 180, dist = fitDist(N, WHs(S), camera.aspect) / zoom;
    camera.position.set(c.x + Math.cos(el) * Math.sin(az) * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(el) * Math.cos(az) * dist);
    camera.lookAt(c);
    camYaw = az;
    sun.position.set(N / 2 - 3.5, N * 1.6 + 4, N / 2 + 3); sun.target.position.set(N / 2, 0, N / 2); const sc = sun.shadow.camera, ex = N * .9 + 1; sc.left = -ex; sc.right = ex; sc.top = ex; sc.bottom = -ex; sc.near = .5; sc.far = N * 4 + 20; sc.updateProjectionMatrix();
    const to = new THREE.Vector3(Math.sin(az), 0, Math.cos(az)); // horizontal direction from the room to the camera
    const inward = { B: [0, 1], F: [0, -1], L: [1, 0], R: [-1, 0] };
    for (const [k, g] of Object.entries(world.userData.walls)) { const n = inward[k], v = (n[0] * to.x + n[1] * to.z) > .02; if (v !== g.visible) { g.visible = v; shadowDirty = true; } } // the sun stands still: turning changes the shadows only when a wall comes or goes
    { // one plaque: the back wall that is leftmost on screen (the zoom buttons are at the top right)
      camera.updateMatrixWorld(); let best = null, bx = 9;
      for (const [k, g] of Object.entries(world.userData.walls)) { if (!g.userData.sign) continue; g.userData.sign.visible = false; if (!g.visible) continue; const [x, y, z] = k === 'B' ? [N / 2, S.WH, 0] : k === 'F' ? [N / 2, S.WH, N] : k === 'L' ? [0, S.WH, N / 2] : [N, S.WH, N / 2], px = new THREE.Vector3(x, y, z).project(camera).x; if (px < bx) { bx = px; best = g; } }
      if (best) best.userData.sign.visible = true;
    }
    applyPet();
    overlay(S);
    // While the room turns, the shadows of the furniture stay as they are (the sun stands still), and しまちゃん has only the soft round one under her:
    // drawing them anew for every step she takes doubled the work of each picture, and the turn stuttered.
    if (turning !== wasTurning) { wasTurning = turning; shadowDirty = true; }
    if (turning ? !petFlat : petFlat) { petFlat = turning; petGrp.traverse(o => { if (turning) { if (o.castShadow) { o.castShadow = false; o.userData.casts = true; } } else if (o.userData.casts) { o.castShadow = true; o.userData.casts = false; } }); }
    { const nowT = performance.now(), moving = !turning && pet && ((pet.anim && pet.anim !== 'sleep') || (petObj && petObj.air)); if (shadowDirty || moving || (!turning && nowT - shadowAt > 700)) { renderer.shadowMap.needsUpdate = true; shadowAt = nowT; shadowDirty = false; } }
    try { renderer.render(scene, camera); } catch (err) { if (alive()) throw err; return; } // lost in the middle of drawing
    if (bubble) placeBubble();
    if (old) dispose(old);
    if (opts.onDraw) opts.onDraw(canvas);
  }
  // The room itself stands still: only the camera goes round it. So its things keep their matrices (react and moveSwing renew those they move), and flat see-through
  // things are drawn once instead of back and front apart - three.js would prepare their materials anew twice in every picture, which cost more than drawing them.
  function settle(g) {
    g.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.side === THREE.DoubleSide) m.forceSinglePass = true; }); });
  }
  function overlay(S) {
    if (over) { scene.remove(over); dispose(over); over = null; }
    if (!S.grid && !S.ghost) return;
    over = new THREE.Group(); const N = S.N, G = S.ghost;
    if (S.grid) { const pts = []; for (let i = 0; i <= N; i++) pts.push(new THREE.Vector3(i, .02, 0), new THREE.Vector3(i, .02, N), new THREE.Vector3(0, .02, i), new THREE.Vector3(N, .02, i)); over.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: .55 }))); }
    if (G) {
      const mat = new THREE.MeshBasicMaterial({ color: G.ok ? 0x2ecc71 : 0xe5484d, transparent: true, opacity: .6, side: THREE.DoubleSide, depthWrite: false, depthTest: false }); // drawn over the things, so a red patch is seen under the one in the way
      if (G.wall) { const m = wallPanel(G.wall, G.a0 - .1, G.a1 + .1, G.z0 - .1, G.z1 + .1, N, '#ffffff', .05); m.material.dispose(); m.material = mat; over.add(m); }
      else { const m = new THREE.Mesh(new THREE.PlaneGeometry(G.x1 - G.x0, G.y1 - G.y0), mat); m.rotation.x = -Math.PI / 2; m.position.set((G.x0 + G.x1) / 2, .04, (G.y0 + G.y1) / 2); over.add(m); const edge = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: G.ok ? 0x2ecc71 : 0xff2a35, depthTest: false, transparent: true })); edge.rotation.copy(m.rotation); edge.position.copy(m.position); edge.scale.setScalar(1.12); over.add(edge); }
    }
    scene.add(over);
  }
  const rayAt = (cx, cy) => { const r = canvas.getBoundingClientRect(); ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height * 2 - 1)); camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera); return ray.ray; };
  function ground(cx, cy) { const p = rayAt(cx, cy).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()); return p ? { x: p.x, y: p.z } : null; }
  // the walls that can be seen now, those seen edge-on left out (min = how squarely it is seen, 1 = straight on)
  const walls = min => Object.entries({ B: [0, 1], F: [0, -1], L: [1, 0], R: [-1, 0] }).filter(([, n]) => n[0] * Math.sin(camYaw) + n[1] * Math.cos(camYaw) > min).map(q => q[0]);
  function wallAt(cx, cy, names) { // the nearer of these walls under the finger (beyond its ends counts too, so dragging never gets stuck)
    if (!world) return null;
    const N = world.userData.N, R = rayAt(cx, cy), P = { B: [[0, 0, 1], 0], F: [[0, 0, -1], N], L: [[1, 0, 0], 0], R: [[-1, 0, 0], N] };
    let best = null;
    for (const w of names) { const p = R.intersectPlane(new THREE.Plane(new THREE.Vector3(...P[w][0]), P[w][1]), new THREE.Vector3()); if (!p) continue; const a = w === 'B' || w === 'F' ? p.x : p.z, out = Math.max(0, -a, a - N), dist = p.distanceTo(R.origin) + out * 100; if (!best || dist < best.dist) best = { wall: w, a, dist }; }
    return best;
  }
  const boxOf = objs => { const bb = new THREE.Box3(), walk = o => { if (!o.visible) return; if (o.geometry || o.isSprite) { o.updateWorldMatrix(true, false); if (!o.isSprite) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); bb.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } else bb.expandByPoint(o.getWorldPosition(new THREE.Vector3())); } o.children.forEach(walk); }; objs.forEach(walk); return bb; }; // only what can be seen (lights that are off do not count)
  // a small picture of one thing on its own, for the shop
  async function thumb(spec) {
    const ok = () => { if (!alive()) throw new Error('3D view lost'); }; ok();
    const keys = spec.pet !== undefined ? [] : spec.wall ? [spec.wall.img] : spec.parts.filter(p => p.t === 'i').map(p => p.em);
    for (const k of keys) if (k && imgs[k]) { const t = imgTex(k); for (let i = 0; i < 100 && !(t.image && t.image.complete); i++) await new Promise(res => setTimeout(res, 20)); }
    ok();
    const sc = new THREE.Scene(), g = new THREE.Group(); sc.add(g); sc.add(new THREE.HemisphereLight(0xfffaf3, 0xf6dfd2, 2.2)); const d = new THREE.DirectionalLight(0xfff0d8, 1.1); d.position.set(-3, 6, 4); sc.add(d);
    if (spec.wall && WALLM[spec.wall.art]) g.add(modelOf(spec.wall.art, WALLM));
    else if (spec.wall) { const W = spec.wall, t = W.img ? imgTex(W.img) : null; g.add(wallPanel('B', 0, W.w, 0, W.h, 1, W.color, 0, t)); }
    else if (spec.pet !== undefined) { const doll = makeDoll(spec.pet); if (spec.dirty) smudge(doll); setFace(doll, spec.face || 'happy', spec.mouth === undefined ? .7 : spec.mouth); doll.wings.forEach(w => { w.g.rotation.z = w.s * (spec.flap === undefined ? .5 : spec.flap); }); g.add(doll.root); }
    else addParts(g, spec.parts);
    const bb = spec.parts && spec.parts.every(p => p.t === 'm') ? boxOf([g]) : new THREE.Box3().setFromObject(g), c = bb.getCenter(new THREE.Vector3()), rad = bb.getSize(new THREE.Vector3()).length() / 2;
    const cam = new THREE.PerspectiveCamera(28, 200 / 170, .1, 200), az = (spec.turn || 0) + (spec.wall ? 0 : spec.pet !== undefined ? .35 : Math.PI / 4), el = spec.wall ? 0 : (spec.pet !== undefined ? 10 : 28) * Math.PI / 180, dist = rad / Math.sin(14 * Math.PI / 180) * (spec.pet !== undefined ? .7 : .96);
    cam.position.set(c.x + Math.cos(el) * Math.sin(az) * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(el) * Math.cos(az) * dist); cam.lookAt(c);
    renderer.setSize(200 * (spec.size || 1), 170 * (spec.size || 1), false); renderer.render(sc, cam); const url = canvas.toDataURL(); size = [0, 0];
    dispose(g); ok(); // no empty picture is handed out
    return url;
  }
  // ---- is everything really on the screen? Each thing of the room is drawn alone, small, into a corner of the canvas and compared with the empty room.
  // made = ids that are in the 3D room, seen = ids that changed the picture, blank = not even the room itself was drawn. The normal picture is drawn again before the browser shows anything.
  // check() does it in one go. checkSlow(busy) does a few things per picture, so that the screen never stands still, and gives up (null) as soon as busy() says that she is using the room.
  function check() { const it = checkSteps(); for (;;) { const r = it.next(); if (r.done) return r.value; } }
  async function checkSlow(busy) {
    const it = checkSteps(), w0 = world;
    for (;;) {
      const t = performance.now(); let r; do r = it.next(false); while (!r.done && performance.now() - t < 5);
      if (r.done) return r.value;
      it.next(true); // the room as it was, before the browser shows anything
      await new Promise(res => requestAnimationFrame(res));
      if (busy() || dead || world !== w0) { it.return(); return null; }
    }
  }
  function* checkSteps() {
    if (!world || !alive()) return { lost: true, blank: true, made: [], seen: [] };
    const gl = renderer.getContext(), S = 128, pr = renderer.getPixelRatio(), N = world.userData.N, W = world.userData.walls, cam = new THREE.PerspectiveCamera(28, 1, .1, 200);
    const things = new Map(); world.traverse(o => { const id = o.userData.id; if (id) things.set(id, [...(things.get(id) || []), o]); });
    const all = [...things.values()].flat(), seen = []; let walls0, pet0;
    const px = () => { renderer.render(scene, cam); const b = new Uint8Array(S * S * 4); gl.readPixels(0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    let blank = false;
    const hide = names => { walls0 = Object.values(W).map(g => [g, g.visible]); pet0 = petGrp.visible; petGrp.visible = false; if (over) over.visible = false; all.forEach(o => { o.visible = false; }); for (const k in W) W[k].visible = names.includes(k); renderer.setViewport(0, 0, S / pr, S / pr); };
    const back = () => { all.forEach(o => { o.visible = true; }); walls0.forEach(([g, v]) => { g.visible = v; }); petGrp.visible = pet0; if (over) over.visible = true; renderer.setViewport(0, 0, size[0], size[1]); draw(); };
    for (const [az, names] of [[Math.PI / 4, ['B', 'L']], [Math.PI * 5 / 4, ['F', 'R']]]) { // from the front, then from behind for what hangs on the other two walls
      const mine = [...things].filter(([, os]) => { const w = Object.keys(W).find(k => W[k] === os[0].parent); return w ? names.includes(w) : names[0] === 'B'; });
      if (names[0] !== 'B' && !mine.length) continue;
      const el = 40 * Math.PI / 180, d = fitDist(N, lastSnap.WH, 1); cam.position.set(N / 2 + Math.cos(el) * Math.sin(az) * d, lastSnap.WH * .3 + Math.sin(el) * d, N / 2 + Math.cos(el) * Math.cos(az) * d); cam.lookAt(N / 2, lastSnap.WH * .3, N / 2);
      hide(names);
      const base = px(); if (names[0] === 'B') { let n = 0; for (let i = 3; i < base.length; i += 4) if (base[i] > 8) n++; blank = n < S * S * .05; }
      for (const [id, os] of mine) {
        os.forEach(o => { o.visible = true; }); const b = px(); os.forEach(o => { o.visible = false; });
        let n = 0; for (let i = 0; i < b.length && n < 3; i += 4) if (Math.abs(b[i] - base[i]) + Math.abs(b[i + 1] - base[i + 1]) + Math.abs(b[i + 2] - base[i + 2]) + Math.abs(b[i + 3] - base[i + 3]) > 12) n++;
        if (n >= 3) seen.push(id);
        if (yield) { back(); yield; hide(names); }
      }
      back();
    }
    return { lost: !alive(), blank, made: [...things.keys()], seen };
  }
  // ---- tap: which item (or stairs) is under this screen point? -> { id } | { stairs: floor } | null
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  function pick(cx, cy) {
    if (!world) return null;
    const r = canvas.getBoundingClientRect(); if (!r.width || !r.height) return null;
    ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height * 2 - 1));
    camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera);
    for (const h of ray.intersectObjects([...world.children, ...petGrp.children], true)) {
      if (!shown(h.object)) continue;
      for (let o = h.object; o; o = o.parent) {
        if (o.userData.id) return { id: o.userData.id };
        if (o.userData.stairs) return { stairs: o.userData.stairs };
      }
      if (h.object.material && h.object.material.opacity < 1) continue; // see-through parts do not block
      return null; // the first solid thing is not tappable (wall, floor)
    }
    return null;
  }
  // the speech bubble stays by the one who speaks while the room is turned, tilted or zoomed
  function placeBubble() {
    if (!bubble.el.isConnected) { bubble = null; return; }
    const v = bubble.at.clone().project(camera), r = canvas.getBoundingClientRect(), x = (v.x + 1) / 2 * r.width, y = (1 - v.y) / 2 * r.height;
    bubble.el.style.left = Math.min(Math.max(x - bubble.w / 2, 4), Math.max(4, r.width - bubble.w - 4)) + 'px'; bubble.el.style.top = Math.min(r.height - 40, Math.max(4, y - 52)) + 'px';
  }
  // ---- reaction: the item hops, a pop emoji floats up, a speech bubble shows (the picture room's own ones are hidden)
  function react(id, anim, say, pop) {
    if (!world) return;
    const objs = []; world.traverse(o => { if (o.userData.id === id) objs.push(o); }); petGrp.traverse(o => { if (o.userData.id === id) objs.push(o); });
    if (!objs.length) return;
    const bb = id === '__shima' ? new THREE.Box3() : boxOf(objs); if (id === '__shima') objs.forEach(o => bb.expandByObject(o));
    const at = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2), v = at.clone().project(camera);
    const r = canvas.getBoundingClientRect(), x = (v.x + 1) / 2 * r.width, y = (1 - v.y) / 2 * r.height;
    if (id !== '__shima') touchMove(id, objs);
    const t0 = performance.now(), D = anim === 'drop' ? 900 : anim === 'shake' ? 420 : 480;
    const lift = k => anim === 'drop' ? (k < .65 ? 2.2 * (1 - (k / .65) ** 2) : Math.sin((k - .65) / .35 * Math.PI) * .18) : Math.sin(k * Math.PI) * .35;
    (function step(now) {
      const k = Math.min(1, (now - t0) / D);
      if (id !== '__shima') objs.forEach(o => { const b = o.userData.baseY || 0; o.position.y = b + (anim === 'shake' ? 0 : lift(k)); o.rotation.z = anim === 'shake' ? Math.sin(k * Math.PI * 6) * .06 * (1 - k) : o.rotation.z; o.updateMatrix(); });
      shadowDirty = true; draw();
      if (k < 1) requestAnimationFrame(step); else if (id !== '__shima') objs.forEach(o => { o.position.y = o.userData.baseY || 0; if (anim === 'shake') o.rotation.z = 0; o.updateMatrix(); draw(); });
    })(t0);
    const fl = (el, kf, ms) => { wrap.appendChild(el); const a = el.animate(kf, { duration: ms, easing: 'ease-out', fill: 'forwards' }); a.onfinish = () => el.remove(); };
    if (pop) for (let i = 0; i < 3; i++) {
      const e = document.createElement('div'); e.textContent = pop;
      e.style.cssText = 'position:absolute;pointer-events:none;font-size:22px;left:' + (x + (i - 1) * 16 - 11) + 'px;top:' + (y - 6) + 'px';
      fl(e, [{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translate(' + ((i - 1) * 14) + 'px,-46px)', opacity: 0 }], 1300 + i * 150);
    }
    if (say) {
      wrap.querySelectorAll('.say3d').forEach(n => n.remove());
      const b = document.createElement('div'); b.className = 'say3d'; b.textContent = say;
      const bw = say.length * 14 + 26, bx = Math.min(Math.max(x - bw / 2, 4), Math.max(4, r.width - bw - 4));
      b.style.cssText = 'position:absolute;pointer-events:none;white-space:nowrap;background:#fff;border:1.5px solid #e2d3b8;border-radius:16px;padding:5px 12px;font:900 14px "Zen Maru Gothic",sans-serif;color:#1c3a44;left:' + bx + 'px;top:' + Math.max(4, y - 52) + 'px';
      fl(b, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)', offset: .12 }, { opacity: 1, offset: .85 }, { opacity: 0 }], 1900);
      bubble = { el: b, at, w: bw };
    }
  }
  return { render, canvas: wrap, pick, ground, wallAt, walls, thumb, react, check, checkSlow, alive, setZoom, setPet, get zoom() { return zoom; }, destroy() { if (dead) return; const had = alive(); dead = true; if (world) dispose(world); renderer.dispose(); if (had) renderer.forceContextLoss(); wrap.remove(); } }; // the graphics memory is given back at once
}
