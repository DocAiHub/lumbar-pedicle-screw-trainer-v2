/* ===== CT anatomy + screw analysis (no DOM) =====
   World frame (mm): x = patient right, y = cranial, z = posterior.
   Each lumbar level has a local frame: origin at the canal centre at mid-pedicle height,
   y normal to the superior endplate, z posterior, x to the patient's right. */
globalThis.PP = (() => {
  const T = THREE, D2R = Math.PI / 180, R2D = 180 / Math.PI, RR = 1.8;
  const S = { LV: [], ROOTS: [] };
  const V = a => new T.Vector3(a[0], a[1], a[2]);

  function init(meta, lab, ct, dOut) {
    const g = meta.grid;
    Object.assign(S, { meta, lab, ct, dOut, NX: g.nx, NY: g.ny, NZ: g.nz, SX: g.spacing[0], SY: g.spacing[1], SZ: g.spacing[2], X0: g.origin[0], Y0: g.origin[1], Z0: g.origin[2] });
    S.LV = meta.levels.map((m, i) => {
      const R = m.R;
      const M = new T.Matrix4().set(R[0][0], R[0][1], R[0][2], m.O[0], R[1][0], R[1][1], R[1][2], m.O[1], R[2][0], R[2][1], R[2][2], m.O[2], 0, 0, 0, 1);
      const q = new T.Quaternion().setFromRotationMatrix(M);
      const lo = V(m.body.lo), hi = V(m.body.hi);
      const lv = {
        i, name: m.name, code: m.code, M, Minv: M.clone().invert(), q, qInv: q.clone().invert(),
        up: new T.Vector3(0, 1, 0).applyQuaternion(q), O: V(m.O), lit: m.lit, z_bp: m.z_bp,
        bc: lo.clone().add(hi).multiplyScalar(0.5), bh: hi.clone().sub(lo).multiplyScalar(0.5), ped: {}
      };
      for (const s of [1, -1]) {
        const p = m.peds[String(s)];
        lv.ped[s] = { s, Pi: V(p.Pi), d: V(p.d), u: V(p.u), pw: p.pw, ph: p.ph, th: p.th, sEntry: p.sEntry, sPed0: Math.max(-8, p.sEntry + 3), sAnt: p.sAnt, entry: V(p.entry), chord: p.chord, len: p.len, dia: p.dia };
      }
      return lv;
    });
    S.ROOTS = meta.roots.map(r => {
      const ptsW = r.pts.map(V);
      const min = new T.Vector3(Infinity, Infinity, Infinity), max = new T.Vector3(-Infinity, -Infinity, -Infinity);
      ptsW.forEach(p => { min.min(p); max.max(p); });
      min.subScalar(RR); max.addScalar(RR);
      return { level: r.level, side: r.side, name: r.name, ptsW, min, max };
    });
    const du = meta.dura, n = du.c.length, flat = k => Float64Array.from(du[k].flat());
    S.DURA = { n, na: du.na, c: flat("c"), t: flat("t"), x: flat("x"), z: flat("z"), r: flat("r") };
    for (const k in idealCache) delete idealCache[k];
  }

  /* ---- volume lookups (world coords) ---- */
  function labelAt(p) {
    const ix = Math.round((p.x - S.X0) / S.SX), iy = Math.round((p.y - S.Y0) / S.SY), iz = Math.round((p.z - S.Z0) / S.SZ);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= S.NX || iy >= S.NY || iz >= S.NZ) return 0;
    return S.lab[(iz * S.NY + iy) * S.NX + ix];
  }
  function tri(vol, p, outside) {
    let fx = (p.x - S.X0) / S.SX, fy = (p.y - S.Y0) / S.SY, fz = (p.z - S.Z0) / S.SZ;
    if (fx < 0 || fy < 0 || fz < 0 || fx > S.NX - 1 || fy > S.NY - 1 || fz > S.NZ - 1) return outside;
    const x0 = Math.min(S.NX - 2, Math.floor(fx)), y0 = Math.min(S.NY - 2, Math.floor(fy)), z0 = Math.min(S.NZ - 2, Math.floor(fz));
    const ax = fx - x0, ay = fy - y0, az = fz - z0;
    const NX = S.NX, NXY = S.NX * S.NY, b = z0 * NXY + y0 * NX + x0;
    const c00 = vol[b] * (1 - ax) + vol[b + 1] * ax, c10 = vol[b + NX] * (1 - ax) + vol[b + NX + 1] * ax;
    const c01 = vol[b + NXY] * (1 - ax) + vol[b + NXY + 1] * ax, c11 = vol[b + NXY + NX] * (1 - ax) + vol[b + NXY + NX + 1] * ax;
    return (c00 * (1 - ay) + c10 * ay) * (1 - az) + (c01 * (1 - ay) + c11 * ay) * az;
  }
  const insideBone = p => labelAt(p) > 0;
  // distance from a point outside bone to the bone surface (voxel centres sit half a voxel inside the surface)
  const boneGap = p => Math.max(0, tri(S.dOut, p, 30) - 0.35);
  const ctAt = p => tri(S.ct, p, 0);

  // thecal sac: cross-sections fitted to this canal (radius at na angles) along a smooth centreline (1 mm spacing)
  function duraQuery(p) {
    const D = S.DURA, C = D.c;
    let best = -1, bd = Infinity;
    for (let k = 0; k < D.n; k++) {
      const dx = p.x - C[k * 3], dy = p.y - C[k * 3 + 1], dz = p.z - C[k * 3 + 2], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bd) { bd = d2; best = k; }
    }
    const k = best, rx = p.x - C[k * 3], ry = p.y - C[k * 3 + 1], rz = p.z - C[k * 3 + 2];
    const along = rx * D.t[k * 3] + ry * D.t[k * 3 + 1] + rz * D.t[k * 3 + 2];
    if ((k === 0 || k === D.n - 1) && Math.abs(along) > 1) return null;
    const u = rx * D.x[k * 3] + ry * D.x[k * 3 + 1] + rz * D.x[k * 3 + 2];
    const w = rx * D.z[k * 3] + ry * D.z[k * 3 + 1] + rz * D.z[k * 3 + 2];
    const NA = D.na, f = ((Math.atan2(w, u) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * NA;
    const j0 = Math.floor(f) % NA, j1 = (j0 + 1) % NA, fr = f - Math.floor(f);
    const R = D.r[k * NA + j0] * (1 - fr) + D.r[k * NA + j1] * fr, rad = Math.hypot(u, w);
    if (rad < R) return { inside: true, depth: R - rad };
    return { inside: false, dist: rad - R };
  }
  function nearRoot(pW) {
    for (const R of S.ROOTS) {
      if (pW.x < R.min.x || pW.x > R.max.x || pW.y < R.min.y || pW.y > R.max.y || pW.z < R.min.z || pW.z > R.max.z) continue;
      const P = R.ptsW;
      for (let k = 0; k < P.length - 1; k++) {
        const a = P[k], b = P[k + 1];
        const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((pW.x - a.x) * abx + (pW.y - a.y) * aby + (pW.z - a.z) * abz) / (abx * abx + aby * aby + abz * abz || 1)));
        const dx = a.x + abx * t - pW.x, dy = a.y + aby * t - pW.y, dz = a.z + abz * t - pW.z;
        if (dx * dx + dy * dy + dz * dz <= RR * RR) return true;
      }
    }
    return false;
  }

  const anglesOf = (dir, s) => ({ alpha: Math.atan2(-s * dir.x, -dir.z) * R2D, beta: Math.atan2(dir.y, -dir.z) * R2D });
  const dirFrom = (alpha, beta, s) => new T.Vector3(-s * Math.tan(alpha * D2R), Math.tan(beta * D2R), -1).normalize();

  const idealCache = {};
  function ideal(i, s) {
    const key = i + ":" + s;
    if (idealCache[key]) return idealCache[key];
    const P = S.LV[i].ped[s];
    const ang = anglesOf(P.d, s);
    return (idealCache[key] = { entry: P.entry.clone(), dir: P.d.clone(), len: P.len, dia: P.dia, chord: P.chord, alpha: ang.alpha, beta: ang.beta });
  }

  function segSeg(p1, q1, p2, q2) {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), eps = 1e-9;
    let s, t;
    if (a <= eps && e <= eps) { s = 0; t = 0; }
    else if (a <= eps) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
    else {
      const c = d1.dot(r);
      if (e <= eps) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else {
        const b = d1.dot(d2), den = a * e - b * b;
        s = den !== 0 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
        t = (b * s + f) / e;
        if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
        else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
      }
    }
    const c1 = p1.clone().addScaledVector(d1, s), c2 = p2.clone().addScaledVector(d2, t);
    return { d: c1.distanceTo(c2), c1, c2 };
  }

  function wallOf(P, uu, vv) {
    const lat = uu / (P.pw / 2), ver = vv / (P.ph / 2);
    const al = Math.abs(lat), av = Math.abs(ver);
    const h = lat > 0 ? "lateral" : "medial", v = ver > 0 ? "superior" : "inferior";
    if (al >= av * 1.7) return h;
    if (av >= al * 1.7) return v;
    return (ver > 0 ? "supero" : "infero") + h;
  }
  // Where a screw leaves the vertebral body. Endplates by height; otherwise by the exit angle around the
  // body in the axial plane, from its centre: 0° = straight anterior, 90° = straight lateral.
  function bodyKind(lv, q) {
    const nx = Math.abs(q.x - lv.bc.x) / lv.bh.x, ny = Math.abs(q.y - lv.bc.y) / lv.bh.y, nz = Math.abs(q.z - lv.bc.z) / lv.bh.z;
    const side = q.x >= lv.bc.x ? 1 : -1;
    if (ny >= nx && ny >= nz) return { kind: q.y > lv.bc.y ? "superior endplate" : "inferior endplate", side, ang: null };
    const ang = Math.atan2(Math.abs(q.x - lv.bc.x), lv.bc.z - q.z) * R2D;
    const kind = ang < 30 ? "anterior cortex" : ang < 60 ? "anterolateral cortex" : ang < 120 ? "lateral wall" : "posterior wall";
    return { kind, side, ang };
  }

  function analyze(i, s, plan) {
    const lv = S.LV[i], P = lv.ped[s];
    const dir = dirFrom(plan.alpha, plan.beta, s), r = plan.dia / 2, len = plan.len;
    const e1 = new T.Vector3().crossVectors(dir, new T.Vector3(0, 1, 0));
    if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0);
    e1.normalize();
    const e2 = new T.Vector3().crossVectors(e1, dir).normalize();
    const N = Math.ceil(len / 0.5), M = 16;
    const res = { dir, ped: { max: 0, pt: null, uu: 0, vv: 0 }, axisIn: 0, axisOut: 0, body: { max: 0, pt: null, kind: "", side: 0, ang: null }, dura: { depth: 0, pt: null, clear: Infinity }, reachedBody: false, tEnter: null };
    const c = new T.Vector3(), q = new T.Vector3(), cW = new T.Vector3(), qW = new T.Vector3(), rel = new T.Vector3();
    for (let k = 0; k <= N; k++) {
      const t = (len * k) / N;
      c.copy(plan.entry).addScaledVector(dir, t);
      cW.copy(c).applyMatrix4(lv.M);
      const sc = rel.copy(c).sub(P.Pi).dot(P.d);
      const cin = insideBone(cW);
      if (sc >= P.sPed0 && sc <= P.sAnt) { if (cin) res.axisIn++; else res.axisOut++; }
      if (sc > P.sAnt + 2 && labelAt(cW) === lv.code) res.reachedBody = true;
      if (res.tEnter === null && sc > P.sAnt) res.tEnter = t;   // where the screw passes the posterior body wall
      for (let m = 0; m < M; m++) {
        const a = (m / M) * Math.PI * 2;
        q.copy(c).addScaledVector(e1, r * Math.cos(a)).addScaledVector(e2, r * Math.sin(a));
        qW.copy(q).applyMatrix4(lv.M);
        if (!insideBone(qW)) {
          rel.copy(q).sub(P.Pi);
          const sq = rel.dot(P.d);
          if (sq >= P.sPed0 && sq <= P.sAnt + 2) {
            const dist = boneGap(qW);
            if (dist > res.ped.max) res.ped = { max: dist, pt: q.clone(), uu: rel.dot(P.u), vv: rel.y };
          } else if (sq > P.sAnt + 2) {
            const dist = boneGap(qW);
            if (dist > res.body.max) res.body = Object.assign({ max: dist, pt: q.clone() }, bodyKind(lv, q));
          }
        }
        const dq = duraQuery(qW);
        if (dq) {
          if (dq.inside) { if (dq.depth > res.dura.depth) { res.dura.depth = dq.depth; res.dura.pt = q.clone(); } }
          else res.dura.clear = Math.min(res.dura.clear, dq.dist);
        }
      }
    }
    const tipL = plan.entry.clone().addScaledVector(dir, len);
    const A = plan.entry.clone().applyMatrix4(lv.M), B = tipL.clone().applyMatrix4(lv.M);
    let best = null;
    for (const R of S.ROOTS) {
      if (Math.abs(R.level - i) > 1) continue;
      for (let k = 0; k < R.ptsW.length - 1; k++) {
        const ss = segSeg(A, B, R.ptsW[k], R.ptsW[k + 1]);
        const cl = ss.d - r - RR;
        if (!best || cl < best.clear) best = { clear: cl, root: R, ptW: ss.c1 };
      }
    }
    if (best) best.pt = best.ptW.clone().applyMatrix4(lv.Minv);
    res.root = best;
    res.tip = tipL;
    const tipW = B, sTip = tipL.clone().sub(P.Pi).dot(P.d);
    res.tipInBody = sTip > P.sAnt && labelAt(tipW) === lv.code;
    res.tipToCortex = null;
    if (res.tipInBody) {
      const p = new T.Vector3();
      for (let t = 0; t < 80; t += 0.25) { p.copy(tipL).addScaledVector(dir, t).applyMatrix4(lv.M); if (!insideBone(p)) { res.tipToCortex = t; break; } }
    }
    // how far the tip is through the vertebral body, along this screw, from the posterior body wall
    res.bodyIn = res.bodyDepth = res.bodyFrac = null;
    if (res.tipToCortex != null && res.tEnter !== null) {
      res.bodyIn = len - res.tEnter; res.bodyDepth = res.bodyIn + res.tipToCortex; res.bodyFrac = res.bodyIn / res.bodyDepth;
    }
    if (res.axisIn === 0) res.grade = "E";
    else { const m = res.ped.max; res.grade = m < 0.05 ? "A" : m < 2 ? "B" : m < 4 ? "C" : m < 6 ? "D" : "E"; }
    res.outside = res.axisIn === 0;
    res.wall = res.ped.max > 0.05 ? wallOf(P, res.ped.uu, res.ped.vv) : "";
    return res;
  }

  /* ---- Euclidean distance transform (Felzenszwalb), mm, from bone voxels ---- */
  async function computeEDT(lab, NX, NY, NZ, SX, SY, SZ, onProgress) {
    const N = NX * NY * NZ, INF = 1e20, f = new Float32Array(N);
    for (let i = 0; i < N; i++) f[i] = lab[i] ? 0 : INF;
    const mx = Math.max(NX, NY, NZ);
    const lf = new Float64Array(mx), ld = new Float64Array(mx), v = new Int32Array(mx), z = new Float64Array(mx + 1);
    function edt1d(n, s2) {
      let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < n; q++) {
        let sv;
        for (;;) { const r = v[k]; sv = ((lf[q] + s2 * q * q) - (lf[r] + s2 * r * r)) / (2 * s2 * (q - r)); if (sv <= z[k]) k--; else break; }
        k++; v[k] = q; z[k] = sv; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k]; ld[q] = s2 * (q - r) * (q - r) + lf[r]; }
    }
    const passes = [
      { n: NX, s2: SX * SX, stride: 1, outer: NY * NZ, base: o => o * NX },
      { n: NY, s2: SY * SY, stride: NX, outer: NX * NZ, base: o => Math.floor(o / NX) * NX * NY + (o % NX) },
      { n: NZ, s2: SZ * SZ, stride: NX * NY, outer: NX * NY, base: o => o }
    ];
    for (let pi = 0; pi < 3; pi++) {
      const ps = passes[pi];
      const chunk = 4000;
      for (let o0 = 0; o0 < ps.outer; o0 += chunk) {
        const o1 = Math.min(ps.outer, o0 + chunk);
        for (let o = o0; o < o1; o++) {
          const b = ps.base(o);
          let any = false;
          for (let k = 0, idx = b; k < ps.n; k++, idx += ps.stride) { lf[k] = f[idx]; if (lf[k] < INF) any = true; }
          if (!any) continue;
          edt1d(ps.n, ps.s2);
          for (let k = 0, idx = b; k < ps.n; k++, idx += ps.stride) f[idx] = ld[k];
        }
        if (onProgress) { onProgress((pi + o1 / ps.outer) / 3); await new Promise(r => setTimeout(r, 0)); }
      }
    }
    for (let i = 0; i < N; i++) f[i] = f[i] >= INF ? 999 : Math.sqrt(f[i]);
    return f;
  }

  return Object.assign(S, { T, RR, D2R, R2D, init, labelAt, insideBone, boneGap, ctAt, duraQuery, nearRoot, anglesOf, dirFrom, ideal, analyze, computeEDT, segSeg });
})();
