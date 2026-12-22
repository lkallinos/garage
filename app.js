(() => {
const TEXT = window.TEXT;
let G = null; // the garage, from model.js
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const LAYERS = ["roof", "walls", "doors", "trims", "floor", "ramps", "steel", "ground"];
const VIEWS = { v3d: [-0.62, -1, 0.42], front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], top: [0, -0.0005, 1] };
const FRAME_VIEW = ["v3d", "top", "front", "front", "front", "back", "v3d", "v3d", "v3d", "v3d"];
const FRAME_3D = { 0: [0.75, -1, 0.5], 6: [1, -0.62, 0.45], 7: [0.6, -1, 0.7], 8: [0.8, -1, 0.35] };
const HOLES = { innerPost: "holes2", jointBeam: "holes2", edgeJoist: "holes1" };

// ---------- state ----------
const store = { get() { try { return localStorage.getItem("garage-lang"); } catch { return null; } }, set(v) { try { localStorage.setItem("garage-lang", v); } catch { /* storage can be blocked */ } } };
const hash = location.hash.slice(1).split("/");
const S = {
  lang: hash.includes("el") ? 1 : hash.includes("en") ? 0 : store.get() === "el" ? 1 : store.get() === "en" ? 0 : /^el/.test(navigator.language) ? 1 : 0,
  mode: hash.includes("frame") ? "frame" : "garage",
  frame: Math.min(9, Math.max(0, Number(hash.find((h) => /^\d$/.test(h)) || 0))),
  view: "v3d", hidden: new Set(), removed: new Set(), dims: { garage: false, frame: true }, row: null, picked: null, label: null, back: null,
};
const t = (key, vars = {}) => (TEXT[key] ? TEXT[key][S.lang] : key).replace(/\{(\w+)\}/g, (_, k) => vars[k]);
const num = (v) => String(v).replace(".", S.lang ? "," : ".");
const cm = (mm) => num(Math.round(mm) / 10);
const big = (v) => v.toLocaleString(S.lang ? "el-GR" : "en-GB");
const sec = (s) => s.replaceAll("x", "×");
const valueOf = (d) => d.value ?? Math.round(Math.hypot(...d.a.map((v, i) => v - d.b[i])));
const pieceName = (p) => t("P_" + p.k);
const cutKey = (p) => [p.k, p.sec, p.len, p.saw].join("|");
const dimName = (k) => t(S.mode === "garage" && TEXT[k + "_g"] ? k + "_g" : TEXT[k + "_d"] ? k + "_d" : k);
const frameNote = (kg) => t("N" + S.frame, { kg });

// ---------- 3D ----------
let three = null;
function start3d() {
  const canvas = $("model"), ink = $("ink"), stage = $("stage");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const persp = new THREE.PerspectiveCamera(26, 1, 0.5, 200), ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  persp.up.set(0, 0, 1); ortho.up.set(0, 0, 1);
  const controls = new THREE.OrbitControls(persp, canvas);
  controls.minDistance = 1; controls.maxDistance = 60; controls.minZoom = 0.4; controls.maxZoom = 20;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a84, 1.9));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(9, -11, 15); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 5, far: 45 });
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.position.z = -0.124; ground.receiveShadow = true; scene.add(ground);

  const materials = {}, solid = (c) => materials[c] ??= new THREE.MeshLambertMaterial({ color: c, flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const marked = new THREE.MeshLambertMaterial({ color: "#ffe600", emissive: "#6b5f00", flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const ghost = new THREE.MeshBasicMaterial({ color: "#8e9aa3", transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  const line = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 }), ghostLine = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.16 });
  let pieces = [];
  function setModel() {
    for (const q of pieces) { scene.remove(q.mesh); q.mesh.geometry.dispose(); q.edges.geometry.dispose(); }
    const bytes = Uint8Array.from(atob(G.b), (c) => c.charCodeAt(0)).buffer;
    pieces = G.parts.map((p) => makePiece(p, bytes, G.unit / 1000));
  }
  function makePiece(p, bytes, scale) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Int16Array(bytes, ...p.v), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes, ...p.i), 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    const e = new THREE.BufferGeometry(); e.setAttribute("position", new THREE.BufferAttribute(new Int16Array(bytes, ...p.e), 3));
    const mesh = new THREE.Mesh(g, solid(p.c)), edges = new THREE.LineSegments(e, line);
    mesh.scale.setScalar(scale); mesh.castShadow = mesh.receiveShadow = true; mesh.add(edges); mesh.userData = p; scene.add(mesh);
    return { p, mesh, edges, box: new THREE.Box3(g.boundingBox.min.clone().multiplyScalar(scale), g.boundingBox.max.clone().multiplyScalar(scale)) };
  }

  let labels = []; // the numbers on the drawing: their boxes in pixels and their measurements
  let width = 1, height = 1, camera = persp, queued = false;
  const draw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); drawInk(); }); } };
  controls.addEventListener("change", draw);

  function resize() {
    width = Math.max(1, stage.clientWidth); height = Math.max(1, stage.clientHeight);
    const ratio = Math.min(devicePixelRatio || 1, 2);
    renderer.setPixelRatio(ratio); renderer.setSize(width, height, false);
    ink.width = width * ratio; ink.height = height * ratio; ink.getContext("2d").setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function shown(p) {
    if (S.removed.has(p.n)) return "";
    if (S.mode === "garage") return S.hidden.has(p.l) ? "" : "solid";
    if (!p.f) return "";
    const f = S.frame;
    if (f === 0) return chosenLength() && p.len !== chosenLength() ? "ghost" : "solid";
    if ((f === 4 || f === 5) && !p.n.startsWith("right_")) return "";
    if (f === 7) return p.n.startsWith("door_ramp") || p.n.startsWith("door_steel.ramp_lug") ? "solid" : "";
    if (p.f === f) return "solid";
    return (f === 6 || f === 8) && p.f < 7 ? "ghost" : "";
  }

  function update() {
    const css = getComputedStyle(document.documentElement);
    line.color.set(css.getPropertyValue("--edge").trim()); ghostLine.color.copy(line.color);
    sun.castShadow = S.mode === "garage"; ground.visible = S.mode === "garage";
    for (const q of pieces) {
      const how = shown(q.p), on = S.picked === q.p.n || (q.p.len && q.p.len === chosenLength()) || (S.row && S.row === cutKey(q.p)) || (S.row && S.row === "m12|" + q.p.k) || (S.mode === "frame" && S.frame === 8 && q.p.f === 8 && !S.row && !S.picked);
      q.mesh.visible = Boolean(how);
      q.mesh.material = on && how ? marked : how === "ghost" ? ghost : solid(q.p.c);
      q.edges.material = how === "ghost" && !on ? ghostLine : line;
      q.edges.visible = q.p.k !== "rampRib" || (S.mode === "frame" && S.frame === 7);
      q.mesh.renderOrder = how === "ghost" ? 1 : 0;
    }
    draw();
  }

  const currentDims = () => (S.dims[S.mode] && !chosenLength() ? G.dims[S.mode === "garage" ? "garage" : String(S.frame)] || [] : []);
  const inDrawing = (d) => !d.table || (S.row && S.row === "dim|" + d.k);

  function fit() {
    const flat = S.view !== "v3d", dir = new THREE.Vector3(...(S.mode === "frame" && !flat && FRAME_3D[S.frame] || VIEWS[S.view])).normalize();
    const pts = [];
    for (const q of pieces) if (q.mesh.visible) for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? q.box.max.x : q.box.min.x, i & 2 ? q.box.max.y : q.box.min.y, i & 4 ? q.box.max.z : q.box.min.z));
    for (const d of currentDims()) if (!d.table) pts.push(new THREE.Vector3(...d.a).divideScalar(1000), new THREE.Vector3(...d.b).divideScalar(1000));
    if (!pts.length) { draw(); return; }
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
    const span = (axis) => { let a = Infinity, b = -Infinity; for (const p of pts) { const v = p.dot(axis); a = Math.min(a, v); b = Math.max(b, v); } return [a, b]; };
    const [x0, x1] = span(right), [y0, y1] = span(up), [z0, z1] = span(dir);
    const target = right.clone().multiplyScalar((x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2).addScaledVector(dir, (z0 + z1) / 2);
    const zoomBox = $("zoom"), side = getComputedStyle(zoomBox).bottom === "8px" ? zoomBox.offsetWidth + 8 : 0;
    const padX = Math.max(0.5, 1 - (84 + side) / width), padY = Math.max(0.5, 1 - 60 / height), aspect = width / height;
    controls.enabled = true;
    if (flat) {
      const halfH = Math.max((y1 - y0) / 2 / padY, (x1 - x0) / 2 / padX / aspect);
      Object.assign(ortho, { left: -halfH * aspect, right: halfH * aspect, top: halfH, bottom: -halfH, zoom: 1 });
      camera = ortho; camera.position.copy(target).addScaledVector(dir, 40);
    } else {
      const tan = Math.tan((persp.fov * Math.PI) / 360); let dist = 1;
      // Each pass moves the target to the middle of the picture, then sets the distance that fits every point.
      for (let pass = 0; pass < 5; pass++) {
        dist = 1;
        for (const p of pts) { const r = p.clone().sub(target), z = r.dot(dir); dist = Math.max(dist, Math.abs(r.dot(up)) / tan / padY + z, Math.abs(r.dot(right)) / tan / aspect / padX + z); }
        const seen = [Infinity, -Infinity, Infinity, -Infinity];
        for (const p of pts) { const r = p.clone().sub(target), deep = dist - r.dot(dir), x = r.dot(right) / deep, y = r.dot(up) / deep; seen[0] = Math.min(seen[0], x); seen[1] = Math.max(seen[1], x); seen[2] = Math.min(seen[2], y); seen[3] = Math.max(seen[3], y); }
        if (pass < 4) target.addScaledVector(right, (seen[0] + seen[1]) / 2 * dist).addScaledVector(up, (seen[2] + seen[3]) / 2 * dist);
      }
      persp.aspect = aspect; camera = persp; camera.position.copy(target).addScaledVector(dir, dist);
    }
    camera.setViewOffset(width, height, side / 2, 0, width, height); controls.object = camera; controls.target.copy(target); controls.update(); draw();
  }

  // ---------- measurement lines, drawn in screen pixels over the model ----------
  function drawInk() {
    const c = ink.getContext("2d"), css = getComputedStyle(document.documentElement), color = (n) => css.getPropertyValue(n).trim();
    c.clearRect(0, 0, width, height);
    const px = (a) => { const v = new THREE.Vector3(a[0] / 1000, a[1] / 1000, a[2] / 1000).project(camera); return [(v.x + 1) * width / 2, (1 - v.y) * height / 2]; };
    labels = [];
    const taken = [], free = (b) => taken.every((o) => b[0] > o[2] || b[2] < o[0] || b[1] > o[3] || b[3] < o[1]);
    c.font = "600 13px Commissioner, Arial, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.lineCap = "round";
    const label = (text, x, y, fill, ink2, must) => {
      const w = c.measureText(text).width + 10, h = 19, b = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
      if (!must && !free(b)) return false;
      taken.push(b); c.fillStyle = fill; c.beginPath(); c.roundRect(b[0], b[1], w, h, 3); c.fill(); c.fillStyle = ink2; c.fillText(text, x, y + 0.5); return true;
    };
    const dims = currentDims().filter(inDrawing), on = (d) => S.row === "dim|" + d.k;
    const lines = dims.map((d) => { const a = px(d.a), b = px(d.b); return { d, a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; }).filter((q) => q.len > 6);
    lines.sort((p, q) => on(q.d) - on(p.d) || q.len - p.len);
    for (const { d, a, b, len } of lines) {
      const hot = on(d), nx = -(b[1] - a[1]) / len * 5, ny = (b[0] - a[0]) / len * 5;
      if (d.x) {
        c.strokeStyle = color("--soft"); c.globalAlpha = 0.6; c.lineWidth = 1; c.beginPath();
        for (const e of [d.a, d.b]) { const s = px(e), f = px(e.map((v, i) => v + d.x[i])); c.moveTo(...s); c.lineTo(...f); }
        c.stroke(); c.globalAlpha = 1;
      }
      const stroke = (style, w) => { c.strokeStyle = style; c.lineWidth = w; c.beginPath(); c.moveTo(...a); c.lineTo(...b); for (const e of [a, b]) { c.moveTo(e[0] - nx, e[1] - ny); c.lineTo(e[0] + nx, e[1] + ny); } c.stroke(); };
      if (hot) stroke(color("--mark"), 7);
      stroke(color("--ink"), 1.5);
    }
    if (S.mode === "frame" && S.frame === 8) for (const q of pieces) if (q.p.f === 8) {
      const v = q.box.getCenter(new THREE.Vector3()), [x, y] = px([v.x * 1000, v.y * 1000, v.z * 1000]);
      for (const [style, w] of [[color("--on-mark"), 5], [color("--mark"), 2.5]]) { c.strokeStyle = style; c.lineWidth = w; c.beginPath(); c.arc(x, y, 8, 0, 7); c.stroke(); }
    }
    for (const { d, a, b } of lines) for (const k of [0.5, 0.36, 0.64, 0.22, 0.78])
      if (label(S.mode === "garage" ? num(Math.round(valueOf(d) / 10)) : cm(valueOf(d)), a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, on(d) ? color("--mark") : color("--paper"), on(d) ? color("--on-mark") : color("--ink"))) { labels.push({ d, b: taken.at(-1) }); break; }
  }

  // ---------- pointer and keyboard ----------
  let down = null;
  // The number under the pointer, or the nearest one within 10 pixels.
  const labelAt = (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const away = ({ b }) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
    return labels.map((q) => [away(q), q.d]).filter((q) => q[0] <= 10).sort((p, q) => p[0] - q[0])[0]?.[1];
  };
  canvas.addEventListener("pointermove", (e) => { if (!e.buttons) canvas.style.cursor = labelAt(e) ? "pointer" : ""; });
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const label = labelAt(e); if (label) { pickLabel(label); return; }
    const r = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
    const hits = ray.intersectObjects(pieces.filter((q) => q.mesh.visible && q.mesh.material !== ghost).map((q) => q.mesh), false);
    pick(hits[0] ? hits[0].object.userData : null);
  });
  const zoom = (k) => {
    if (camera === ortho) { ortho.zoom = Math.min(20, Math.max(0.4, ortho.zoom * k)); ortho.updateProjectionMatrix(); }
    else { const v = camera.position.clone().sub(controls.target); camera.position.copy(controls.target).add(v.setLength(Math.min(60, Math.max(1, v.length() / k)))); }
    controls.update(); draw();
  };
  canvas.addEventListener("keydown", (e) => {
    const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (e.key === "+" || e.key === "=") zoom(1.25);
    else if (e.key === "-") zoom(0.8);
    else if (turn) {
      const s = new THREE.Spherical(), v = camera.position.clone().sub(controls.target);
      s.setFromVector3(new THREE.Vector3(v.x, v.z, -v.y)); s.theta += turn[0] * 0.15; s.phi = Math.min(Math.PI - 0.01, Math.max(0.01, s.phi - turn[1] * 0.12));
      const w = new THREE.Vector3().setFromSpherical(s); camera.position.copy(controls.target).add(new THREE.Vector3(w.x, -w.z, w.y)); controls.update(); draw();
    } else return;
    e.preventDefault();
  });

  new ResizeObserver(() => { resize(); if (G) fit(); }).observe(stage);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => G && update());
  new MutationObserver(() => G && update()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  document.fonts.ready.then(() => G && draw());
  resize();
  return { setModel, update, fit, draw, zoom, state: () => ({ visible: pieces.filter((q) => q.mesh.visible).map((q) => q.p.n), marked: pieces.filter((q) => q.mesh.visible && q.mesh.material === marked).map((q) => q.p.n), labels, camera, controls }) };
}

