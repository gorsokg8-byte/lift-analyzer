// Quasi-static biomechanics of squat, deadlift (conventional / sumo) and bench press.
// Axes: x - lateral (right +), y - forward (anterior +), z - up. Units: m, kg, N, N*m.
(() => {
'use strict';

const G = 9.81;
const rad = d => d * Math.PI / 180;
const deg = r => r * 180 / Math.PI;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return mul(a, 1 / l); };
const lerp = (a, b, t) => a + (b - a) * t;
const mirror = p => [-p[0], p[1], p[2]];
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

// Segment lengths and masses: Winter, "Biomechanics and Motor Control of Human Movement" (fractions of height / mass).
function makeBody(b) {
  const H = b.H / 100, M = b.M, k = b.k;
  return {
    H, M,
    foot: 0.152 * H * k.foot, ha: 0.039 * H,
    shank: 0.246 * H * k.shank, thigh: 0.245 * H * k.thigh,
    trunk: 0.288 * H * k.trunk, head: 0.182 * H,
    upper: 0.186 * H * k.upper, fore: 0.146 * H * k.fore, grip: 0.045 * H,
    hipW: 0.10 * H, shW: 0.20 * H * k.shW,
    m: {
      foot: 0.0145 * M, shank: 0.0465 * M, thigh: 0.100 * M,
      pelvis: 0.142 * M, trunkU: 0.355 * M, head: 0.081 * M,
      upper: 0.028 * M, fore: 0.016 * M, hand: 0.006 * M,
    },
  };
}

// Point E with |E-P1|=L1, |E-P2|=L2, on the side closest to direction pref.
function circleJoint(P1, P2, L1, L2, pref) {
  const D = sub(P2, P1), d = len(D), u = norm(D);
  if (d >= L1 + L2 - 1e-9) return add(P1, mul(u, L1));
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const r = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  let pp = sub(pref, mul(u, dot(pref, u)));
  if (len(pp) < 1e-9) pp = cross(u, X);
  return add(add(P1, mul(u, a)), mul(norm(pp), r));
}

// ---------- Squat / deadlift ----------

// Right leg. alpha - shank lean in the leg plane, theta - thigh angle to horizontal (0 = parallel).
// The leg plane contains the horizontal knee direction (toe angle + knee offset) and is tilted
// sideways so that the hip joint lands at its fixed lateral position.
function legPose(b, q, alpha, theta) {
  const tau = rad(q.toe), phi = rad(q.toe + q.knee);
  const d = [Math.sin(tau), Math.cos(tau), 0];
  const eh = [Math.sin(phi), Math.cos(phi), 0];
  const m = [-Math.cos(phi), Math.sin(phi), 0];
  const A = [q.stance / 200, 0, b.ha];
  const a = b.shank * Math.sin(alpha) - b.thigh * Math.cos(theta);
  const bb = b.shank * Math.cos(alpha) + b.thigh * Math.sin(theta);
  let sg = (A[0] + a * eh[0] - b.hipW / 2) / (bb * Math.cos(phi));
  const bad = Math.abs(sg) > 0.95;
  sg = Math.max(-0.95, Math.min(0.95, sg));
  const cg = Math.sqrt(1 - sg * sg);
  const u = add(mul(Z, cg), mul(m, sg));
  const K = add(A, mul(add(mul(eh, Math.sin(alpha)), mul(u, Math.cos(alpha))), b.shank));
  const H = add(A, add(mul(eh, a), mul(u, bb)));
  const heel = [A[0] - 0.25 * b.foot * d[0], -0.25 * b.foot * d[1], 0];
  const toe = add(heel, mul(d, b.foot));
  return { A, K, H, heel, toe, d, bad };
}

const BAR_SQUAT = { // offsets from shoulder joint for 176 cm: along trunk, posterior
  high: [0.05, 0.055], low: [-0.03, 0.075], front: [0.04, -0.10],
};

function lowerPose(b, q, alpha, theta, psi) {
  const R = legPose(b, q, alpha, theta);
  const P = [0, R.H[1], R.H[2]];
  const t = [0, Math.sin(psi), Math.cos(psi)];
  const np = [0, -Math.cos(psi), Math.sin(psi)];
  const S = add(P, mul(t, b.trunk));
  const L5 = add(P, mul(t, 0.17 * b.trunk));
  const headC = add(S, mul(t, 0.5 * b.head));
  const Sr = [b.shW / 2, S[1], S[2]];
  const La = b.upper + b.fore + b.grip;
  let bar, hand, elbow;
  if (q.ex === 'squat') {
    const o = BAR_SQUAT[q.barPos], s = b.H / 1.76;
    bar = add(add(S, mul(t, o[0] * s)), mul(np, o[1] * s));
    hand = [q.grip / 200, bar[1], bar[2]];
    const pref = q.barPos === 'front' ? [0.3, 0.2, -1] : [0.3, -0.5, -1];
    elbow = circleJoint(Sr, hand, b.upper, b.fore + b.grip, pref);
  } else {
    const dx = q.grip / 200 - b.shW / 2;
    const dz = Math.sqrt(Math.max(0, La * La - dx * dx));
    hand = [q.grip / 200, S[1], S[2] - dz];
    bar = [0, S[1], S[2] - dz];
    elbow = add(Sr, mul(sub(hand, Sr), b.upper / La));
  }
  const wrist = add(elbow, mul(norm(sub(hand, elbow)), b.fore));
  const masses = [];
  const leg = (side, f) => {
    const fc = f([R.heel[0] + 0.5 * b.foot * R.d[0], R.heel[1] + 0.5 * b.foot * R.d[1], 0.4 * b.ha]);
    masses.push({ part: 'foot', side, m: b.m.foot, p: fc });
    masses.push({ part: 'shank', side, m: b.m.shank, p: f(add(R.K, mul(sub(R.A, R.K), 0.433))) });
    masses.push({ part: 'thigh', side, m: b.m.thigh, p: f(add(R.H, mul(sub(R.K, R.H), 0.433))) });
  };
  leg('R', p => p); leg('L', mirror);
  masses.push({ part: 'pelvis', m: b.m.pelvis, p: add(P, mul(t, 0.1 * b.trunk)) });
  masses.push({ part: 'trunkU', up: 1, m: b.m.trunkU, p: add(P, mul(t, 0.66 * b.trunk)) });
  masses.push({ part: 'head', up: 1, m: b.m.head, p: headC });
  for (const f of [p => p, mirror]) {
    masses.push({ part: 'upper', up: 1, m: b.m.upper, p: f(add(Sr, mul(sub(elbow, Sr), 0.436))) });
    masses.push({ part: 'fore', up: 1, m: b.m.fore, p: f(add(elbow, mul(sub(wrist, elbow), 0.43))) });
    masses.push({ part: 'hand', up: 1, m: b.m.hand, p: f(hand) });
  }
  masses.push({ part: 'bar', up: 1, m: q.barKg, p: bar });
  return { R, P, S, Sr, L5, t, psi, alpha, theta, headC, bar, hand, elbow, wrist, masses };
}

function analyzeLower(b, q, pose) {
  const Mtot = b.M + q.barKg;
  const gz = Mtot * G / 2;
  const gy = gz * Math.tan(rad(q.pushY));      // floor pushed back -> reaction forward
  const gx = -gz * Math.tan(rad(q.spread));    // floor spread apart -> reaction medial (right foot)
  const ay = 2 * gy / Mtot;                    // horizontal acceleration that the push produces
  const F = m => [0, -m * ay, -m * G];         // gravity + d'Alembert inertia
  let Mx = 0;
  for (const s of pose.masses) { const f = F(s.m); Mx += s.p[1] * f[2] - s.p[2] * f[1]; }
  const yc = -Mx / (2 * gz);
  const R = pose.R;
  const sAlong = (yc - R.heel[1]) / R.d[1];
  const cop = add(R.heel, mul(R.d, sAlong));
  const copPct = sAlong / b.foot * 100;
  const grf = [gx, gy, gz];

  const momentOf = (J, list) => { // muscle moment = -(external moment)
    let M = [0, 0, 0];
    for (const [p, f] of list) M = sub(M, cross(sub(p, J), f));
    return M;
  };
  const mR = part => pose.masses.find(s => s.part === part && s.side === 'R');
  const fm = s => [s.p, F(s.m)];
  const foot = fm(mR('foot')), shank = fm(mR('shank')), thigh = fm(mR('thigh'));
  const g = [cop, grf];

  const Ma = momentOf(R.A, [g, foot]);
  const Mk = momentOf(R.K, [g, foot, shank]);
  const Mh = momentOf(R.H, [g, foot, shank, thigh]);

  const ankle = dot(Ma, cross(Z, R.d));
  const eK = norm(cross(sub(R.H, R.K), sub(R.A, R.K)));
  const lS = norm(sub(R.K, R.A));
  const knee = dot(Mk, eK);
  const kneeValgus = dot(Mk, cross(lS, eK));
  const ant = [0, Math.cos(pose.psi), -Math.sin(pose.psi)];
  const hip = dot(Mh, mul(X, -1));
  const hipAbd = dot(Mh, mul(ant, -1));
  const hipRot = dot(Mh, norm(sub(R.H, R.K)));

  const upper = pose.masses.filter(s => s.up).map(fm);
  const lumbar = dot(momentOf(pose.L5, upper), X);

  // Self-check: hip moment from the top must equal the sum over both legs.
  const top = dot(momentOf(pose.P, pose.masses.filter(s => s.up || s.part === 'pelvis').map(fm)), X);
  const hipCheck = top - 2 * hip;

  return { ankle, knee, kneeValgus, hip, hipAbd, hipRot, lumbar, cop, copPct, grf, ay, Mtot, hipCheck };
}

function bisect(f, lo, hi, n = 24) {
  let flo = f(lo), fhi = f(hi);
  if (flo * fhi > 0) return { x: Math.abs(flo) < Math.abs(fhi) ? lo : hi, ok: false };
  for (let i = 0; i < n; i++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return { x: (lo + hi) / 2, ok: true };
}

// Trunk angle so that the centre of pressure sits at the requested point of the foot.
function solveTrunk(b, q, alpha, theta) {
  const f = psi => analyzeLower(b, q, lowerPose(b, q, alpha, theta, psi)).copPct - q.cop;
  return bisect(f, rad(-20), rad(88));
}

const PLATE_R = 0.225;

function lowerAt(b, q, t, cache) {
  const warn = [];
  let alpha0 = rad(q.shin), theta0 = rad(q.depth);
  if (q.ex !== 'squat') {
    if (!cache.start) {
      // Start of the pull: shank angle such that the bar sits at plate radius above the floor.
      const barZ = a => {
        const psi = q.mode === 'auto' ? solveTrunk(b, q, a, theta0).x : rad(q.trunk);
        return lowerPose(b, q, a, theta0, psi).bar[2] - PLATE_R;
      };
      let best = null, prev = null;
      for (let d = -10; d <= 60; d += 3) {
        const v = barZ(rad(d));
        if (prev && prev.v * v <= 0) { best = bisect(barZ, rad(prev.d), rad(d), 16); break; }
        prev = { d, v };
      }
      cache.start = best || { x: rad(q.shin), ok: false };
    }
    alpha0 = cache.start.x;
    if (!cache.start.ok) warn.push('Не удалось поставить гриф на высоту блинов при таком положении таза — меняй высоту таза.');
  }
  // Lockout: straight leg with the hip right above the ankle (in a wide stance the straight leg
  // leans medially, so in its flexion plane it is not at alpha = 0, theta = 90).
  if (cache.lockDelta === undefined) cache.lockDelta = bisect(dl => legPose(b, q, -dl, rad(90) - dl).H[1], rad(-30), rad(45)).x;
  const dl = cache.lockDelta;
  const alpha = lerp(alpha0, -dl, t), theta = lerp(theta0, rad(90) - dl, t);
  let psi;
  if (q.mode === 'auto') {
    const s = solveTrunk(b, q, alpha, theta);
    psi = s.x;
    if (!s.ok) warn.push('Наклоном корпуса не получается поставить давление в выбранную точку стопы.');
  } else psi = lerp(rad(q.trunk), 0, t);
  const pose = lowerPose(b, q, alpha, theta, psi);
  const res = analyzeLower(b, q, pose);
  if (pose.R.bad) warn.push('Стойка слишком широкая или узкая для такой глубины — геометрия ног ограничена.');
  if (res.copPct < 0) warn.push('Центр давления за пяткой — в такой позе падаешь назад.');
  if (res.copPct > 100) warn.push('Центр давления перед носком — в такой позе падаешь вперёд.');
  const hard = warn.length > 0;
  if (q.ex !== 'squat') {
    const R = pose.R, zb = pose.bar[2];
    let ys = null, gap = 0.05;
    if (zb <= R.K[2]) ys = lerp(R.A[1], R.K[1], (zb - R.A[2]) / (R.K[2] - R.A[2]));
    else if (zb <= R.H[2]) { ys = lerp(R.K[1], R.H[1], (zb - R.K[2]) / (R.H[2] - R.K[2])); gap = 0.08; }
    if (ys !== null && pose.bar[1] < ys + gap - 0.02)
      warn.push(`Гриф «заходит» в ноги на ${Math.round((ys + gap - pose.bar[1]) * 100)} см — в реальности он упрётся и уйдёт вперёд.`);
  }
  return { pose, res, warn, hard };
}

// ---------- Bench press ----------
// Lying supine: x - lateral, y - toward head, z - up (to the ceiling). Origin - right shoulder level.
function benchAt(b, q, t) {
  const S = [b.shW / 2, 0, 0];
  const La = b.upper + b.fore + b.grip;
  const dx = q.grip / 200 - b.shW / 2;
  const yT = q.touchY / 100, zT = 0.075 * b.H + q.arch / 100;
  const yL = q.lockY / 100;
  const reach = 0.97 * La;
  const warn = [];
  let zL2 = reach * reach - dx * dx - yL * yL;
  if (zL2 < 0) { warn.push('Хват слишком широкий для длины рук — руки не выпрямляются.'); zL2 = 0.01; }
  const zL = Math.sqrt(zL2);
  const f = q.path === 'J' ? 1 - (1 - t) * (1 - t) : t;
  const hand = [q.grip / 200, lerp(yT, yL, f), lerp(zT, zL, t)];
  const e = rad(q.flare);
  const pref = [Math.sin(e), -Math.cos(e), -0.4];
  const E = circleJoint(S, hand, b.upper, b.fore + b.grip, pref);
  if (len(sub(hand, S)) > b.upper + b.fore + b.grip) warn.push('Гриф дальше, чем достают руки.');
  const W = add(E, mul(norm(sub(hand, E)), b.fore));
  const pz = q.barKg * G / 2;
  const P = [pz * Math.tan(rad(q.spread)), pz * Math.tan(rad(q.pushY)), pz];
  const Fh = mul(P, -1);
  const gF = m => [0, 0, -m * G];
  const uC = add(S, mul(sub(E, S), 0.436)), fC = add(E, mul(sub(W, E), 0.43));
  const momentOf = (J, list) => {
    let M = [0, 0, 0];
    for (const [p, f] of list) M = sub(M, cross(sub(p, J), f));
    return M;
  };
  const Ms = momentOf(S, [[hand, Fh], [uC, gF(b.m.upper)], [fC, gF(b.m.fore)], [hand, gF(b.m.hand)]]);
  const Me = momentOf(E, [[hand, Fh], [fC, gF(b.m.fore)], [hand, gF(b.m.hand)]]);
  const shFlex = dot(Ms, mul(X, -1));
  const shAdd = dot(Ms, mul(Y, -1));
  const elbow = dot(Me, norm(cross(sub(S, E), sub(hand, E))));
  const elbowAngle = deg(Math.acos(Math.max(-1, Math.min(1, dot(norm(sub(S, E)), norm(sub(hand, E)))))));
  const abd = deg(Math.atan2(Math.abs(E[0] - S[0]), -(E[1] - S[1]) || 1e-9));
  const forearmTilt = deg(Math.atan2(Math.hypot(hand[0] - E[0], hand[1] - E[1]), hand[2] - E[2]));
  return {
    pose: { S, E, W, hand, bar: [0, hand[1], hand[2]], zT },
    res: { shFlex, shAdd, elbow, elbowAngle, abd, forearmTilt, P },
    warn, hard: warn.length > 0,
  };
}

// Geometric summaries for display (sagittal projections), degrees.
function lowerAngles(pose) {
  const R = pose.R;
  const ang2 = (v) => deg(Math.atan2(v[1], v[2])); // from vertical, + forward
  const shin = ang2(sub(R.K, R.A));
  const thighV = sub(R.K, R.H);
  const thighElev = deg(Math.atan2(-thighV[2], Math.hypot(thighV[0], thighV[1])));
  const knee = deg(Math.acos(dot(norm(sub(R.H, R.K)), norm(sub(R.A, R.K)))));
  const hip = deg(Math.acos(dot(norm(sub(pose.S, pose.P)), norm(sub(R.K, R.H)))));
  return { shin, thighElev, knee, hip, trunk: deg(pose.psi) };
}


// ---------- Strength ----------
// Max joint moments, N*m per kg of body mass (per leg / per arm; lumbar - whole body).
// pos - direction the muscle text calls "+", neg - opposite. Rough literature-level values for a trained
// amateur; the absolute level is calibrated by the user's real 1RM, so mainly the ratios matter.
const STR_DEF = {
  knee: { pos: 3.0, neg: 1.6 }, hip: { pos: 5.2, neg: 2.0 }, lumbar: { pos: 9.0, neg: 3.5 },
  ankle: { pos: 2.2, neg: 0.7 }, hipAbd: { pos: 1.8, neg: 2.6 }, hipRot: { pos: 0.8, neg: 1.0 },
  shAdd: { pos: 1.65, neg: 1.0 }, shFlex: { pos: 1.2, neg: 1.4 }, elbow: { pos: 1.15, neg: 1.0 },
};
const LIMIT_KEYS = { legs: ['knee', 'hip', 'lumbar', 'ankle', 'hipAbd'], bench: ['shAdd', 'shFlex', 'elbow'] };
const EFFORT_KEYS = { legs: [...LIMIT_KEYS.legs, 'hipRot'], bench: LIMIT_KEYS.bench };

// Moment-angle relation: muscles are weaker at the ends of their range.
const gauss = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
function angleFactor(key, sign, ang) {
  if (sign <= 0) return 1;
  if (key === 'knee') return 0.5 + 0.5 * gauss(180 - ang.knee, 80, 60);
  if (key === 'hip') return 0.55 + 0.45 * gauss(180 - ang.hip, 100, 60);
  if (key === 'elbow') return 0.6 + 0.4 * gauss(ang.elbowAngle, 90, 50);
  return 1;
}
function capacity(key, v, ang, b, str) {
  const j = str.j[key] || STR_DEF[key];
  return (v >= 0 ? j.pos : j.neg) * b.M * str.mult * angleFactor(key, v, ang);
}
function efforts(r, b, str) {
  const bench = !r.pose.R;
  const ang = bench ? r.res : lowerAngles(r.pose);
  const e = {};
  for (const k of EFFORT_KEYS[bench ? 'bench' : 'legs']) e[k] = Math.abs(r.res[k]) / capacity(k, r.res[k], ang, b, str);
  return e;
}

// ---------- Mobility ----------
// Default ranges of motion, degrees. Hip flexion here is the trunk-thigh angle (includes pelvic tilt);
// it is allowed to grow with thigh abduction because a wider, knees-out hip clears the pelvis rim.
const MOB_DEF = { dorsi: 38, hipFlex: 128, hipFlexAbd: 0.35, hipAbd: 50, kneeFlex: 145, shExt: 40 };
function mobility(r, mob) {
  const items = [], p = r.pose;
  if (p.R) {
    const R = p.R, v = sub(R.K, R.A), th = sub(R.K, R.H);
    const dorsi = deg(Math.atan2(v[0] * R.d[0] + v[1] * R.d[1], v[2]));
    const abd = deg(Math.asin(Math.min(1, Math.abs(th[0]) / len(th))));
    const a = lowerAngles(p);
    items.push(['dorsi', 'Голеностоп: тыльное сгибание', dorsi, mob.dorsi]);
    items.push(['hipFlex', 'Таз: сгибание (угол корпус–бедро)', 180 - a.hip, Math.min(150, mob.hipFlex + mob.hipFlexAbd * abd)]);
    items.push(['hipAbd', 'Таз: отведение бедра', abd, mob.hipAbd]);
    items.push(['kneeFlex', 'Колено: сгибание', 180 - a.knee, mob.kneeFlex]);
  } else {
    const u = sub(p.E, p.S);
    items.push(['shExt', 'Плечо: локоть ниже корпуса', deg(Math.asin(Math.max(0, -u[2]) / len(u))), mob.shExt]);
  }
  return items.map(([key, label, need, limit]) => ({ key, label, need, limit, ok: need <= limit + 0.5 }));
}

const PHASES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
function at(b, q, t, cache) { return q.ex === 'bench' ? benchAt(b, q, t) : lowerAt(b, q, t, cache); }

// Worst effort over the whole movement for this technique and bar weight.
function worstEffort(b, q, str) {
  const cache = {}, bench = q.ex === 'bench';
  let worst = { e: 0, k: null, t: 0 };
  for (const t of PHASES) {
    const r = at(b, q, t, cache);
    if (r.hard && t <= 0.8) return { e: Infinity, bad: r.warn[0], t };
    if (str.mob) {
      const m = mobility(r, str.mob).find(x => !x.ok);
      if (m) return { e: Infinity, bad: 'не хватает подвижности: ' + m.label, t };
    }
    const e = efforts(r, b, str);
    for (const k of LIMIT_KEYS[bench ? 'bench' : 'legs']) if (e[k] > worst.e) worst = { e: e[k], k, t };
  }
  return worst;
}

// Heaviest bar for which no joint goes over 100 % anywhere in the movement.
function predictMax(b, q, str) {
  const f = W => worstEffort(b, { ...q, barKg: W }, str);
  let lo = 0, hi = Math.max(20, q.barKg), fh = f(hi);
  if (!isFinite(fh.e)) return { kg: 0, bad: fh.bad };
  const f0 = f(0);
  if (!isFinite(f0.e) || f0.e >= 1) return { kg: 0, k: f0.k, t: f0.t, bad: f0.bad };
  let guard = 0;
  while (fh.e < 1 && guard++ < 8) { lo = hi; hi *= 1.6; fh = f(hi); if (!isFinite(fh.e)) break; }
  let best = f(lo);
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if (isFinite(fm.e) && fm.e <= 1) { lo = mid; best = fm; } else hi = mid;
    if (hi - lo < 0.25) break;
  }
  return { kg: lo, k: best.k, t: best.t };
}

// Pattern search over the chosen technique parameters (and discrete options), maximising predictMax.
const OPT_SPACE = {
  squat: [['shin', 0, 50, 8], ['stance', 20, 90, 12], ['toe', 0, 50, 10], ['cop', 25, 75, 10], ['spread', -5, 25, 6]],
  dl: [['depth', -10, 60, 10], ['stance', 15, 45, 8], ['toe', 0, 30, 8], ['cop', 25, 75, 10], ['spread', -5, 25, 6], ['grip', 35, 70, 8]],
  sumo: [['depth', -15, 50, 10], ['stance', 55, 110, 12], ['toe', 20, 55, 8], ['cop', 25, 75, 10], ['spread', -5, 25, 6], ['grip', 25, 50, 6]],
  bench: [['grip', 40, 89, 10], ['flare', 20, 90, 15], ['touchY', -25, 0, 6], ['lockY', -5, 10, 5]],
};
const OPT_DISCRETE = { squat: [['barPos', ['high', 'low']]], bench: [['path', ['line', 'J']]] };

function* optimizeGen(b, q0, str, keys, useDiscrete) {
  const space = OPT_SPACE[q0.ex].filter(p => keys.includes(p[0]) && p[3] > 0);
  const disc = useDiscrete ? (OPT_DISCRETE[q0.ex] || []).filter(d => keys.includes(d[0])) : [];
  const combos = disc.length ? disc[0][1].map(v => ({ [disc[0][0]]: v })) : [{}];
  const score = q => predictMax(b, q, str).kg;
  let best = { q: q0, kg: score(q0) }, n = 0;
  for (const combo of combos) {
    let cur = { ...q0, ...combo, mode: 'auto' }, curKg = score(cur);
    const step = Object.fromEntries(space.map(p => [p[0], p[3]]));
    for (let it = 0; it < 40; it++) {
      let improved = false;
      for (const [k, lo, hi] of space) for (const dir of [1, -1]) {
        const v = Math.max(lo, Math.min(hi, cur[k] + dir * step[k]));
        if (v === cur[k]) continue;
        const cand = { ...cur, [k]: Math.round(v * 2) / 2 }, kg = score(cand);
        n++;
        if (kg > curKg + 0.05) { cur = cand; curKg = kg; improved = true; }
        yield curKg > best.kg ? { n, best: curKg, q: cur } : { n, best: best.kg, q: best.q };
      }
      if (!improved) {
        let small = true;
        for (const p of space) { step[p[0]] /= 2; if (step[p[0]] >= 0.75) small = false; }
        if (small) break;
      }
    }
    if (curKg > best.kg) best = { q: cur, kg: curKg };
  }
  return best;
}

window.Model = { MOB_DEF, mobility, makeBody, lowerAt, benchAt, lowerAngles, rad, deg, PLATE_R, STR_DEF, LIMIT_KEYS, EFFORT_KEYS, efforts, predictMax, worstEffort, optimizeGen, OPT_SPACE, OPT_DISCRETE, angleFactor };
})();
