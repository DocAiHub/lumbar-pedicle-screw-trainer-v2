// Chinese localization of Trajectory Lab by @zaid. See the in-page attribution.
// The embedded volumes are the same compressed bytes used in the public lesson.
(async () => {
  'use strict';
  const $ = id => document.getElementById(id);
  let lang = "zh";
  const isEn = () => lang === "en";
  const tr = (zh, en) => (isEn() ? en : zh);
  const loadMsg = t => { const el = $("loading"); if (el) el.textContent = t; };
  function loadError(message) {
    loadMsg(message);
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn";
    retry.textContent = tr("重新加载", "Reload");
    retry.onclick = () => location.reload();
    $("loading").append(retry);
  }
  if (!window.THREE || !THREE.OrbitControls) {
    loadError("三维组件加载失败，请重新打开完整的网页文件。");
    return;
  }
  if (!window.DecompressionStream) {
    loadError("此浏览器无法解压 CT 数据。请使用较新版本的 Edge、Chrome、Firefox 或 Safari。");
    return;
  }
  const PPm = globalThis.PP;
  const T = THREE, RR = PPm.RR, R2D = PPm.R2D;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
  async function inflate(name, label) {
    loadMsg(label + "…");
    const el = $(name + "-volume");
    const txt = JSON.parse(el.textContent);
    el.remove();
    const bin = atob(txt), n = bin.length, bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = bin.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  let meta, lab, ct, meshBuf;
  try {
    loadMsg("正在加载 CT 解剖数据…");
    meta = JSON.parse($("metadata").textContent);
    lab = await inflate("labels", "正在加载分割数据");
    meshBuf = await inflate("meshes", "正在加载骨面模型");
    ct = await inflate("ct", "正在加载 CT 影像");
  } catch (e) {
    loadError("CT 数据加载失败，请检查文件是否完整。");
    console.error(e);
    return;
  }
  const g0 = meta.grid;
  const dOut = await PPm.computeEDT(lab, g0.nx, g0.ny, g0.nz, g0.spacing[0], g0.spacing[1], g0.spacing[2], p => loadMsg(`正在计算骨面距离 ${Math.round(p * 100)}%`));
  PPm.init(meta, lab, ct, dOut);
  const LV = PPm.LV, NAMES = LV.map(l => l.name), ROOTS = PPm.ROOTS;

  const st = {
    mode: "plan", level: 3, side: 1, view: "or",
    xray: false, nerves: true, showIdeal: false,
    checked: false, plan: null, example: false, attempts: [], res: null
  };
  const revealed = () => st.mode === "plan" || st.checked;
  // wording follows the last input used, so a phone says "Tap" and a mouse says "Click"
  let touchy = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
  const tapW = () => (touchy ? tr("轻触", "Tap") : tr("点击", "Click"));

  /* ---------- three.js scene ---------- */
  const vp = $("viewport"), vpc = $("vpCanvas"), canvas = $("gl");
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true });
  } catch (e) {
    loadError("无法启动三维视图。请在支持 WebGL 的浏览器中打开并启用硬件加速。");
    console.error(e);
    return;
  }
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    flash("三维视图暂时中断，正在等待浏览器恢复。");
  });
  canvas.addEventListener("webglcontextrestored", () => { updateHint(); });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x0c141a, 1);
  const scene = new T.Scene();
  const persp = new T.PerspectiveCamera(35, 1, 1, 4000);
  const ortho = new T.OrthographicCamera(-50, 50, 50, -50, 1, 4000);
  scene.add(persp, ortho);
  scene.add(new T.HemisphereLight(0xdde7ef, 0x1b1612, 0.7));
  const key = new T.DirectionalLight(0xffffff, 0.8);
  const keyTarget = new T.Object3D();
  key.position.set(0.35, 0.6, 1); keyTarget.position.set(0, 0, -1); key.target = keyTarget;
  function attachLight(cam) { cam.add(key); cam.add(keyTarget); }

  canvas.addEventListener("pointerdown", onDown); // before OrbitControls so it can claim handle drags
  let ctrlP;
  ortho.up.set(1, 0, 0);
  const ctrlO = new T.OrbitControls(ortho, canvas);
  ctrlO.enableRotate = false; ctrlO.screenSpacePanning = true; ctrlO.minZoom = 0.5; ctrlO.maxZoom = 6;

  const mBone = new T.MeshStandardMaterial({ color: 0xe9dfc8, roughness: 0.78, metalness: 0, side: T.DoubleSide });
  const mBoneDim = new T.MeshStandardMaterial({ color: 0x968d7d, roughness: 0.88, metalness: 0, side: T.DoubleSide });
  const mCtx = new T.MeshStandardMaterial({ color: 0x6f6a61, roughness: 0.9, metalness: 0, side: T.DoubleSide });
  const mDura = new T.MeshStandardMaterial({ color: 0xe2a43c, roughness: 0.5, transparent: true, opacity: 0.45, side: T.DoubleSide, depthWrite: false });
  const mRoot = new T.MeshStandardMaterial({ color: 0xf3d34a, roughness: 0.45, emissive: 0x3a2c00 });
  const mScrew = new T.MeshStandardMaterial({ color: 0x46c6ef, metalness: 0.5, roughness: 0.32 });
  const mHead = new T.MeshStandardMaterial({ color: 0x55646f, metalness: 0.6, roughness: 0.4 });
  const mIdeal = new T.MeshStandardMaterial({ color: 0x62dc8f, transparent: true, opacity: 0.5, depthWrite: false });
  const mMark = new T.MeshBasicMaterial({ color: 0xff6262, depthTest: false });
  const mStart = new T.MeshBasicMaterial({ color: 0x62dc8f });
  const mKnob = new T.MeshBasicMaterial({ color: 0x46c6ef });
  const mHandle = new T.MeshBasicMaterial({ color: 0x46c6ef, transparent: true, opacity: 0.75 });
  const COL = { plan: 0x46c6ef, ok: 0x4fd18b, warn: 0xf2a93b, bad: 0xff6262 };

  // bone surfaces
  const levelMeshes = [], ctxMeshes = [];
  for (const m of meta.meshes) {
    const q = new Int16Array(meshBuf.buffer, meshBuf.byteOffset + m.voff, m.nv * 3);
    const pos = new Float32Array(m.nv * 3);
    for (let i = 0; i < m.nv; i++) { pos[i * 3] = q[i * 3] / 50 + m.center[0]; pos[i * 3 + 1] = q[i * 3 + 1] / 50 + m.center[1]; pos[i * 3 + 2] = q[i * 3 + 2] / 50 + m.center[2]; }
    const idx = m.i32 ? new Uint32Array(meshBuf.buffer, meshBuf.byteOffset + m.ioff, m.nf * 3) : new Uint16Array(meshBuf.buffer, meshBuf.byteOffset + m.ioff, m.nf * 3);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(pos, 3));
    g.setIndex(new T.BufferAttribute(idx.slice(), 1));
    g.computeVertexNormals();
    const li = LV.findIndex(l => l.code === m.code);
    const mesh = new T.Mesh(g, li >= 0 ? mBoneDim : mCtx);
    mesh.userData.level = li;
    scene.add(mesh);
    if (li >= 0) levelMeshes[li] = mesh; else ctxMeshes.push(mesh);
  }
  const pickables = levelMeshes.filter(Boolean);

  // neural elements: thecal sac from per-slice ellipses, roots from their paths
  const neural = new T.Group(); scene.add(neural);
  (() => {
    const D = meta.dura, seg = D.na, pos = [], idx = [], n = D.c.length;
    for (let j = 0; j < n; j++) for (let i = 0; i < seg; i++) {
      const t = (i / seg) * Math.PI * 2, ca = Math.cos(t) * D.r[j][i], sb = Math.sin(t) * D.r[j][i];
      pos.push(D.c[j][0] + D.x[j][0] * ca + D.z[j][0] * sb, D.c[j][1] + D.x[j][1] * ca + D.z[j][1] * sb, D.c[j][2] + D.x[j][2] * ca + D.z[j][2] * sb);
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < seg; i++) {
      const a0 = j * seg + i, a1 = j * seg + ((i + 1) % seg), b0 = a0 + seg, b1 = a1 + seg;
      idx.push(a0, b0, a1, a1, b0, b1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    neural.add(new T.Mesh(g, mDura));
    for (const R of ROOTS) neural.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(R.ptsW), 80, RR, 10, false), mRoot));
  })();

  // plan objects live in the selected level's local frame
  const frameG = new T.Group(); frameG.matrixAutoUpdate = false; scene.add(frameG);
  const planG = new T.Group(), idealG = new T.Group(), markG = new T.Group();
  frameG.add(planG, idealG, markG);
  let knob = null;
  const HL = 55;

  function disposeGroup(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); g.clear(); }
  function screwObject(len, dia, mat, threads) {
    const grp = new T.Group(), r = dia / 2, tipL = Math.min(4, len * 0.15);
    const shaft = new T.CylinderGeometry(r, r, len - tipL, 28); shaft.translate(0, (len - tipL) / 2, 0);
    grp.add(new T.Mesh(shaft, mat));
    const tip = new T.CylinderGeometry(r * 0.2, r, tipL, 28); tip.translate(0, len - tipL / 2, 0);
    grp.add(new T.Mesh(tip, mat));
    if (threads) for (let y = 3; y < len - tipL; y += 2.5) { const tg = new T.TorusGeometry(r, 0.32, 6, 24); tg.rotateX(Math.PI / 2); tg.translate(0, y, 0); grp.add(new T.Mesh(tg, mat)); }
    return grp;
  }

  function rebuild3D() {
    disposeGroup(planG); disposeGroup(idealG); disposeGroup(markG);
    knob = null;
    frameG.matrix.copy(LV[st.level].M); frameG.matrixWorldNeedsUpdate = true;
    const Y = new T.Vector3(0, 1, 0);
    if (st.plan) {
      const p = st.plan, dir = PPm.dirFrom(p.alpha, p.beta, p.side);
      const scr = screwObject(p.len, p.dia, mScrew, true);
      const head = new T.CylinderGeometry(4.5, 4.5, 9, 24); head.translate(0, -5.5, 0);
      scr.add(new T.Mesh(head, mHead));
      scr.position.copy(p.entry); scr.quaternion.setFromUnitVectors(Y, dir);
      planG.add(scr);
      const hg = new T.CylinderGeometry(0.6, 0.6, HL, 10); hg.translate(0, -HL / 2, 0);
      const handle = new T.Mesh(hg, mHandle); handle.position.copy(p.entry); handle.quaternion.setFromUnitVectors(Y, dir);
      planG.add(handle);
      knob = new T.Mesh(new T.SphereGeometry(3.4, 20, 14), mKnob);
      knob.position.copy(p.entry).addScaledVector(dir, -HL);
      planG.add(knob);
      const ring = new T.Mesh(new T.TorusGeometry(5.5, 0.5, 8, 32), mKnob);
      ring.position.copy(knob.position); ring.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), dir.clone().negate());
      planG.add(ring);
    }
    const id = PPm.ideal(st.level, st.side);
    const io = screwObject(id.len, id.dia, mIdeal, false);
    io.position.copy(id.entry); io.quaternion.setFromUnitVectors(Y, id.dir);
    idealG.add(io);
    const im = new T.Mesh(new T.SphereGeometry(1.6, 16, 12), mStart);
    im.position.copy(id.entry); idealG.add(im);
    if (st.res && revealed()) markPoints(st.res).forEach(p => { const m = new T.Mesh(new T.SphereGeometry(1.5, 14, 10), mMark); m.position.copy(p); m.renderOrder = 10; markG.add(m); });
    applyVis();
  }
  function markPoints(res) {
    const pts = [];
    if (res.ped.max >= 2 && res.ped.pt) pts.push(res.ped.pt);
    if (res.dura.depth > 0 && res.dura.pt) pts.push(res.dura.pt);
    if (res.root && res.root.clear < 0) pts.push(res.root.pt);
    if (res.body.max >= 1 && res.body.pt) pts.push(res.body.pt);
    return pts;
  }
  function applyVis() {
    const rv = revealed();
    levelMeshes.forEach((m, i) => { m.material = i === st.level ? mBone : mBoneDim; });
    [mBone, mBoneDim, mCtx].forEach(m => { if (m.transparent !== st.xray) { m.transparent = st.xray; m.opacity = st.xray ? 0.24 : 1; m.depthWrite = !st.xray; m.needsUpdate = true; } });
    neural.visible = rv && st.nerves;
    idealG.visible = rv && st.showIdeal;
    markG.visible = rv;
    let col = COL.plan;
    if (st.res && rv) { const l = statusOf(st.res).level; col = l === "bad" ? COL.bad : l === "warn" ? COL.warn : COL.ok; }
    mScrew.color.setHex(col);
  }

  /* ---------- cameras ---------- */
  const scanCentre = new T.Vector3(g0.nx - 1, g0.ny - 1, g0.nz - 1)
    .multiply(new T.Vector3(...g0.spacing)).multiplyScalar(0.5).add(new T.Vector3(...g0.origin));
  let halfHeight = 69, halfWidth = 69, cranialOffset = 0;
  function frameOrtho() {
    // Centre the scan along its length on wide screens. Retain working room
    // around the selected pedicle on small screens and as the user zooms in.
    const spare = Math.max(0, halfWidth / ortho.zoom - 52);
    const offset = clamp(cranialOffset, -spare, spare);
    ortho.left = -halfWidth - offset;
    ortho.right = halfWidth - offset;
    ortho.top = halfHeight;
    ortho.bottom = -halfHeight;
    ortho.updateProjectionMatrix();
  }
  ctrlO.addEventListener("change", frameOrtho);
  function aimCameras() {
    const lv = LV[st.level];
    const tgt = new T.Vector3(0, -2, 4).applyMatrix4(lv.M);
    const back = new T.Vector3(0, 0, 1).applyQuaternion(lv.q);
    ortho.position.copy(tgt).addScaledVector(back, 500);
    // Roll the view, never the CT or the anatomical coordinates. In the posterior
    // view the patient's right is up, and the cranial axis projects to the left.
    ortho.up.crossVectors(lv.up, back).normalize();
    cranialOffset = scanCentre.clone().sub(tgt).dot(lv.up);
    ortho.lookAt(tgt); ortho.zoom = 1; frameOrtho();
    ctrlO.target.copy(tgt); ctrlO.update();
    const eye = new T.Vector3(st.side * 110, 60, 150).applyQuaternion(lv.q);
    persp.position.copy(tgt).add(eye);
    persp.up.crossVectors(lv.up, eye).normalize();
    // OrbitControls r128 caches camera.up at construction. Refresh it on re-aim.
    if (ctrlP) ctrlP.dispose();
    ctrlP = new T.OrbitControls(persp, canvas);
    ctrlP.enableDamping = true; ctrlP.dampingFactor = 0.12;
    ctrlP.enabled = st.view === "free";
    ctrlP.target.copy(tgt); ctrlP.update();
  }
  function setView(v) {
    st.view = v;
    ctrlO.enabled = v === "or"; ctrlP.enabled = v === "free";
    attachLight(v === "or" ? ortho : persp);
    $("orient").hidden = v !== "or";
    document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === v));
    updateHint();
  }
  function resize() {
    const w = vpc.clientWidth, h = vpc.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    persp.aspect = w / h; persp.updateProjectionMatrix();
    halfHeight = Math.max(69, 58 * h / w);
    halfWidth = halfHeight * w / h;
    frameOrtho();
  }
  new ResizeObserver(resize).observe(vpc);

  /* ---------- pointer: place entry, drag the handle ---------- */
  const ray = new T.Raycaster();
  const ndc = new T.Vector2();
  let ptr = null;
  const cam = () => (st.view === "or" ? ortho : persp);
  function setNdc(e) { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
  // Touch: a finger is wider than the handle, so the handle can be grabbed from a 30 px zone around it.
  // A second finger (pinch or two-finger pan) never counts as a tap on the bone.
  const downPtrs = new Set();
  function grabKnob(e) {
    const c = cam();
    ray.setFromCamera(ndc, c);
    frameG.updateMatrixWorld(true);
    if (ray.intersectObject(knob, false).length) return "hit";
    const r = canvas.getBoundingClientRect(), kp = knob.getWorldPosition(new T.Vector3()).project(c);
    if (Math.abs(kp.z) > 1) return null;
    const kx = r.left + ((kp.x + 1) / 2) * r.width, ky = r.top + ((1 - kp.y) / 2) * r.height;
    return Math.hypot(e.clientX - kx, e.clientY - ky) <= (e.pointerType === "mouse" ? 10 : 30) ? "near" : null;
  }
  function onDown(e) {
    downPtrs.add(e.pointerId);
    if (ptr) { ptr.multi = true; return; }
    setNdc(e);
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, knob: false, near: false, multi: downPtrs.size > 1, button: e.button, slop: e.pointerType === "mouse" ? 4 : 10 };
    if (knob && e.button === 0 && !ptr.multi) {
      const g = grabKnob(e);
      if (g) {
        ptr.knob = true; ptr.near = g === "near"; ctrlO.enabled = ctrlP.enabled = false;
        canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
    }
  }
  canvas.addEventListener("pointermove", e => {
    if (!ptr || e.pointerId !== ptr.id) return;
    if (Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y) > ptr.slop) ptr.moved = true;
    if (ptr.knob && (ptr.moved || !ptr.near)) { setNdc(e); dragKnob(); }
  });
  function endPtr(e) {
    downPtrs.delete(e.pointerId);
    if (!ptr || e.pointerId !== ptr.id) return;
    const p = ptr; ptr = null;
    if (p.knob) setView(st.view);
    // a tap beside the handle (not on it) still moves the entry point there
    const tap = !p.moved && !p.multi && p.button === 0 && e.type === "pointerup";
    if (tap && (!p.knob || p.near)) { setNdc(e); pickEntry(); }
  }
  canvas.addEventListener("pointerup", endPtr);
  canvas.addEventListener("pointercancel", endPtr);

  function pickEntry() {
    ray.setFromCamera(ndc, cam());
    const hit = ray.intersectObjects(pickables, false)[0];
    if (!hit) return;
    const i = hit.object.userData.level, lv = LV[i];
    const pL = hit.point.clone().applyMatrix4(lv.Minv);
    if (pL.z < lv.z_bp) { flash(tr(`请从脊柱后方进钉。${tapW()}椎骨后部的骨面，避开椎体。`, `Start from the back of the spine. ${tapW()} the posterior bone surface, not the vertebral body.`)); return; }
    const side = Math.abs(pL.x) < 1.5 ? st.side : Math.sign(pL.x);
    const prev = st.plan && st.level === i && st.plan.side === side ? st.plan : null;
    if (i !== st.level) changeLevel(i, false);
    // OR practice: moving to a different pedicle after a check starts a fresh attempt, so hide the answers again
    else if (st.mode === "or" && st.checked && !prev) { st.checked = false; st.xray = false; st.showIdeal = false; }
    st.side = side;
    st.plan = { entry: pL, side, alpha: prev ? prev.alpha : 0, beta: prev ? prev.beta : 0, len: +$("lIn").value, dia: +$("dIn").value };
    st.example = false;
    syncSideButtons(); refreshGrids();
    update();
  }
  function dragKnob() {
    if (!st.plan) return;
    const lv = LV[st.level], c = cam();
    ray.setFromCamera(ndc, c);
    const Ew = st.plan.entry.clone().applyMatrix4(lv.M);
    const back = new T.Vector3(); c.getWorldDirection(back).negate();
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(back, Ew);
    const Q = new T.Vector3();
    if (!ray.ray.intersectPlane(plane, Q)) return;
    const o = Q.sub(Ew); o.addScaledVector(back, -o.dot(back));
    if (o.length() > HL * 0.9) o.setLength(HL * 0.9);
    const K = Ew.clone().add(o).addScaledVector(back, Math.sqrt(HL * HL - o.lengthSq()));
    const dL = Ew.clone().sub(K).normalize().applyQuaternion(lv.qInv);
    if (dL.z > -0.1) return;
    const a = PPm.anglesOf(dL, st.plan.side);
    st.plan.alpha = Math.round(clamp(a.alpha, -20, 50) * 2) / 2;
    st.plan.beta = Math.round(clamp(a.beta, -35, 35) * 2) / 2;
    st.example = false;
    update();
  }
  function surfaceAt(lv, x, y) {
    const o = new T.Vector3(x, y, 120).applyMatrix4(lv.M);
    ray.set(o, new T.Vector3(0, 0, -1).applyQuaternion(lv.q));
    const hit = ray.intersectObject(levelMeshes[lv.i], false)[0];
    return hit ? hit.point.clone().applyMatrix4(lv.Minv) : null;
  }
  function nudge(dLat, dCran) {
    if (!st.plan) { flash(tr("请先在骨面上设置进钉点。", "Place an entry point on the bone first.")); return; }
    const lv = LV[st.level], p = st.plan.entry;
    const pL = surfaceAt(lv, p.x + dLat * st.plan.side, p.y + dCran);
    if (!pL) { flash(tr("该处没有骨面，进钉点保持原位。", "No bone surface there — entry point unchanged.")); return; }
    if (Math.sign(pL.x) !== st.plan.side && Math.abs(pL.x) > 1.5) return;
    st.plan.entry = pL; st.example = false;
    update();
  }

  /* ---------- 2D CT slices ---------- */
  // axial: local y = 0 plane (mid-pedicle). sagittal: local x through the selected pedicle's isthmus.
  const EXT = { x0: 60, z0: -72, y0: 60, cell: 0.5 };
  const SL = {
    ax: { cv: $("axial"), W: 240, H: 240, key: "", img: null, ov: null, off: document.createElement("canvas") },
    sg: { cv: $("sagittal"), W: 240, H: 240, key: "", img: null, ov: null, off: document.createElement("canvas") }
  };
  const axMap = p => [(EXT.x0 - p.x) / EXT.cell, (p.z - EXT.z0) / EXT.cell];
  const sgMap = p => [(p.z - EXT.z0) / EXT.cell, (EXT.y0 - p.y) / EXT.cell];
  function localOf(kind, c, r) {
    const lv = LV[st.level];
    if (kind === "ax") return new T.Vector3(EXT.x0 - (c + 0.5) * EXT.cell, 0, EXT.z0 + (r + 0.5) * EXT.cell);
    return new T.Vector3(lv.ped[st.side].Pi.x, EXT.y0 - (r + 0.5) * EXT.cell, EXT.z0 + (c + 0.5) * EXT.cell);
  }
  function buildGrid(kind) {
    const S = SL[kind], lv = LV[st.level];
    const key = st.level + ":" + (kind === "sg" ? st.side : "");
    if (S.key === key) return;
    const W = S.W, H = S.H, img = new Uint8Array(W * H), ov = new Uint8Array(W * H);
    const pW = new T.Vector3();
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      pW.copy(localOf(kind, c, r)).applyMatrix4(lv.M);
      const i = r * W + c;
      img[i] = PPm.ctAt(pW);
      if (PPm.nearRoot(pW)) ov[i] = 2;
      else { const dq = PPm.duraQuery(pW); if (dq && dq.inside) ov[i] = 1; }
    }
    S.img = img; S.ov = ov; S.key = key; S.paintKey = "";
  }
  function paintBase(kind) {
    const S = SL[kind], rv = revealed() && st.nerves;
    const pk = S.key + ":" + rv;
    if (S.paintKey === pk) return;
    const W = S.W, H = S.H; S.off.width = W; S.off.height = H;
    const ctx = S.off.getContext("2d"), im = ctx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      let v = Math.max(0, Math.min(255, (S.img[i] - 24) * 1.3)), r = v, g = v, b = Math.min(255, v + 6);
      if (rv && S.ov[i] === 1) { r = r * 0.45 + 226 * 0.55; g = g * 0.45 + 164 * 0.55; b = b * 0.45 + 60 * 0.55; }
      else if (rv && S.ov[i] === 2) { r = r * 0.3 + 243 * 0.7; g = g * 0.3 + 211 * 0.7; b = b * 0.3 + 74 * 0.7; }
      im.data[i * 4] = r; im.data[i * 4 + 1] = g; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
    S.paintKey = pk;
  }
  function drawSlice(kind) {
    const S = SL[kind], cv = S.cv;
    if (!S.img) return;
    paintBase(kind);
    const cssW = cv.clientWidth || 300, k = cssW / S.W, cssH = S.H * k, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) { cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr); cv.style.height = cssH + "px"; }
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(S.off, 0, 0, S.W, S.H, 0, 0, cssW, cssH);
    const map = kind === "ax" ? axMap : sgMap;
    const px = p => { const g = map(p); return [g[0] * k, g[1] * k]; };
    const mm = k / EXT.cell;
    ctx.font = "500 11px 'IBM Plex Mono', 'PingFang SC', 'Microsoft YaHei', sans-serif"; ctx.fillStyle = "#8ea1b0"; ctx.textBaseline = "middle"; ctx.textAlign = "center";
    const lab = kind === "ax"
      ? [[tr("前", "A"), cssW / 2, 10], [tr("后", "P"), cssW / 2, cssH - 10], [tr("右", "R"), 10, cssH / 2], [tr("左", "L"), cssW - 10, cssH / 2]]
      : [[tr("前", "A"), 10, cssH / 2], [tr("后", "P"), cssW - 10, cssH / 2], [tr("头", "S"), cssW / 2, 10], [tr("尾", "I"), cssW / 2, cssH - 10]];
    lab.forEach(([t, x, y]) => ctx.fillText(t, x, y));
    const rv = revealed();
    if (rv && st.showIdeal) {
      const id = PPm.ideal(st.level, st.side);
      const a = px(id.entry), b = px(id.entry.clone().addScaledVector(id.dir, id.len));
      ctx.save(); ctx.strokeStyle = "rgba(98,220,143,.9)"; ctx.lineWidth = Math.max(2, id.dia * mm * 0.5); ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.restore();
    }
    if (!st.plan) return;
    const p = st.plan, dir = PPm.dirFrom(p.alpha, p.beta, p.side);
    const E = px(p.entry), tip = px(p.entry.clone().addScaledVector(dir, p.len));
    let col = "#46c6ef";
    if (st.res && rv) { const l = statusOf(st.res).level; col = l === "bad" ? "#ff6262" : l === "warn" ? "#f2a93b" : "#4fd18b"; }
    const ref = kind === "ax" ? [0, -1] : [-1, 0];
    ctx.save(); ctx.strokeStyle = "rgba(200,214,224,.6)"; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(E[0], E[1]); ctx.lineTo(E[0] + ref[0] * 38 * mm, E[1] + ref[1] * 38 * mm); ctx.stroke(); ctx.restore();
    ctx.save();
    ctx.lineCap = "butt"; ctx.strokeStyle = col; ctx.globalAlpha = 0.85; ctx.lineWidth = Math.max(2, p.dia * mm);
    ctx.beginPath(); ctx.moveTo(E[0], E[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
    ctx.globalAlpha = 1; ctx.strokeStyle = "rgba(8,14,18,.7)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(E[0], E[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(E[0], E[1], 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    const v = [tip[0] - E[0], tip[1] - E[1]];
    const a0 = Math.atan2(ref[1], ref[0]), a1 = Math.atan2(v[1], v[0]);
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const R = 20 * mm;
    ctx.save(); ctx.strokeStyle = "#e4ecf1"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(E[0], E[1], R, a0, a0 + da, da < 0); ctx.stroke();
    const am = a0 + da / 2, ang = kind === "ax" ? p.alpha : p.beta;
    const txt = kind === "ax"
      ? `${f1(Math.abs(ang))}° ${ang >= 0 ? tr("内倾", "med") : tr("外倾", "lat")}`
      : `${f1(Math.abs(ang))}° ${ang >= 0 ? tr("头倾", "cran") : tr("尾倾", "caud")}`;
    const compact = cssW < 220, fs = compact ? 10 : 12, bh = compact ? 14 : 18;   // smaller label on phone-sized views
    ctx.font = `600 ${fs}px 'IBM Plex Mono', 'PingFang SC', 'Microsoft YaHei', sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    let tx = clamp(E[0] + Math.cos(am) * (R + 16), compact ? 38 : 46, cssW - (compact ? 38 : 46)), ty = clamp(E[1] + Math.sin(am) * (R + 16), 12, cssH - 12);
    const tw = ctx.measureText(txt).width;
    ctx.fillStyle = "rgba(10,16,21,.85)"; ctx.fillRect(tx - tw / 2 - 4, ty - bh / 2, tw + 8, bh);
    ctx.fillStyle = "#e4ecf1"; ctx.fillText(txt, tx, ty);
    ctx.restore();
    if (st.res && rv) {
      ctx.save(); ctx.strokeStyle = "#ff6262"; ctx.lineWidth = 2;
      markPoints(st.res).forEach(m => { const q = px(m); ctx.beginPath(); ctx.arc(q[0], q[1], 6, 0, Math.PI * 2); ctx.stroke(); });
      ctx.restore();
    }
  }
  function sliceInput(kind, e) {
    if (!st.plan || !revealed()) return;
    const S = SL[kind], r = S.cv.getBoundingClientRect(), k = r.width / S.W;
    const gx = (e.clientX - r.left) / k, gy = (e.clientY - r.top) / k;
    const p = st.plan, E = p.entry;
    if (kind === "ax") {
      const x = EXT.x0 - gx * EXT.cell, z = EXT.z0 + gy * EXT.cell;
      if (z > E.z - 3) return;
      p.alpha = Math.round(clamp(Math.atan2(-p.side * (x - E.x), -(z - E.z)) * R2D, -20, 50) * 2) / 2;
    } else {
      const z = EXT.z0 + gx * EXT.cell, y = EXT.y0 - gy * EXT.cell;
      if (z > E.z - 3) return;
      p.beta = Math.round(clamp(Math.atan2(y - E.y, -(z - E.z)) * R2D, -35, 35) * 2) / 2;
    }
    st.example = false;
    update();
  }
  // Mouse: press and drag aims at once. Touch: a tap aims at the tapped point, a sideways drag sweeps,
  // and a vertical swipe is left to the browser so the page still scrolls over the CT views.
  for (const kind of ["ax", "sg"]) {
    const cv = SL[kind].cv;
    let g = null;
    cv.addEventListener("pointerdown", e => {
      if (!st.plan || !revealed()) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, drag: e.pointerType === "mouse" };
      if (g.drag) { cv.setPointerCapture(e.pointerId); sliceInput(kind, e); }
    });
    cv.addEventListener("pointermove", e => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.drag) {
        const dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y);
        if (dx > 8 && dx > dy) { g.drag = true; try { cv.setPointerCapture(e.pointerId); } catch (err) {} }
      }
      if (g.drag) sliceInput(kind, e);
    });
    cv.addEventListener("pointerup", e => {
      if (g && e.pointerId === g.id && !g.drag && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 10) sliceInput(kind, e);
      g = null;
    });
    cv.addEventListener("pointercancel", () => { g = null; });
  }
  let gridTimer = 0;
  function refreshGrids() {
    clearTimeout(gridTimer);
    gridTimer = setTimeout(() => { buildGrid("ax"); buildGrid("sg"); drawSlice("ax"); drawSlice("sg"); }, 20);
  }

  /* ---------- results ---------- */
  // Breach direction matters: the medial and inferior walls face the thecal sac and the exiting root,
  // so they are unsafe from grade C. Lateral and superior breaches are usually tolerated up to grade C.
  // wall names: medial, lateral, superior, inferior, or corners such as "inferolateral" / "superomedial"
  const dangerWall = w => /medial|infer/.test(w);
  // Short = the tip is less than halfway through the vertebral body along this trajectory (50–80% is the usual target)
  const isShort = res => res.bodyFrac != null && res.bodyFrac < 0.5;
  function suggestLen(res, len) {
    const D = res.bodyDepth, aim = len + (0.65 * D - res.bodyIn), cap = len + (0.8 * D - res.bodyIn);
    let L = Math.round(aim / 5) * 5; if (L > cap) L -= 5;
    return Math.max(len + 5, Math.min(60, L));
  }
  // Values returned by the analysis engine remain language-independent.
  const wallNames = {
    zh: { medial: "内侧壁", lateral: "外侧壁", superior: "上壁", inferior: "下壁", superomedial: "内上壁", superolateral: "外上壁", inferomedial: "内下壁", inferolateral: "外下壁" },
    en: { medial: "medial wall", lateral: "lateral wall", superior: "superior wall", inferior: "inferior wall", superomedial: "superomedial wall", superolateral: "superolateral wall", inferomedial: "inferomedial wall", inferolateral: "inferolateral wall" }
  };
  const wallName = wall => wallNames[lang][wall] || tr("椎弓根壁", "pedicle wall");
  const rootName = root => tr(`L${root.level + 1} ${root.side > 0 ? "右" : "左"}侧神经根`, `${root.side > 0 ? "right" : "left"} L${root.level + 1} nerve root`);
  function breachStatus(res) {
    if (res.outside) return { level: "bad", title: tr("未通过椎弓根", "Missed the pedicle") };
    if (res.grade === "A") return null;
    const w = res.wall, W = wallName(w), Wcap = isEn() ? W[0].toUpperCase() + W.slice(1) : W;
    if (dangerWall(w)) return res.grade === "B"
      ? { level: "warn", title: tr(`${W}轻微穿破`, `Minor ${W} breach`) }
      : { level: "bad", title: tr(`${W}穿破，风险较高`, `Unsafe ${W} breach`) };
    if (res.grade === "B") return { level: "warn", title: tr(`${W}轻微穿破，可接受`, `Minor ${W} breach — acceptable`) };
    if (res.grade === "C") return { level: "warn", title: tr(`${W}穿破，通常可耐受`, `${Wcap} breach — usually tolerated`) };
    return { level: "bad", title: tr(`${W}严重穿破`, `Severe ${W} breach`) };
  }
  function breachText(res) {
    const w = res.wall, big = ["D", "E"].includes(res.grade);
    if (/infer/.test(w) && /medial/.test(w)) return tr("朝向出行神经根和硬膜囊", "toward the exiting nerve root and thecal sac");
    if (/infer/.test(w)) return tr("朝向紧贴椎弓根下方走行的出行神经根", "toward the exiting nerve root running right below the pedicle");
    if (/medial/.test(w)) return tr("朝向硬膜囊", "toward the thecal sac");
    if (/super/.test(w)) return big
      ? tr("进入上方椎间孔或椎间盘", "into the superior foramen or disc space")
      : tr("朝向上方椎间孔，该处神经根周围空间较大", "toward the superior foramen, where there is more room around the root");
    return big
      ? tr("穿出较多，螺钉失去把持力并接近节段血管和出行神经根", "well outside bone — losing purchase and approaching segmental vessels and the exiting root")
      : tr("通常可耐受，但螺纹把持力减弱", "usually tolerated, with reduced thread purchase");
  }
  function statusOf(res) {
    if ((res.root && res.root.clear < 0) || res.dura.depth > 0) return { level: "bad", title: tr("累及神经结构", "Neural structure hit") };
    const br = breachStatus(res);
    if (br && br.level === "bad") return br;
    if (res.body.max >= 1 && res.body.kind === "anterior cortex") return { level: "bad", title: tr("穿破前方骨皮质", "Anterior cortex breach") };
    if (res.body.max >= 1 && res.body.kind === "anterolateral cortex") return { level: "bad", title: tr("穿破前外侧骨皮质", "Anterolateral cortex breach") };
    if (br) return br;
    if (res.body.max >= 1 || !res.tipInBody || (res.root && res.root.clear < 1) || res.dura.clear < 1) return { level: "warn", title: tr("位置尚可，需注意风险", "Acceptable — caution") };
    if (isShort(res)) return { level: "warn", title: tr("螺钉偏短", "Screw too short") };
    return { level: "ok", title: tr("模拟置钉安全", "Simulated safe") };
  }
  // Great vessels in front of the lumbar spine, by level (i: 0 = L1) and side of the exit (1 = patient right)
  function vesselNote(i, kind, side) {
    if (kind === "anterior cortex") return i <= 2
      ? tr("此处椎体前方紧邻腹主动脉（左侧）和下腔静脉（右侧）。", "The aorta (left) and IVC (right) lie directly anterior to this body.")
      : i === 3
        ? tr("L4 椎体前方紧邻腹主动脉分叉和下腔静脉。", "The aortic bifurcation and IVC lie directly anterior to L4.")
        : tr("髂总血管位于 L5 椎体前方，左髂总静脉横过中线。", "The common iliac vessels lie anterior to L5, with the left iliac vein crossing the midline.");
    if (i <= 2) return side < 0
      ? tr("此处椎体左前外侧紧邻腹主动脉。", "The aorta lies directly anterolateral on the left at this level.")
      : tr("此处椎体右前外侧紧邻下腔静脉。", "The IVC lies directly anterolateral on the right at this level.");
    if (i === 3) return side < 0
      ? tr("腹主动脉在 L4 椎体左前方分为左右髂总动脉。", "The aorta bifurcates anterolaterally on the left of L4.")
      : tr("此处椎体右前外侧紧邻下腔静脉。", "The IVC lies directly anterolateral on the right at this level.");
    return side < 0
      ? tr("L5 椎体左前外侧有左髂总血管。", "The left common iliac vessels lie anterolateral to L5.")
      : tr("L5 椎体右前外侧有右髂总血管。", "The right common iliac vessels lie anterolateral to L5.");
  }

  function renderResults() {
    const el = $("results");
    if (!st.plan) {
      el.innerHTML = `<p class="empty">${st.mode === "or"
        ? tr(`${tapW()}骨面设置进钉点，拖动手柄调整方向，再检查螺钉。`, `${tapW()} the bone to place an entry point, drag the handle to aim, then check the screw.`)
        : tr(`${tapW()}骨面置入螺钉。`, `${tapW()} the bone to place a screw.`)}</p>`;
      return;
    }
    if (st.mode === "or" && !st.checked) {
      el.innerHTML = `<p class="empty">${tr("已置入螺钉。拖动手柄调整方向，然后按「检查螺钉」。", "Screw placed. Drag the handle to aim, then press Check screw.")}</p>`;
      return;
    }
    const res = st.res, lv = LV[st.level], p = st.plan, P = lv.ped[p.side], id = PPm.ideal(st.level, p.side), S = statusOf(res);
    const rows = [];
    const row = (cls, label, text) => rows.push(`<div class="row ${cls}"><i></i><div><b>${label}</b>${text}</div></div>`);
    if (res.outside) row("bad", tr("椎弓根壁 · E 级", "Pedicle wall · Grade E"), tr("螺钉完全偏离椎弓根。", "Screw misses the pedicle completely."));
    else if (res.grade === "A") row("ok", tr("椎弓根壁 · A 级", "Pedicle wall · Grade A"), tr("螺钉完全位于椎弓根内。", "Screw sits completely within the pedicle."));
    else row(breachStatus(res).level, tr(`椎弓根壁 · ${res.grade} 级`, `Pedicle wall · Grade ${res.grade}`),
      tr(`穿破${wallName(res.wall)} ${f1(res.ped.max)} mm，${breachText(res)}。`, `${f1(res.ped.max)} mm ${wallName(res.wall)} breach — ${breachText(res)}.`));
    if (res.dura.depth > 0) row("bad", tr("硬膜囊", "Thecal sac"), tr(`螺钉进入硬膜囊 ${f1(res.dura.depth)} mm。`, `Screw enters the thecal sac by ${f1(res.dura.depth)} mm.`));
    else if (res.dura.clear < 1) row("warn", tr("硬膜囊", "Thecal sac"), tr(`距硬膜囊仅 ${f1(Math.max(0, res.dura.clear))} mm。`, `Only ${f1(Math.max(0, res.dura.clear))} mm from the thecal sac.`));
    else row("ok", tr("硬膜囊", "Thecal sac"), isFinite(res.dura.clear)
      ? tr(`距硬膜囊 ${f1(res.dura.clear)} mm。`, `${f1(res.dura.clear)} mm clear of the thecal sac.`)
      : tr("距硬膜囊较远。", "Well clear of the thecal sac."));
    if (res.root) {
      const r = res.root;
      if (r.clear < 0) row("bad", tr("神经根", "Nerve root"), tr(`接触 ${rootName(r.root)}，重叠 ${f1(-r.clear)} mm。`, `Contacts the ${rootName(r.root)} (${f1(-r.clear)} mm overlap).`));
      else if (r.clear < 1) row("warn", tr("神经根", "Nerve root"), tr(`距 ${rootName(r.root)} 仅 ${f1(r.clear)} mm。`, `Only ${f1(r.clear)} mm from the ${rootName(r.root)}.`));
      else row("ok", tr("神经根", "Nerve root"), tr(`最近的是 ${rootName(r.root)}，相距 ${f1(r.clear)} mm。`, `Closest: ${rootName(r.root)}, ${f1(r.clear)} mm away.`));
    }
    if (!res.reachedBody) row("warn", tr("椎体", "Vertebral body"), tr("螺钉未到达椎体，无法在前柱获得把持力。", "Screw does not reach the vertebral body — no anterior column purchase."));
    else if (res.body.max >= 1) {
      const k = res.body.kind, sd = res.body.side > 0 ? tr("右", "right") : tr("左", "left");
      if (k === "anterior cortex") row("bad", tr("椎体", "Vertebral body"), tr(`穿破前方骨皮质 ${f1(res.body.max)} mm。${vesselNote(st.level, k, res.body.side)}`, `Anterior cortex breach by ${f1(res.body.max)} mm. ${vesselNote(st.level, k, res.body.side)}`));
      else if (k === "anterolateral cortex") row("bad", tr("椎体", "Vertebral body"), tr(`穿破${sd}前外侧骨皮质 ${f1(res.body.max)} mm。${vesselNote(st.level, k, res.body.side)}`, `${sd === "right" ? "Right" : "Left"} anterolateral cortex breach by ${f1(res.body.max)} mm. ${vesselNote(st.level, k, res.body.side)}`));
      else if (k === "lateral wall") row("warn", tr("椎体", "Vertebral body"), tr(`穿破椎体${sd}侧壁 ${f1(res.body.max)} mm，接近节段血管和腰大肌。`, `Exits the ${sd} lateral body wall by ${f1(res.body.max)} mm, near segmental vessels and psoas.`));
      else if (k === "posterior wall") row("warn", tr("椎体", "Vertebral body"), tr(`穿出椎体后壁 ${f1(res.body.max)} mm，朝向椎管和椎间孔。`, `Exits the posterior body wall by ${f1(res.body.max)} mm, toward the canal and foramen.`));
      else row("warn", tr("椎体", "Vertebral body"), tr(`穿破${k === "superior endplate" ? "上终板" : "下终板"} ${f1(res.body.max)} mm，进入椎间盘。`, `Breaches the ${k === "superior endplate" ? "superior" : "inferior"} endplate by ${f1(res.body.max)} mm into the disc.`));
    } else if (isShort(res)) row("warn", tr("椎体", "Vertebral body"), tr(`未穿出椎体，但螺钉偏短。钉尖仅达椎体深度的 ${Math.round(res.bodyFrac * 100)}%，把持力有限。`, `Contained in body, but short. Tip reaches only ${Math.round(res.bodyFrac * 100)}% of body depth — limited purchase.`));
    else if (res.tipToCortex != null) row("ok", tr("椎体", "Vertebral body"), tr(`未穿出椎体。钉尖达椎体深度的 ${Math.round(res.bodyFrac != null ? res.bodyFrac * 100 : 0)}%，距前方骨皮质 ${f1(res.tipToCortex)} mm。`, `Contained. Tip reaches ${Math.round(res.bodyFrac != null ? res.bodyFrac * 100 : 0)}% of body depth, ${f1(res.tipToCortex)} mm from anterior cortex.`));
    else row("ok", tr("椎体", "Vertebral body"), tr("螺钉位于椎体内。", "Screw tip is inside the vertebral body."));
    row("info", tr("螺钉匹配度", "Screw fit"), tr(`螺钉直径 ${p.dia} mm，占椎弓根宽度（${f1(P.pw)} mm）的 ${Math.round((p.dia / P.pw) * 100)}%，螺钉长度 ${p.len} mm。`, `${p.dia} mm diameter (${Math.round((p.dia / P.pw) * 100)}% of ${f1(P.pw)} mm pedicle width), ${p.len} mm length.`));
    const dLat = p.side * (p.entry.x - id.entry.x), dCr = p.entry.y - id.entry.y;
    const entTxt = Math.hypot(dLat, dCr) < 1
      ? tr("与示范进钉点重合。", "Matches the sample entry point.")
      : isEn()
        ? [Math.abs(dLat) >= 0.5 ? `${f1(Math.abs(dLat))} mm ${dLat > 0 ? "lateral" : "medial"}` : "",
           Math.abs(dCr) >= 0.5 ? `${f1(Math.abs(dCr))} mm ${dCr > 0 ? "cranial" : "caudal"}` : ""].filter(Boolean).join(", ") + " from sample entry."
        : "相较示范进钉点，" + [Math.abs(dLat) >= 0.5 ? `偏${dLat > 0 ? "外" : "内"}侧 ${f1(Math.abs(dLat))} mm` : "", Math.abs(dCr) >= 0.5 ? `偏${dCr > 0 ? "头" : "尾"}侧 ${f1(Math.abs(dCr))} mm` : ""].filter(Boolean).join("，") + "。";
    const dA = p.alpha - id.alpha;
    const angTxt = isEn()
      ? `Axial ${f1(p.alpha)}° vs sample ${f1(id.alpha)}°${Math.abs(dA) >= 1 ? ` (${f1(Math.abs(dA))}° ${dA < 0 ? "more" : "less"} medial)` : ""}.`
      : `轴位角 ${f1(p.alpha)}°，示范为 ${f1(id.alpha)}°${Math.abs(dA) >= 1 ? `，内倾角可${dA < 0 ? "增大" : "减小"} ${f1(Math.abs(dA))}°` : ""}。`;
    const dB = p.beta - id.beta;
    const sagTxt = isEn()
      ? `Sagittal ${sagittalAngle(p.beta)} vs sample ${sagittalAngle(id.beta)}${Math.abs(dB) >= 1 ? ` (${f1(Math.abs(dB))}° ${dB > 0 ? "caudal" : "cranial"})` : ""}.`
      : `矢状位${sagittalAngle(p.beta)}，示范为${sagittalAngle(id.beta)}${Math.abs(dB) >= 1 ? `，可再向${dB > 0 ? "尾" : "头"}侧倾斜 ${f1(Math.abs(dB))}°` : ""}。`;
    const offAxis = Math.acos(clamp(res.dir.dot(id.dir), -1, 1)) * R2D;
    let tip;
    if (res.root && res.root.clear < 0) tip = res.root.root.level === st.level
      ? tr("可向头侧倾斜，或将进钉点略微上移。出行神经根距椎弓根下缘仅约 2 mm。", "Tilt cranially or move the entry slightly superior. The exiting root runs ~2 mm below the pedicle.")
      : tr("螺钉已接近椎间孔。将轨迹保持在椎弓根上下壁之间，与终板平行。", "Approaching the foramen. Keep the trajectory centered between the superior and inferior walls, parallel to the endplate.");
    else if (res.dura.depth > 0 || /medial/.test(res.wall)) tip = tr("可将进钉点外移或减小内倾角。硬膜囊距椎弓根内侧壁仅约 2 mm。", "Move the entry lateral or reduce medial angulation. The thecal sac sits ~2 mm from the medial wall.");
    else if (/infer/.test(res.wall)) tip = tr("可再向头侧倾斜。出行神经根紧贴椎弓根下壁，穿破下壁的风险较高。", "Tilt cranially. The exiting nerve root lies close below the inferior pedicle wall.");
    else if (/lateral/.test(res.wall)) tip = tr("可增大内倾角，或将进钉点略向内移。", "Increase medial angulation or move the entry slightly medial.");
    else if (res.body.max >= 1 && (res.body.kind === "lateral wall" || res.body.kind === "anterolateral cortex"))
      tip = res.body.side === p.side
        ? tr("可略微增大内倾角，或沿当前轨迹改用较短的螺钉。", "Increase medial angulation slightly, or use a shorter screw along this path.")
        : tr("钉尖已越过中线。可减小内倾角或改用较短的螺钉。", "Tip crosses the midline. Reduce medial angulation or use a shorter screw.");
    else if (/superior/.test(res.wall) || res.body.kind === "superior endplate") tip = tr("可略向尾侧倾斜，保持与上终板平行。", "Tilt slightly caudally to stay parallel to the superior endplate.");
    else if (res.body.kind === "anterior cortex") tip = tr(`沿当前轨迹，可将螺钉缩短约 ${Math.ceil((res.body.max + 4) / 5) * 5} mm。`, `Along this trajectory, shorten the screw by about ${Math.ceil((res.body.max + 4) / 5) * 5} mm.`);
    else if (!res.reachedBody) tip = tr(`可改用较长的螺钉以到达椎体。本例该节段的示范长度约为 ${id.len} mm。`, `Use a longer screw to reach the body. Sample length at this level is ~${id.len} mm.`);
    else if (isShort(res)) tip = tr(`可加长螺钉以增强把持力。在本次模拟轨迹下，长度约为 ${suggestLen(res, p.len)} mm 时，钉尖可达椎体深度的三分之二左右。`, `Use a longer screw for better purchase. Along this path, ~${suggestLen(res, p.len)} mm puts the tip around two-thirds into the body.`);
    else if (res.grade === "A") tip = res.dura.clear < 1
      ? tr("螺钉位于椎弓根内，但接近硬膜囊。略微减小内倾角可增加间距。", "Inside the pedicle, but close to the thecal sac. Slightly less medial angle adds clearance.")
      : (res.root && res.root.clear < 1)
        ? tr("螺钉位于椎弓根内，但接近出行神经根。略向头侧倾斜可增加间距。", "Inside the pedicle, but close to the exiting root. Slight cranial tilt adds clearance.")
        : tr("螺钉完全位于椎弓根内，置钉位置良好。", "Well contained inside the pedicle.");
    else tip = tr("对照示范螺钉，查看轨迹差异。", "Compare with the sample screw to see trajectory differences.");
    const isA = res.grade === "A";
    el.innerHTML = `
      <div class="verdict"><div class="grade ${S.level}">${res.grade}</div><div><h3>${S.title}</h3><p>Gertzbein–Robbins ${isEn() ? `Grade ${res.grade}` : `${res.grade} 级`}${res.wall ? " · " + wallName(res.wall) : ""}${isA ? "" : ` · ${tr(`偏离示范轴线 ${f1(offAxis)}°`, `${f1(offAxis)}° off sample axis`)}`}</p></div></div>
      <div class="rows">${rows.join("")}</div>
      <div class="tip">${tip}</div>
      <div class="sep"></div>
      <div class="rows">${isA ? "" : `
        <div class="row info"><i></i><div><b>${tr("进钉点对比", "Entry vs sample")}</b>${entTxt}</div></div>
        <div class="row info"><i></i><div><b>${tr("角度对比", "Angles vs sample")}</b>${angTxt} ${sagTxt}</div></div>`}
        <div class="row info"><i></i><div><b>${tr("示范螺钉", "Sample screw")}</b>${id.dia.toFixed(1)} × ${id.len} mm${tr("，穿过椎弓根峡部中心。", ", through the pedicle isthmus centre.")}</div></div>
      </div>`;
  }

  const sagittalAngle = angle => `${angle >= 0 ? tr("头倾", "cran") : tr("尾倾", "caud")} ${f1(Math.abs(angle))}°`;
  const axialAngle = angle => `${angle >= 0 ? tr("内倾", "med") : tr("外倾", "lat")} ${f1(Math.abs(angle))}°`;

  /* ---------- UI sync ---------- */
  function updateLevelCard() {
    const lv = LV[st.level], P = lv.ped[st.side], id = PPm.ideal(st.level, st.side), rv = revealed();
    $("lvTitle").textContent = tr(`${lv.name} · ${st.side > 0 ? "右" : "左"}侧椎弓根`, `${lv.name} · ${st.side > 0 ? "Right" : "Left"} pedicle`);
    $("mW").textContent = `${f1(P.pw)} mm`;
    $("mH").textContent = `${f1(P.ph)} mm`;
    const hide = (el, html) => { el.innerHTML = rv ? html : tr("检查后显示", "Shown after check"); el.classList.toggle("hidden-val", !rv); };
    hide($("mS"), `${id.dia.toFixed(1)} × ${id.len} mm`);
    $("lvSub").textContent = rv ? tr("本例 CT 测量值", "Measured on this CT") : tr("练习时隐藏部分数值", "Some values hidden in practice");
  }
  function updateHint() {
    let t;
    if (!st.plan) t = st.view === "or"
      ? tr(`${tapW()}骨面设置进钉点。画面左侧为头侧，上方为患者右侧。${touchy ? "双指捏合可缩放。" : ""}`,
           `${tapW()} the bone to set an entry point. Head is left, patient right is up.${touchy ? " Pinch to zoom." : ""}`)
      : touchy
        ? tr("轻触骨面设置进钉点。拖动旋转视角，双指捏合缩放。", "Tap bone to place entry. Drag to orbit, pinch to zoom.")
        : tr("点击骨面设置进钉点。拖动旋转视角，滚动滚轮缩放。", "Click bone to place entry. Drag to orbit, scroll to zoom.");
    else if (st.example) t = tr(`当前显示 L4 右侧示范螺钉。${tapW()}骨面开始练习。`, `Showing sample L4 right screw. ${tapW()} the bone to practice.`);
    else if (st.mode === "or" && !st.checked) t = tr("拖动蓝色手柄调整方向。向外拖可增加内倾角，沿脊柱长轴拖动可调整头尾倾角。完成后按「检查螺钉」。", "Drag the blue handle to aim. Pull outward to add medial angle, or along the spine for cranial/caudal tilt. Press Check screw when ready.");
    else t = touchy
      ? tr("拖动手柄、按角度加减键或轻触 CT 切面调整方向。轻触骨面可移动进钉点。", "Drag the handle, tap the steppers, or tap a CT slice to aim. Tap bone to move entry.")
      : tr("拖动手柄、角度滑块，或在轴位和矢状位 CT 上拖动以调整方向。点击骨面可移动进钉点。", "Drag the handle, sliders, or axial/sagittal CT slices to aim. Click bone to move entry.");
    $("hint").textContent = t;
  }
  function updatePlanCard() {
    const p = st.plan, rv = revealed();
    $("entryRead").textContent = p
      ? tr(`中线${p.side > 0 ? "右" : "左"}侧 ${f1(Math.abs(p.entry.x))} mm · 偏${p.entry.y >= 0 ? "头" : "尾"}侧 ${f1(Math.abs(p.entry.y))} mm`,
           `${f1(Math.abs(p.entry.x))} mm ${p.side > 0 ? "R" : "L"} of midline · ${f1(Math.abs(p.entry.y))} mm ${p.entry.y >= 0 ? "cran" : "caud"}`)
      : tr("尚未设置进钉点", "No entry point yet");
    $("angBlock").hidden = !rv;
    if (p) { $("aIn").value = p.alpha; $("bIn").value = p.beta; $("dIn").value = p.dia; $("lIn").value = p.len; }
    $("aOut").textContent = p ? axialAngle(p.alpha) : "—";
    $("bOut").textContent = p ? sagittalAngle(p.beta) : "—";
    $("dOut").textContent = `${(+$("dIn").value).toFixed(1)} mm`;
    $("lOut").textContent = `${$("lIn").value} mm`;
    const isOr = st.mode === "or";
    $("checkBtn").hidden = !isOr;
    $("checkBtn").disabled = !p || st.checked;
    $("resetBtn").textContent = isOr ? tr("重新练习", "Try again") : tr("清除螺钉", "Clear screw");
    $("planNote").textContent = isOr ? (st.checked ? tr("已显示结果 · 可继续调整", "Revealed · keep adjusting") : tr("模拟手术室徒手置钉", "Freehand OR simulation")) : tr("实时反馈", "Live feedback");
    $("axRead").textContent = p && rv ? axialAngle(p.alpha) : "—";
    $("sgRead").textContent = p && rv ? sagittalAngle(p.beta) : "—";
    $("axCover").hidden = $("sgCover").hidden = rv;
    $("tNerve").disabled = $("tIdeal").disabled = !rv;
    $("tXray").setAttribute("aria-pressed", st.xray);
    $("tNerve").setAttribute("aria-pressed", rv && st.nerves);
    $("tIdeal").setAttribute("aria-pressed", st.showIdeal);
  }
  function renderAttempts() {
    const card = $("attCard");
    card.hidden = st.mode !== "or" || !st.attempts.length;
    if (card.hidden) return;
    const safe = st.attempts.filter(a => a.level === "ok").length;
    $("attSum").textContent = tr(`安全置钉 ${safe} / ${st.attempts.length} 次`, `${safe} / ${st.attempts.length} safe`);
    $("attempts").innerHTML = st.attempts.slice().reverse().map(a => {
      const side = isEn() ? (a.sideVal > 0 ? "Right" : "Left") : (a.sideVal > 0 ? "右侧" : "左侧");
      const title = isEn() ? a.titleEn : a.titleZh;
      const detail = isEn() ? a.detailEn : a.detailZh;
      return `<li><span class="g ${a.level}">${a.grade}</span><div>${a.lv} ${side} · ${title}<br><span>${detail}</span></div></li>`;
    }).join("");
  }
  function updateDock() {
    const p = st.plan, isOr = st.mode === "or", g = $("dockGrade"), btn = $("dockBtn");
    let grade = "–", cls = "", title, sub;
    if (!p) { title = tr("尚未置钉", "No screw yet"); sub = tr(`${tapW()}骨面设置进钉点`, `${tapW()} bone to set entry`); }
    else if (isOr && !st.checked) { grade = "?"; title = tr("已置入螺钉", "Screw placed"); sub = tr("拖动手柄调整方向，再检查螺钉", "Drag handle to aim, then check"); }
    else { const S = statusOf(st.res); grade = st.res.grade; cls = S.level; title = S.title; sub = tr("查看下方详情", "See details below"); }
    g.textContent = grade; g.className = "grade sm " + cls;
    $("dockTitle").textContent = title; $("dockSub").textContent = sub;
    if (isOr) {
      btn.hidden = false; btn.disabled = !p && !st.checked;
      btn.textContent = st.checked ? tr("重新练习", "Try again") : tr("检查螺钉", "Check screw");
      btn.classList.toggle("ghost", st.checked);
    } else {
      btn.hidden = !p; btn.disabled = false; btn.textContent = tr("清除", "Clear"); btn.classList.add("ghost");
    }
  }
  function syncSideButtons() { document.querySelectorAll("[data-side]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.side === st.side)); }
  function syncLevelButtons() { document.querySelectorAll("[data-level]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.level === st.level)); }

  function update() {
    st.res = st.plan ? PPm.analyze(st.level, st.plan.side, st.plan) : null;
    rebuild3D();
    updatePlanCard(); updateLevelCard(); updateHint(); renderResults(); updateDock();
    drawSlice("ax"); drawSlice("sg");
  }
  function changeLevel(i, reAim = true) {
    st.level = i; st.plan = null; st.checked = false; st.example = false; st.res = null;
    if (st.mode === "or") { st.xray = false; st.showIdeal = false; }
    syncLevelButtons();
    if (reAim) aimCameras();
    refreshGrids();
  }

  /* ---------- controls ---------- */
  const seg = $("levelSeg");
  NAMES.forEach((n, i) => { const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.dataset.level = i; b.setAttribute("aria-pressed", i === st.level); seg.appendChild(b); });
  seg.addEventListener("click", e => { const b = e.target.closest("[data-level]"); if (!b) return; changeLevel(+b.dataset.level); update(); });
  document.querySelectorAll("[data-side]").forEach(b => b.addEventListener("click", () => {
    const s = +b.dataset.side; if (s === st.side) return;
    st.side = s; if (st.plan && st.plan.side !== s) { st.plan = null; st.checked = false; }
    st.example = false; syncSideButtons(); aimCameras(); refreshGrids(); update();
  }));
  document.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => {
    const m = b.dataset.mode; if (m === st.mode) return;
    st.mode = m; st.plan = null; st.checked = false; st.example = false;
    if (m === "or") { st.xray = false; st.showIdeal = false; st.nerves = true; setView("or"); aimCameras(); }
    document.querySelectorAll("[data-mode]").forEach(x => x.setAttribute("aria-pressed", x.dataset.mode === m));
    renderAttempts(); update();
  }));
  document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));
  $("tXray").addEventListener("click", () => { st.xray = !st.xray; updatePlanCard(); applyVis(); });
  $("tNerve").addEventListener("click", () => { st.nerves = !st.nerves; updatePlanCard(); applyVis(); drawSlice("ax"); drawSlice("sg"); });
  $("tIdeal").addEventListener("click", () => { st.showIdeal = !st.showIdeal; updatePlanCard(); applyVis(); drawSlice("ax"); drawSlice("sg"); });
  document.querySelectorAll("[data-nudge]").forEach(b => b.addEventListener("click", () => { const [a, c] = b.dataset.nudge.split(",").map(Number); nudge(a, c); }));
  $("aIn").addEventListener("input", e => { if (!st.plan) return; st.plan.alpha = +e.target.value; st.example = false; update(); });
  $("bIn").addEventListener("input", e => { if (!st.plan) return; st.plan.beta = +e.target.value; st.example = false; update(); });
  $("dIn").addEventListener("input", e => { if (st.plan) { st.plan.dia = +e.target.value; update(); } else updatePlanCard(); });
  $("lIn").addEventListener("input", e => { if (st.plan) { st.plan.len = +e.target.value; update(); } else updatePlanCard(); });
  $("checkBtn").addEventListener("click", () => {
    if (!st.plan || st.checked) return;
    st.checked = true; st.xray = true; st.showIdeal = true; st.nerves = true;
    const res = PPm.analyze(st.level, st.plan.side, st.plan), id = PPm.ideal(st.level, st.plan.side);
    const offAxis = Math.acos(clamp(res.dir.dot(id.dir), -1, 1)) * R2D;
    const ent = Math.hypot(st.plan.entry.x - id.entry.x, st.plan.entry.y - id.entry.y);
    const prevLang = lang;
    lang = "zh"; const Szh = statusOf(res);
    lang = "en"; const Sen = statusOf(res);
    lang = prevLang;
    st.attempts.push({
      lv: LV[st.level].name,
      sideVal: st.plan.side,
      grade: res.grade,
      level: (isEn() ? Sen : Szh).level,
      titleZh: Szh.title,
      titleEn: Sen.title,
      detailZh: res.grade === "A" ? "完全位于椎弓根内" : `距示范进钉点 ${f1(ent)} mm · 偏离示范轴线 ${f1(offAxis)}°`,
      detailEn: res.grade === "A" ? "Completely inside the pedicle" : `${f1(ent)} mm from sample entry · ${f1(offAxis)}° off axis`
    });
    renderAttempts(); update();
  });
  $("resetBtn").addEventListener("click", () => {
    st.plan = null; st.checked = false; st.example = false;
    if (st.mode === "or") { st.xray = false; st.showIdeal = false; }
    update();
  });
  // ± steppers: one step per press, repeating while held
  document.querySelectorAll(".step").forEach(b => {
    const inp = $(b.dataset.for), up = b.dataset.dir === "1";
    const go = () => { const v = inp.value; up ? inp.stepUp() : inp.stepDown(); if (inp.value !== v) inp.dispatchEvent(new Event("input", { bubbles: true })); };
    let t1 = 0, t2 = 0;
    const stop = () => { clearTimeout(t1); clearInterval(t2); };
    b.addEventListener("pointerdown", e => { if (e.button !== 0) return; e.preventDefault(); stop(); go(); t1 = setTimeout(() => { t2 = setInterval(go, 80); }, 380); });
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => b.addEventListener(ev, stop));
    b.addEventListener("click", e => { if (e.detail === 0) go(); });   // keyboard
    b.addEventListener("contextmenu", e => e.preventDefault());
  });
  $("dockBtn").addEventListener("click", () => { (st.mode === "or" && !st.checked ? $("checkBtn") : $("resetBtn")).click(); });
  $("dockStatus").addEventListener("click", () => {
    const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    (st.plan && revealed() ? $("resCard") : vp).scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  });
  document.addEventListener("pointerdown", e => {
    const t = e.pointerType !== "mouse";
    if (t !== touchy) { touchy = t; updateHint(); updateDock(); renderResults(); }
  }, { capture: true, passive: true });
  let flashT;
  function flash(msg) { $("hint").textContent = msg; clearTimeout(flashT); flashT = setTimeout(updateHint, 2600); }
  // Caption wrapping can resize a CT card without a window resize.
  for (const kind of ["ax", "sg"]) {
    new ResizeObserver(() => drawSlice(kind)).observe(SL[kind].cv.parentElement);
  }

  /* ---------- language switch (preserves all training state) ---------- */
  function applyStaticLang() {
    const en = isEn();
    document.documentElement.lang = en ? "en" : "zh-CN";
    document.title = en
      ? "Trajectory Lab · Lumbar Pedicle Screw Trainer"
      : "轨迹实验室 · 腰椎椎弓根螺钉训练器";
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute("content", en
      ? "L1–L5 lumbar pedicle screw simulation trainer on a single CT case. Educational use only; not for clinical use."
      : "基于同一例 CT 的 L1–L5 腰椎椎弓根螺钉模拟训练。仅用于教学，不可用于临床。");
    $("brandTitle").innerHTML = en ? "Trajectory <span>Lab</span>" : "轨迹<span>实验室</span>";
    $("brandSub").textContent = en ? "Lumbar Pedicle Screw Trainer · L1–L5" : "腰椎椎弓根螺钉训练器 · L1–L5";
    document.querySelectorAll("[data-lang]").forEach(b => b.setAttribute("aria-pressed", b.dataset.lang === lang));

    const setSel = (sel, val, html = false) => { const el = document.querySelector(sel); if (el) { if (html) el.innerHTML = val; else el.textContent = val; } };
    const setAria = (sel, val) => { const el = document.querySelector(sel); if (el) el.setAttribute("aria-label", val); };

    setAria("nav.controls", en ? "Training settings" : "训练设置");
    setSel("#lblMode", en ? "Mode" : "模式");
    setSel('[data-mode="or"] b', en ? "OR practice" : "手术室练习");
    setSel('[data-mode="or"] small', en ? "Freehand · check to reveal" : "徒手置钉 · 检查后显示结果");
    setSel('[data-mode="plan"] b', en ? "Plan" : "模拟规划");
    setSel('[data-mode="plan"] small', en ? "Live feedback · CT slices" : "实时反馈 · 显示 CT 切面");
    setSel("#lblLevel", en ? "Level" : "节段");
    setSel("#lblSide", en ? "Side" : "侧别");
    setAria('[data-side="-1"]', en ? "Left" : "左侧");
    setSel('[data-side="-1"] .lg', en ? "Left" : "左侧");
    setSel('[data-side="-1"] .sm', en ? "L" : "左");
    setAria('[data-side="1"]', en ? "Right" : "右侧");
    setSel('[data-side="1"] .lg', en ? "Right" : "右侧");
    setSel('[data-side="1"] .sm', en ? "R" : "右");

    setAria("section.stage", en ? "Workspace" : "操作区");
    setAria('.vp-top .seg.small', en ? "View" : "视角");
    setAria('[data-view="or"]', en ? "OR view" : "手术视角");
    setSel('[data-view="or"] .lg', en ? "OR view" : "手术视角");
    setSel('[data-view="or"] .sm', en ? "OR" : "手术");
    setAria('[data-view="free"]', en ? "Free 3D" : "自由 3D");
    setSel('[data-view="free"] .lg', en ? "Free 3D" : "自由 3D");
    setSel('[data-view="free"] .sm', en ? "3D" : "3D");

    setAria("#tXray", en ? "X-ray bone" : "骨骼透视");
    setSel("#tXray .lg", en ? "X-ray" : "骨骼透视");
    setSel("#tXray .sm", en ? "X-ray" : "透视");
    setAria("#tNerve", en ? "Nerves" : "神经结构");
    setSel("#tNerve .lg", en ? "Nerves" : "神经结构");
    setSel("#tNerve .sm", en ? "Nerve" : "神经");
    setAria("#tIdeal", en ? "Sample screw" : "示范螺钉");
    setSel("#tIdeal .lg", en ? "Sample" : "示范螺钉");
    setSel("#tIdeal .sm", en ? "Ref" : "示范");

    setAria("#gl", en
      ? "3D lumbar spine model. Click bone to set entry point, drag handle to aim screw."
      : "腰椎三维模型。点击骨面设置进钉点，拖动手柄调整置钉方向。");
    setSel(".orient .o-head", en ? "← Head" : "← 头侧");
    setSel(".orient .o-l", en ? "L" : "左");
    setSel(".orient .o-r", en ? "R" : "右");

    const leg = document.querySelectorAll(".legend span");
    if (leg.length >= 4) {
      leg[0].textContent = en ? "Your screw" : "我的螺钉";
      leg[1].textContent = en ? "Sample" : "示范";
      leg[2].textContent = en ? "Thecal sac" : "硬膜囊";
      leg[3].textContent = en ? "Nerve root" : "神经根";
    }

    const caps = document.querySelectorAll(".slice figcaption > span");
    if (caps.length >= 2) {
      caps[0].innerHTML = en ? "Axial<small>CT · mid-pedicle · from below</small>" : "轴位<small>CT · 椎弓根中部 · 从下向上看</small>";
      caps[1].innerHTML = en ? "Sagittal<small>CT · through pedicle · from left</small>" : "矢状位<small>CT · 经椎弓根 · 从左侧看</small>";
    }
    setAria("#axial", en ? "Axial CT through both pedicles with screw projection" : "经双侧椎弓根的轴位 CT 及螺钉投影");
    setAria("#sagittal", en ? "Sagittal CT through the pedicle with screw projection" : "经椎弓根的矢状位 CT 及螺钉投影");
    setSel("#axCover", en
      ? "In OR practice, axial and sagittal slices are revealed after you check the screw."
      : "手术室练习中，检查螺钉后才会显示轴位和矢状位切面。");
    setSel("#sgCover", en ? "Shown after checking the screw." : "检查螺钉后显示。");

    setSel("#lvCard .card-head h2", en ? "Level" : "节段");
    const mdt = document.querySelectorAll(".morph dt");
    if (mdt.length >= 3) {
      mdt[0].textContent = en ? "Pedicle width" : "椎弓根宽度";
      mdt[1].textContent = en ? "Pedicle height" : "椎弓根高度";
      mdt[2].textContent = en ? "Sample screw" : "示范螺钉";
    }
    setSel("#planTitle", en ? "Plan" : "置钉方案");
    setAria(".nudge", en ? "Nudge entry point by 1 mm" : "移动进钉点 1 mm");
    setSel('[data-nudge="0,1"]', en ? "Cran" : "头侧");
    setAria('[data-nudge="0,1"]', en ? "Move entry 1 mm cranially" : "进钉点向头侧移动 1 mm");
    setSel('[data-nudge="0,-1"]', en ? "Caud" : "尾侧");
    setAria('[data-nudge="0,-1"]', en ? "Move entry 1 mm caudally" : "进钉点向尾侧移动 1 mm");
    setSel('[data-nudge="-1,0"]', en ? "Med" : "内侧");
    setAria('[data-nudge="-1,0"]', en ? "Move entry 1 mm medially" : "进钉点向内侧移动 1 mm");
    setSel('[data-nudge="1,0"]', en ? "Lat" : "外侧");
    setAria('[data-nudge="1,0"]', en ? "Move entry 1 mm laterally" : "进钉点向外侧移动 1 mm");

    const setLabel = (forId, text) => {
      const l = document.querySelector(`label[for="${forId}"]`);
      if (l && l.firstChild) l.firstChild.nodeValue = text + " ";
    };
    setLabel("aIn", en ? "Axial angle" : "轴位角");
    setLabel("bIn", en ? "Sagittal angle" : "矢状位角");
    setLabel("dIn", en ? "Diameter" : "直径");
    setLabel("lIn", en ? "Length" : "长度");
    setAria('.step[data-for="aIn"][data-dir="-1"]', en ? "Decrease medial angle by 0.5°" : "减小内倾角 0.5°");
    setAria('.step[data-for="aIn"][data-dir="1"]', en ? "Increase medial angle by 0.5°" : "增大内倾角 0.5°");
    setAria('.step[data-for="bIn"][data-dir="-1"]', en ? "Tilt caudally by 0.5°" : "向尾侧倾斜 0.5°");
    setAria('.step[data-for="bIn"][data-dir="1"]', en ? "Tilt cranially by 0.5°" : "向头侧倾斜 0.5°");
    setAria('.step[data-for="dIn"][data-dir="-1"]', en ? "Decrease screw diameter" : "减小螺钉直径");
    setAria('.step[data-for="dIn"][data-dir="1"]', en ? "Increase screw diameter" : "增大螺钉直径");
    setAria('.step[data-for="lIn"][data-dir="-1"]', en ? "Shorten screw" : "缩短螺钉");
    setAria('.step[data-for="lIn"][data-dir="1"]', en ? "Lengthen screw" : "加长螺钉");

    setSel("#checkBtn", en ? "Check screw" : "检查螺钉");
    setSel("#resTitle", en ? "Simulation results" : "模拟结果");
    setSel("#attTitle", en ? "This session" : "本次练习");
    setAria("section.about", en ? "Notes" : "使用说明");
    const adt = document.querySelectorAll(".about dt");
    const add = document.querySelectorAll(".about dd");
    if (adt.length >= 2 && add.length >= 2) {
      adt[0].textContent = en ? "CT source" : "CT 来源";
      add[0].innerHTML = en
        ? 'De-identified CT from the public <a href="http://medicaldecathlon.com/" target="_blank" rel="noopener">Medical Segmentation Decathlon</a> dataset.'
        : '本例 CT 已去除患者身份信息，来自公开数据集 <a href="http://medicaldecathlon.com/" target="_blank" rel="noopener">Medical Segmentation Decathlon</a>。';
      adt[1].textContent = en ? "Limitations" : "使用限制";
      add[1].textContent = en
        ? "Educational use only. Not validated for diagnosis, treatment, or clinical surgical planning."
        : "仅供教学与模拟练习，不可用于临床手术规划。";
    }
    setSel("p.credit", en
      ? 'Bilingual edition adapted from <a href="https://claude.ai/artifact/5P4NvsDiwWaoUaTGWUvSpH" target="_blank" rel="noopener noreferrer">Trajectory Lab by @zaid</a>. CT from <a href="http://medicaldecathlon.com/" target="_blank" rel="noopener noreferrer">Medical Segmentation Decathlon</a> (Task03 Liver, case liver_100); vertebrae segmented with <a href="https://github.com/wasserth/TotalSegmentator" target="_blank" rel="noopener noreferrer">TotalSegmentator</a>. CT and derived anatomy are shared under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.'
      : '中文版改编自 <a href="https://claude.ai/artifact/5P4NvsDiwWaoUaTGWUvSpH" target="_blank" rel="noopener noreferrer">@zaid 的 Trajectory Lab</a>。CT 来自 <a href="http://medicaldecathlon.com/" target="_blank" rel="noopener noreferrer">Medical Segmentation Decathlon</a>（Task03 Liver，病例 liver_100），椎骨由 <a href="https://github.com/wasserth/TotalSegmentator" target="_blank" rel="noopener noreferrer">TotalSegmentator</a> 分割。CT 及其衍生解剖数据按 <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a> 许可共享。',
      true);
    setAria("#dock", en ? "Screw status" : "置钉状态");
  }
  function setLang(next) {
    if (next !== "zh" && next !== "en") return;
    if (next === lang) return;
    lang = next;
    applyStaticLang();
    renderAttempts();
    update();
  }
  document.querySelectorAll("[data-lang]").forEach(b => b.addEventListener("click", () => setLang(b.dataset.lang)));

  /* ---------- start: no screw yet; the first click on bone places one ---------- */
  resize(); aimCameras(); setView("or");
  scene.updateMatrixWorld(true);
  applyStaticLang();
  syncLevelButtons(); syncSideButtons();
  buildGrid("ax"); buildGrid("sg");
  update();
  $("loading").remove();
  (function loop() { requestAnimationFrame(loop); (st.view === "or" ? ctrlO : ctrlP).update(); renderer.render(scene, st.view === "or" ? ortho : persp); })();
})();