// ---------- plates for the laser shop, drawn flat ----------
function plateSheet() {
  const NS = "http://www.w3.org/2000/svg", sv = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  // part: "whole" for the full plate, "notch" for the hook at the high end of the ramp rib.
  const drawPlate = (p, part) => {
    const xs = p.o.map((q) => q[0]), ys = p.o.map((q) => q[1]), w = Math.max(...xs), h = Math.max(...ys), wide = p.k === "rampRib";
    const notch = part === "notch", u = notch ? 7 : Math.max(w, h * 1.4) / (wide ? 32 : 24), fs = u * 1.15, X = (x) => x, Y = (y) => h - y;
    const svg = sv("svg", { role: "img", "aria-label": pieceName(p) });
    // The notch drawing ends at x = 150, where the plate carries on.
    const outline = notch ? [[0, h], [150, h - (150 / w) * (h - 3.1)], [150, 0], ...p.o.slice(3)] : p.o;
    svg.append(sv("polygon", { class: "cutline", points: outline.map((q) => X(q[0]) + "," + Y(q[1])).join(" ") }));
    const box = [0, 0, notch ? 150 : w, h], grow = (x0, y0, x1, y1) => { box[0] = Math.min(box[0], x0); box[1] = Math.min(box[1], y0); box[2] = Math.max(box[2], x1); box[3] = Math.max(box[3], y1); };
    const text = (s, x, y, anchor = "middle") => { const e = sv("text", { x, y, "font-size": fs, "text-anchor": anchor }); e.textContent = s; svg.append(e); const n = s.length * fs * 0.6; grow(anchor === "middle" ? x - n / 2 : anchor === "end" ? x - n : x, y - fs, anchor === "middle" ? x + n / 2 : anchor === "end" ? x : x + n, y + fs * 0.3); };
    const tick = u * 0.4;
    // Level measurement at height y, or upright measurement at x. Coordinates run up from the lower left corner.
    const across = (a, b, y, above = false, away = 0) => { svg.append(sv("path", { class: "dim", d: `M${a} ${Y(y)}H${b}M${a} ${Y(y) - tick}v${2 * tick}M${b} ${Y(y) - tick}v${2 * tick}` })); text(num(Math.round((b - a) * 10) / 10), (a + b) / 2 + away, above ? Y(y) - u * 0.45 : Y(y) + fs * 1.15); };
    const upright = (a, b, x, side = "start") => { svg.append(sv("path", { class: "dim", d: `M${x} ${Y(a)}V${Y(b)}M${x - tick} ${Y(a)}h${2 * tick}M${x - tick} ${Y(b)}h${2 * tick}` })); text(num(Math.round((b - a) * 10) / 10), x + (side === "start" ? u * 0.6 : -u * 0.6), (Y(a) + Y(b)) / 2 + fs * 0.35, side); };
    if (p.hole) {
      const [x, y, d] = p.hole; svg.append(sv("circle", { class: "cutline hole", cx: x, cy: Y(y), r: d / 2 }));
      across(0, x, h + u, true); upright(0, y, -u, "end"); text(t("hole", { d }), x - d / 2 - u * 0.6, Y(y) + fs * 0.35, "end");
    }
    if (p.slot) {
      const [a, b, y, d] = p.slot; svg.append(sv("rect", { class: "cutline hole", x: a, y: Y(y) - d / 2, width: b - a, height: d, rx: d / 2 }));
      across(0, a, h + u, true); upright(0, y, -u, "end"); text(t("slot", { a: b - a, b: d }), (a + b) / 2, Y(y) - d / 2 - u * 0.4);
    }
    if (notch) { across(0, 15, 54 - u); across(15, 48, 73 + u * 0.8, true); across(48, 110, 50 - u); upright(54, 73, -u, "end"); upright(50, 73, 48 + u * 1.2); }
    else if (wide) { upright(0, 3.1, w + u); upright(54, h, -u, "end"); across(0, 133, -u); across(0, w, -u * 3.6); upright(0, h, -u * 5.4, "end"); }
    else { across(0, w, -u); upright(0, h, w + u); }
    svg.setAttribute("viewBox", [box[0] - u, box[1] - u, box[2] - box[0] + 2 * u, box[3] - box[1] + 2 * u].map((v) => v.toFixed(1)).join(" "));
    return svg;
  };
  const order = ["screwPlate", "rampLug", "rampDeck", "rampFoot", "rampRib"];
  $("sheet").replaceChildren(...order.map((k) => G.plates.find((p) => p.k === k)).map((p) => {
    const n = G.parts.filter((q) => q.k === p.k).length, wide = p.k === "rampRib", f = el("figure", { className: wide ? "wide" : "" });
    f.append(el("figcaption", {}, pieceName(p), el("small", {}, t("thick", { t: num(p.t), n }))), drawPlate(p, "whole"));
    if (wide) f.append(el("p", { className: "note" }, t("notch")), drawPlate(p, "notch"));
    return f;
  }));
}

