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
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
  wrap.appendChild(canvas);
  host.appendChild(wrap);
  let renderer; // no WebGL on this device: leave nothing on top of the picture room
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); } catch (err) { wrap.remove(); throw err; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, .1, 200);
  scene.add(new THREE.HemisphereLight(0xfff4e4, 0xe8cdb4, 1.75));
  const sun = new THREE.DirectionalLight(0xffe9c8, 1.0); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.0006; sun.shadow.radius = 4; scene.add(sun); scene.add(sun.target);
  let world = null, sig = '', size = [0, 0], zoom = 1;
  const ZMIN = 1, ZMAX = 2.6;
  const setZoom = z => { const n = Math.max(ZMIN, Math.min(ZMAX, z)); if (Math.abs(n - zoom) > 1e-4) { zoom = n; draw(); } };
  const mkBtn = (txt, right, bottom, fn, label) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.setAttribute('aria-label', label);
    b.style.cssText = 'position:absolute;right:' + right + 'px;' + (bottom < 0 ? 'top:10px;' : 'bottom:' + bottom + 'px;') + 'width:44px;height:44px;border:2.5px solid #161B24;border-radius:50%;background:#fff;box-shadow:0 3px 0 #161B24;font:900 24px/1 sans-serif;color:#161B24;display:grid;place-items:center;padding:0;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent';
    ['pointerdown', 'pointerup', 'click'].forEach(t => b.addEventListener(t, e => e.stopPropagation()));
    b.addEventListener('click', fn); wrap.appendChild(b); return b;
  };
  mkBtn('\uFF0B', 64, -1, () => setZoom(zoom * 1.35), 'おおきく');
  mkBtn('\uFF0D', 12, -1, () => setZoom(zoom / 1.35), 'ちいさく');
  canvas.addEventListener('wheel', e => { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)); }, { passive: false });
  // two-finger pinch (touch events: they keep their target even though the app captures the first pointer for turning)
  let pinch = null;
  const dist2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  canvas.addEventListener('touchstart', e => { if (e.touches.length === 2) { pinch = { d: dist2(e.touches), z: zoom }; if (opts.onPinch) opts.onPinch(); e.preventDefault(); } }, { passive: false });
  canvas.addEventListener('touchmove', e => { if (pinch && e.touches.length === 2) { e.preventDefault(); setZoom(pinch.z * dist2(e.touches) / (pinch.d || 1)); } }, { passive: false });
  const endPinch = e => { if (pinch && e.touches.length < 2) { pinch = null; if (opts.onPinch) opts.onPinch(true); } };
  canvas.addEventListener('touchend', endPinch); canvas.addEventListener('touchcancel', endPinch);
  let over = null; // while arranging: the floor grid and the green / red patch under the dragged thing
  canvas.addEventListener('webglcontextrestored', () => draw()); // back from the background: paint the room again
  const texCache = new Map();

  const dispose = g => g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); });
  // one friendly palette: pastel-ify the app's colours, and warm the near-black ones (piano, bed frames) into soft walnut
  const soft = c => { const o = col(c), h = {}; o.getHSL(h); if (h.l < .3) { o.setHSL(.07, .28, .36 + h.l * .25); } else { o.setHSL(h.h, Math.min(1, h.s * .8), Math.min(.93, h.l * .9 + .09)); } return o; };
  const loader = new THREE.TextureLoader(), urlOf = n => new URL('./tex/' + n, import.meta.url).href;
  const fileTex = (n, rx, ry) => { const t = loader.load(urlOf(n), () => draw()); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 4; return t; };
  const walnut = fileTex('frame-walnut.png', .5, .5);
  const roundedGeo = (w, d, h) => {
    const r = Math.min(.07, w / 2.4, d / 2.4, h / 2.4); if (r < .018) return new THREE.BoxGeometry(w, h, d);
    const sh = new THREE.Shape(), a = w - 2 * r, b = d - 2 * r, cr = r * .6; // rounded rectangle in plan view, then extruded up with a small bevel
    sh.moveTo(-a / 2 + cr, -b / 2); sh.lineTo(a / 2 - cr, -b / 2); sh.quadraticCurveTo(a / 2, -b / 2, a / 2, -b / 2 + cr); sh.lineTo(a / 2, b / 2 - cr); sh.quadraticCurveTo(a / 2, b / 2, a / 2 - cr, b / 2);
    sh.lineTo(-a / 2 + cr, b / 2); sh.quadraticCurveTo(-a / 2, b / 2, -a / 2, b / 2 - cr); sh.lineTo(-a / 2, -b / 2 + cr); sh.quadraticCurveTo(-a / 2, -b / 2, -a / 2 + cr, -b / 2);
    const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(.001, h - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 3 });
    g.rotateX(-Math.PI / 2); g.computeBoundingBox(); const bb = g.boundingBox; g.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -(bb.min.z + bb.max.z) / 2); return g;
  };
  const box = (x0, y0, z0, x1, y1, z1, c, op, edge, mat) => {
    const w = x1 - x0, d = y1 - y0, h = z1 - z0;
    const m = new THREE.Mesh(roundedGeo(w, d, h), mat || new THREE.MeshLambertMaterial({ color: soft(c), transparent: !!op && op < 1, opacity: op || 1 }));
    m.castShadow = m.receiveShadow = !(op && op < 1);
    m.position.set(x0 + w / 2, z0 + h / 2, y0 + d / 2);
    m.userData.baseY = m.position.y;
    return m;
  };
  const boxOld = (x0, y0, z0, x1, y1, z1, c, op, edge) => {
    const w = x1 - x0, d = y1 - y0, h = z1 - z0;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: col(c), transparent: !!op && op < 1, opacity: op || 1 }));
    m.position.set(x0 + w / 2, z0 + h / 2, y0 + d / 2);
    m.userData.baseY = m.position.y;
    if (edge) { const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0x4a3a44, transparent: true, opacity: .45 })); m.add(l); }
    return m;
  };
  const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const floorTex = (F, N) => canvasTex(64 * N, 64 * N, (g, W, H) => {
    g.fillStyle = F.base; g.fillRect(0, 0, W, H);
    if (F.pat === 'wood') { g.fillStyle = tint(F.base, -.14).getStyle(); for (let x = 0; x < W; x += 24) g.fillRect(x, 0, 2, H); for (let i = 0; i < N * 3; i++) g.fillRect(((i * 53) % W), ((i * 97) % H), 14, 2); }
    else if (F.pat === 'tatami') { g.strokeStyle = tint(F.base, -.25).getStyle(); g.lineWidth = 3; for (let i = 0; i <= N; i += 2) { g.strokeRect(i * 64, 0, 128, H); } }
    else if (F.pat === 'check') { g.fillStyle = F.alt || '#ddd'; for (let i = 0; i < N * 2; i++) for (let j = 0; j < N * 2; j++) if ((i + j) % 2) g.fillRect(i * 32, j * 32, 32, 32); }
  });
  const wallTex = (Wl, len) => canvasTex(Math.max(64, Math.round(len * 64)), 160, (g, W, H) => {
    g.fillStyle = Wl.base; g.fillRect(0, 0, W, H);
    g.fillStyle = Wl.alt || tint(Wl.base, -.1).getStyle();
    if (Wl.pat === 'stripe') for (let x = 0; x < W; x += 32) g.fillRect(x, 0, 16, H);
    else if (Wl.pat === 'dot' || Wl.pat === 'star') for (let x = 16; x < W; x += 32) for (let y = 16; y < H; y += 32) { g.beginPath(); g.arc(x, y, 3.5, 0, 6.3); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, H - 8, W, 8); // a skirting line
  });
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
  const signTexCache = new Map();
  const signTex = lv => { if (signTexCache.has(lv)) return signTexCache.get(lv); const t = canvasTex(256, 96, (g, W, H) => { g.fillStyle = '#fff6e4'; g.fillRect(0, 0, W, H); g.fillStyle = '#6b4a30'; g.font = '900 64px "Zen Maru Gothic",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('LV.' + lv, W / 2, H / 2 + 4); }); signTexCache.set(lv, t); return t; };
  // a box lying along a wall: a0..a1 along it, z0..z1 up, t thick, as [x0, y0, z0, x1, y1, z1] in game coords (x, y floor, z up)
  const wallBox = (w, a0, a1, z0, z1, t, N) => w === 'B' ? [a0, 0, z0, a1, t, z1] : w === 'F' ? [a0, N - t, z0, a1, N, z1] : w === 'L' ? [0, a0, z0, t, a1, z1] : [N - t, a0, z0, N, a1, z1];
  const wallTri = (wall, a0, a1, zt, zb, N, color) => {
    const sh = new THREE.Shape(); sh.moveTo(a0, zt); sh.lineTo(a1, zt); sh.lineTo((a0 + a1) / 2, zb); sh.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: col(color), side: THREE.DoubleSide }));
    // ShapeGeometry lives in (a, z): lay it on the wall with the same frame as wallPanel
    const [x, y, z] = wallPt(wall, 0, 0, N, .04); m.position.set(x, y, z);
    m.rotation.y = wall === 'B' ? 0 : wall === 'F' ? Math.PI : wall === 'L' ? Math.PI / 2 : -Math.PI / 2;
    if (wall === 'F' || wall === 'L') { m.scale.x = -1; }
    return m;
  };
  function addParts(grp, parts) {
    for (const p of parts) {
      if (p.t === 'b') { const bx = box(p.x0, p.y0, p.z0, p.x1, p.y1, p.z1, p.c, p.op, false); bx.userData.id = p.id; grp.add(bx); continue; }
      if (p.t === 'm') { const g = new THREE.Group(); if (MODELS[p.m]) MODELS[p.m](g); const k = Math.min(p.w, p.d); g.scale.setScalar(k * (p.m === 'xmas' ? 1.05 : 1)); g.position.set(p.cx, p.z || 0, p.cy); g.rotation.y = -(p.r || 0) * Math.PI / 2; g.userData.id = p.id; g.userData.baseY = 0; grp.add(g); continue; }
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
    grp.add(box(-.2, -.2, -.45, N + .2, N + .2, 0, '#8a6444', 1, 0, new THREE.MeshLambertMaterial({ map: walnut })));
    const top = new THREE.Mesh(new THREE.PlaneGeometry(N, N), new THREE.MeshLambertMaterial({ map: S.floor.pat === 'wood' ? fileTex('floor-wood.png', N / 3, N / 3) : floorTex(S.floor, N) })); top.receiveShadow = true; top.rotation.x = -Math.PI / 2; top.position.set(N / 2, .003, N / 2); grp.add(top);
    // four walls: each is a group, shown only when the camera is in front of it (the near ones are cut away like the picture room)
    for (const w of ['B', 'L', 'R', 'F']) {
      const g = new THREE.Group();
      const len = N;
      const sl = wallPanel(w, 0, len, 0, WH, N, S.wall.base, 0.001, S.wall.base.toLowerCase() === '#fbf1dc' ? fileTex('wallpaper-cream.png', len / 3, WH / 3) : wallTex(S.wall, len)); sl.receiveShadow = true; g.add(sl);
      const wm = () => new THREE.MeshLambertMaterial({ map: walnut });
      const cap = w === 'B' ? box(-.2, -.2, -.45, N + .2, 0, WH + .06, 0, 1, 0, wm()) : w === 'L' ? box(-.2, 0, -.45, 0, N + .2, WH + .06, 0, 1, 0, wm()) : w === 'F' ? box(-.2, N, -.45, N + .2, N + .2, WH + .06, 0, 1, 0, wm()) : box(N, -.2, -.45, N + .2, N + .2, WH + .06, 0, 1, 0, wm());
      cap.userData.cap = true; g.add(cap);
      walls[w] = g; grp.add(g);
    }
    for (const f of S.features) {
      const g = walls[f.wall]; if (!g) continue;
      const frame = f.t === 'win' ? '#ffffff' : f.t === 'door' ? '#b4743c' : '#cfa86e';
      const fr = wallPanel(f.wall, f.a0 - .06, f.a1 + .06, f.z0 - .06, f.z1 + .06, N, frame, .012), op = wallPanel(f.wall, f.a0, f.a1, f.z0, f.z1, N, f.t === 'win' ? '#aee0fa' : f.t === 'door' ? '#d9955a' : '#e8c88e', .02);
      if (f.t === 'up' || f.t === 'down') fr.userData.stairs = op.userData.stairs = f.t === 'up' ? 2 : 1; // tapping the stairs changes the floor
      g.add(fr); g.add(op);
      if (f.t === 'win') { g.add(wallPanel(f.wall, (f.a0 + f.a1) / 2 - .02, (f.a0 + f.a1) / 2 + .02, f.z0, f.z1, N, '#ffffff', .03)); g.add(wallPanel(f.wall, f.a0, f.a1, (f.z0 + f.z1) / 2 - .02, (f.z0 + f.z1) / 2 + .02, N, '#ffffff', .03)); }
    }
    // ---- decorations (the picture room's trimmings, redone in the warm diorama way) ----
    const lv = S.lv || 1, warm = '#ffd98a';
    const strip = (w, g) => { // a soft light strip along the top of the wall + its glow on the wall
      const [x0, y0, z0] = wallPt(w, 0, WH - .1, N, .05), [x1, y1] = wallPt(w, N, WH - .1, N, .05);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(N, .5), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: .95 }));
      const [cx, cy, cz] = wallPt(w, N / 2, WH - .25, N, .045); m.position.set(cx, cy, cz); m.rotation.y = w === 'B' ? 0 : w === 'F' ? Math.PI : w === 'L' ? Math.PI / 2 : -Math.PI / 2; g.add(m);
    };
    const skirt = (w, g) => { const t = .09, h = .22, a = wallBox(w, 0, N, 0, h, t, N); g.add(box(a[0], a[1], a[2], a[3], a[4], a[5], '#8a6444', 1, 0, new THREE.MeshLambertMaterial({ map: walnut }))); };
    const sign = (w, g) => { // the LV plaque stands on top of the wall's frame, so it can never cover a picture or a window (render shows only one)
      const z0 = WH + .1, z1 = WH + .5, hw = .55, s = new THREE.Group();
      s.add(wallPanel(w, N / 2 - hw - .05, N / 2 + hw + .05, z0 - .04, z1 + .04, N, '#8a6444', -.08)); s.add(wallPanel(w, N / 2 - hw, N / 2 + hw, z0, z1, N, '#fff', -.07, signTex(lv)));
      g.add(s); g.userData.sign = s;
    };
    const flags = (w, g) => { for (let a = .2, i = 0; a + .4 <= N; a += .5, i++) g.add(wallTri(w, a, a + .4, WH - .12, WH - .5, N, [ '#f06a6a', '#ffd166', '#6ab7f0', '#7bd389', '#f5a3c7' ][i % 5])); };
    const spark = g => { for (const [a, z] of [[.8, WH - .7], [N - .9, WH - .8], [N * .5, WH - 1.0]]) { const [x, y, z3] = wallPt(w2(g), a, z, N, .06); const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTex('\u2728'), transparent: true })); sp.scale.set(.42, .42, 1); sp.position.set(x, y, z3); g.add(sp); } };
    const w2 = g => g.userData.wall;
    for (const w of ['B', 'L', 'R', 'F']) {
      const g = walls[w]; g.userData.wall = w;
      strip(w, g); skirt(w, g); sign(w, g);
      if (lv >= 9) flags(w, g);
      if (lv >= 10) spark(g);
    }
    for (const f of S.features) { // windows get curtains and a sill
      const g = walls[f.wall]; if (!g || f.t !== 'win') continue;
      const cw = .26, cu = '#f4b6c2';
      g.add(wallPanel(f.wall, f.a0 - .06 - cw, f.a0 - .06, f.z0 - .1, f.z1 + .16, N, cu, .05)); g.add(wallPanel(f.wall, f.a1 + .06, f.a1 + .06 + cw, f.z0 - .1, f.z1 + .16, N, cu, .05));
      g.add(wallPanel(f.wall, f.a0 - .06 - cw, f.a1 + .06 + cw, f.z1 + .08, f.z1 + .16, N, '#8a6444', .055));
      const a = wallBox(f.wall, f.a0 - .12, f.a1 + .12, f.z0 - .1, f.z0 - .02, .14, N); g.add(box(a[0], a[1], a[2], a[3], a[4], a[5], '#fff', 1, 0, new THREE.MeshLambertMaterial({ color: 0xfff6e8 })));
    }
    for (const q of S.wallArt) {
      const g = walls[q.wall]; if (!g) continue;
      const t = q.img ? imgTex(q.img) : null;
      const wp = wallPanel(q.wall, q.a, q.a + q.w, q.z, q.z + q.h, N, q.color || '#d6dbe2', .035, t); wp.userData.id = q.id; wp.userData.baseY = wp.position.y; g.add(wp);
    }
    addParts(grp, S.parts);
    for (const l of S.lights || []) { const p = new THREE.PointLight(0xffd98a, 6, 4, 1.6); p.position.set(l.x, l.z + .25, l.y); grp.add(p); const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTex('\u2728'), transparent: true, depthWrite: false })); h.scale.set(.5, .5, 1); h.position.set(l.x, l.z + .3, l.y); grp.add(h); }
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
  const lam = (c, o) => new THREE.MeshLambertMaterial(Object.assign({ color: col(c) }, o || {}));
  const mesh = (geo, c, x, y, z, o) => { const m = new THREE.Mesh(geo, lam(c, o)); m.position.set(x || 0, y || 0, z || 0); m.castShadow = m.receiveShadow = true; return m; };
  const ball = (r, c, x, y, z, sx, sy, sz) => { const m = mesh(new THREE.SphereGeometry(r, 24, 18), c, x, y, z); m.scale.set(sx || 1, sy || 1, sz || 1); return m; };
  const cyl = (rt, rb, h, c, x, y, z, seg, open) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 24, 1, !!open), c, x, y, z, open ? { side: THREE.DoubleSide } : null);
  const ring = (R, r, c, x, y, z) => mesh(new THREE.TorusGeometry(R, r, 10, 32), c, x, y, z);
  const tube = (a, b, r, c) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), c); m.position.copy(A).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return m; };
  // ---- しまちゃん as a 3D doll (front = +z, stands on y = 0, about 1 unit tall before scaling)
  function makeDoll(st) {
    const root = new THREE.Group(), body = new THREE.Group(), P = { root, body, eyes: [], wings: [], tail: null };
    root.add(body);
    if (st === 0) {
      body.add(ball(.34, '#fff6e6', 0, .43, 0, 1, 1.28, 1));
      for (const [x, y, z, c] of [[-.17, .58, .25, '#cdb9ea'], [.2, .36, .27, '#cdb9ea'], [.06, .72, .22, '#e7c9a6'], [-.22, .3, .24, '#e7c9a6'], [.26, .6, -.15, '#cdb9ea'], [-.25, .55, -.18, '#cdb9ea']]) body.add(ball(.045, c, x, y, z));
      return P;
    }
    const r = [0, .3, .36, .39, .41][st], cy = r * .98, white = '#fffdf8', ink = '#2b2735';
    const torso = ball(r, white, 0, cy, 0, 1.06, .98, 1); torso.material.emissive = col('#2c2a28'); body.add(torso); // a lift so she stays white under the warm light
    body.add(ball(r * .62, '#f8f0e0', 0, cy - r * .34, r * .46, 1, .8, .9));
    // a point on the front of the body, a little proud of the surface
    const on = (ax, ay, lift) => { const x = ax * r, y = ay * r, z = Math.sqrt(Math.max(0, 1 - (ax / 1.06) ** 2 - (ay / .98) ** 2)) * r; return [x, cy + y, z + (lift || 0)]; };
    const er = r * (st === 1 ? .16 : .14);
    for (const sx of [-1, 1]) {
      const e = new THREE.Group(); e.position.set(...on(sx * .38, .08, 0)); e.add(ball(er, st === 4 ? '#6a3fd0' : ink, 0, 0, 0, 1, 1.1, .7)); e.add(ball(er * .34, '#ffffff', er * .34, er * .42, er * .68)); body.add(e); P.eyes.push(e);
      body.add(ball(r * .12, '#ffb3c6', ...on(sx * .62, -.2, -.012), 1, .7, .45));
      const w = new THREE.Group(); w.position.set(sx * r * .98, cy + r * .1, 0); w.add(ball(r * .34, '#f1ebdf', sx * r * .05, -r * .22, 0, .45, 1.15, .85)); if (st >= 2) w.add(ball(r * .14, '#b4ac9f', sx * r * .09, -r * .55, -r * .06, .5, 1.1, 1)); body.add(w); P.wings.push({ g: w, s: sx });
      body.add(ball(r * .13, '#f0a860', sx * r * .3, .02, r * .42, 1, .45, 1.4));
      if (st >= 2) { const br = mesh(new THREE.TorusGeometry(r * .13, r * .022, 8, 20, Math.PI * .7), ink, ...on(sx * .4, .34, .014)); br.rotation.set(-.25, sx * .35, Math.PI * .15); body.add(br); } // soft raised arcs (a flat bar looked stern)
    }
    const beak = mesh(new THREE.ConeGeometry(r * .09, r * .15, 14), ink, ...on(0, -.13, r * .03)); beak.rotation.x = Math.PI / 2; body.add(beak); P.beak = beak;
    const tl = r * (.6 + st * .1), tail = new THREE.Group(); tail.position.set(0, cy - r * .3, -r * .85);
    tail.add(ball(tl / 2, white, 0, 0, -tl / 2, .42, .26, 1)); tail.add(ball(tl * .32, ink, 0, -.03, -tl * .66, .34, .18, 1)); tail.rotation.x = .38; body.add(tail); P.tail = tail;
    if (st === 1) for (const [x, rz] of [[-.07, .35], [0, 0], [.08, -.4]]) { const t = mesh(new THREE.ConeGeometry(.025, .16, 8), '#ecd9ae', x * r * 3, cy + r * 1.02, 0); t.rotation.z = rz; body.add(t); }
    if (st === 3) { const sc = ring(r * .86, r * .11, '#e8645a', 0, cy - r * .52, 0); sc.rotation.x = Math.PI / 2 - .08; sc.scale.set(1.06, 1, 1); body.add(sc); const end = mesh(new THREE.BoxGeometry(r * .24, r * .42, r * .09), '#e8645a', r * .34, cy - r * .74, r * .76); end.rotation.z = .25; body.add(end); }
    if (st === 4) {
      const cape = mesh(new THREE.CylinderGeometry(r * .8, r * 1.18, r * 1.15, 28, 1, true, Math.PI * .55, Math.PI * .9), '#5b3fa0', 0, cy - r * .32, -r * .08, { side: THREE.DoubleSide }); body.add(cape);
      const crown = new THREE.Group(); crown.position.set(0, cy + r * .93, 0); crown.add(cyl(r * .34, r * .3, r * .2, '#f6c640', 0, r * .08, 0, 20, true));
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; crown.add(mesh(new THREE.ConeGeometry(r * .09, r * .24, 10), '#f6c640', Math.sin(a) * r * .32, r * .28, Math.cos(a) * r * .32)); }
      crown.add(ball(r * .065, '#ff6f91', 0, r * .09, r * .34)); body.add(crown);
    }
    return P;
  }
  let pet = null, petObj = null;
  const blobTex = canvasTex(64, 64, (g, W, H) => { const r = g.createRadialGradient(W / 2, H / 2, 2, W / 2, H / 2, W / 2); r.addColorStop(0, 'rgba(58,42,32,.55)'); r.addColorStop(1, 'rgba(58,42,32,0)'); g.fillStyle = r; g.fillRect(0, 0, W, H); });
  let camYaw = Math.PI / 4;
  // ---- her bath (care screen): a tub around the doll, foam, a shower and a towel. P.bath = seconds since she was asked in.
  let bathObj = null;
  function makeBath(st, h) {
    const g = new THREE.Group(), top = [.86, .59, .71, .76, .8][st] * h * .92, water = .08 + top * .4, rim = water + .09, R = Math.max(.5, top * .72);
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
    const B = bathObj, IN = 1.3, sit = .08;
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
    world.traverse(o => { if (o.name !== 'swing') return; const on = R && R.kind === 'swing' && o.parent.userData.id === R.id, q = on ? ridePose('swing', Math.max(0, (performance.now() - R.t0) / 1000 - .5), R.v || 0, swingAmp(R), swingLand(R)) : null; o.rotation.x = q ? -q.swing : 0; o.rotation.y = q ? q.twist : 0; });
  }
  function applyPet() {
    moveSwing();
    if (!pet) return;
    if (!petObj || petObj.stage !== pet.stage + (pet.dirty ? 'd' : '')) {
      if (petObj) { dispose(petObj.doll.root); petGrp.remove(petObj.doll.root); petGrp.remove(petObj.bl); }
      const doll = makeDoll(pet.stage); doll.root.userData.id = '__shima';
      if (pet.dirty) for (const [x, y, z] of [[-.22, .28, .29], [.24, .46, .25], [.08, .17, .31]]) doll.body.add(ball(.055, '#9b7a52', x, y, z, 1.3, .8, .5)); // smudges until her bath
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); bl.rotation.x = -Math.PI / 2;
      petGrp.add(doll.root); petGrp.add(bl); petObj = { stage: pet.stage + (pet.dirty ? 'd' : ''), doll, bl, yaw: camYaw };
    }
    const t = performance.now() / 1000, P = pet, D = petObj.doll, h = P.h || 1.2; let off = 0, rx = 0, rz = 0, sy = 1, flap = 0;
    if (P.anim === 'walk') { off = Math.abs(Math.sin(t * 10)) * .05; rz = Math.sin(t * 10) * .07; }
    else if (P.anim === 'hop') { off = Math.abs(Math.sin(t * 6)) * .32; flap = Math.abs(Math.sin(t * 18)) * 1.1; }
    else if (P.anim === 'peck') rx = Math.max(0, Math.sin(t * 9)) * .45;
    else if (P.anim === 'roll') rz = Math.sin(t * 5) * .42;
    else if (P.anim === 'rub') { flap = -.45 - Math.sin(t * 8) * .25; rx = .14; } // hungry: she rubs her tummy
    else if (P.anim === 'sleep') sy = .9 + Math.sin(t * 2) * .03;
    // walking: she faces where she goes; otherwise she turns to whoever is looking
    const want = P.anim === 'walk' ? Math.atan2(P.hx, P.hy) : camYaw, diff = Math.atan2(Math.sin(want - petObj.yaw), Math.cos(want - petObj.yaw)); petObj.yaw += diff * .35;
    let px = P.x, py = P.y, pz = P.z || 0, size = h, spin = 0, flip = 0, shut = false;
    if (P.anim === 'bath' && P.bath !== null && P.bath !== undefined) { const q = bathPose(P, h); px += Math.sin(camYaw) * q.ahead; py += Math.cos(camYaw) * q.ahead; pz = q.y; rz = q.tilt; flap = q.flap; }
    else if (P.anim === 'ride' && P.ride) {
      const q = rideAt(P); px = q.x; py = q.y; pz = q.z; rx = q.lean; flip = q.flip; rz = q.tilt; sy = q.squash; shut = q.shut; flap = q.flap; spin = q.spin; size = h * (1 - .28 * q.k); // a little smaller so she fits on it
      if (q.face) petObj.yaw = Math.atan2(q.face[0], q.face[1]);
    }
    D.root.position.set(px, pz + (P.anim === 'bath' || P.anim === 'ride' ? 0 : off), py); D.root.rotation.y = petObj.yaw + spin; D.root.scale.setScalar(size * .92);
    // a tumble turns about her middle, not her feet
    const mid = [.43, .29, .35, .38, .4][P.stage];
    D.body.rotation.set(rx + flip, 0, rz); D.body.scale.set(1, sy, 1); D.body.position.set(0, mid * (Math.cos(rx) - Math.cos(rx + flip)), mid * (Math.sin(rx) - Math.sin(rx + flip)));
    const blink = (t % 4.3) < .13; D.eyes.forEach(e => { e.scale.y = P.asleep || shut ? .14 : blink ? .2 : 1; });
    D.wings.forEach(w => { w.g.rotation.z = w.s * (.12 + flap); });
    if (D.tail) D.tail.rotation.y = Math.sin(t * (P.anim === 'walk' ? 12 : 2.4)) * .22;
    petObj.bl.scale.set(h * .8 * (1 - off * .8), h * .8 * (1 - off * .8), 1); petObj.bl.position.set(px, (P.z || 0) + .015, py); petObj.bl.visible = P.anim !== 'bath' && !(P.anim === 'ride' && P.ride);
  }
  // ---- the five things that are only pictures in the flat room, built in 3D (local space: centred on their tiles, y up, 1 = one tile)
  const MODELS = {
    sh_tramp(g) {
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.add(tube([Math.sin(a) * .34, 0, Math.cos(a) * .34], [Math.sin(a) * .38, .18, Math.cos(a) * .38], .03, '#b9c2cc')); }
      const rim = ring(.4, .055, '#5fc8ee', 0, .2, 0); rim.rotation.x = Math.PI / 2; g.add(rim); g.add(cyl(.37, .37, .025, '#3d4357', 0, .2, 0, 32)); g.add(cyl(.11, .11, .005, '#ffd166', 0, .216, 0, 5));
    },
    sh_swing(g) {
      for (const x of [-.46, .46]) { g.add(tube([x, 0, -.34], [x, 1.55, 0], .035, '#6fd3b6')); g.add(tube([x, 0, .34], [x, 1.55, 0], .035, '#6fd3b6')); g.add(ball(.05, '#6fd3b6', x, 1.55, 0)); }
      g.add(tube([-.48, 1.55, 0], [.48, 1.55, 0], .04, '#6fd3b6'));
      const sw = new THREE.Group(); sw.name = 'swing'; sw.position.y = 1.55; g.add(sw);
      for (const x of [-.25, .25]) sw.add(tube([x, 0, 0], [x, -1.2, 0], .012, '#b9a58c'));
      sw.add(mesh(new THREE.BoxGeometry(.58, .07, .28), '#ff8fb8', 0, -1.22, 0));
    },
    sh_slide(g) {
      for (const z of [-.2, .2]) { g.add(tube([-.95, 0, z], [-.72, .72, z], .03, '#b79cf0')); g.add(tube([-.45, 0, z], [-.45, .66, z], .035, '#b79cf0')); g.add(tube([-.74, .72, z], [-.74, .98, z], .025, '#b79cf0')); g.add(tube([-.74, .98, z], [-.3, .92, z], .025, '#b79cf0')); g.add(tube([-.3, .7, z], [-.3, .92, z], .025, '#b79cf0')); }
      for (const k of [.28, .56]) g.add(tube([-.95 + .23 * k / .72 * 1, k, -.2], [-.95 + .23 * k / .72 * 1, k, .2], .025, '#b79cf0'));
      g.add(mesh(new THREE.BoxGeometry(.52, .07, .5), '#ffe27a', -.5, .66, 0));
      const chute = new THREE.Group(); chute.position.set(.33, .39, 0); chute.rotation.z = Math.atan2(-.56, 1.16); g.add(chute);
      chute.add(mesh(new THREE.BoxGeometry(1.29, .05, .38), '#ff8fb8')); for (const z of [-.2, .2]) chute.add(mesh(new THREE.BoxGeometry(1.29, .11, .045), '#ff6f9f', 0, .045, z));
      g.add(tube([.55, 0, 0], [.55, .24, 0], .035, '#b79cf0'));
    },
    crown(g) {
      g.add(box(-.3, -.3, 0, .3, .3, .16, '#d9566a'));
      g.add(cyl(.25, .22, .17, '#f6c640', 0, .26, 0, 32, true)); const base = ring(.225, .025, '#e0a824', 0, .18, 0); base.rotation.x = Math.PI / 2; g.add(base);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.add(mesh(new THREE.ConeGeometry(.065, .18, 10), '#f6c640', Math.sin(a) * .235, .43, Math.cos(a) * .235)); g.add(ball(.032, '#fff1b0', Math.sin(a) * .235, .53, Math.cos(a) * .235)); g.add(ball(.035, i % 2 ? '#6ab7f0' : '#ff6f91', Math.sin(a + .52) * .245, .27, Math.cos(a + .52) * .245)); }
    },
    fountain(g) {
      const stone = '#efe3cf', water = '#9ad8ee';
      g.add(cyl(.46, .5, .2, stone, 0, .1, 0, 32)); const rim = ring(.43, .05, '#f7eee0', 0, .21, 0); rim.rotation.x = Math.PI / 2; g.add(rim); g.add(cyl(.4, .4, .02, water, 0, .215, 0, 32));
      g.add(cyl(.09, .13, .42, stone, 0, .42, 0)); g.add(cyl(.27, .12, .12, stone, 0, .66, 0, 32)); g.add(cyl(.23, .23, .02, water, 0, .725, 0, 32)); g.add(cyl(.04, .06, .18, stone, 0, .8, 0)); g.add(ball(.075, '#bfe9f7', 0, .93, 0));
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; for (const [rr, y, sz] of [[.13, .9, .032], [.24, .76, .03], [.31, .54, .034], [.34, .32, .03]]) g.add(ball(sz, '#bfe9f7', Math.sin(a) * rr, y, Math.cos(a) * rr, 1, 1.5, 1)); }
    },
    xmas(g) {
      g.add(cyl(.18, .14, .2, '#c9785a', 0, .1, 0)); g.add(cyl(.06, .08, .16, '#7a5236', 0, .26, 0));
      for (const [r, h, y] of [[.44, .5, .55], [.35, .44, .83], [.25, .38, 1.09]]) g.add(mesh(new THREE.ConeGeometry(r, h, 24), '#4f9a63', 0, y, 0));
      const star = mesh(new THREE.OctahedronGeometry(.11), '#ffd24a', 0, 1.34, 0, { emissive: col('#7a5a00') }); star.scale.z = .5; g.add(star);
      const cs = ['#ff6f91', '#ffd166', '#6ab7f0', '#ffffff'];
      [[.36, .38, 5], [.27, .68, 5], [.19, .95, 4]].forEach(([r, y, n], k) => { for (let i = 0; i < n; i++) { const a = (i + k * .5) / n * Math.PI * 2; g.add(ball(.045, cs[(i + k) % 4], Math.sin(a) * r, y, Math.cos(a) * r)); } });
    },
    guitar(g) {
      const q = new THREE.Group(); q.rotation.x = -.16; q.rotation.y = Math.PI / 4; g.add(q);
      const disc = (r, y, c, t, z) => { const m = cyl(r, r, t, c, 0, y, z || 0, 32); m.rotation.x = Math.PI / 2; q.add(m); };
      disc(.24, .27, '#e8914a', .12); disc(.17, .53, '#e8914a', .12); disc(.075, .4, '#4a3426', .02, .062);
      q.add(mesh(new THREE.BoxGeometry(.16, .045, .03), '#4a3426', 0, .22, .075)); q.add(mesh(new THREE.BoxGeometry(.085, .58, .05), '#8a5a36', 0, .94, .02)); q.add(mesh(new THREE.BoxGeometry(.14, .17, .06), '#6b4428', 0, 1.3, .02));
      for (const x of [-.022, 0, .022]) q.add(mesh(new THREE.BoxGeometry(.005, 1.05, .005), '#f4ead8', x, .74, .09));
      for (const sx of [-1, 1]) for (const y of [1.26, 1.34]) q.add(ball(.024, '#d8d8d8', sx * .09, y, .02));
      g.add(box(-.22, -.16, 0, .22, .16, .05, '#8a6444'));
    },
    bike(g) {
      const frame = '#6fc7c0', y = .25, dark = '#4a4550';
      for (const x of [-.29, .29]) { g.add(ring(.2, .035, dark, x, y, 0)); g.add(ball(.04, '#d8d8d8', x, y, 0)); for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI; g.add(tube([x - Math.cos(a) * .18, y - Math.sin(a) * .18, 0], [x + Math.cos(a) * .18, y + Math.sin(a) * .18, 0], .006, '#d8d8d8')); } }
      const R = [-.29, y, 0], C = [-.02, y, 0], S = [-.11, .52, 0], H = [.19, .5, 0], F = [.29, y, 0];
      for (const [a, b] of [[R, C], [R, S], [C, S], [S, H], [C, H], [H, F]]) g.add(tube(a, b, .025, frame));
      g.add(tube(S, [-.12, .6, 0], .018, dark)); g.add(ball(.07, '#e8645a', -.12, .62, 0, 1.5, .5, .9));
      g.add(tube(H, [.16, .66, 0], .018, frame)); g.add(tube([.16, .66, -.14], [.16, .66, .14], .018, dark)); g.add(ball(.032, '#e8645a', .16, .66, -.15)); g.add(ball(.032, '#e8645a', .16, .66, .15));
    }
  };
  function setPet(P) { pet = P; petGrp.visible = !!P; applyPet(); draw(); }
  let lastTh = 0, lastSnap = null;
  function draw() { if (lastSnap) render(lastSnap, lastTh); }
  function render(S, th) {
    lastSnap = S; lastTh = th;
    const r = canvas.getBoundingClientRect(), w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
    if (size[0] !== w || size[1] !== h) { size = [w, h]; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    const s = JSON.stringify([S.N, S.lv, S.wall, S.floor, S.features, S.wallArt, S.parts, S.lights]);
    if (s !== sig) { if (world) { scene.remove(world); dispose(world); } world = build(S); scene.add(world); sig = s; }
    // the app's angle th (0 = the original view, +th turns the room the same way as the picture room)
    const N = S.N, c = new THREE.Vector3(N / 2, S.WH * .3, N / 2), az = (45 - th) * Math.PI / 180, el = 33 * Math.PI / 180, dist = fitDist(N, WHs(S), camera.aspect) / zoom;
    camera.position.set(c.x + Math.cos(el) * Math.sin(az) * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(el) * Math.cos(az) * dist);
    camera.lookAt(c);
    camYaw = az;
    sun.position.set(N / 2 - 3.5, N * 1.6 + 4, N / 2 + 3); sun.target.position.set(N / 2, 0, N / 2); const sc = sun.shadow.camera, ex = N * .9 + 1; sc.left = -ex; sc.right = ex; sc.top = ex; sc.bottom = -ex; sc.near = .5; sc.far = N * 4 + 20; sc.updateProjectionMatrix();
    const to = new THREE.Vector3(Math.sin(az), 0, Math.cos(az)); // horizontal direction from the room to the camera
    const inward = { B: [0, 1], F: [0, -1], L: [1, 0], R: [-1, 0] };
    for (const [k, g] of Object.entries(world.userData.walls)) { const n = inward[k]; g.visible = (n[0] * to.x + n[1] * to.z) > .02; }
    { // one plaque: the back wall that is leftmost on screen (the zoom buttons are at the top right)
      camera.updateMatrixWorld(); let best = null, bx = 9;
      for (const [k, g] of Object.entries(world.userData.walls)) { if (!g.userData.sign) continue; g.userData.sign.visible = false; if (!g.visible) continue; const [x, y, z] = k === 'B' ? [N / 2, S.WH, 0] : k === 'F' ? [N / 2, S.WH, N] : k === 'L' ? [0, S.WH, N / 2] : [N, S.WH, N / 2], px = new THREE.Vector3(x, y, z).project(camera).x; if (px < bx) { bx = px; best = g; } }
      if (best) best.userData.sign.visible = true;
    }
    applyPet();
    overlay(S);
    renderer.render(scene, camera);
    if (opts.onDraw) opts.onDraw(canvas);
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
  function wallAt(cx, cy, names) { // the nearer of these walls under the finger (beyond its ends counts too, so dragging never gets stuck)
    if (!world) return null;
    const N = world.userData.N, R = rayAt(cx, cy), P = { B: [[0, 0, 1], 0], F: [[0, 0, -1], N], L: [[1, 0, 0], 0], R: [[-1, 0, 0], N] };
    let best = null;
    for (const w of names) { const p = R.intersectPlane(new THREE.Plane(new THREE.Vector3(...P[w][0]), P[w][1]), new THREE.Vector3()); if (!p) continue; const a = w === 'B' || w === 'F' ? p.x : p.z, out = Math.max(0, -a, a - N), dist = p.distanceTo(R.origin) + out * 100; if (!best || dist < best.dist) best = { wall: w, a, dist }; }
    return best;
  }
  // a small picture of one thing on its own, for the shop
  async function thumb(spec) {
    const keys = spec.pet !== undefined ? [] : spec.wall ? [spec.wall.img] : spec.parts.filter(p => p.t === 'i').map(p => p.em);
    for (const k of keys) if (k && imgs[k]) { const t = imgTex(k); for (let i = 0; i < 100 && !(t.image && t.image.complete); i++) await new Promise(res => setTimeout(res, 20)); }
    const sc = new THREE.Scene(), g = new THREE.Group(); sc.add(g); sc.add(new THREE.HemisphereLight(0xfff4e4, 0xe8cdb4, 1.9)); const d = new THREE.DirectionalLight(0xffe9c8, 1); d.position.set(-3, 6, 4); sc.add(d);
    if (spec.wall) { const W = spec.wall, t = W.img ? imgTex(W.img) : null; g.add(wallPanel('B', 0, W.w, 0, W.h, 1, W.color, 0, t)); }
    else if (spec.pet !== undefined) g.add(makeDoll(spec.pet).root);
    else addParts(g, spec.parts);
    const bb = new THREE.Box3().setFromObject(g), c = bb.getCenter(new THREE.Vector3()), rad = bb.getSize(new THREE.Vector3()).length() / 2;
    const cam = new THREE.PerspectiveCamera(28, 200 / 170, .1, 200), az = (spec.turn || 0) + (spec.wall ? 0 : spec.pet !== undefined ? .35 : Math.PI / 4), el = spec.wall ? 0 : (spec.pet !== undefined ? 10 : 28) * Math.PI / 180, dist = rad / Math.sin(14 * Math.PI / 180) * (spec.pet !== undefined ? .7 : .92);
    cam.position.set(c.x + Math.cos(el) * Math.sin(az) * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(el) * Math.cos(az) * dist); cam.lookAt(c);
    renderer.setSize(200 * (spec.size || 1), 170 * (spec.size || 1), false); renderer.render(sc, cam); const url = canvas.toDataURL(); size = [0, 0];
    g.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    return url;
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
  // ---- reaction: the item hops, a pop emoji floats up, a speech bubble shows (the picture room's own ones are hidden)
  function react(id, anim, say, pop) {
    if (!world) return;
    const objs = []; world.traverse(o => { if (o.userData.id === id) objs.push(o); }); petGrp.traverse(o => { if (o.userData.id === id) objs.push(o); });
    if (!objs.length) return;
    const bb = new THREE.Box3(); objs.forEach(o => bb.expandByObject(o));
    const v = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2).project(camera);
    const r = canvas.getBoundingClientRect(), x = (v.x + 1) / 2 * r.width, y = (1 - v.y) / 2 * r.height;
    const t0 = performance.now(), D = anim === 'drop' ? 900 : anim === 'shake' ? 420 : 480;
    const lift = k => anim === 'drop' ? (k < .65 ? 2.2 * (1 - (k / .65) ** 2) : Math.sin((k - .65) / .35 * Math.PI) * .18) : Math.sin(k * Math.PI) * .35;
    (function step(now) {
      const k = Math.min(1, (now - t0) / D);
      if (id !== '__shima') objs.forEach(o => { const b = o.userData.baseY || 0; o.position.y = b + (anim === 'shake' ? 0 : lift(k)); o.rotation.z = anim === 'shake' ? Math.sin(k * Math.PI * 6) * .06 * (1 - k) : o.rotation.z; });
      draw();
      if (k < 1) requestAnimationFrame(step); else if (id !== '__shima') objs.forEach(o => { o.position.y = o.userData.baseY || 0; if (anim === 'shake') o.rotation.z = 0; draw(); });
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
    }
  }
  return { render, canvas: wrap, pick, ground, wallAt, thumb, react, setZoom, setPet, get zoom() { return zoom; }, destroy() { if (world) dispose(world); renderer.dispose(); wrap.remove(); } };
}