// ---------- side panel ----------
const section = (title, ...kids) => { const s = el("section"); if (title) s.append(el("h2", {}, title)); s.append(...kids); return s; };
const note = (text, cls = "") => el("p", { className: "note " + cls }, text);
function toggle(label, checked, change) {
  const input = el("input", { type: "checkbox", checked }); input.setAttribute("role", "switch"); input.addEventListener("change", () => change(input.checked));
  return el("label", { className: "switch" }, el("span", {}, label), input);
}
function dimSwitch() { return toggle(t("showMeasurements"), S.dims[S.mode], (on) => { S.dims[S.mode] = on; three?.fit(); }); }

function table(heads, rows) {
  const tb = el("table"), hr = el("tr"); heads.forEach((h) => hr.append(el("th", { scope: "col" }, h))); tb.append(el("thead", {}, hr));
  const body = el("tbody");
  for (const r of rows) {
    const tr = el("tr"), first = el("td"), b = el("button", { type: "button" }, r.name);
    tr.dataset.row = r.key; b.setAttribute("aria-pressed", S.row === r.key); if (S.row === r.key) tr.className = "on";
    first.append(b, ...(r.small || []).map((s) => el("small", {}, s))); tr.append(first, ...r.cells.map((c) => el("td", { className: String(c).length > 14 ? "wrap" : "" }, c)));
    tr.addEventListener("click", () => selectRow(r.key)); body.append(tr);
  }
  tb.append(body); return tb;
}
const group = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); } return [...m.values()]; };

function dimTable(f) {
  const show = f === "garage" ? (v) => num(Math.round(v / 10)) : cm;
  const rows = group(G.dims[f] || [], (d) => d.k).map((ds) => {
    const vals = ds.map(valueOf), same = vals.every((v) => v === vals[0]);
    return { key: "dim|" + ds[0].k, name: dimName(ds[0].k), cells: [same ? show(vals[0]) : vals.map(show).join(S.lang ? " / " : ", ")] };
  });
  return table([t("what"), t("size")], rows);
}
function tubeRows(parts) {
  return group(parts.filter((p) => p.len), cutKey).sort((a, b) => b[0].len - a[0].len).map((ps) => {
    const p = ps[0], small = [sec(p.sec)], b = Number(p.sec.split("x")[0]);
    if (HOLES[p.k]) small.push(t(HOLES[p.k]));
    if (p.saw) small.push(t("ruler", { a: cm(b * Math.tan(p.saw * Math.PI / 180)), b: cm(b) }));
    return { key: cutKey(p), name: pieceName(p), small, cells: [cm(p.len), ps.length, num(p.saw) + "°"] };
  });
}
function plateRows(parts) {
  return group(parts.filter((p) => p.sec && !p.len), cutKey).map((ps) => ({ key: cutKey(ps[0]), name: pieceName(ps[0]), cells: [sec(ps[0].sec), ps.length] }));
}

function panel() {
  const box = $("panel"), keep = box.scrollTop, kids = [];
  if (S.mode === "garage") {
    const list = LAYERS.map((l) => toggle(t("L_" + l), !S.hidden.has(l), (on) => { on ? S.hidden.delete(l) : S.hidden.add(l); S.picked = null; showPiece(); three?.update(); all.disabled = !S.hidden.size && !S.removed.size; }));
    const all = el("button", { type: "button", className: "all", disabled: !S.hidden.size && !S.removed.size }, t("showAll"));
    all.addEventListener("click", () => { S.hidden.clear(); S.removed.clear(); panel(); three?.update(); });
    kids.push(section(t("showHide"), ...list, all), section(t("measurements"), dimSwitch(), note(t("inCm")), dimTable("garage")), section("", note(t("help"))));
  } else {
    const f = S.frame, mine = G.parts.filter((p) => (f ? p.f === f : p.f > 0 && p.f < 8));
    const picks = el("div", { className: "grid" });
    for (let i = 0; i < 10; i++) { const b = el("button", { type: "button", className: "pick" }, t("F" + i)); b.setAttribute("aria-pressed", i === f); b.dataset.frame = i; b.addEventListener("click", () => setFrame(i)); picks.append(b); }
    kids.push(section(t("whichPart"), picks));
    const kg = Math.round(G.parts.filter((p) => p.f > 0 && p.f < 7).reduce((s, p) => s + (p.kg || 0), 0) / 10) * 10;
    kids.push(section(t("F" + f), note(frameNote(big(kg)))));
    if (f < 9) kids.push(section(t("measurements"), dimSwitch(), note(t("inCm")), dimTable(String(f))));
    const tubes = mine.filter((p) => p.len);
    if (tubes.length) {
      const s = section(t("cutList"), note(t("tubeHelp")), note(t("sawHelp"), "next")), heads = [t("piece"), t("length"), t("count"), t("saw")];
      if (f) s.append(table(heads, tubeRows(tubes)));
      else for (const ps of group(tubes, (p) => p.sec)) s.append(el("h3", {}, t("totalOf", { s: sec(ps[0].sec), m: big(Math.ceil(ps.reduce((a, p) => a + p.len, 0) / 1000)) })), table(heads, tubeRows(ps)));
      kids.push(s);
    }
    const plates = f === 9 ? G.parts.filter((p) => p.sec && !p.len) : mine.filter((p) => p.sec && !p.len);
    if (plates.length) kids.push(section(t("plateList"), ...(f === 9 ? [] : [note(t("plateHelp"))]), table([t("piece"), t("size"), t("count")], plateRows(plates))));
    if (f === 8) kids.push(section(t("boltList"), table([t("piece"), t("length"), t("count")], group(mine, (p) => p.k).map((ps) => ({ key: "m12|" + ps[0].k, name: pieceName(ps[0]), cells: [cm(ps[0].m12), ps.length] })))));
  }
  box.replaceChildren(...kids); box.scrollTop = keep; if (S.row) markRows();
}

// ---------- actions ----------
const sameLength = (mm) => G.parts.filter((p) => p.len === mm);
const chosenLength = () => (S.row?.startsWith("len|") ? Number(S.row.slice(4)) : 0);
function showPiece() {
  const box = $("piece"), mm = chosenLength(), lines = [], buttons = [];
  const button = (text, run) => { const b = el("button", { type: "button" }, text); b.addEventListener("click", run); buttons.push(b); };
  const allButton = (v, from) => { const n = sameLength(v).length; if (n >= from) button(t("showLength", { a: cm(v), n }), () => showLength(v)); };
  let title = "";
  if (mm) {
    const list = sameLength(mm); title = t("lengthTitle", { a: cm(mm), n: list.length });
    for (const ps of group(list, cutKey)) lines.push(`${pieceName(ps[0])}, ${sec(ps[0].sec)}: ${ps.length}`);
    button(t("goBack"), goBack);
  } else if (S.row?.startsWith("dim|")) {
    const garage = S.mode === "garage", ds = S.label ? [S.label] : (G.dims[garage ? "garage" : S.frame] || []).filter((d) => "dim|" + d.k === S.row), vals = [...new Set(ds.map(valueOf))];
    title = dimName(S.row.slice(4)); lines.push(vals.map((v) => (garage ? num(Math.round(v / 10)) : cm(v))).join(", ") + " " + t("cm"));
    if (vals.length === 1) allButton(vals[0], 1);
  } else {
    const p = G.parts.find((q) => (S.picked ? q.n === S.picked : S.row && (cutKey(q) === S.row || "m12|" + q.k === S.row)));
    if (p) {
      title = pieceName(p);
      lines.push((p.len ? `${sec(p.sec)}, ${t("length").toLowerCase()} ${cm(p.len)}` : p.sec ? sec(p.sec) : p.m12 ? `M12, ${t("length").toLowerCase()} ${cm(p.m12)}` : p.s.map(cm).join(" × ")) + " " + t(p.sec && !p.len ? "mm" : "cm"));
      if (p.len) { lines.push(p.saw ? t("cut", { a: num(p.saw) }) : t("straight")); allButton(p.len, 2); }
      if (S.mode === "garage") button(t("hidePiece"), () => { S.removed.add(p.n); S.picked = null; showPiece(); panel(); three.update(); $("model").focus({ preventScroll: true }); });
    }
  }
  box.hidden = !title; box.className = mm ? "piece many" : "piece";
  box.replaceChildren(el("strong", {}, title), ...lines.map((x) => el("span", {}, x)), ...(buttons.length ? [el("div", {}, ...buttons)] : []));
}
function showLength(mm) {
  const here = S.mode === "frame" && S.frame === 0;
  S.back = { mode: S.mode, frame: S.frame, view: S.view }; S.row = "len|" + mm; S.picked = S.label = null;
  if (here) { markRows(); showPiece(); three?.update(); } else { S.mode = "frame"; S.frame = 0; S.view = FRAME_VIEW[0]; all(); markRows(); }
  reveal(); $("piece").querySelector("button").focus({ preventScroll: true });
}
function goBack() {
  const to = S.back, here = to.mode === "frame" && to.frame === 0;
  clear();
  if (here) { markRows(); showPiece(); three?.update(); } else { Object.assign(S, to); $("panel").scrollTop = 0; all(); }
  $("model").focus({ preventScroll: true });
}
function clear() { S.row = S.picked = S.label = S.back = null; }
// Scrolls the list to the first marked row, if it is out of sight.
function reveal() {
  const box = $("panel"), row = box.querySelector("tr.on"); if (!row) return;
  const a = row.getBoundingClientRect(), b = box.getBoundingClientRect();
  if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += a.top - b.top - b.height / 4;
}
function pick(p) { clear(); S.picked = p ? p.n : null; markRows(); showPiece(); three.update(); }
function pickLabel(d) { const again = S.label === d; clear(); if (!again) { S.label = d; S.row = "dim|" + d.k; } markRows(); reveal(); showPiece(); three.update(); }
function markRows() { for (const tr of document.querySelectorAll("tr[data-row]")) { const on = tr.dataset.row === S.row || (chosenLength() > 0 && Number(tr.dataset.row.split("|")[2]) === chosenLength()); tr.className = on ? "on" : ""; tr.querySelector("button").setAttribute("aria-pressed", on); } }
function selectRow(key) {
  const again = S.row === key; clear(); if (!again) S.row = key;
  if (S.row?.startsWith("dim|") && !S.dims[S.mode]) { S.dims[S.mode] = true; panel(); }
  markRows(); showPiece(); three?.update();
}
function setView(v) { S.view = v; viewBar(); three?.fit(); }
function setFrame(i) { S.frame = i; clear(); S.view = FRAME_VIEW[i]; $("panel").scrollTop = 0; all(); $("panel").querySelector(`[data-frame="${i}"]`).focus({ preventScroll: true }); }
function load() {
  message(t("loading"));
  const s = el("script", { src: "model.js" });
  s.onload = () => { G = window.GARAGE; three?.setModel(); all(); };
  s.onerror = () => { s.remove(); message(t("noModel"), load); };
  document.head.append(s);
}
function message(text, retry) {
  const box = $("message"); box.hidden = !text; box.replaceChildren(text || "");
  if (retry) { const b = el("button", { type: "button", className: "all" }, t("retry")); b.addEventListener("click", retry); box.append(b); }
}
function setMode(m) { S.mode = m; clear(); S.view = m === "frame" ? FRAME_VIEW[S.frame] : "v3d"; $("panel").scrollTop = 0; all(); }
function viewBar() {
  $("views").replaceChildren(...Object.keys(VIEWS).map((v) => { const b = el("button", { type: "button" }, t(v)); b.setAttribute("aria-pressed", v === S.view); b.addEventListener("click", () => { setView(v); $("views").querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); }); return b; }));
}
function all() {
  document.documentElement.lang = S.lang ? "el" : "en"; document.title = t("pageTitle");
  for (const e of document.querySelectorAll("[data-t]")) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll("[data-label]")) e.setAttribute("aria-label", t(e.dataset.label));
  for (const e of document.querySelectorAll("[data-mode]")) e.setAttribute("aria-pressed", e.dataset.mode === S.mode);
  for (const e of document.querySelectorAll("[data-lang]")) e.setAttribute("aria-pressed", (e.dataset.lang === "el") === Boolean(S.lang));
  $("model").setAttribute("aria-label", t("canvas"));
  const flat = S.mode === "frame" && S.frame === 9;
  $("sheet").hidden = !flat; $("model").hidden = $("ink").hidden = $("zoom").hidden = $("views").hidden = flat || !three;
  if (flat) plateSheet();
  message(three || flat ? "" : t("no3d"));
  viewBar(); panel(); showPiece();
  if (three && !flat) { three.update(); three.fit(); }
  try { history.replaceState(null, "", "#" + [S.mode, ...(S.mode === "frame" ? [S.frame] : []), S.lang ? "el" : "en"].join("/")); } catch { /* the address can be locked inside a frame */ }
}

for (const b of document.querySelectorAll("[data-mode]")) b.addEventListener("click", () => G && setMode(b.dataset.mode));
for (const b of document.querySelectorAll("[data-lang]")) b.addEventListener("click", () => { S.lang = b.dataset.lang === "el" ? 1 : 0; store.set(b.dataset.lang); if (G) all(); });
$("zoomIn").addEventListener("click", () => three?.zoom(1.25)); $("zoomOut").addEventListener("click", () => three?.zoom(0.8));
S.view = S.mode === "frame" ? FRAME_VIEW[S.frame] : "v3d";
try { three = start3d(); } catch (e) { console.warn("3D is not available:", e.message); }
window.garagePage = { S, three, get G() { return G; } };
load();
})();
