'use strict';

const IMG_PX = 2000, ORIGIN_PX = 34, PPI_IMG = 13.417;
const VMIN = -ORIGIN_PX / PPI_IMG, VSIZE = IMG_PX / PPI_IMG;
const COL = { red: '#e8283f', blue: '#1d9bf0', yellow: '#f8d90f', gray: '#454545' };
const DARK = { red: '#7d1020', blue: '#0c4f80', yellow: '#8a7600' };
const LIMIT = { match: 15, skills: 60 };
const QUADC = { top: 'red', left: 'red', right: 'blue', bottom: 'blue' };
const GOALS = [
  { id: 'gTR', x: 48, y: 24, kind: 'red', quad: 'top', name: 'Red goal (top)' },
  { id: 'gTN', x: 96, y: 24, kind: 'neutral', quad: 'top', name: 'Neutral goal (top)' },
  { id: 'gLR', x: 24, y: 48, kind: 'red', quad: 'left', name: 'Red goal (left)' },
  { id: 'gLN', x: 24, y: 96, kind: 'neutral', quad: 'left', name: 'Neutral goal (left)' },
  { id: 'gRN', x: 120, y: 48, kind: 'neutral', quad: 'right', name: 'Neutral goal (right)' },
  { id: 'gRB', x: 120, y: 96, kind: 'blue', quad: 'right', name: 'Blue goal (right)' },
  { id: 'gBN', x: 48, y: 120, kind: 'neutral', quad: 'bottom', name: 'Neutral goal (bottom)' },
  { id: 'gBB', x: 96, y: 120, kind: 'blue', quad: 'bottom', name: 'Blue goal (bottom)' },
  { id: 'gC', x: 72, y: 72, kind: 'neutral', quad: 'mid', name: 'Center goal' },
];
const TOGGLES = [
  { id: 'top', name: 'Top toggle', a: [58.6, 0], b: [85.4, 0], rect: [58.6, -2.2, 26.8, 2.3] },
  { id: 'left', name: 'Left toggle', a: [0, 58.6], b: [0, 85.4], rect: [-2.2, 58.6, 2.3, 26.8] },
  { id: 'right', name: 'Right toggle', a: [144, 58.6], b: [144, 85.4], rect: [143.9, 58.6, 2.3, 26.8] },
  { id: 'bottom', name: 'Bottom toggle', a: [58.6, 144], b: [85.4, 144], rect: [58.6, 143.9, 26.8, 2.3] },
];
const RED_LOADERS = [[11.4, 0], [132.6, 0]];
const START = { red: { x: 36, y: 11, h: 90 }, blue: { x: 108, y: 133, h: 270 } };
const RING_R = 11;

const $ = (s) => document.querySelector(s);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const hToTh = (h) => h * Math.PI / 180;
const thToH = (th) => ((th * 180 / Math.PI) % 360 + 360) % 360;
const axisSign = () => [app.cfg.ui.corner.includes('r') ? 1 : -1, app.cfg.ui.corner.includes('b') ? 1 : -1];
const toUser = (x, y) => { const [sx, sy] = axisSign(); return [(x - 72) * sx, (y - 72) * sy]; };
const fromUser = (x, y) => { const [sx, sy] = axisSign(); return [72 + x * sx, 72 + y * sy]; };
const fmtXY = (x, y) => toUser(x, y).map((v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1)).join(', ');
const mod2pi =(a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
const other = (c) => (c === 'red' ? 'blue' : 'red');
const fmtT = (t) => t.toFixed(2) + 's';

const img = new Image();
img.src = 'assets/field.jpg';
img.onload = () => requestDraw();

const app = {
  mode: 'match',
  plans: {},
  cfg: { robot: { w: 15, l: 15, scoring: 'frontBack', f2f: false }, motion: { v: 60, a: 120, alat: 120, w: 360, wa: 1080 }, ui: { pieceMode: 'pick', snapPoint: 'front', corner: 'br', clickDraw: 'line' } },
  clip: null,
  multi: new Set(),
  dragPiece: null,
  hoverRing: null,
  sel: 0,
  view: 'edit',
  playing: false,
  playT: 0,
  hover: null,
  sim: null,
  recording: false,
};

function newPlan(mode, alliance) {
  const al = mode === 'skills' ? 'red' : alliance || 'red';
  return {
    alliance: al,
    start: { ...START[al] },
    steps: [{ type: 'start', pickups: [], drops: [], toggles: {}, delay: 0 }],
    orient: {},
    fit: {},
    mlv: 2,
  };
}
const plan = () => app.plans[app.mode];

function save() {
  try { localStorage.setItem('pathdrawer.v1', JSON.stringify({ hv: 2, mode: app.mode, plans: app.plans, cfg: app.cfg })); } catch (e) {}
  Store.queue();
}
function mergeCfg(c) {
  if (!c) return;
  app.cfg = { robot: { ...app.cfg.robot, ...c.robot }, motion: { ...app.cfg.motion, ...c.motion }, ui: { ...app.cfg.ui, ...c.ui } };
  if (app.cfg.robot.scoring === 'frontFront') { app.cfg.robot.scoring = 'frontBack'; app.cfg.robot.f2f = true; }
}
function migratePlan(pl) {
  if (!pl || pl.mlv === 2) return pl;
  const ml = (k) => /^ml[PRBC]\d/.test(k);
  for (const st of pl.steps || []) {
    if (!st.flip) continue;
    for (const k of Object.keys(st.flip)) if (ml(k)) delete st.flip[k];
    if (!Object.keys(st.flip).length) delete st.flip;
  }
  for (const k of Object.keys(pl.orient || {})) if (ml(k)) delete pl.orient[k];
  pl.mlv = 2;
  return pl;
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem('pathdrawer.v1'));
    if (d && d.plans) {
      app.plans = d.plans;
      app.mode = d.mode || 'match';
      if (!d.hv) for (const k in d.plans) d.plans[k].start.h = ((d.plans[k].start.h - 90) % 360 + 360) % 360;
      mergeCfg(d.cfg);
    }
  } catch (e) {}
  for (const m of ['match', 'skills']) if (!app.plans[m]) app.plans[m] = newPlan(m);
  for (const m in app.plans) migratePlan(app.plans[m]);
  for (const m in app.plans) if (app.plans[m].speed == null && +app.cfg.motion.global && +app.cfg.motion.global !== 1) app.plans[m].speed = +app.cfg.motion.global;
  delete app.cfg.motion.global;
}

function buildField(mode, alliance) {
  const defs = {}, order = [];
  const add = (o) => { defs[o.id] = o; order.push(o.id); };
  const pin = (id, x, y, top, bottom, extra) => add({ id, kind: 'pin', x, y, top, bottom, lying: null, ...extra });
  const cup = (id, x, y, top, extra) => add({ id, kind: 'cup', x, y, top, ...extra });
  [[120, 24], [96, 48], [48, 96], [24, 120]].forEach(([x, y], i) => {
    cup(`k${i}c`, x, y, 'clear', { where: 'line stack' });
    [['u', 0, -1, 'red'], ['l', -1, 0, 'red'], ['r', 1, 0, 'blue'], ['d', 0, 1, 'blue']].forEach(([s, dx, dy, c]) =>
      pin(`k${i}${s}`, x + dx * 4.6, y + dy * 4.6, c, 'yellow', { lying: Math.atan2(dy, dx) }));
  });
  [[24, 24], [48, 48], [96, 96], [120, 120]].forEach(([x, y], i) => {
    cup(`y${i}c`, x, y, 'clear');
    pin(`y${i}p`, x, y, 'yellow', 'yellow');
  });
  [[72, 48, 'red', 'blue'], [48, 72, 'red', 'blue'], [96, 72, 'blue', 'red'], [72, 96, 'blue', 'red']].forEach(([x, y, t, b], i) => {
    cup(`m${i}c`, x, y, 'clear');
    pin(`m${i}p`, x, y, t, b);
  });
  const walls = [(a) => [a, 1.6], (a) => [a, 142.4], (a) => [1.6, a], (a) => [142.4, a]];
  walls.forEach((f, wi) => [48, 96].forEach((p, pi) => [-3.25, 0, 3.25].forEach((o, oi) => {
    const [x, y] = f(p + o);
    cup(`w${wi}${pi}${oi}c`, x, y, 'opaque');
    if (oi === 1) pin(`w${wi}${pi}p`, x, y, 'yellow', 'yellow');
  })));

  const stacks = {};
  for (const g of GOALS) stacks[g.id] = [];
  if (mode === 'match') {
    for (const g of GOALS) if (g.kind === 'neutral') {
      const id = `pre_${g.id}`;
      defs[id] = { id, kind: 'pin', top: 'yellow', bottom: 'yellow' };
      stacks[g.id].push({ id, kind: 'pin', top: 'yellow', bottom: 'yellow' });
    }
  }
  const pool = [];
  if (mode === 'skills') {
    for (let i = 0; i < 3; i++) pool.push({ id: `mlR${i}`, kind: 'pin', top: 'yellow', bottom: 'red' });
    for (let i = 0; i < 4; i++) pool.push({ id: `mlB${i}`, kind: 'pin', top: 'yellow', bottom: 'blue' });
    for (let i = 0; i < 7; i++) pool.push({ id: `mlC${i}`, kind: 'cup', top: 'opaque' });
  } else {
    for (let i = 0; i < 7; i++) pool.push({ id: `mlP${i}`, kind: 'pin', top: 'yellow', bottom: alliance });
    for (let i = 0; i < 7; i++) pool.push({ id: `mlC${i}`, kind: 'cup', top: 'opaque' });
  }
  for (const p of pool) { p.matchload = true; defs[p.id] = p; }
  const pre = { id: 'preload', kind: 'pin', top: mode === 'skills' ? 'red' : alliance, bottom: 'yellow', preload: true };
  defs.preload = pre;
  return {
    defs,
    order,
    pool: pool.map((p) => p.id),
    state: {
      loose: new Set(order),
      pos: {},
      held: { pin: 'preload', cup: null },
      pool: new Set(pool.map((p) => p.id)),
      stacks,
      toggles: { top: 'yellow', left: 'yellow', right: 'yellow', bottom: 'yellow' },
      orient: {},
    },
  };
}

function cloneState(s) {
  const stacks = {};
  for (const k in s.stacks) stacks[k] = s.stacks[k].slice();
  return { loose: new Set(s.loose), pos: { ...s.pos }, held: { ...s.held }, pool: new Set(s.pool), stacks, toggles: { ...s.toggles }, orient: { ...s.orient } };
}

function labelOf(d) {
  if (!d) return '?';
  if (d.kind === 'cup') return d.matchload ? 'Match-load cup' : 'Cup';
  const c = d.top === d.bottom ? cap(d.top) + '/' + cap(d.bottom) : [d.top, d.bottom].map(cap).join('/');
  return (d.preload ? 'Preload ' : d.matchload ? 'Match-load ' : '') + c + ' pin';
}

function orientDef(d, orient) {
  const f = !!orient[d.id];
  if (d.kind === 'pin') return f ? { id: d.id, kind: 'pin', top: d.bottom, bottom: d.top } : { id: d.id, kind: 'pin', top: d.top, bottom: d.bottom };
  const top = f ? (d.top === 'clear' ? 'opaque' : 'clear') : d.top;
  return { id: d.id, kind: 'cup', top };
}
const cupBottom = (c) => (c.top === 'opaque' ? 'clear' : 'opaque');

function pinHalves(stack) {
  const out = [];
  for (let i = stack.length - 1; i >= 0; i--) {
    const e = stack[i];
    if (e.kind !== 'pin') continue;
    const above = stack[i + 1], below = stack[i - 1];
    out.push({ color: e.top, covered: !!above && cupBottom(above) === 'opaque', pin: i, half: 'top' });
    out.push({ color: e.bottom, covered: i === 0 || (below && below.top === 'opaque'), pin: i, half: 'bottom' });
  }
  return out;
}

const inMidfield = (x, y) => Math.abs(x - 72) + Math.abs(y - 72) <= 24;

function robotLocal(px, py, pose) {
  const dx = px - pose.x, dy = py - pose.y, c = Math.cos(pose.th), s = Math.sin(pose.th);
  return [dx * c + dy * s, -dx * s + dy * c];
}
function distToRobot(px, py, pose) {
  const [lx, ly] = robotLocal(px, py, pose);
  const ex = Math.max(Math.abs(lx) - app.cfg.robot.l / 2, 0), ey = Math.max(Math.abs(ly) - app.cfg.robot.w / 2, 0);
  return Math.hypot(ex, ey);
}
function distSegToRobot(a, b, pose) {
  let m = 1e9;
  for (let i = 0; i <= 24; i++) {
    const f = i / 24;
    m = Math.min(m, distToRobot(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, pose));
  }
  return m;
}
const backOnly = () => app.cfg.robot.scoring === 'backBack';
const canFront = () => !!app.cfg.robot.f2f;
const endAt = (i) => (app.sim && app.sim.res[i] && app.sim.res[i].scoreEnd) || 'back';
const curEnd = () => endAt(app.sim.res.length - 1);
const loaderEnd = ([lx, ly]) => [lx, ly + app.cfg.robot.l / 2 + 0.4];
const atLoader = (pose) => RED_LOADERS.find((ld) => { const e = loaderEnd(ld); return Math.hypot(pose.x - e[0], pose.y - e[1]) < 6; }) || null;
const loaderZone = (x, y) => RED_LOADERS.find(([lx, ly]) => Math.abs(x - lx) <= 9 && y - ly <= app.cfg.robot.l / 2 + 8) || null;
const nearLoader = (pose) => RED_LOADERS.some(([x, y]) => distToRobot(x, y, pose) <= 8);

function scoreState(st, pose, mode, alliance) {
  const A = mode === 'skills' ? 'red' : alliance, B = other(A);
  let conf = 0, tent = 0, opp = 0;
  const rows = [];
  const mid = !!pose && inMidfield(pose.x, pose.y);
  for (const g of GOALS) {
    let gc = 0, gt = 0;
    for (const h of pinHalves(st.stacks[g.id])) {
      if (h.covered) continue;
      const c = h.color;
      if (mode === 'skills') {
        if (c === 'yellow') {
          const owned = g.quad === 'mid' ? mid : st.toggles[g.quad] === QUADC[g.quad];
          if (owned) gc += 10; else gt += 10;
        } else if (g.quad === 'mid' || QUADC[g.quad] === c) gc += 5;
        else gt += 5;
      } else {
        if (c === A) gc += 5;
        else if (c === B) { opp += 5; if (g.kind === A) gt += 5; }
        else if (g.quad === 'mid') gt += 10;
        else {
          const owner = st.toggles[g.quad];
          if (owner === A) gc += 10;
          else { gt += 10; if (owner === B) opp += 10; }
        }
      }
    }
    conf += gc; tent += gt;
    if (gc || gt) rows.push({ name: g.name, conf: gc, tent: gt });
  }
  if (mode === 'skills' && mid) { conf += 8; rows.push({ name: 'Robot in Midfield', conf: 8, tent: 0 }); }
  return { conf, tent, opp, rows };
}

function resample(pts, ds) {
  const out = [[pts[0][0], pts[0][1]]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 1e-9) continue;
    let d = ds - carry;
    while (d <= L) { out.push([ax + (bx - ax) * d / L, ay + (by - ay) * d / L]); d += ds; }
    carry = L - (d - ds);
  }
  const last = pts[pts.length - 1], e = out[out.length - 1];
  const gap = Math.hypot(last[0] - e[0], last[1] - e[1]);
  if (gap > ds * 0.5) out.push([last[0], last[1]]);
  else if (out.length > 1) out[out.length - 1] = [last[0], last[1]];
  return out;
}

function chaikin(pts, iters) {
  let p = pts;
  for (let k = 0; k < iters; k++) {
    if (p.length < 3) return p;
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1];
      q.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

function buildProfile(pts, v0 = 0, v1 = 0) {
  const M = app.cfg.motion;
  const P = resample(pts, 0.5);
  const n = P.length;
  if (n < 2) {
    const a = 0;
    return { P: [P[0], P[0]], s: [0, 0], t: [0, 0], ang: [a, a], total: 0, len: 0, capStart: 0, capEnd: 0 };
  }
  const s = [0], seg = [0], hd = [];
  for (let i = 1; i < n; i++) {
    seg[i] = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    s[i] = s[i - 1] + seg[i];
  }
  for (let i = 0; i < n - 1; i++) hd[i] = Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]);
  const ang = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) ang[i] = hd[0];
    else if (i === n - 1) ang[i] = hd[n - 2];
    else ang[i] = hd[i - 1] + wrap(hd[i] - hd[i - 1]) / 2;
  }
  const v = [];
  for (let i = 0; i < n; i++) {
    let k = 0;
    if (i > 0 && i < n - 1) k = Math.abs(wrap(hd[i] - hd[i - 1])) / Math.max((seg[i] + seg[i + 1]) / 2, 1e-6);
    v[i] = k > 1e-6 ? Math.min(M.v, Math.sqrt(M.alat / k)) : M.v;
  }
  const capStart = n > 2 ? v[1] : M.v, capEnd = n > 2 ? v[n - 2] : M.v;
  v[0] = Math.min(v0, capStart);
  for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * M.a * seg[i]));
  v[n - 1] = Math.min(v1, capEnd, v[n - 1]);
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * M.a * seg[i + 1]));
  const t = [0];
  for (let i = 1; i < n; i++) {
    const avg = (v[i] + v[i - 1]) / 2;
    t[i] = t[i - 1] + (avg > 1e-3 ? seg[i] / avg : Math.sqrt(2 * seg[i] / M.a));
  }
  return { P, s, t, ang, total: t[n - 1], len: s[n - 1], capStart, capEnd, v0: v[0], v1: v[n - 1] };
}

function turnTime(d) {
  const M = app.cfg.motion, w = M.w * Math.PI / 180, a = M.wa * Math.PI / 180;
  if (d < 1e-6) return 0;
  if (d < w * w / a) return 2 * Math.sqrt(d / a);
  return d / w + w / a;
}
function turnDist(D, tau) {
  const M = app.cfg.motion, w = M.w * Math.PI / 180, a = M.wa * Math.PI / 180;
  const T = turnTime(D);
  if (tau >= T) return D;
  if (D < w * w / a) {
    const tp = Math.sqrt(D / a);
    return tau < tp ? 0.5 * a * tau * tau : D - 0.5 * a * (T - tau) ** 2;
  }
  const ta = w / a;
  if (tau < ta) return 0.5 * a * tau * tau;
  if (tau > T - ta) return D - 0.5 * a * (T - tau) ** 2;
  return 0.5 * a * ta * ta + w * (tau - ta);
}

function poseOnProfile(prof, tau, rev) {
  const { P, t, ang } = prof, n = P.length;
  if (tau <= 0) return { x: P[0][0], y: P[0][1], th: ang[0] + (rev ? Math.PI : 0) };
  if (tau >= t[n - 1]) return { x: P[n - 1][0], y: P[n - 1][1], th: ang[n - 1] + (rev ? Math.PI : 0) };
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= tau) lo = m; else hi = m; }
  const f = (tau - t[lo]) / Math.max(t[hi] - t[lo], 1e-9);
  return {
    x: P[lo][0] + (P[hi][0] - P[lo][0]) * f,
    y: P[lo][1] + (P[hi][1] - P[lo][1]) * f,
    th: ang[lo] + wrap(ang[hi] - ang[lo]) * f + (rev ? Math.PI : 0),
  };
}

function tryPlace(st, goal, step, p, F, end) {
  if (app.mode === 'match' && goal.kind !== 'neutral' && goal.kind !== p.alliance)
    return { kind: 'err', text: `This will not be scored in the goal you're currently on — ${goal.name} belongs to the other alliance (SG9).` };
  const items = [];
  if (st.held.pin && step.scorePin !== false) items.push('pin');
  if (st.held.cup && step.scoreCup !== false) items.push('cup');
  if (!items.length) return null;
  const stack = st.stacks[goal.id];
  const accepts = !stack.length || stack[stack.length - 1].kind === 'cup' ? 'pin' : 'cup';
  const front = end === 'front';
  let order = items;
  if (items.length === 2) {
    const fit = p.fit[st.held.cup] || 'auto';
    order = fit === 'auto' ? (accepts === 'pin' ? ['pin', 'cup'] : ['cup', 'pin']) : fit === 'pinBelow' ? ['pin', 'cup'] : ['cup', 'pin'];
  }
  if (order[0] !== accepts) {
    const why = !stack.length ? 'an empty goal only takes a pin' : stack[stack.length - 1].kind === 'pin' ? 'the top of this stack is a pin, so a cup has to go on next' : 'the top of this stack is a cup, so a pin has to go in next';
    return { kind: 'err', text: `This will not be scored in the goal you're currently on — ${why}.` };
  }
  if (order.includes('pin') && stack.filter((e) => e.kind === 'pin').length >= 6)
    return { kind: 'err', text: `This will not be scored in the goal you're currently on — ${goal.name} already has 6 pins (the max).` };
  const placed = [];
  for (const k of order) {
    const id = st.held[k];
    if (front) st.orient[id] = !st.orient[id];
    stack.push(orientDef(F.defs[id], st.orient));
    st.held[k] = null;
    placed.push(k);
  }
  return { kind: 'ok', text: `Scored ${placed.join(' + ')} on ${goal.name}${front ? ' with the front — each piece upside down' : ''}.`, placed };
}

function doActions(st, step, r, p, F) {
  const pose = r.pose;
  let best = null, bd = 1e9;
  const bestEnd = r.scoreEnd, so = (bestEnd === 'front' ? 1 : -1) * app.cfg.robot.l / 2;
  const bx = pose.x + Math.cos(pose.th) * so, by = pose.y + Math.sin(pose.th) * so;
  for (const g of GOALS) {
    const dc = Math.hypot(g.x - bx, g.y - by);
    if (dc <= 3.5 && dc < bd) { bd = dc; best = g; }
  }
  r.goal = best;
  r.goalEnd = best ? bestEnd : null;
  r.midEvents = [];
  const later = [];
  for (const id of step.pickups || []) {
    const d = F.defs[id];
    if (d && r.prof && st.loose.has(id) && !st.held[d.kind]) {
      const q = posOf(st, F, id);
      const tc = contactTime(r, (ps) => Math.hypot(ps.x + Math.cos(ps.th) * app.cfg.robot.l / 2 - q.x, ps.y + Math.sin(ps.th) * app.cfg.robot.l / 2 - q.y) <= 3);
      if (tc != null && tc < r.driveEnd - 0.05) {
        st.loose.delete(id);
        st.held[d.kind] = id;
        r.midEvents.push({ t: tc, id, kind: d.kind });
        continue;
      }
    }
    later.push(id);
  }
  const flips = { ...(step.flip || {}) };
  const doFlips = () => {
    for (const k of ['pin', 'cup']) {
      const id = st.held[k];
      if (id && flips[id]) { st.orient[id] = !st.orient[id]; delete flips[id]; }
    }
  };
  doFlips();
  if (best && (st.held.pin || st.held.cup)) {
    if (step.noScore) r.scoreMsg = { kind: 'info', text: `Swinging past ${best.name} — not scoring here.` };
    else r.scoreMsg = tryPlace(st, best, step, p, F, bestEnd);
  }
  for (const id of later) {
    const d = F.defs[id];
    if (!d) continue;
    const from = st.loose.has(id) ? 'field' : st.pool.has(id) ? 'pool' : null;
    if (!from) { r.msgs.push({ kind: 'err', text: `${labelOf(d)} is no longer available here.` }); continue; }
    if (st.held[d.kind]) { r.msgs.push({ kind: 'err', text: `Can't pick up ${labelOf(d)} — already holding a ${d.kind} (max 1 pin + 1 cup).` }); continue; }
    if (from === 'pool' && !nearLoader(pose)) r.msgs.push({ kind: 'warn', text: `${labelOf(d)} taken while the robot isn't at a red loader.` });
    (from === 'field' ? st.loose : st.pool).delete(id);
    st.held[d.kind] = id;
  }
  doFlips();
  for (const [id, [x, y]] of Object.entries(step.moves || {})) {
    if (!st.loose.has(id)) { r.msgs.push({ kind: 'warn', text: `${labelOf(F.defs[id])} isn't on the field here — not moved.` }); continue; }
    const q = posOf(st, F, id);
    r.tracks = r.tracks || {};
    let t0 = r.driveStart;
    if (r.prof) {
      const tc = contactTime(r, (ps) => distToRobot(q.x, q.y, ps) <= 0.5);
      if (tc != null) t0 = Math.max(r.driveStart, Math.min(tc, r.driveEnd - 0.25));
    }
    r.tracks[id] = [[t0, q.x, q.y], [r.driveEnd, x, y]];
    st.pos[id] = { x, y, lying: q.lying ?? null };
  }
  for (const k of step.drops || []) {
    const id = st.held[k];
    if (!id) continue;
    st.held[k] = null;
    st.loose.add(id);
    const o = app.cfg.robot.l / 2 + 2;
    st.pos[id] = { x: pose.x + Math.cos(pose.th) * o, y: pose.y + Math.sin(pose.th) * o, lying: null };
  }
  r.nearToggles = TOGGLES.filter((tg) => distSegToRobot(tg.a, tg.b, pose) <= 5).map((tg) => tg.id);
  for (const [tid, c] of Object.entries(step.toggles || {})) {
    if (r.nearToggles.includes(tid)) st.toggles[tid] = c;
    else r.msgs.push({ kind: 'warn', text: `${cap(tid)} toggle is out of reach from here — not set.` });
  }
  r.nearby = [...st.loose].filter((id) => {
    const q = posOf(st, F, id);
    return distToRobot(q.x, q.y, pose) <= 6;
  });
  if (step.type === 'seg') {
    const { w, l } = app.cfg.robot, c = Math.cos(pose.th), s = Math.sin(pose.th);
    const outside = [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a, b]) => {
      const X = pose.x + a * l / 2 * c - b * w / 2 * s, Y = pose.y + a * l / 2 * s + b * w / 2 * c;
      return X < -0.3 || X > 144.3 || Y < -0.3 || Y > 144.3;
    });
    if (outside) r.msgs.push({ kind: 'warn', text: 'The robot ends partly outside the field.' });
  }
  r.err = r.msgs.some((m) => m.kind === 'err') || (r.scoreMsg && r.scoreMsg.kind === 'err');
}

const posOf = (st, F, id) => st.pos[id] || F.defs[id];

function pushPieces(st, F, r, step) {
  const { w, l } = app.cfg.robot, skip = new Set(step.pickups || []), tracks = {};
  const { P, t: T, ang } = r.prof;
  for (let i = 0; i < P.length; i++) {
    const pose = { x: P[i][0], y: P[i][1], th: ang[i] + (r.rev ? Math.PI : 0) };
    const c = Math.cos(pose.th), s = Math.sin(pose.th);
    for (const id of st.loose) {
      if (skip.has(id)) continue;
      const d = F.defs[id], q = posOf(st, F, id);
      const rad = d.kind === 'cup' ? 1.6 : q.lying != null ? 1.2 : 0.8;
      const [lx, ly] = robotLocal(q.x, q.y, pose);
      const px = l / 2 + rad - Math.abs(lx), py = w / 2 + rad - Math.abs(ly);
      if (px <= 0 || py <= 0) continue;
      let nx = lx, ny = ly;
      if (px < py) nx = Math.sign(lx || 1) * (l / 2 + rad + 0.05);
      else ny = Math.sign(ly || 1) * (w / 2 + rad + 0.05);
      const X = Math.min(144 - rad, Math.max(rad, pose.x + nx * c - ny * s));
      const Y = Math.min(144 - rad, Math.max(rad, pose.y + nx * s + ny * c));
      if (!tracks[id]) tracks[id] = [[r.driveStart + (i ? T[i - 1] : 0), q.x, q.y]];
      tracks[id].push([r.driveStart + T[i], X, Y]);
      st.pos[id] = { x: X, y: Y, lying: q.lying ?? null };
    }
  }
  r.tracks = tracks;
}

function contactTime(r, test) {
  const { P, t: T, ang } = r.prof;
  for (let i = 0; i < P.length; i++) {
    if (test({ x: P[i][0], y: P[i][1], th: ang[i] + (r.rev ? Math.PI : 0) })) return r.driveStart + T[i];
  }
  return null;
}

function applyMid(st, r, t) {
  const ev = (r.midEvents || []).filter((e) => e.t <= t);
  if (!ev.length) return st;
  const loose = new Set(st.loose), held = { ...st.held };
  for (const e of ev) { loose.delete(e.id); held[e.kind] = e.id; }
  return { ...st, loose, held };
}

function applyTracks(st, r, t) {
  if (!r.tracks) return st;
  const pos = { ...st.pos };
  for (const [id, tr] of Object.entries(r.tracks)) {
    if (!st.loose.has(id)) continue;
    let k = 0;
    while (k < tr.length - 1 && tr[k + 1][0] <= t) k++;
    const a = tr[k], b = tr[Math.min(k + 1, tr.length - 1)];
    const f = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0;
    const base = st.pos[id] || app.sim.F.defs[id];
    pos[id] = { x: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f, lying: base.lying ?? null };
  }
  return { ...st, pos };
}

function arcPts(a) {
  const n = Math.max(2, Math.ceil(a.r * a.sweep / 0.5) + 1), out = [];
  for (let i = 0; i < n; i++) {
    const phi = a.a0 + a.s * a.sweep * i / (n - 1);
    out.push([a.cx + a.r * Math.cos(phi), a.cy + a.r * Math.sin(phi)]);
  }
  return out;
}
const arcHeading = (a, phi, rev) => phi + (a.face === 'pivot' ? 0 : a.s * Math.PI / 2) + (rev ? Math.PI : 0);
const arcEndTh = (step) => arcHeading(step.arc, step.arc.a0 + step.arc.s * step.arc.sweep, step.reverse);
function setArcEnd(step, H) {
  const a = step.arc, phi = hToTh(H) - (step.reverse ? Math.PI : 0) - (a.face === 'pivot' ? 0 : a.s * Math.PI / 2);
  let sw = mod2pi(a.s * (phi - a.a0));
  if (sw < 0.02) sw = 2 * Math.PI;
  a.sweep = sw;
  step.pts = arcPts(a);
}
function simplifyDP(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay);
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const d = L < 1e-9 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = true; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function hermitePath(P, t0, t1) {
  const n = P.length, M = [];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  for (let i = 0; i < n; i++) {
    if (i === 0) M[i] = sub(P[1], P[0]);
    else if (i === n - 1) M[i] = sub(P[n - 1], P[n - 2]);
    else { const d = sub(P[i + 1], P[i - 1]); M[i] = [d[0] / 2, d[1] / 2]; }
  }
  const mag = (a, b) => Math.min(Math.hypot(...sub(a, b)) * 0.9, 36);
  if (t0 != null) { const l = mag(P[1], P[0]); M[0] = [Math.cos(t0) * l, Math.sin(t0) * l]; }
  if (t1 != null) { const l = mag(P[n - 1], P[n - 2]); M[n - 1] = [Math.cos(t1) * l, Math.sin(t1) * l]; }
  const out = [P[0].slice()];
  for (let i = 0; i < n - 1; i++) {
    const k = Math.max(4, Math.ceil(Math.hypot(...sub(P[i + 1], P[i])) / 0.25));
    for (let j = 1; j <= k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      out.push([0, 1].map((c) => h00 * P[i][c] + h10 * M[i][c] + h01 * P[i + 1][c] + h11 * M[i + 1][c]));
    }
  }
  return resample(out, 0.5);
}

function clampHeading(th, sh) {
  if (sh.endH == null) return th;
  const c = hToTh(sh.endH), tol = Math.max(0, +sh.endTol || 0) * Math.PI / 180;
  return c + Math.max(-tol, Math.min(tol, wrap(th - c)));
}

function shapeCurve(step, startTh) {
  const sh = step.shape, rev = !!step.reverse, L = app.cfg.robot.l, R = rev ? Math.PI : 0;
  let ctrl = simplifyDP(step.raw, 0.3 + (sh.polish ?? 0.35) * 6);
  const g = sh.goal ? GOALS.find((x) => x.id === sh.goal) : null;
  let endTravel = null;
  if (g) {
    const Q = step.raw[step.raw.length - 1];
    let th = Math.atan2(Q[1] - g.y, Q[0] - g.x) + (rev ? 0 : Math.PI);
    th = clampHeading(th, sh);
    const off = rev ? L / 2 : -L / 2;
    ctrl = ctrl.filter((p, i) => i === 0 || Math.hypot(p[0] - g.x, p[1] - g.y) > RING_R + 3);
    ctrl.push([g.x + Math.cos(th) * off, g.y + Math.sin(th) * off]);
    endTravel = th - R;
  } else if (sh.loader) {
    const [lx, ly] = sh.loader, end = [lx, ly + L / 2 + 0.4], stage = [lx, end[1] + 7];
    ctrl = ctrl.filter((p, i) => i === 0 || !(Math.abs(p[0] - lx) < 10 && p[1] < stage[1] + 3));
    if (ctrl[ctrl.length - 1][1] > stage[1] + 2) ctrl.push(stage);
    ctrl.push(end);
    endTravel = -Math.PI / 2;
  } else if (sh.endH != null && ctrl.length >= 2) {
    const n = ctrl.length;
    const nat = Math.atan2(ctrl[n - 1][1] - ctrl[n - 2][1], ctrl[n - 1][0] - ctrl[n - 2][0]) + R;
    endTravel = clampHeading(nat, sh) - R;
  }
  if (ctrl.length < 2) return { pts: step.raw.slice(), endTravel: null, startTravel: null };
  const startTravel = sh.smoothStart ? startTh + R : null;
  return { pts: hermitePath(ctrl, startTravel, endTravel), endTravel, startTravel };
}

function bezFromPts(P) {
  const A = simplifyDP(P, 0.75), n = A.length, m = P.length - 1;
  const unit = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const a = A.map((p, i) => {
    let u;
    if (i === 0) u = unit([P[Math.min(3, m)][0] - P[0][0], P[Math.min(3, m)][1] - P[0][1]]);
    else if (i === n - 1) u = unit([P[m][0] - P[Math.max(m - 3, 0)][0], P[m][1] - P[Math.max(m - 3, 0)][1]]);
    else u = unit([A[i + 1][0] - A[i - 1][0], A[i + 1][1] - A[i - 1][1]]);
    const li = i > 0 ? Math.hypot(p[0] - A[i - 1][0], p[1] - A[i - 1][1]) / 3 : 0;
    const lo = i < n - 1 ? Math.hypot(A[i + 1][0] - p[0], A[i + 1][1] - p[1]) / 3 : 0;
    return { p: p.slice(), hi: [p[0] - u[0] * li, p[1] - u[1] * li], ho: [p[0] + u[0] * lo, p[1] + u[1] * lo] };
  });
  return { a };
}

function cubicAt(P0, C1, C2, P3, t) {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * P0[0] + b * C1[0] + c * C2[0] + d * P3[0], a * P0[1] + b * C1[1] + c * C2[1] + d * P3[1]];
}

function bezPts(b) {
  const out = [b.a[0].p.slice()];
  for (let i = 0; i < b.a.length - 1; i++) {
    const A = b.a[i], B = b.a[i + 1];
    const k = Math.max(8, Math.ceil(Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1]) / 0.25));
    for (let j = 1; j <= k; j++) out.push(cubicAt(A.p, A.ho, B.hi, B.p, j / k));
  }
  return resample(out, 0.5);
}

function reattach(step, start) {
  if (!step) return;
  if (step.bez) {
    const a0 = step.bez.a[0], dx = start[0] - a0.p[0], dy = start[1] - a0.p[1];
    a0.p = start.slice();
    a0.ho = [a0.ho[0] + dx, a0.ho[1] + dy];
    a0.hi = a0.p.slice();
  }
  step.pts[0] = start.slice();
  if (step.raw) step.raw[0] = start.slice();
  if (step.arc) {
    const a = step.arc;
    a.r = Math.hypot(start[0] - a.cx, start[1] - a.cy);
    a.a0 = Math.atan2(start[1] - a.cy, start[0] - a.cx);
    step.pts = arcPts(a);
  }
}

function gapOf(p, step, i) {
  if (step.gap != null) return Math.max(0, +step.gap || 0);
  if (+step.delay > 0) return +step.delay;
  return step.type === 'seg' && i < p.steps.length - 1 ? Math.max(0, +p.gap || 0) : 0;
}
function junctions(p, res) {
  const M = app.cfg.motion, n = p.steps.length, J = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a = p.steps[i], b = p.steps[i + 1], ra = res[i], rb = res[i + 1];
    if (a.type !== 'seg' || b.type !== 'seg' || a.turn || b.turn || !ra.prof || !rb.prof) continue;
    if (ra.prof.len < 0.5 || rb.prof.len < 0.5 || gapOf(p, a, i) > 0 || !!a.reverse !== !!b.reverse) continue;
    if (Math.abs(rb.turnRaw) > 0.06 || (ra.scoreMsg && ra.scoreMsg.kind === 'ok') || (a.drops && a.drops.length)) continue;
    J[i] = Math.min(ra.prof.capEnd * ra.speed, rb.prof.capStart * rb.speed);
  }
  for (let i = n - 2; i >= 1; i--) if (J[i]) J[i] = Math.min(J[i], Math.sqrt(J[i + 1] ** 2 + 2 * M.a * res[i + 1].speed ** 2 * res[i + 1].prof.len));
  for (let i = 1; i < n - 1; i++) if (J[i]) J[i] = Math.min(J[i], Math.sqrt(J[i - 1] ** 2 + 2 * M.a * res[i].speed ** 2 * res[i].prof.len));
  return J;
}
function simulate() {
  const first = simRun(null), J = junctions(plan(), first.res);
  return J.some((v) => v > 0) ? simRun(J) : first;
}
function simRun(J) {
  const p = plan(), F = buildField(app.mode, p.alliance), st = F.state;
  st.orient = { ...p.orient };
  const initial = cloneState(st);
  const res = [];
  let t = 0, pose = { x: p.start.x, y: p.start.y, th: hToTh(p.start.h) }, endMode = 'back';
  p.steps.forEach((step, i) => {
    if (step.scoreEnd) endMode = step.scoreEnd;
    const r = { i, t0: t, msgs: [], startPose: { ...pose }, turnD: 0, turnDur: 0, scoreEnd: canFront() ? endMode : 'back' };
    if (step.type === 'seg') {
      let shaped = step.shape && step.raw && !step.bez ? shapeCurve(step, pose.th) : null;
      if (step.bez) {
        const a = step.bez.a, f = a[0], l = a[a.length - 1];
        const dir = (p, q) => (Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : null);
        shaped = { pts: bezPts(step.bez), startTravel: dir(f.p, f.ho), endTravel: dir(l.hi, l.p) };
      }
      if (!shaped && step.ends && !step.arc) shaped = { pts: step.pts, startTravel: step.ends[0], endTravel: step.ends[1] };
      if (shaped) step.pts = shaped.pts;
      r.speed = Math.min(3, Math.max(0.1, +step.speed || 1)) * Math.min(3, Math.max(0.1, +p.speed || 1));
      const prof = buildProfile(step.pts, J ? (J[i - 1] || 0) / r.speed : 0, J ? (J[i] || 0) / r.speed : 0);
      if (shaped && shaped.endTravel != null) prof.ang[prof.ang.length - 1] = shaped.endTravel;
      if (shaped && shaped.startTravel != null) prof.ang[0] = shaped.startTravel;
      if (step.arc) {
        const a = step.arc, m = prof.P.length - 1;
        prof.ang = prof.P.map(([x, y]) => arcHeading(a, Math.atan2(y - a.cy, x - a.cx), false));
        prof.ang[0] = arcHeading(a, a.a0, false);
        prof.ang[m] = arcHeading(a, a.a0 + a.s * a.sweep, false);
        for (let j = 1; j <= m; j++) prof.ang[j] = prof.ang[j - 1] + wrap(prof.ang[j] - prof.ang[j - 1]);
      }
      if (r.speed !== 1) { prof.t = prof.t.map((x) => x / r.speed); prof.total /= r.speed; }
      r.prof = prof;
      r.rev = !!step.reverse;
      const th0 = prof.ang[0] + (r.rev ? Math.PI : 0);
      const d = wrap(th0 - pose.th);
      r.turnRaw = d;
      r.turnD = Math.abs(d) < 0.017 || (J && J[i - 1] > 0) ? 0 : d;
      r.vIn = prof.v0 * r.speed;
      r.vOut = prof.v1 * r.speed;
      r.turnDur = turnTime(Math.abs(r.turnD)) / r.speed;
      r.driveStart = t + r.turnDur;
      r.driveEnd = r.driveStart + prof.total;
      t = r.driveEnd;
      const n = prof.P.length - 1;
      pose = { x: prof.P[n][0], y: prof.P[n][1], th: prof.ang[n] + (r.rev ? Math.PI : 0) };
    } else {
      r.driveStart = r.driveEnd = t;
    }
    r.pose = { ...pose };
    if (step.type === 'seg' && step.push) pushPieces(st, F, r, step);
    doActions(st, step, r, p, F);
    r.snap = cloneState(st);
    r.gap = gapOf(p, step, i);
    t += r.gap / 1000;
    r.t1 = t;
    res.push(r);
  });
  return { F, initial, res, total: t };
}

function frameAt(t) {
  const { res, initial } = app.sim;
  let k = res.length - 1;
  for (let i = 0; i < res.length; i++) if (t < res[i].t1 || i === res.length - 1) { k = i; break; }
  const r = res[k];
  const prevSnap = k > 0 ? res[k - 1].snap : initial;
  if (r.prof && t < r.driveEnd) {
    if (t < r.driveStart) {
      const tau = Math.max(0, t - r.t0);
      const ang = r.startPose.th + Math.sign(r.turnD) * turnDist(Math.abs(r.turnD), tau * r.speed);
      return { st: applyTracks(prevSnap, r, t), pose: { x: r.startPose.x, y: r.startPose.y, th: ang }, k };
    }
    return { st: applyMid(applyTracks(prevSnap, r, t), r, t), pose: poseOnProfile(r.prof, t - r.driveStart, r.rev), k };
  }
  if (!r.prof && k === 0 && t < r.driveEnd) return { st: prevSnap, pose: r.pose, k };
  return { st: r.snap, pose: r.pose, k };
}

function flipsAt(t) {
  const out = [], res = app.sim.res;
  res.forEach((r, i) => {
    const prev = i ? res[i - 1].snap.toggles : app.sim.initial.toggles;
    for (const id in r.snap.toggles) {
      if (r.snap.toggles[id] === prev[id]) continue;
      const p = (t - r.driveEnd) / 0.45;
      if (p >= 0 && p < 1) out.push({ id, from: prev[id], to: r.snap.toggles[id], p });
    }
  });
  return out;
}

function resimulate() {
  app.sim = simulate();
  if (app.sel >= plan().steps.length) app.sel = plan().steps.length - 1;
  save();
  renderAll();
}

/* ---------- drawing ---------- */

const cv = $('#field');
const ctx = cv.getContext('2d');
let cssSize = 600;
let drawQueued = false;
function requestDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => { drawQueued = false; drawMain(); });
}

function fitCanvas() {
  const wrapEl = $('#canvasWrap');
  const s = Math.max(240, Math.floor(Math.min(wrapEl.clientWidth, wrapEl.clientHeight)));
  cssSize = s;
  const dpr = window.devicePixelRatio || 1;
  cv.style.width = cv.style.height = s + 'px';
  cv.width = cv.height = Math.round(s * dpr);
  requestDraw();
}

function setView(c, ox, oy, size, dpr) {
  const k = size / VSIZE;
  c.setTransform(dpr * k, 0, 0, dpr * k, dpr * (ox - VMIN * k), dpr * (oy - VMIN * k));
}

function octagon(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + i * Math.PI / 4;
    c[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(a), y + r * Math.sin(a));
  }
  c.closePath();
}
function hexagon(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    c[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(a), y + r * Math.sin(a));
  }
  c.closePath();
}

function drawCup(c, x, y, top, scale = 1, hl = false) {
  const r = 1.6 * scale;
  octagon(c, x, y, r);
  if (top === 'opaque') { c.fillStyle = '#2d2f33'; c.fill(); c.strokeStyle = '#80848c'; }
  else { c.fillStyle = 'rgba(200,225,255,0.28)'; c.fill(); c.strokeStyle = 'rgba(235,245,255,0.95)'; }
  c.lineWidth = 0.22 * scale;
  c.stroke();
  c.beginPath();
  c.arc(x, y, 0.95 * scale, 0, Math.PI * 2);
  c.strokeStyle = top === 'opaque' ? '#55595f' : 'rgba(235,245,255,0.6)';
  c.lineWidth = 0.15 * scale;
  c.stroke();
  if (hl) highlightRing(c, x, y, r + 0.6);
}
function drawPinStanding(c, x, y, top, bottom, scale = 1, hl = false) {
  hexagon(c, x, y, 0.95 * scale);
  c.fillStyle = COL[bottom];
  c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.55)';
  c.lineWidth = 0.14 * scale;
  c.stroke();
  hexagon(c, x, y, 0.68 * scale);
  c.fillStyle = COL[top];
  c.fill();
  if (hl) highlightRing(c, x, y, 1.6 * scale);
}
function drawPinLying(c, x, y, ang, tip, base, hl = false) {
  c.save();
  c.translate(x, y);
  c.rotate(ang);
  const half = (x0, x1, w0, w1, col) => {
    c.beginPath();
    c.moveTo(x0, -w0); c.lineTo(x1, -w1); c.lineTo(x1, w1); c.lineTo(x0, w0); c.closePath();
    c.fillStyle = COL[col]; c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.12; c.stroke();
  };
  half(-3.25, 0, 0.55, 0.8, base);
  half(0, 3.25, 0.8, 1.05, tip);
  c.restore();
  if (hl) highlightRing(c, x, y, 3.8);
}
function highlightRing(c, x, y, r) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.strokeStyle = '#3fb6ff';
  c.lineWidth = 0.35;
  c.stroke();
}

function drawStackBadge(c, g, stack) {
  const halves = pinHalves(stack);
  if (!halves.length) return;
  const H = 4.2, w = 1.15, W = w * halves.length, x0 = g.x + 3, y0 = g.y - 3 - H - 1.2;
  c.save();
  c.fillStyle = 'rgba(10,12,16,0.85)';
  c.fillRect(x0 - 0.4, y0 - 0.4, W + 0.8, H + 0.8);
  halves.forEach((h, i) => {
    const x = x0 + i * w;
    c.fillStyle = COL[h.color];
    c.fillRect(x, y0, w, h.covered ? H / 2 : H);
    if (h.covered) { c.fillStyle = COL.gray; c.fillRect(x, y0 + H / 2, w, H / 2); }
  });
  c.strokeStyle = '#111';
  halves.forEach((h, i) => {
    if (!i) return;
    c.lineWidth = i % 2 === 0 ? 0.3 : 0.12;
    c.beginPath(); c.moveTo(x0 + i * w, y0); c.lineTo(x0 + i * w, y0 + H); c.stroke();
  });
  c.strokeStyle = '#e8eaef';
  c.lineWidth = 0.18;
  c.strokeRect(x0, y0, W, H);
  c.restore();
}

function drawRobot(c, pose, held, defs, orient, alliance, ghost) {
  const { w, l } = app.cfg.robot;
  c.save();
  c.translate(pose.x, pose.y);
  c.rotate(pose.th);
  c.globalAlpha = ghost ? 0.45 : 1;
  c.fillStyle = alliance === 'blue' ? 'rgba(29,155,240,0.30)' : 'rgba(232,40,63,0.30)';
  c.strokeStyle = alliance === 'blue' ? '#7cc8ff' : '#ff8091';
  c.lineWidth = 0.45;
  c.beginPath();
  c.rect(-l / 2, -w / 2, l, w);
  c.fill();
  c.stroke();
  c.fillStyle = '#ffffff';
  c.fillRect(l / 2 - 0.9, -w / 2, 0.9, w);
  c.fillStyle = COL.yellow;
  c.fillRect(-l / 2, -w * 0.25, 0.8, w * 0.5);
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.moveTo(l / 2 - 1.6, 0); c.lineTo(l / 2 - 4.6, -2.4); c.lineTo(l / 2 - 4.6, 2.4); c.closePath();
  c.fill();
  c.restore();
  c.save();
  c.globalAlpha = ghost ? 0.6 : 1;
  const cs = Math.cos(pose.th), sn = Math.sin(pose.th);
  const at = (f, s) => [pose.x + cs * f - sn * s, pose.y + sn * f + cs * s];
  if (held.cup) { const d = orientDef(defs[held.cup], orient); const [x, y] = at(-1, 2.2); drawCup(c, x, y, d.top, 1.1); }
  if (held.pin) { const d = orientDef(defs[held.pin], orient); const [x, y] = at(-1, -2.2); drawPinStanding(c, x, y, d.top, d.bottom, 1.2); }
  c.restore();
}

function drawPaths(c, sim, sel, dim) {
  const p = plan();
  p.steps.forEach((step, i) => {
    if (step.type !== 'seg') return;
    const r = sim.res[i];
    const pts = r.prof.P;
    c.save();
    c.globalAlpha = dim ? 0.55 : (i === sel ? 1 : 0.8);
    c.lineJoin = c.lineCap = 'round';
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.lineWidth = i === sel ? 1.5 : 1.1;
    c.beginPath();
    pts.forEach(([x, y], j) => c[j ? 'lineTo' : 'moveTo'](x, y));
    c.stroke();
    c.strokeStyle = r.err ? '#ff5a5f' : step.reverse ? '#ffa630' : '#36e0ff';
    c.lineWidth = i === sel ? 0.85 : 0.55;
    c.stroke();
    const mid = pts[Math.floor(pts.length / 2)], mid2 = pts[Math.min(Math.floor(pts.length / 2) + 1, pts.length - 1)];
    if (mid && mid2 && (mid[0] !== mid2[0] || mid[1] !== mid2[1])) {
      const a = Math.atan2(mid2[1] - mid[1], mid2[0] - mid[0]);
      c.save();
      c.translate(mid[0], mid[1]);
      c.rotate(a);
      c.beginPath(); c.moveTo(1.4, 0); c.lineTo(-1, -1.1); c.lineTo(-1, 1.1); c.closePath();
      c.fillStyle = c.strokeStyle; c.fill();
      c.restore();
    }
    const e = pts[pts.length - 1];
    c.beginPath(); c.arc(e[0], e[1], 1.5, 0, Math.PI * 2);
    c.fillStyle = i === sel ? '#ffffff' : '#1b1f27'; c.fill();
    c.lineWidth = 0.25; c.stroke();
    c.fillStyle = i === sel ? '#111' : '#fff';
    c.font = '600 1.7px Inter, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(i), e[0], e[1] + 0.1);
    c.restore();
  });
}

function drawScene(c, ox, oy, size, dpr, opts) {
  const { st, pose, dimPath, sel, ghost, hover, hoverGoal } = opts;
  const sim = app.sim, F = sim.F, p = plan();
  setView(c, ox, oy, size, dpr);
  c.fillStyle = '#16181d';
  c.fillRect(VMIN, VMIN, VSIZE, VSIZE);
  if (img.complete && img.naturalWidth) c.drawImage(img, VMIN, VMIN, VSIZE, VSIZE);
  for (const tg of TOGGLES) {
    let [x, y, w, h] = tg.rect, col = st.toggles[tg.id];
    const fl = (opts.flips || []).find((f) => f.id === tg.id);
    if (fl) {
      col = fl.p < 0.5 ? fl.from : fl.to;
      const k = Math.max(0.08, Math.abs(Math.cos(fl.p * Math.PI)));
      if (w > h) { y += h * (1 - k) / 2; h *= k; } else { x += w * (1 - k) / 2; w *= k; }
      c.fillStyle = '#16181d';
      c.fillRect(tg.rect[0], tg.rect[1], tg.rect[2], tg.rect[3]);
    }
    c.fillStyle = COL[col];
    c.fillRect(x, y, w, h);
    c.strokeStyle = DARK[col];
    c.lineWidth = 0.3;
    c.strokeRect(x, y, w, h);
    if (fl) {
      c.save();
      c.globalAlpha = 1 - fl.p;
      c.strokeStyle = '#ffffff';
      c.lineWidth = 0.5;
      c.strokeRect(tg.rect[0] - 0.6, tg.rect[1] - 0.6, tg.rect[2] + 1.2, tg.rect[3] + 1.2);
      c.restore();
    }
  }
  if (opts.rings) {
    for (const ld of RED_LOADERS) {
      const on = opts.hoverLoader === ld;
      c.save();
      c.setLineDash([1.4, 1.2]);
      c.strokeStyle = on ? 'rgba(255,214,10,0.95)' : 'rgba(255,255,255,0.16)';
      c.lineWidth = on ? 0.45 : 0.25;
      c.strokeRect(ld[0] - 6, ld[1] + 0.3, 12, 8);
      c.restore();
    }
  }
  for (const g of GOALS) {
    const s = st.stacks[g.id];
    if (opts.rings) {
      c.save();
      c.setLineDash([1.4, 1.2]);
      c.strokeStyle = opts.hoverRing === g.id ? 'rgba(255,214,10,0.95)' : 'rgba(255,255,255,0.16)';
      c.lineWidth = opts.hoverRing === g.id ? 0.45 : 0.25;
      c.beginPath();
      c.arc(g.x, g.y, RING_R, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    if (hoverGoal === g.id) highlightRing(c, g.x, g.y, 3.6);
    if (!s.length) continue;
    const top = s[s.length - 1];
    if (top.kind === 'pin') drawPinStanding(c, g.x, g.y, top.top, top.bottom, 1.15);
    else drawCup(c, g.x, g.y, top.top, 1.05);
  }
  const loose = F.order.filter((id) => st.loose.has(id)).concat([...st.loose].filter((id) => !F.order.includes(id)));
  const dp = opts.dragPiece;
  const posFor = (id) => (dp && dp.id === id ? { ...posOf(st, F, id), x: dp.x, y: dp.y } : posOf(st, F, id));
  for (const id of loose) {
    const d = F.defs[id];
    if (d.kind !== 'cup') continue;
    const q = posFor(id);
    drawCup(c, q.x, q.y, orientDef(d, st.orient || p.orient).top, 1, hover === id);
  }
  for (const id of loose) {
    const d = F.defs[id];
    if (d.kind !== 'pin') continue;
    const q = posFor(id), o = orientDef(d, st.orient || p.orient);
    if (q.lying != null) drawPinLying(c, q.x, q.y, q.lying, d.top, d.bottom, hover === id);
    else drawPinStanding(c, q.x, q.y, o.top, o.bottom, 1, hover === id);
  }
  if (!dimPath) drawPaths(c, sim, sel, false);
  if (opts.bez) {
    const a = opts.bez.a, n = a.length;
    c.save();
    c.lineWidth = 0.16;
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    a.forEach((A, i) => {
      for (const k of [i > 0 ? 'hi' : null, i < n - 1 ? 'ho' : null]) {
        if (!k) continue;
        c.beginPath(); c.moveTo(A.p[0], A.p[1]); c.lineTo(A[k][0], A[k][1]); c.stroke();
        c.beginPath(); c.arc(A[k][0], A[k][1], 0.6, 0, Math.PI * 2);
        c.fillStyle = '#ffd60a'; c.fill(); c.stroke();
      }
      c.beginPath(); c.rect(A.p[0] - 0.55, A.p[1] - 0.55, 1.1, 1.1);
      c.fillStyle = i === 0 || i === n - 1 ? 'rgba(0,0,0,0.6)' : '#ffffff';
      c.fill(); c.stroke();
    });
    c.restore();
  }
  if (ghost) drawRobot(c, ghost, {}, F.defs, p.orient, p.alliance, true);
  drawRobot(c, pose, st.held, F.defs, st.orient || p.orient, p.alliance, false);
  for (const g of GOALS) drawStackBadge(c, g, st.stacks[g.id]);
  if (opts.rings) {
    const cn = app.cfg.ui.corner, R = cn.includes('r'), B = cn.includes('b');
    c.save();
    c.font = '700 2.4px Inter, sans-serif';
    c.textAlign = R ? 'right' : 'left';
    c.textBaseline = B ? 'bottom' : 'top';
    c.fillStyle = 'rgba(0,0,0,0.6)';
    const tx = R ? 141 : 3, ty = B ? 141 : 3, w = c.measureText('(72, 72)').width;
    c.fillRect(R ? tx - w - 0.6 : tx - 0.6, B ? ty - 3 : ty - 0.4, w + 1.2, 3.4);
    c.fillStyle = '#ffffff';
    c.fillText('(72, 72)', tx, ty);
    c.restore();
  }
  if (opts.preview) {
    const pv = opts.preview;
    c.save();
    c.setLineDash([1.2, 1]);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 0.4;
    for (const line of pv.lines) {
      c.beginPath();
      line.forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](q[0], q[1]));
      c.stroke();
    }
    if (pv.pose) {
      const { w, l } = app.cfg.robot;
      c.translate(pv.pose.x, pv.pose.y);
      c.rotate(pv.pose.th);
      c.strokeStyle = 'rgba(255,255,255,0.8)';
      c.strokeRect(-l / 2, -w / 2, l, w);
      c.setLineDash([]);
      c.lineWidth = 0.7;
      c.beginPath(); c.moveTo(l / 2, -w / 2); c.lineTo(l / 2, w / 2); c.stroke();
    }
    c.restore();
  }
}

function currentFrame() {
  if (app.view === 'time') return frameAt(app.playT);
  const r = app.sim.res[app.sel];
  return { st: r.snap, pose: r.pose, k: app.sel };
}

function drawMain() {
  if (!app.sim) return;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  const f = currentFrame();
  const r = app.sim.res[app.sel];
  const lastPose = app.sim.res[app.sim.res.length - 1].pose;
  drawScene(ctx, 0, 0, cssSize, dpr, {
    st: f.st,
    pose: f.pose,
    sel: app.view === 'edit' ? app.sel : -1,
    dimPath: app.view === 'time',
    ghost: app.view === 'edit' && app.sel !== app.sim.res.length - 1 ? lastPose : null,
    hover: app.hover,
    hoverGoal: app.view === 'edit' && r.goal ? r.goal.id : null,
    preview: drag && drag.kind === 'draw' ? drag.preview || { lines: [[drag.from, ...drag.raw]] } : hoverPreview,
    rings: app.view === 'edit',
    flips: app.view === 'time' ? flipsAt(app.playT) : null,
    bez: selSeg() ? selSeg().bez : null,
    hoverRing: app.hoverRing,
    hoverLoader: app.hoverLoader,
    dragPiece: app.dragPiece,
  });
  updateTop(f);
}

/* ---------- top bar ---------- */

function updateTop(f) {
  const p = plan();
  const sc = scoreState(f.st, f.pose, app.mode, p.alliance);
  $('#score').textContent = sc.conf;
  $('#tent').textContent = sc.tent ? `(+${sc.tent})` : '';
  $('#oppScore').textContent = app.mode === 'match' ? `${cap(other(p.alliance))}: ${sc.opp}` : '';
  $('#scoreBox').title = sc.rows.map((r) => `${r.name}: ${r.conf}${r.tent ? ` (+${r.tent})` : ''}`).join('\n') || 'Nothing scored yet';
  const lim = LIMIT[app.mode];
  const t = app.view === 'time' ? app.playT : app.sim.res[app.sel].t1;
  const tm = $('#timer');
  tm.textContent = fmtT(t);
  tm.classList.toggle('over', t > lim + 1e-9);
  $('#timerSub').textContent = `total ${fmtT(app.sim.total)} / ${lim}s`;
  $('#scrub').max = Math.max(app.sim.total, 0.01);
  if (app.view === 'time') $('#scrub').value = app.playT;
  else $('#scrub').value = app.sim.res[app.sel].t1;
  $('#scrubLbl').textContent = fmtT(+$('#scrub').value);
}

/* ---------- sidebar ---------- */

function sw(colors) {
  return `<span class="sw2">${colors.map((c) => `<i style="background:${COL[c] || c}"></i>`).join('')}</span>`;
}
function chipFor(d, orient) {
  if (d.kind === 'pin') { const o = orientDef(d, orient); return `${sw([o.top, o.bottom])} ${labelOf(d)}`; }
  const o = orientDef(d, orient);
  return `${sw([o.top === 'clear' ? '#cfe3ff' : '#555', o.top === 'clear' ? '#555' : '#cfe3ff'])} ${labelOf(d)}`;
}

function asmSvg(pinD, cupD, order) {
  const els = order.map((k) => (k === 'pin' ? pinD : cupD)).filter(Boolean);
  const hh = 22, n = els.length, H = hh * (n + 1) + 8, W = 70;
  const base = H - 4;
  let pins = '', cups = '';
  els.forEach((e, i) => {
    const yb = base - i * hh, yt = yb - 2 * hh;
    if (e.kind === 'pin') {
      pins += `<rect x="${W / 2 - 9}" y="${yt}" width="18" height="${hh}" fill="${COL[e.top]}" stroke="#0008"/>`;
      pins += `<rect x="${W / 2 - 9}" y="${yt + hh}" width="18" height="${hh}" fill="${COL[e.bottom]}" stroke="#0008"/>`;
    } else {
      const fill = (h) => (h === 'opaque' ? 'fill="#4a4d55" fill-opacity="0.95"' : 'fill="#cfe3ff" fill-opacity="0.18"');
      cups += `<rect x="${W / 2 - 17}" y="${yt}" width="34" height="${hh}" ${fill(e.top)} stroke="#cfe3ff" stroke-width="1.2"/>`;
      cups += `<rect x="${W / 2 - 17}" y="${yt + hh}" width="34" height="${hh}" ${fill(cupBottom(e))} stroke="#cfe3ff" stroke-width="1.2"/>`;
    }
  });
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${pins}${cups}</svg>`;
}

function renderSide() {
  const p = plan(), sim = app.sim, F = sim.F;
  const r = sim.res[app.sel], step = p.steps[app.sel];
  const lim = LIMIT[app.mode];
  let h = '';

  h += `<div class="card"><h3>Path <span><button class="btn small" id="pasteBtn" ${app.clip ? '' : 'disabled'} title="Paste the copied move at the end">Paste${app.clip ? ' ' + app.clip.from : ''}</button> <button class="btn small" id="traceBtn" ${p.steps.length > 1 ? '' : 'disabled'} title="Drive back along the selected move(s) the other way (B)">↩ Trace back</button> <button class="btn small" id="undoBtn" ${hist[app.mode].u.length ? '' : 'disabled'} title="Ctrl+Z">Undo</button> <button class="btn small" id="redoBtn" ${hist[app.mode].r.length ? '' : 'disabled'} title="Ctrl+Y">Redo</button> <button class="btn small danger" id="clearBtn">Clear</button></span></h3><ul class="steps">`;
  p.steps.forEach((s, i) => {
    const rr = sim.res[i];
    let desc;
    if (s.type === 'start') desc = `Start · ${fmtXY(p.start.x, p.start.y)} · ${Math.round(p.start.h)}°`;
    else if (s.turn) desc = `Turn to ${Math.round(thToH(rr.pose.th))}°`;
    else desc = `${s.reverse ? 'Back' : 'Front'} · ${rr.prof.len.toFixed(1)}" ${s.curve ? 'curve' : 'line'}`;
    let badges = '';
    if (rr.scoreMsg && rr.scoreMsg.kind === 'ok') badges += '<span class="badge sc">scored</span>';
    if ((s.pickups || []).length) badges += `<span class="badge">+${s.pickups.length}</span>`;
    if (Object.keys(s.toggles || {}).length) badges += '<span class="badge">toggle</span>';
    if (+s.delay) badges += `<span class="badge">${s.delay}ms</span>`;
    if (s.speed && +s.speed !== 1) badges += `<span class="badge">×${s.speed}</span>`;
    if (rr.err) badges += '<span class="badge er">!</span>';
    if (rr.t1 > lim + 1e-9) badges += '<span class="badge ov">over time</span>';
    h += `<li data-i="${i}" class="${i === app.sel ? 'sel' : ''} ${app.multi.has(i) ? 'multi' : ''}"><span class="num ${s.type === 'seg' ? (s.reverse ? 'rev' : 'fwd') : ''}">${i}</span><span class="desc">${desc}${badges}</span><span class="t">${fmtT(rr.t1)}</span></li>`;
  });
  h += `</ul>`;
  const ms = selIdx();
  if (app.multi.size > 1) {
    h += `<div class="multiBar"><b>${ms.length} moves selected</b> <span class="muted">(${rangeLabel(ms)})</span><div class="row"><button class="btn small" id="mCopy">Copy</button><button class="btn small" id="mRepeat">Repeat</button><button class="btn small" id="mBack">Trace back</button><button class="btn small danger" id="mDel">Delete</button><button class="btn small" id="mNone">Deselect</button></div></div>`;
  } else {
    h += `<div class="muted" style="margin-top:4px">Shift+click / Ctrl+click moves in the list to select several.</div>`;
  }
  const gs = +p.speed || 1;
  h += `<div class="row" style="margin-top:8px"><label>All moves ×</label><input type="range" id="globalR" min="0.25" max="2" step="0.05" value="${gs}" style="flex:1"><input type="number" id="global" min="0.1" max="3" step="0.05" value="${gs}" style="width:64px"></div>`;
  h += `<div class="muted">Multiplies every move's speed in this path (on top of each move's own Speed ×).</div>`;
  h += `<div class="row" style="margin-top:8px"><label>Gap between moves</label><input type="number" id="pgap" min="0" step="50" value="${+p.gap || 0}" style="width:80px"><span class="muted">ms</span></div>`;
  h += `<div class="muted">Pause after every move. At 0 the moves flow into each other without stopping — the robot still stops when it has to turn in place, change direction or score.</div></div>`;

  h += `<div class="card"><h3>${step.type === 'start' ? 'Start' : 'Step ' + app.sel}${step.type === 'seg' ? ` <span><button class="btn small" id="copyBtn">Copy</button> <button class="btn small danger" id="delStep">Delete</button></span>` : ''}</h3>`;
  if (step.type === 'start') {
    const [ux, uy] = toUser(p.start.x, p.start.y);
    h += `<div class="row"><label>X (in)</label><input type="number" step="0.5" id="sx" value="${+ux.toFixed(2)}"><label style="min-width:auto">Y</label><input type="number" step="0.5" id="sy" value="${+uy.toFixed(2)}"></div>`;
    h += `<div class="row"><label>Heading °</label><input type="number" step="5" id="sh" value="${Math.round(p.start.h)}"><span class="muted">0° = right, clockwise</span></div>`;
    h += `<div class="muted">Drag the robot to move it, scroll over it to rotate.</div>`;
  } else {
    h += `<div class="row"><label>Leading</label><div class="seg" id="dirSeg"><button data-rev="0" class="${!step.reverse ? 'on' : ''}">Front</button><button data-rev="1" class="${step.reverse ? 'on' : ''}">Back</button></div></div>`;
    const spd = +step.speed || 1;
    h += `<div class="row"><label>Speed ×</label><input type="range" id="speedR" min="0.25" max="2" step="0.05" value="${spd}" style="flex:1"><input type="number" id="speed" min="0.1" max="3" step="0.05" value="${spd}" style="width:64px"></div>`;
    h += `<div class="muted">Turn ${(Math.abs(r.turnD) * 180 / Math.PI).toFixed(0)}° (${fmtT(r.turnDur)}) · drive ${r.prof.len.toFixed(1)}" (${fmtT(r.driveEnd - r.driveStart)})</div><div class="muted">Ends at (${fmtXY(r.pose.x, r.pose.y)}) facing ${Math.round(thToH(r.pose.th))}°${r.vOut > 0.5 ? ` · flows into the next move at ${r.vOut.toFixed(0)} in/s` : ''}</div>`;
    if (step.arc) {
      const a = step.arc, g = GOALS.find((x) => x.id === a.g);
      h += `<div class="row" style="margin-top:8px"><label>Swing</label><span class="muted">around ${g ? g.name : 'goal'} · ${(a.sweep * 180 / Math.PI).toFixed(0)}° of arc · r ${a.r.toFixed(1)}"</span></div>`;
      h += `<div class="row"><label>End heading</label><input type="number" step="5" id="arcH" value="${Math.round(thToH(arcEndTh(step)))}"><div class="seg" id="arcDir"><button data-arcdir="1" class="${a.s === 1 ? 'on' : ''}">CW</button><button data-arcdir="-1" class="${a.s === -1 ? 'on' : ''}">CCW</button></div></div>`;
      h += `<div class="row"><label>Facing</label><div class="seg" id="arcFace"><button data-arcface="tangent" class="${a.face !== 'pivot' ? 'on' : ''}">Drive around</button><button data-arcface="pivot" class="${a.face === 'pivot' ? 'on' : ''}">Pivot (back to goal)</button></div></div>`;
    }
    if (step.bez) {
      h += `<div class="row" style="margin-top:8px"><span class="muted" style="flex:1">Shaped with handles — drag the yellow handles or white points, or grab the line and pull it. Alt+drag a handle to break the smooth joint.</span><button class="btn small" id="bezReset">Reset curve</button></div>`;
    } else if (!step.arc) {
      h += `<div class="muted" style="margin-top:8px">Grab this move's line on the field and pull it to bend it, or <button class="btn small" id="bezEdit">Show handles</button></div>`;
    }
    if (!step.arc && !step.bez) {
      const sh = step.shape;
      const endHv = sh && sh.endH != null ? sh.endH : Math.round(thToH(r.pose.th));
      h += `<div class="row" style="margin-top:8px"><label>Polish</label><input type="range" id="polish" min="0" max="1" step="0.05" value="${sh ? sh.polish : step.curve ? 0 : 0}" style="flex:1"><button class="btn small" id="straighten" ${!step.curve ? 'disabled' : ''}>Straighten</button></div>`;
      h += `<div class="row"><label><input type="checkbox" id="endLock" ${sh && sh.endH != null ? 'checked' : ''}> End heading</label><input type="number" step="5" id="endH" value="${endHv}"><span class="muted">±</span><input type="number" min="0" max="180" step="5" id="endTol" value="${sh ? +sh.endTol || 0 : 0}" style="width:60px"><span class="muted">°</span></div>`;
      h += `<div class="row"><label><input type="checkbox" id="smoothStart" ${sh && sh.smoothStart ? 'checked' : ''}> Start smoothly from current heading (no turn in place)</label></div>`;
      if (sh && sh.goal) {
        h += `<div class="row"><span class="muted">Aligned to ${GOALS.find((g) => g.id === sh.goal).name} (${step.reverse ? 'back' : 'front'} on goal)</span><button class="btn small" id="unalign">Unalign</button></div>`;
      } else if (sh && sh.loader) {
        h += `<div class="row"><span class="muted">Lined up with the ${sh.loader[0] < 72 ? 'left' : 'right'} loader (${step.reverse ? 'back' : 'front'} facing it)</span><button class="btn small" id="unalign">Unalign</button></div>`;
      } else {
        const e = step.pts[step.pts.length - 1];
        const ng = GOALS.find((g) => Math.hypot(e[0] - g.x, e[1] - g.y) < RING_R * 1.6);
        if (ng) h += `<div class="row"><button class="btn small" data-align="${ng.id}">Align end to ${ng.name}</button></div>`;
        const nl = RED_LOADERS.find(([lx, ly]) => Math.hypot(e[0] - lx, e[1] - ly) < 22);
        if (nl) h += `<div class="row"><button class="btn small" data-alignld="${RED_LOADERS.indexOf(nl)}">Line up with the ${nl[0] < 72 ? 'left' : 'right'} loader</button></div>`;
      }
    }
    h += `<div class="row"><label><input type="checkbox" id="push" ${step.push ? 'checked' : ''}> Push pieces out of the way during this move</label></div>`;
    h += `<div class="row"><label>Last</label><input type="number" min="1" max="${app.sel}" step="1" id="repN" value="${Math.min(app.repN || 1, app.sel)}" style="width:56px"><span class="muted">move(s):</span><button class="btn small" id="repBtn">Repeat</button><button class="btn small" id="backBtn">Trace back</button></div>`;
  }
  if (canFront()) {
    const inh = app.sel > 0 ? endAt(app.sel - 1) : 'back';
    h += `<div class="row"><label>Scores with</label><div class="seg" id="endSeg">${[['back', 'Back'], ['front', 'Front (F → F)']].map(([k, l]) => `<button data-send="${k}" class="${r.scoreEnd === k ? 'on' : ''}">${l}</button>`).join('')}</div><span class="muted">${step.scoreEnd && step.scoreEnd !== inh ? 'changed here — later moves follow' : 'same as before'}</span></div>`;
  }
  const ownGap = step.gap != null ? step.gap : +step.delay > 0 ? step.delay : '';
  h += `<div class="row"><label>Gap after (ms)</label><input type="number" min="0" step="50" id="delay" value="${ownGap}" placeholder="${step.type === 'seg' ? +p.gap || 0 : 0}" style="width:80px"><span class="muted">${ownGap === '' ? (step.type === 'seg' ? 'path default · ' : '') : 'own gap · '}ends at ${fmtT(r.t1)}</span></div>`;

  if (r.goal) {
    h += `<div class="msg info" style="margin-top:8px"><b>At ${r.goal.name}</b></div>`;
    const prevSnap = app.sel > 0 ? sim.res[app.sel - 1].snap : sim.initial;
    if (prevSnap.held.pin || prevSnap.held.cup) {
      h += `<div class="row"><label><input type="checkbox" id="noScore" ${step.noScore ? 'checked' : ''}> Don't score (swing)</label></div>`;
      if (!step.noScore && prevSnap.held.pin && prevSnap.held.cup)
        h += `<div class="row"><label><input type="checkbox" id="scPin" ${step.scorePin !== false ? 'checked' : ''}> Score pin</label><label><input type="checkbox" id="scCup" ${step.scoreCup !== false ? 'checked' : ''}> Score cup</label></div>`;
      if (!step.noScore) h += `<div class="row">${['pin', 'cup'].filter((k) => prevSnap.held[k]).map((k) => `<label><input type="checkbox" data-flipat="${prevSnap.held[k]}" ${(step.flip || {})[prevSnap.held[k]] ? 'checked' : ''}> Flip ${k} as it's scored</label>`).join('')}</div>`;
    }
  }
  if (r.scoreMsg) h += `<div class="msg ${r.scoreMsg.kind}">${r.scoreMsg.text}</div>`;
  for (const m of r.msgs) h += `<div class="msg ${m.kind}">${m.text}</div>`;

  if (r.nearToggles.length) {
    const before = app.sel > 0 ? sim.res[app.sel - 1].snap.toggles : sim.initial.toggles;
    for (const tid of r.nearToggles) {
      const cur = (step.toggles || {})[tid] || before[tid];
      h += `<div class="row" style="margin-top:8px"><label>${cap(tid)} toggle</label></div><div class="tg" data-tg="${tid}">${['red', 'yellow', 'blue'].map((c) => `<button class="c-${c} ${cur === c ? 'on' : ''}" data-c="${c}">${cap(c)}</button>`).join('')}</div>`;
    }
  }

  const picks = step.pickups || [];
  h += `<div class="row" style="margin-top:10px"><label>Picked up</label></div><div class="chips">`;
  h += picks.length ? picks.map((id) => `<span class="chip">${chipFor(F.defs[id], r.snap.orient)}<button data-flipat="${id}" class="${(step.flip || {})[id] ? 'on' : ''}" title="Flip it as it's picked up">⇅</button><button data-unpick="${id}">✕</button></span>`).join('') : '<span class="muted">Click pins/cups on the field to pick them up here.</span>';
  h += `</div>`;
  const moved = Object.keys(step.moves || {});
  h += `<div class="row"><label>Moved</label></div><div class="chips">`;
  h += moved.length ? moved.map((id) => `<span class="chip">${chipFor(F.defs[id], p.orient)}<button data-unmove="${id}">✕</button></span>`).join('') : '<span class="muted">Drag a piece on the field to move it out of the way at this step.</span>';
  h += `</div>`;
  const near = r.nearby.filter((id) => !picks.includes(id));
  if (near.length) {
    h += `<div class="row"><label>Nearby</label></div><div class="chips">${near.map((id) => `<span class="chip add" data-pick="${id}">+ ${chipFor(F.defs[id], p.orient)}</span>`).join('')}</div>`;
  }
  h += `</div>`;

  const held = r.snap.held;
  const pinD = held.pin ? orientDef(F.defs[held.pin], r.snap.orient) : null;
  const cupD = held.cup ? orientDef(F.defs[held.cup], r.snap.orient) : null;
  h += `<div class="card"><h3>In possession after this step</h3><div class="held">`;
  if (pinD) h += `<div class="item"><div>${labelOf(F.defs[held.pin])}</div><div class="asm">${asmSvg(pinD, null, ['pin'])}</div><div class="muted">top ${pinD.top} · bottom ${pinD.bottom}</div><div class="row" style="justify-content:center"><button class="btn small" data-flip="${held.pin}">Flip</button><button class="btn small" data-drop="pin">Drop</button></div></div>`;
  else h += `<div class="item empty">No pin</div>`;
  if (cupD) h += `<div class="item"><div>${labelOf(F.defs[held.cup])}</div><div class="asm">${asmSvg(null, cupD, ['cup'])}</div><div class="muted">top ${cupD.top === 'opaque' ? 'shaded' : 'clear'} · bottom ${cupBottom(cupD) === 'opaque' ? 'shaded' : 'clear'}</div><div class="row" style="justify-content:center"><button class="btn small" data-flip="${held.cup}">Flip</button><button class="btn small" data-drop="cup">Drop</button></div></div>`;
  else h += `<div class="item empty">No cup</div>`;
  h += `</div>`;
  if (pinD && cupD) {
    const fit = p.fit[held.cup] || 'auto';
    h += `<div class="row" style="margin-top:8px"><label>Fit</label><div class="seg" id="fitSeg">${[['auto', 'Auto'], ['pinBelow', 'Cup over pin'], ['cupBelow', 'Pin on cup']].map(([k, l]) => `<button data-fit="${k}" class="${fit === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    if (fit !== 'auto') h += `<div class="asm">${asmSvg(pinD, cupD, fit === 'pinBelow' ? ['pin', 'cup'] : ['cup', 'pin'])}</div>`;
    else h += `<div class="muted">Auto puts whichever piece the goal's stack needs next on the bottom.</div>`;
  }
  h += `<div class="muted" style="margin-top:6px">${r.scoreEnd === 'front' ? 'Shown as it would go in from the back — scoring with the front puts each piece in upside down (the pin goes in top-first), same order. ' : ''}Flip turns a piece over at this step — on the step it's picked up, or tick "Flip … as it's scored" on the step that scores it. Drive to a goal to score automatically.</div></div>`;

  {
    const pool = [...r.snap.pool];
    h += `<div class="card"><h3>Match loads <span class="muted">${pool.length} left</span></h3><div class="chips">`;
    h += pool.length ? pool.map((id) => `<span class="chip add" data-pick="${id}">+ ${chipFor(F.defs[id], p.orient)}</span>`).join('') : '<span class="muted">All match loads used.</span>';
    h += `</div><div class="muted" style="margin-top:6px">Take them at ${app.mode === 'skills' || p.alliance === 'red' ? 'a red' : 'your'} loader (top corners).</div></div>`;
  }

  const f = currentFrame();
  const sc = scoreState(f.st, f.pose, app.mode, p.alliance);
  h += `<div class="card"><details><summary>Score breakdown</summary><table class="bd">${sc.rows.map((x) => `<tr><td>${x.name}</td><td>${x.conf}${x.tent ? ` <span style="color:var(--yellow)">(+${x.tent})</span>` : ''}</td></tr>`).join('') || '<tr><td class="muted">Nothing scored yet</td><td></td></tr>'}</table><div class="muted" style="margin-top:6px">Brackets: points that depend on a toggle (yellow in a quadrant whose toggle isn't yours${app.mode === 'match' ? ', or the center goal in auto' : ''}) or wrong-color halves in alliance goals.</div></details></div>`;

  const M = app.cfg.motion, R = app.cfg.robot;
  h += `<div class="card"><details><summary>Robot &amp; motion</summary>`;
  h += `<div class="row"><label>Width (in)</label><input type="number" step="0.5" min="4" max="24" data-cfg="robot.w" value="${R.w}"><label style="min-width:auto">Length</label><input type="number" step="0.5" min="4" max="24" data-cfg="robot.l" value="${R.l}"></div>`;
  h += `<div class="row"><label>Max speed</label><input type="number" step="5" data-cfg="motion.v" value="${M.v}"><span class="muted">in/s</span></div>`;
  h += `<div class="row"><label>Accel</label><input type="number" step="10" data-cfg="motion.a" value="${M.a}"><span class="muted">in/s²</span></div>`;
  h += `<div class="row"><label>Curve accel</label><input type="number" step="10" data-cfg="motion.alat" value="${M.alat}"><span class="muted">in/s² sideways</span></div>`;
  h += `<div class="row"><label>Turn speed</label><input type="number" step="10" data-cfg="motion.w" value="${M.w}"><span class="muted">°/s</span></div>`;
  h += `<div class="row"><label>Turn accel</label><input type="number" step="50" data-cfg="motion.wa" value="${M.wa}"><span class="muted">°/s²</span></div>`;
  h += `</details></div>`;
  const cloud = Cloud.on();
  h += `<div class="card"><h3>This path <span class="muted saveState">${saveStateText()}</span></h3>`;
  if (cloud && Cloud.err) h += `<div class="msg err">${esc(Cloud.err)}</div>`;
  if (!cloud && Auth.enabled) h += `<div class="muted" style="margin-bottom:6px">Saving in this browser. <a href="login.html">Sign in</a> to keep your paths in your account.</div>`;
  h += `<div class="row"><label>Name</label><input type="text" id="pathName" maxlength="60" placeholder="${esc(autoName(app.mode))}" value="${esc(p.name || '')}" style="flex:1"></div>`;
  h += `<div class="row"><button class="btn small primary" id="myPaths">My paths</button><button class="btn small" data-newpath="${app.mode}">+ New ${app.mode} path</button><button class="btn small" id="dupPath" title="Make a copy of this path and open it">Duplicate</button><button class="btn small" id="toOther" title="Make a ${app.mode === 'match' ? 'skills' : 'match'} copy of this path and open it">Copy to ${app.mode === 'match' ? 'Skills' : 'Match'}</button></div>`;
  if (cloud && Cloud.rows) {
    const local = libLoad().filter((e) => !Cloud.rows.some((r) => r.mode === e.mode && r.name === e.name));
    if (local.length) h += `<div class="row" style="margin-top:8px"><span class="muted" style="flex:1">${local.length} path${local.length > 1 ? 's' : ''} saved only in this browser.</span><button class="btn small" id="uploadLocal">Upload to account</button></div>`;
  }
  h += `<div class="row" style="margin-top:10px"><button class="btn small" id="saveJson">Export .json</button><button class="btn small" id="loadJson">Import .json</button></div></div>`;

  $('#side').innerHTML = h;
  if (document.body.classList.contains('home')) renderHome();
}

const LIB_KEY = 'pathdrawer.library';
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function libLoad() {
  try { return JSON.parse(localStorage.getItem(LIB_KEY)) || []; } catch (e) { return []; }
}
function libStore(list) {
  try { localStorage.setItem(LIB_KEY, JSON.stringify(list)); return true; } catch (e) { toast("Couldn't save — browser storage is full or blocked.", 'err'); return false; }
}
const CLOUD_T = 'path_drawer_paths';
const Cloud = {
  rows: null,
  err: null,
  on: () => !!(window.Auth && Auth.enabled && Auth.user),
  async refresh() {
    Cloud.rows = null;
    Cloud.err = null;
    if (!Cloud.on()) return renderSide();
    renderSide();
    try {
      const c = await Auth.client();
      const { data, error } = await c.from(CLOUD_T).select('id,name,mode,data,updated_at').order('updated_at', { ascending: false });
      if (error) throw error;
      Cloud.rows = data.map(fromRow);
    } catch (e) { Cloud.err = cloudErr(e); }
    renderSide();
    Store.queue();
  },
  async put(name, mode, pl, cfg) {
    const c = await Auth.client();
    const { data, error } = await c.from(CLOUD_T)
      .upsert({ user_id: Auth.user.id, name, mode, data: { plan: pl, cfg }, updated_at: new Date().toISOString() }, { onConflict: 'user_id,mode,name' })
      .select('id,name,mode,data,updated_at').single();
    if (error) throw error;
    const row = fromRow(data);
    Cloud.rows = (Cloud.rows || []).filter((r) => r.id !== row.id).concat(row);
    return row;
  },
};
const fromRow = (r) => ({ id: r.id, name: r.name, mode: r.mode, plan: r.data.plan, cfg: r.data.cfg, updated: Date.parse(r.updated_at) });
const cloudErr = (e) => (/does not exist|schema cache|42P01|PGRST205/i.test((e && (e.message || e.code)) || '') ? "The cloud table isn't set up yet — run cloud.sql in the Supabase SQL editor." : (e && e.message) || 'Cloud request failed.');
const libEntries = () => (Cloud.on() ? Cloud.rows || [] : libLoad());

async function uploadLocal() {
  const local = libLoad().filter((e) => !(Cloud.rows || []).some((r) => r.mode === e.mode && r.name === e.name));
  let n = 0;
  try {
    for (const e of local) { await Cloud.put(e.name, e.mode, e.plan, e.cfg); n++; }
    toast(`Uploaded ${n} path${n === 1 ? '' : 's'} to the cloud.`, 'ok');
  } catch (e) { toast(`Uploaded ${n}, then: ${cloudErr(e)}`, 'err'); }
  renderSide();
}
async function deleteSaved(id) {
  const en = libEntries().find((x) => x.id === id);
  if (!en || !(await ask(`Delete the saved path "${en.name}"? This can't be undone.`, { ok: 'Delete', danger: true }))) return;
  if (!Cloud.on()) libStore(libLoad().filter((x) => x.id !== id));
  else {
    try {
      const c = await Auth.client();
      const { error } = await c.from(CLOUD_T).delete().eq('id', id);
      if (error) throw error;
      Cloud.rows = Cloud.rows.filter((r) => r.id !== id);
    } catch (e) { return toast(cloudErr(e), 'err'); }
  }
  const op = app.plans[en.mode];
  if (op && op[idKey()] === id) {
    app.plans[en.mode] = newPlan(en.mode, op.alliance);
    Store.last[storeKey(en.mode)] = JSON.stringify({ p: app.plans[en.mode], c: cfgSnap() });
    if (app.mode === en.mode) { app.sel = 0; app.sim = simulate(); renderAll(); }
  }
  renderSide();
}
async function renameSaved(id) {
  const en = libEntries().find((x) => x.id === id);
  const nm = en && (await ask('Rename saved path', { ok: 'Rename', value: en.name }));
  if (!nm || !nm.trim()) return;
  const old = en.name, name = nm.trim().slice(0, 60);
  if (Cloud.on()) {
    try {
      const c = await Auth.client();
      const { error } = await c.from(CLOUD_T).update({ name, data: { plan: { ...en.plan, name }, cfg: en.cfg } }).eq('id', id);
      if (app.plans[en.mode] && app.plans[en.mode].cid === id) app.plans[en.mode].name = name;
      if (error) throw error;
      en.name = name;
      en.plan.name = name;
    } catch (e) { return toast(/duplicate|23505/i.test(e.message || e.code || '') ? `You already have a ${en.mode} path called "${name}".` : cloudErr(e), 'err'); }
  } else {
    const lib = libLoad(), le = lib.find((x) => x.id === id);
    le.name = name;
    le.plan.name = name;
    libStore(lib);
  }
  const op = app.plans[en.mode];
  if (op && op[idKey()] === id) { op.name = name; Store.last[storeKey(en.mode)] = JSON.stringify({ p: op, c: cfgSnap() }); save(); }
  renderSide();
}

const SEL = 'id,name,mode,data,updated_at';
const userName = () => ((Auth.user && Auth.user.email) || '').split('@')[0];
const cfgSnap = () => JSON.parse(JSON.stringify({ robot: app.cfg.robot, motion: app.cfg.motion }));
const idKey = () => (Cloud.on() ? 'cid' : 'lid');
const storeKey = (m) => `${Cloud.on() ? Auth.user.id : 'local'}:${m}`;
const bumpName = (n) => { const m = n.match(/^(.*?)(?: (\d+))?$/); return `${m[1]} ${m[2] ? +m[2] + 1 : 2}`.slice(0, 60); };
function autoName(mode) {
  const names = new Set(libEntries().filter((e) => e.mode === mode).map((e) => e.name));
  let n = 1;
  while (names.has(`${cap(mode)} path ${n}`)) n++;
  return `${cap(mode)} path ${n}`;
}
function saveStateText() {
  return { saving: 'Saving…', saved: Cloud.on() ? '☁ Saved' : 'Saved in this browser', error: 'Not saved' }[Store.state] || '';
}
const Store = {
  state: '',
  timer: null,
  busy: null,
  last: {},
  queue() { clearTimeout(Store.timer); Store.timer = setTimeout(() => Store.flush(), 1000); },
  set(st, msg) {
    Store.state = st;
    document.querySelectorAll('.saveState').forEach((el) => { el.textContent = saveStateText(); el.title = msg || ''; });
  },
  async flush() {
    clearTimeout(Store.timer);
    while (Store.busy) await Store.busy;
    Store.busy = Store.run().finally(() => { Store.busy = null; });
    return Store.busy;
  },
  async run() {
    for (const m of ['match', 'skills']) {
      const p = app.plans[m], k = idKey();
      if (!p || (!p[k] && p.steps.length < 2 && !p.keep)) continue;
      if (Cloud.on() && !Cloud.rows) continue;
      const key = storeKey(m);
      if (Store.last[key] === JSON.stringify({ p, c: cfgSnap() })) continue;
      Store.set('saving');
      try {
        const named = p.name;
        if (!p.name) p.name = autoName(m);
        if (Cloud.on()) await Cloud.save(p, m);
        else localSave(p, m);
        Store.last[key] = JSON.stringify({ p, c: cfgSnap() });
        try { localStorage.setItem('pathdrawer.v1', JSON.stringify({ hv: 2, mode: app.mode, plans: app.plans, cfg: app.cfg })); } catch (e) {}
        Store.set('saved');
        if (named !== p.name && m === app.mode) { const el = $('#pathName'); if (el && document.activeElement !== el) el.value = p.name; }
      } catch (e) { Store.set('error', cloudErr(e)); }
    }
  },
};
Cloud.keep = (row) => { Cloud.rows = (Cloud.rows || []).filter((r) => r.id !== row.id).concat(row); return row; };
Cloud.save = async (p, mode, cfg) => {
  const c = await Auth.client(), now = new Date().toISOString();
  const data = () => ({ plan: JSON.parse(JSON.stringify(p)), cfg: cfg || cfgSnap() });
  if (!p.cid) { const hit = (Cloud.rows || []).find((r) => r.mode === mode && r.name === p.name); if (hit) p.cid = hit.id; }
  for (let k = 0; k < 20; k++) {
    const q = p.cid
      ? c.from(CLOUD_T).update({ name: p.name, data: data(), updated_at: now }).eq('id', p.cid).select(SEL)
      : c.from(CLOUD_T).insert({ user_id: Auth.user.id, name: p.name, mode, data: data(), updated_at: now }).select(SEL);
    const { data: rows, error } = await q;
    if (error) {
      if (!/duplicate|23505/i.test(error.message || error.code || '')) throw error;
      p.name = bumpName(p.name);
      continue;
    }
    if (!rows.length) { p.cid = null; continue; }
    p.cid = rows[0].id;
    return Cloud.keep(fromRow(rows[0]));
  }
  throw new Error('Could not find a free name for this path.');
};
function localSave(p, mode, cfg) {
  const lib = libLoad();
  if (!p.lid) { const hit = lib.find((e) => e.mode === mode && e.name === p.name); p.lid = hit ? hit.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  while (lib.some((e) => e.id !== p.lid && e.mode === mode && e.name === p.name)) p.name = bumpName(p.name);
  const entry = { id: p.lid, name: p.name, mode, plan: JSON.parse(JSON.stringify(p)), cfg: cfg || cfgSnap(), updated: Date.now() };
  if (!libStore(lib.some((e) => e.id === p.lid) ? lib.map((e) => (e.id === p.lid ? entry : e)) : lib.concat(entry))) throw new Error("Browser storage is full or blocked.");
}
function renamePath(v) {
  const name = v.trim().slice(0, 60);
  if (!name || name === plan().name) return;
  plan().name = name;
  plan().keep = true;
  save();
}
async function openPath(id) {
  await Store.flush();
  const e = libEntries().find((x) => x.id === id);
  if (!e) return;
  stopPlay();
  app.mode = e.mode;
  record();
  const pl = migratePlan(JSON.parse(JSON.stringify(e.plan)));
  pl.name = e.name;
  pl[idKey()] = e.id;
  app.plans[e.mode] = pl;
  if (e.cfg) mergeCfg(e.cfg.robot || e.cfg.motion ? e.cfg : { motion: e.cfg });
  if (pl.speed == null && +app.cfg.motion.global) pl.speed = +app.cfg.motion.global;
  delete app.cfg.motion.global;
  Store.last[storeKey(e.mode)] = JSON.stringify({ p: pl, c: cfgSnap() });
  app.sel = pl.steps.length - 1;
  app.view = 'edit';
  if (location.hash) history.pushState('', '', location.pathname + location.search);
  route();
  resimulate();
}
function remapLoads(pl, from, to) {
  const order = from === 'skills' ? ['mlR0', 'mlR1', 'mlR2', 'mlB0', 'mlB1', 'mlB2', 'mlB3'] : [0, 1, 2, 3, 4, 5, 6].map((i) => `mlP${i}`);
  const dest = to === 'skills' ? (pl.alliance === 'blue' ? ['mlB0', 'mlB1', 'mlB2', 'mlB3', 'mlR0', 'mlR1', 'mlR2'] : ['mlR0', 'mlR1', 'mlR2', 'mlB0', 'mlB1', 'mlB2', 'mlB3']) : [0, 1, 2, 3, 4, 5, 6].map((i) => `mlP${i}`);
  const m = (k) => (order.includes(k) ? dest[order.indexOf(k)] : k);
  const keys = (o) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [m(k), v])) : o);
  for (const st of pl.steps) {
    if (st.pickups) st.pickups = st.pickups.map(m);
    if (st.flip) st.flip = keys(st.flip);
  }
  pl.orient = keys(pl.orient) || {};
  pl.fit = keys(pl.fit) || {};
}
async function duplicatePath(id, target) {
  await Store.flush();
  const e = id ? libEntries().find((x) => x.id === id) : null, from = e ? e.mode : app.mode, mode = target || from;
  const cp = migratePlan(JSON.parse(JSON.stringify(e ? e.plan : plan())));
  if (mode !== from) {
    remapLoads(cp, from, mode);
    if (mode === 'skills') cp.alliance = 'red';
  }
  const names = new Set(libEntries().filter((x) => x.mode === mode).map((x) => x.name));
  let name = `${(e ? e.name : cp.name) || cap(from) + ' path'}${mode !== from ? ` (${mode})` : ' copy'}`.slice(0, 60);
  while (names.has(name)) name = bumpName(name);
  delete cp.cid;
  delete cp.lid;
  cp.name = name;
  cp.keep = true;
  const cfg = e && e.cfg ? (e.cfg.robot || e.cfg.motion ? e.cfg : { motion: e.cfg }) : cfgSnap();
  try {
    if (Cloud.on()) await Cloud.save(cp, mode, cfg);
    else localSave(cp, mode, cfg);
  } catch (err) { return toast(cloudErr(err), 'err'); }
  toast(mode !== from ? `Copied to ${mode}: "${cp.name}".` : `Made a copy: "${cp.name}".`, 'ok');
  if (!id || mode !== from) return openPath(cp[idKey()]);
  renderSide();
}
async function newPath(mode) {
  await Store.flush();
  stopPlay();
  app.mode = mode;
  record();
  const al = app.plans[mode] ? app.plans[mode].alliance : 'red';
  const pl = newPlan(mode, al);
  pl.name = autoName(mode);
  pl.keep = true;
  app.plans[mode] = pl;
  app.sel = 0;
  app.view = 'edit';
  if (location.hash) history.pushState('', '', location.pathname + location.search);
  route();
  resimulate();
  Store.flush();
  toast(`Started "${pl.name}" — it saves as you go.`, 'ok');
}

const ago = (t) => {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};
function drawThumb(cvs, e) {
  const c = cvs.getContext('2d'), S = cvs.width / VSIZE, X = (v) => (v - VMIN) * S;
  c.fillStyle = '#1e222b';
  c.fillRect(0, 0, cvs.width, cvs.height);
  if (img.complete && img.naturalWidth) c.drawImage(img, 0, 0, cvs.width, cvs.height);
  c.fillStyle = 'rgba(15,17,21,.35)';
  c.fillRect(0, 0, cvs.width, cvs.height);
  const steps = (e.plan && e.plan.steps) || [];
  c.lineWidth = 2.5;
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = '#3fb6ff';
  c.beginPath();
  for (const st of steps) {
    if (!st.pts || !st.pts.length) continue;
    st.pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), X(y)) : c.moveTo(X(x), X(y))));
  }
  c.stroke();
  const s0 = e.plan && e.plan.start;
  if (s0) { c.fillStyle = '#f8d90f'; c.beginPath(); c.arc(X(s0.x), X(s0.y), 4, 0, Math.PI * 2); c.fill(); }
}
function renderHome() {
  const cloud = Cloud.on(), list = libEntries().slice().sort((a, b) => b.updated - a.updated);
  const open = (e) => app.plans[e.mode] && app.plans[e.mode][idKey()] === e.id;
  let h = `<div class="homeIn"><div class="homeHead"><div><h1>${cloud ? `${esc(userName())}'s paths` : 'Your paths'}</h1>`;
  h += `<div class="muted">${cloud ? 'Saved to your account. Every change saves automatically.' : `Saved in this browser only. ${Auth.enabled ? '<a href="login.html">Sign in</a> to keep them in your account.' : ''}`}</div></div>`;
  h += `<div class="row"><button class="btn primary" data-newpath="match">+ New match path</button><button class="btn primary" data-newpath="skills">+ New skills path</button><button class="btn" id="homeBack">Back to editor</button></div></div>`;
  if (cloud && Cloud.err) h += `<div class="msg err">${esc(Cloud.err)}</div>`;
  else if (cloud && !Cloud.rows) h += `<div class="muted">Loading your paths…</div>`;
  else if (!list.length) h += `<div class="homeEmpty">No paths yet. Press <b>+ New match path</b> or <b>+ New skills path</b> to start one.</div>`;
  h += `<div class="pgrid">${list.map((e) => `<div class="pcard ${open(e) ? 'cur' : ''}" data-open="${e.id}" title="Open"><canvas width="240" height="240" data-thumb="${e.id}"></canvas><div class="pmeta"><div class="pn" title="${esc(e.name)}">${esc(e.name)}</div><div class="muted"><span class="badge">${e.mode}</span> ${((n) => `${n} move${n === 1 ? '' : 's'}`)(Math.max(0, ((e.plan && e.plan.steps) || []).length - 1))} · ${ago(e.updated)}${open(e) ? ' · open' : ''}</div></div><div class="pact"><button class="btn small" data-libren="${e.id}">Rename</button><button class="btn small" data-libdup="${e.id}">Duplicate</button><button class="btn small danger" data-libdel="${e.id}">Delete</button></div></div>`).join('')}</div></div>`;
  $('#home').innerHTML = h;
  $('#home').querySelectorAll('canvas[data-thumb]').forEach((cvs) => drawThumb(cvs, list.find((e) => e.id === cvs.dataset.thumb)));
}
function route() {
  const on = location.hash === '#paths';
  document.body.classList.toggle('home', on);
  $('#home').hidden = !on;
  if (on) { stopPlay(); Store.flush(); renderHome(); } else fitCanvas();
}
window.addEventListener('hashchange', route);
$('#home').addEventListener('click', (e) => {
  const t = e.target.closest('[data-newpath],[data-libren],[data-libdup],[data-libdel],[data-open],#homeBack');
  if (!t) return;
  if (t.dataset.newpath) return newPath(t.dataset.newpath);
  if (t.dataset.libdup) return duplicatePath(t.dataset.libdup);
  if (t.dataset.libren) return renameSaved(t.dataset.libren);
  if (t.dataset.libdel) return deleteSaved(t.dataset.libdel);
  if (t.id === 'homeBack') { history.pushState('', '', location.pathname + location.search); return route(); }
  if (t.dataset.open) return openPath(t.dataset.open);
});

function renderAll() {
  document.querySelectorAll('#modeTabs button').forEach((b) => b.classList.toggle('on', b.dataset.mode === app.mode));
  $('#allianceTabs').style.display = app.mode === 'match' ? '' : 'none';
  document.querySelectorAll('#allianceTabs button').forEach((b) => b.classList.toggle('on', b.dataset.al === plan().alliance));
  document.querySelectorAll('#pieceMode button').forEach((b) => b.classList.toggle('on', b.dataset.pm === app.cfg.ui.pieceMode));
  document.querySelectorAll('#snapPt button').forEach((b) => b.classList.toggle('on', b.dataset.sp === app.cfg.ui.snapPoint));
  document.querySelectorAll('#cornerSeg button').forEach((b) => b.classList.toggle('on', b.dataset.cn === app.cfg.ui.corner));
  document.querySelectorAll('#clickDraw button').forEach((b) => b.classList.toggle('on', b.dataset.cd === app.cfg.ui.clickDraw));
  document.querySelectorAll('#scoreSeg button').forEach((b) => b.classList.toggle('on', b.dataset.sc === app.cfg.robot.scoring));
  $('#f2fChk').checked = canFront();
  document.querySelectorAll('#robotSize input').forEach((inp) => { if (document.activeElement !== inp) inp.value = app.cfg.robot[inp.dataset.rs]; });
  renderSide();
  requestDraw();
}

/* ---------- editing ---------- */

function ask(text, { ok = 'OK', danger = false, value = null } = {}) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'dlgWrap';
    box.innerHTML = `<form class="card dlg"><div class="dlgMsg"></div>${value != null ? '<input type="text" maxlength="60">' : ''}<div class="row" style="justify-content:flex-end"><button type="button" class="btn small" data-x>Cancel</button><button type="submit" class="btn small ${danger ? 'danger' : 'primary'}"></button></div></form>`;
    box.querySelector('.dlgMsg').textContent = text;
    box.querySelector('[type=submit]').textContent = ok;
    const inp = box.querySelector('input');
    if (inp) inp.value = value;
    const done = (v) => { box.remove(); document.removeEventListener('keydown', esc, true); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(value != null ? null : false); } };
    box.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(inp ? inp.value : true); };
    box.querySelector('[data-x]').onclick = () => done(value != null ? null : false);
    box.onclick = (e) => { if (e.target === box) done(value != null ? null : false); };
    document.addEventListener('keydown', esc, true);
    document.body.appendChild(box);
    (inp || box.querySelector('[type=submit]')).focus();
    if (inp) inp.select();
  });
}

function toast(text, kind = '') {
  const t = $('#toast');
  t.textContent = text;
  t.className = 'show ' + kind;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.className = kind), 3200);
}

const hist = { match: { u: [], r: [] }, skills: { u: [], r: [] }, lock: 0, key: null, kt: 0 };
const histState = () => JSON.stringify({ plan: plan(), robot: app.cfg.robot, motion: app.cfg.motion });
function record(key) {
  if (hist.lock) return;
  const H = hist[app.mode], now = Date.now();
  if (key && key === hist.key && now - hist.kt < 1000) { hist.kt = now; return; }
  hist.key = key || null;
  hist.kt = now;
  const s = histState();
  if (H.u.length && H.u[H.u.length - 1].s === s) return;
  H.u.push({ s, sel: app.sel });
  if (H.u.length > 200) H.u.shift();
  H.r.length = 0;
}
function group(fn) {
  record();
  hist.lock++;
  try { return fn(); } finally { hist.lock--; }
}
function restore(e) {
  const d = JSON.parse(e.s);
  stopPlay();
  app.plans[app.mode] = d.plan;
  app.cfg.robot = d.robot;
  app.cfg.motion = d.motion;
  app.sel = Math.min(e.sel, d.plan.steps.length - 1);
  app.multi = new Set();
  app.view = 'edit';
  hist.key = null;
  resimulate();
}
function undo() {
  const H = hist[app.mode], cur = histState();
  while (H.u.length && H.u[H.u.length - 1].s === cur) H.u.pop();
  if (!H.u.length) return toast('Nothing to undo.', '');
  H.r.push({ s: cur, sel: app.sel });
  restore(H.u.pop());
}
function redo() {
  const H = hist[app.mode];
  if (!H.r.length) return toast('Nothing to redo.', '');
  H.u.push({ s: histState(), sel: app.sel });
  restore(H.r.pop());
}

function edit(fn, rec = true) {
  if (rec) record(typeof rec === 'string' ? rec : null);
  stopPlay();
  app.view = 'edit';
  app.multi = new Set();
  fn(plan());
  resimulate();
}

function endPoint() {
  const r = app.sim.res[app.sim.res.length - 1];
  return [r.pose.x, r.pose.y];
}

function addSegment(pts, curve) {
  edit((p) => {
    p.steps.push({ type: 'seg', pts, curve, reverse: false, delay: 0, pickups: [], drops: [], toggles: {} });
    app.sel = p.steps.length - 1;
  });
  const r = app.sim.res[app.sel];
  if (r.scoreMsg) toast(r.scoreMsg.text, r.scoreMsg.kind);
}

function pickObject(id) {
  return group(() => pickObject0(id));
}
function pickObject0(id) {
  const p = plan();
  const step = p.steps[app.sel];
  const before = JSON.stringify(step.pickups || []);
  edit(() => {
    step.pickups = step.pickups || [];
    const i = step.pickups.indexOf(id);
    if (i >= 0) step.pickups.splice(i, 1);
    else step.pickups.push(id);
  });
  const r = app.sim.res[app.sel];
  const bad = r.msgs.find((m) => m.kind === 'err' && m.text.includes(labelOf(app.sim.F.defs[id])));
  if (bad) {
    edit(() => { step.pickups = JSON.parse(before); });
    toast(bad.text, 'err');
  } else if ((step.pickups || []).includes(id)) {
    toast(`Picked up ${labelOf(app.sim.F.defs[id])} at step ${app.sel}.`, 'ok');
    const w = r.msgs.find((m) => m.kind === 'warn');
    if (w) toast(w.text, '');
  }
}

/* ---------- input ---------- */

let drag = null;
let hoverPreview = null;

function evIn(e) {
  const rc = cv.getBoundingClientRect();
  return [VMIN + (e.clientX - rc.left) / rc.width * VSIZE, VMIN + (e.clientY - rc.top) / rc.height * VSIZE];
}

function hitObject(x, y) {
  const f = currentFrame(), F = app.sim.F;
  let best = null, bd = 1e9;
  for (const id of f.st.loose) {
    const d = F.defs[id], q = posOf(f.st, F, id);
    let dist;
    if (d.kind === 'pin') {
      if (q.lying != null) {
        const ux = Math.cos(q.lying), uy = Math.sin(q.lying);
        const t = Math.max(-3.25, Math.min(3.25, (x - q.x) * ux + (y - q.y) * uy));
        dist = Math.hypot(x - q.x - ux * t, y - q.y - uy * t) - 0.3;
      } else dist = Math.hypot(x - q.x, y - q.y) - 0.4;
      if (dist <= 1.0 && dist < bd) { bd = dist; best = id; }
    }
  }
  if (best) return best;
  for (const id of f.st.loose) {
    const d = F.defs[id], q = posOf(f.st, F, id);
    if (d.kind !== 'cup') continue;
    const dist = Math.hypot(x - q.x, y - q.y);
    if (dist <= 1.9 && dist < bd) { bd = dist; best = id; }
  }
  return best;
}

function onEndRobot(x, y) {
  const s = plan().steps[app.sel], r = app.sim.res[app.sel];
  return app.view === 'edit' && app.sel > 0 && s && s.type === 'seg' && !s.turn && r && distToRobot(x, y, r.pose) === 0;
}
function moveEnd(step, orig, to) {
  const s0 = orig.pts[0], e0 = orig.pts[orig.pts.length - 1];
  const v1 = [e0[0] - s0[0], e0[1] - s0[1]], v2 = [to[0] - s0[0], to[1] - s0[1]], l1 = Math.hypot(v1[0], v1[1]);
  if (l1 < 0.5 || Math.hypot(v2[0], v2[1]) < 0.5) return;
  const k = Math.hypot(v2[0], v2[1]) / l1, rot = Math.atan2(v2[1], v2[0]) - Math.atan2(v1[1], v1[0]), c = Math.cos(rot) * k, sn = Math.sin(rot) * k;
  const f = ([x, y]) => { const dx = x - s0[0], dy = y - s0[1]; return [r2(s0[0] + dx * c - dy * sn), r2(s0[1] + dx * sn + dy * c)]; };
  step.pts = orig.pts.map(f);
  step.pts[0] = s0.slice();
  step.pts[step.pts.length - 1] = to.slice();
  if (orig.raw) { step.raw = orig.raw.map(f); step.raw[0] = s0.slice(); step.raw[step.raw.length - 1] = to.slice(); }
  if (orig.ends) step.ends = orig.ends.map((a) => a + rot);
  if (orig.bez) step.bez = { ...orig.bez, a: orig.bez.a.map((A, i) => ({ p: i ? f(A.p) : A.p.slice(), hi: i ? f(A.hi) : A.hi.slice(), ho: f(A.ho) })) };
  if (orig.shape) step.shape = { ...orig.shape, goal: null, loader: null, endH: orig.shape.endH == null ? null : ((orig.shape.endH + rot * 180 / Math.PI) % 360 + 360) % 360 };
  if (orig.arc) { delete step.arc; step.curve = true; }
}

function onStartRobot(x, y) {
  const p = plan();
  return distToRobot(x, y, { x: p.start.x, y: p.start.y, th: hToTh(p.start.h) }) === 0;
}

function snapPoint(from, to, e) {
  if (!e.shiftKey) return to;
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const L = Math.hypot(dx, dy), step = Math.PI / 12;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  return [from[0] + Math.cos(a) * L, from[1] + Math.sin(a) * L];
}

const hitGoal = (x, y) => GOALS.find((g) => Math.hypot(x - g.x, y - g.y) <= RING_R - 1.8) || null;
function hitRing(x, y) {
  let best = null, bd = 1.8;
  for (const g of GOALS) {
    const d = Math.abs(Math.hypot(x - g.x, y - g.y) - RING_R);
    if (d <= bd) { bd = d; best = g; }
  }
  return best;
}

function driveTo(E, T, point, pickup) {
  const off = point === 'center' ? 0 : app.cfg.robot.l / 2;
  const dx = T[0] - E[0], dy = T[1] - E[1], d = Math.hypot(dx, dy);
  if (d < off + 0.5) return { kind: 'none', msg: "Too close to drive straight there — move away from it first." };
  const ux = dx / d, uy = dy / d;
  return { kind: 'segs', segs: [{ pts: [E, [T[0] - ux * off, T[1] - uy * off]], curve: false, reverse: point === 'back' }], pickup };
}

function arcTo(pose, g, P) {
  const segs = [];
  let sx = pose.x, sy = pose.y, th = pose.th, r = Math.hypot(sx - g.x, sy - g.y);
  if (r < 2) return { kind: 'none', msg: 'The robot is on top of the goal — move off it first.' };
  if (r > 2 * RING_R) {
    const nx = g.x + (sx - g.x) / r * RING_R, ny = g.y + (sy - g.y) / r * RING_R;
    segs.push({ pts: [[sx, sy], [nx, ny]], curve: false });
    th = Math.atan2(ny - sy, nx - sx);
    sx = nx; sy = ny; r = RING_R;
  }
  const a0 = Math.atan2(sy - g.y, sx - g.x);
  let best = null;
  for (const face of ['tangent', 'pivot']) for (const s of [1, -1]) for (const rev of [false, true]) {
    const cost = Math.abs(wrap(arcHeading({ face, s }, a0, rev) - th)) + (rev ? 0.01 : 0) + (face === 'pivot' ? 0.02 : 0);
    if (!best || cost < best.cost) best = { face, s, rev, cost };
  }
  const pc = Math.atan2(P[1] - g.y, P[0] - g.x);
  if (best.face === 'pivot') best.s = wrap(pc - a0) >= 0 ? 1 : -1;
  let sweep = mod2pi(best.s * (pc - a0));
  if (sweep < 0.05) sweep = 2 * Math.PI;
  const arc = { g: g.id, cx: g.x, cy: g.y, r, a0, s: best.s, sweep, face: best.face };
  segs.push({ pts: arcPts(arc), curve: true, reverse: best.rev, arc });
  return { kind: 'segs', segs };
}

function planClick(x, y, e) {
  const er = app.sim.res[app.sim.res.length - 1], E = [er.pose.x, er.pose.y];
  const piece = hitObject(x, y);
  if (piece) {
    if ((app.cfg.ui.pieceMode === 'pick') !== !!e.altKey) return { kind: 'pick', id: piece };
    const q = posOf(currentFrame().st, app.sim.F, piece);
    return driveTo(E, [q.x, q.y], app.cfg.ui.snapPoint, piece);
  }
  const g = hitGoal(x, y) || (atLoader(er.pose) && GOALS.find((q) => Math.hypot(x - q.x, y - q.y) <= RING_R + 1.8));
  if (g) return goalMove(er.pose, g, (app.cfg.ui.clickDraw === 'curve') !== !!(e.ctrlKey || e.metaKey));
  const ld = RED_LOADERS.find(([lx, ly]) => Math.abs(x - lx) <= 6 && y - ly <= 8);
  if (ld) return loaderAlign(er.pose, ld, (app.cfg.ui.clickDraw === 'curve') !== !!(e.ctrlKey || e.metaKey));
  const rg = hitRing(x, y);
  if (rg) return arcTo(er.pose, rg, [x, y]);
  const T = snapPoint(E, [x, y], e);
  if ((app.cfg.ui.clickDraw === 'curve') !== !!(e.ctrlKey || e.metaKey)) return simpleCurve(er.pose, T);
  return { kind: 'segs', segs: [{ pts: [E, T], curve: false }] };
}

function shapedSeg(pose, T, reverse, shape) {
  const seg = { raw: [[pose.x, pose.y], T], curve: true, reverse, shape: { polish: 0, endH: null, endTol: 0, smoothStart: false, goal: null, ...shape } };
  seg.pts = shapeCurve(seg, pose.th).pts;
  return seg;
}

function simpleCurve(pose, T) {
  const travel = Math.atan2(T[1] - pose.y, T[0] - pose.x);
  if (Math.hypot(T[0] - pose.x, T[1] - pose.y) < 1) return null;
  const reverse = Math.abs(wrap(travel - pose.th)) > Math.PI / 2;
  return { kind: 'segs', segs: [shapedSeg(pose, T, reverse, { smoothStart: true })] };
}

function loaderAlign(pose, ld, curve) {
  const back = backOnly(), end = loaderEnd(ld), stage = [ld[0], end[1] + 8], E = [pose.x, pose.y];
  if (Math.hypot(pose.x - end[0], pose.y - end[1]) < 0.5) {
    if (Math.abs(wrap(pose.th - (back ? Math.PI / 2 : -Math.PI / 2))) < 0.2) return { kind: 'none', msg: 'Already lined up with that loader.' };
    return { kind: 'segs', segs: [{ pts: [E, stage], curve: false, reverse: !back }, { pts: [stage, end], curve: false, reverse: back }] };
  }
  if (Math.hypot(pose.x - stage[0], pose.y - stage[1]) < 2 || (Math.abs(pose.x - ld[0]) < 1 && pose.y > end[1])) {
    return { kind: 'segs', segs: [{ pts: [E, end], curve: false, reverse: back }] };
  }
  const lr = app.sim.res[app.sim.res.length - 1];
  if (!curve && (lr.goal ? lr.goalEnd === 'back' : true) === back && pose.y > end[1] + 1) {
    const C = [ld[0], pose.y], rev = Math.abs(wrap(Math.atan2(0, C[0] - E[0]) - pose.th)) > Math.PI / 2;
    return { kind: 'segs', segs: [{ pts: [E, C], curve: false, reverse: rev }, { pts: [C, end], curve: false, reverse: back }] };
  }
  const travel = Math.atan2(stage[1] - pose.y, stage[0] - pose.x);
  if (back) {
    const rev = Math.abs(wrap(travel - pose.th)) > Math.PI / 2;
    return { kind: 'segs', segs: [{ pts: [E, stage], curve: false, reverse: rev }, { pts: [stage, end], curve: false, reverse: true }] };
  }
  const smooth = Math.abs(wrap(travel - pose.th)) < Math.PI / 3;
  return { kind: 'segs', segs: [shapedSeg(pose, stage, false, { endH: 270, smoothStart: smooth }), { pts: [stage, end], curve: false }] };
}

function aheadMove(pose, g, sb) {
  const L = app.cfg.robot.l, E = [pose.x, pose.y], r1 = Math.abs(wrap(Math.PI / 2 - pose.th)) > Math.PI / 2, R = Math.hypot(app.cfg.robot.w, L) / 2 + 0.5;
  const segDist = (q, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dy * t);
  };
  let best = null;
  const gd = Math.hypot(g.x - E[0], g.y - E[1]);
  for (const k of [E[1] < g.y ? 6 : 2, 1, 3, 5, 7]) {
    const a = k * Math.PI / 4, axis = k % 2 === 0;
    const room = Math.min((Math.cos(a) < 0 ? g.x - R : 144 - R - g.x) / Math.abs(Math.cos(a)), (Math.sin(a) < 0 ? g.y - R : 144 - R - g.y) / Math.abs(Math.sin(a)));
    const D = Math.min(L / 2 + (axis ? 10 : 12), room);
    if (D < L / 2 + 4) continue;
    const A = [g.x + Math.cos(a) * D, g.y + Math.sin(a) * D];
    const head = sb ? a : a + Math.PI, travel = head + (r1 ? Math.PI : 0), turn = Math.abs(wrap(travel - Math.PI / 2));
    if (Math.hypot(A[0] - E[0], A[1] - E[1]) > gd || (!axis && turn > 1.6)) continue;
    if (turn <= 1.6 && segDist([g.x, g.y], E, A) < L / 2 + 3) continue;
    const cost = turn + Math.hypot(A[0] - E[0], A[1] - E[1]) / 100 + (axis ? 0 : 1);
    if (!best || cost < best.cost) best = { A, a, head, cost };
  }
  if (!best) return null;
  const end = [r2(g.x + Math.cos(best.a) * L / 2), r2(g.y + Math.sin(best.a) * L / 2)], A = best.A.map(r2);
  const leg1 = shapedSeg(pose, A, r1, { endH: Math.round(thToH(best.head)), smoothStart: true });
  return { kind: 'segs', segs: [leg1, { pts: [A.slice(), end], curve: false, reverse: sb }] };
}

function goalMove(pose, g, curve) {
  const L = app.cfg.robot.l, E = [pose.x, pose.y], d = Math.hypot(g.x - E[0], g.y - E[1]);
  if (d < L / 2 + 0.5) return { kind: 'none', msg: "Too close to drive straight there — move away from it first." };
  const ld = atLoader(pose);
  const sb = curEnd() !== 'front', pt = sb ? 'back' : 'front', same = sb === backOnly();
  const ahead = ld && !curve && g.kind === (app.mode === 'skills' ? 'red' : plan().alliance) && Math.abs(g.x - E[0]) < 20 && g.y > E[1] + L ? aheadMove(pose, g, sb) : null;
  if (ahead && same) return ahead;
  if (ld && same && !curve && Math.abs(g.x - E[0]) > L / 2 + 0.5 && g.y > E[1] + 0.5) {
    const C = [E[0], g.y], rev = Math.abs(wrap(Math.PI / 2 - pose.th)) > Math.PI / 2;
    return { kind: 'segs', segs: [{ pts: [E, C], curve: false, reverse: rev }, { pts: [C, [g.x - Math.sign(g.x - E[0]) * L / 2, g.y]], curve: false, reverse: sb }] };
  }
  const trip = ld && lastTrip(g, ld);
  if (trip) {
    const segs = chainSegs(trip.slice().reverse().map((i) => moveData(i, true)), E);
    const r = app.sim.res[trip[0]];
    if (r.turnD) {
      const want = r.startPose.th, q = segs[segs.length - 1].pts.slice(-1)[0];
      segs.push({ pts: [q.slice(), q.slice()], curve: false, reverse: false, ends: [want, want], turn: true });
    }
    const fin = previewOf({ kind: 'segs', segs }).pose, c = Math.cos(fin.th) * L / 2, s = Math.sin(fin.th) * L / 2;
    if ((Math.hypot(fin.x - c - g.x, fin.y - s - g.y) < Math.hypot(fin.x + c - g.x, fin.y + s - g.y)) === sb) return { kind: 'segs', segs, trace: true };
  }
  if (ahead) return ahead;
  if (ld) {
    const stage = [ld[0], loaderEnd(ld)[1] + 8];
    if (same) {
      const leg2 = driveTo(stage, [g.x, g.y], pt);
      if (leg2.kind !== 'segs') return leg2;
      return { kind: 'segs', segs: [{ pts: [E, stage], curve: false, reverse: Math.abs(wrap(Math.PI / 2 - pose.th)) > Math.PI / 2 }, ...leg2.segs] };
    }
    const dg = Math.hypot(stage[0] - g.x, stage[1] - g.y);
    if (dg > L / 2 + 2) {
      const u = [(stage[0] - g.x) / dg, (stage[1] - g.y) / dg];
      const atGoal = { x: g.x + u[0] * L / 2, y: g.y + u[1] * L / 2, th: Math.atan2(u[1], u[0]) };
      const out = shapedSeg(atGoal, stage, false, { endH: 270, smoothStart: true });
      const back = out.pts.slice().reverse().map((q) => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]);
      back[0] = stage.slice();
      back[back.length - 1] = [Math.round(atGoal.x * 100) / 100, Math.round(atGoal.y * 100) / 100];
      return { kind: 'segs', segs: [{ pts: [E, stage], curve: false, reverse: Math.abs(wrap(Math.PI / 2 - pose.th)) > Math.PI / 2 }, { pts: back, curve: true, reverse: sb, ends: [Math.PI / 2, atGoal.th + Math.PI] }] };
    }
  }
  if (curve) {
    const T = [g.x + (E[0] - g.x) / d * RING_R, g.y + (E[1] - g.y) / d * RING_R];
    const travel = Math.atan2(T[1] - E[1], T[0] - E[0]);
    const smooth = Math.abs(wrap(travel + (sb ? Math.PI : 0) - pose.th)) < Math.PI / 2;
    return { kind: 'segs', segs: [shapedSeg(pose, T, sb, { goal: g.id, smoothStart: smooth })] };
  }
  return driveTo(E, [g.x, g.y], pt);
}

function previewOf(act) {
  if (!act || act.kind !== 'segs') return null;
  const last = act.segs[act.segs.length - 1], pts = last.pts, n = pts.length;
  const th = last.arc ? arcHeading(last.arc, last.arc.a0 + last.arc.s * last.arc.sweep, last.reverse)
    : last.ends ? last.ends[1] + (last.reverse ? Math.PI : 0)
    : Math.atan2(pts[n - 1][1] - pts[n - 2][1], pts[n - 1][0] - pts[n - 2][0]) + (last.reverse ? Math.PI : 0);
  return { lines: act.segs.map((s) => s.pts), pose: { x: pts[n - 1][0], y: pts[n - 1][1], th } };
}

function runAction(act) {
  if (!act) return;
  if (act.kind === 'segs') return group(() => runAction0(act));
  return runAction0(act);
}
function runAction0(act) {
  if (act.kind === 'none') return toast(act.msg, 'err');
  if (act.kind === 'pick') return pickObject(act.id);
  const a = act.segs[0];
  if (Math.hypot(a.pts[a.pts.length - 1][0] - a.pts[0][0], a.pts[a.pts.length - 1][1] - a.pts[0][1]) < 1 && !a.arc && !a.shape && !a.turn) return;
  edit((p) => {
    for (const s of act.segs) {
      const st = { type: 'seg', pts: s.pts, curve: s.curve, reverse: !!s.reverse, delay: 0, pickups: [], drops: [], toggles: {} };
      if (s.arc) st.arc = s.arc;
      if (s.ends) st.ends = s.ends;
      if (s.turn) st.turn = true;
      if (s.shape) { st.raw = s.raw; st.shape = s.shape; }
      p.steps.push(st);
    }
    app.sel = p.steps.length - 1;
  });
  const r = app.sim.res[app.sel];
  if (r.scoreMsg) toast(r.scoreMsg.text, r.scoreMsg.kind);
  if (act.pickup) {
    const d = app.sim.F.defs[act.pickup];
    if (r.snap.held[d.kind]) toast(`Drove to ${labelOf(d)} — already holding a ${d.kind}, so it wasn't picked up.`, '');
    else pickObject(act.pickup);
  }
}

function selSeg() {
  const s = plan().steps[app.sel];
  return app.view === 'edit' && s && s.type === 'seg' && !s.arc ? s : null;
}
function bezHandleHit(step, x, y) {
  const a = step.bez.a, n = a.length, near = (q, r) => Math.hypot(x - q[0], y - q[1]) <= r;
  for (let i = 0; i < n; i++) {
    if (i > 0 && near(a[i].hi, 1.1)) return { i, w: 'hi' };
    if (i < n - 1 && near(a[i].ho, 1.1)) return { i, w: 'ho' };
  }
  for (let i = 1; i < n - 1; i++) if (near(a[i].p, 1.3)) return { i, w: 'p' };
  return null;
}
function pathHit(x, y) {
  const r = app.sim.res[app.sel], P = r.prof.P, s = r.prof.s, L = r.prof.len;
  for (let i = 0; i < P.length; i++) {
    if (s[i] < 2 || s[i] > L - 2) continue;
    if (Math.hypot(P[i][0] - x, P[i][1] - y) <= 1.2) return true;
  }
  return false;
}
const cloneBez = (b) => JSON.parse(JSON.stringify(b));
function makeBez(step, P) {
  step.bezOrig = { pts: step.pts.map((q) => q.slice()), curve: !!step.curve };
  step.bez = bezFromPts(P);
  step.curve = true;
}
function clearBez(step) {
  if (step.bezOrig) {
    step.pts = step.bezOrig.pts;
    step.pts[0] = step.bez.a[0].p.slice();
    step.curve = step.bezOrig.curve;
  }
  delete step.bez;
  delete step.bezOrig;
}
function mirrorHandle(A, moved) {
  const other = moved === 'ho' ? 'hi' : 'ho';
  const v = [A[moved][0] - A.p[0], A[moved][1] - A.p[1]], l = Math.hypot(v[0], v[1]);
  if (l < 1e-6) return;
  const lo = Math.hypot(A[other][0] - A.p[0], A[other][1] - A.p[1]);
  A[other] = [A.p[0] - v[0] / l * lo, A.p[1] - v[1] / l * lo];
}
function startPull(d) {
  record();
  const step = plan().steps[app.sel];
  if (!step.bez) makeBez(step, app.sim.res[app.sel].prof.P);
  const [x, y] = d.raw[0], a = step.bez.a;
  let best = { d: 1e9, k: 0, t: 0.5 };
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 1; j < 100; j++) {
      const q = cubicAt(a[i].p, a[i].ho, a[i + 1].hi, a[i + 1].p, j / 100);
      const dd = Math.hypot(q[0] - x, q[1] - y);
      if (dd < best.d) best = { d: dd, k: i, t: j / 100 };
    }
  }
  d.k = best.k;
  d.t = Math.min(0.9, Math.max(0.1, best.t));
  d.orig = cloneBez(step.bez);
  d.p0 = [x, y];
}
function doPull(d, x, y) {
  const b = cloneBez(d.orig), t = d.t, A = b.a[d.k], B = b.a[d.k + 1];
  const dx = x - d.p0[0], dy = y - d.p0[1], kk = 3 * t * (1 - t) * ((1 - t) ** 2 + t * t);
  A.ho = [A.ho[0] + dx * (1 - t) / kk, A.ho[1] + dy * (1 - t) / kk];
  B.hi = [B.hi[0] + dx * t / kk, B.hi[1] + dy * t / kk];
  if (d.k > 0) mirrorHandle(A, 'ho');
  if (d.k + 1 < b.a.length - 1) mirrorHandle(B, 'hi');
  plan().steps[app.sel].bez = b;
}
function doHandle(d, x, y, alt) {
  const b = cloneBez(d.orig), A = b.a[d.i];
  if (d.w === 'p') {
    const dx = x - d.x0, dy = y - d.y0;
    for (const k of ['p', 'hi', 'ho']) A[k] = [A[k][0] + dx, A[k][1] + dy];
  } else {
    A[d.w] = [x, y];
    if (!alt && d.i > 0 && d.i < b.a.length - 1) mirrorHandle(A, d.w);
  }
  plan().steps[app.sel].bez = b;
}

cv.addEventListener('pointerdown', (e) => {
  if (app.recording || e.button !== 0) return;
  const [x, y] = evIn(e);
  cv.setPointerCapture(e.pointerId);
  if (app.view !== 'edit') { app.view = 'edit'; stopPlay(); }
  const ss = selSeg();
  if (ss && ss.bez) {
    const h = bezHandleHit(ss, x, y);
    if (h) { record(); drag = { kind: 'bezH', ...h, orig: cloneBez(ss.bez), x0: x, y0: y }; return; }
  }
  if (app.sel === 0 && onStartRobot(x, y)) {
    record();
    drag = { kind: 'start', ox: x - plan().start.x, oy: y - plan().start.y };
    return;
  }
  const piece = hitObject(x, y);
  const from = endPoint();
  const inside = GOALS.filter((g) => Math.hypot(from[0] - g.x, from[1] - g.y) < RING_R || Math.hypot(x - g.x, y - g.y) < RING_R).map((g) => g.id);
  const endBot = !piece && onEndRobot(x, y);
  drag = { kind: 'press', piece, endBot, path: !piece && !endBot && !!ss && pathHit(x, y), x0: e.clientX, y0: e.clientY, raw: [[x, y]], from, inside, goal: null, loader: null, atLoader: !!(loaderZone(from[0], from[1]) || loaderZone(x, y)) };
});



function buildFreehand(d) {
  let raw = d.raw.filter((q, i) => i === 0 || Math.hypot(q[0] - d.raw[i - 1][0], q[1] - d.raw[i - 1][1]) > 0.3);
  const pose = app.sim.res[app.sim.res.length - 1].pose, from = d.from;
  while (raw.length > 1 && distToRobot(raw[0][0], raw[0][1], pose) === 0) raw.shift();
  raw.unshift(from.slice());
  if (raw.length < 2) return null;
  raw = raw.map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100]);
  const lead = raw.find((q) => Math.hypot(q[0] - from[0], q[1] - from[1]) > 3) || raw[raw.length - 1];
  const travel0 = Math.atan2(lead[1] - from[1], lead[0] - from[0]);
  const reverse = d.goal ? curEnd() !== 'front' : d.loader ? backOnly() : Math.abs(wrap(travel0 - pose.th)) > Math.PI / 2;
  const smoothStart = Math.abs(wrap(travel0 + (reverse ? Math.PI : 0) - pose.th)) < Math.PI / 3;
  return [{ raw, pts: raw.slice(), curve: true, reverse, shape: { polish: 0.35, endH: null, endTol: 0, smoothStart, goal: d.goal || null, loader: d.loader || null } }];
}

function freehandPreview(d) {
  const segs = buildFreehand(d);
  if (!segs) return { lines: [[d.from, ...d.raw]] };
  let th = app.sim.res[app.sim.res.length - 1].pose.th, pose = null;
  const lines = [];
  for (const s of segs) {
    if (!s.shape) { lines.push(s.pts); th = Math.atan2(s.pts[1][1] - s.pts[0][1], s.pts[1][0] - s.pts[0][0]); continue; }
    const sh = shapeCurve(s, th), P = sh.pts, n = P.length;
    lines.push(P);
    if (d.goal || d.loader) {
      const t = sh.endTravel != null ? sh.endTravel : Math.atan2(P[n - 1][1] - P[n - 2][1], P[n - 1][0] - P[n - 2][0]);
      pose = { x: P[n - 1][0], y: P[n - 1][1], th: t + (s.reverse ? Math.PI : 0) };
    }
  }
  return { lines, pose };
}

cv.addEventListener('pointermove', (e) => {
  const [x, y] = evIn(e);
  $('#coordLbl').textContent = `(${fmtXY(x, y)})`;
  if (drag && drag.kind === 'start') {
    const p = plan();
    p.start.x = Math.round((x - drag.ox) * 2) / 2;
    p.start.y = Math.round((y - drag.oy) * 2) / 2;
    reattach(p.steps[1], [p.start.x, p.start.y]);
    app.sim = simulate();
    requestDraw();
    return;
  }
  if (drag && drag.kind === 'bezH') {
    doHandle(drag, x, y, e.altKey);
    app.sim = simulate();
    requestDraw();
    return;
  }
  if (drag && drag.kind === 'press' && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) {
    drag.kind = drag.piece ? 'piece' : drag.endBot ? 'end' : drag.path ? 'bezPull' : 'draw';
    if (drag.kind === 'bezPull') startPull(drag);
    if (drag.kind === 'end') {
      record();
      const st = plan().steps;
      drag.orig = JSON.parse(JSON.stringify(st[app.sel]));
      drag.next = st[app.sel + 1] ? JSON.parse(JSON.stringify(st[app.sel + 1])) : null;
      const r = app.sim.res[app.sel];
      drag.ox = x - r.pose.x;
      drag.oy = y - r.pose.y;
    }
    hoverPreview = null;
  }
  if (drag && drag.kind === 'end') {
    const st = plan().steps, to = [Math.round((x - drag.ox) * 10) / 10, Math.round((y - drag.oy) * 10) / 10];
    moveEnd(st[app.sel], drag.orig, to);
    if (drag.next) { st[app.sel + 1] = JSON.parse(JSON.stringify(drag.next)); reattach(st[app.sel + 1], to); }
    app.sim = simulate();
    requestDraw();
    return;
  }
  if (drag && drag.kind === 'bezPull') {
    doPull(drag, x, y);
    app.sim = simulate();
    requestDraw();
    return;
  }
  if (drag && drag.kind === 'piece') {
    app.dragPiece = { id: drag.piece, x, y };
    requestDraw();
    return;
  }
  if (drag && drag.kind === 'draw') {
    const last = drag.raw[drag.raw.length - 1];
    if (!drag.goal && !drag.loader && Math.hypot(x - last[0], y - last[1]) > 0.35) {
      const g = GOALS.find((q) => !drag.inside.includes(q.id) && Math.hypot(x - q.x, y - q.y) < RING_R);
      const ld = !drag.atLoader && loaderZone(x, y);
      if (ld) {
        drag.raw.push([x, y]);
        drag.loader = ld.slice();
        app.hoverLoader = ld;
      } else if (g) {
        let a = last, b = [x, y];
        for (let k = 0; k < 20; k++) {
          const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          if (Math.hypot(m[0] - g.x, m[1] - g.y) < RING_R) b = m; else a = m;
        }
        drag.raw.push(a);
        drag.goal = g.id;
        app.hoverRing = g.id;
      } else drag.raw.push([x, y]);
    }
    drag.preview = freehandPreview(drag);
    requestDraw();
    return;
  }
  if (!drag && app.view === 'edit' && !app.recording) {
    const ss = selSeg();
    if (ss && ((ss.bez && bezHandleHit(ss, x, y)) || (!hitObject(x, y) && pathHit(x, y)))) {
      cv.style.cursor = 'grab';
      hoverPreview = null;
      app.hover = null;
      requestDraw();
      return;
    }
    const onStart = (app.sel === 0 && onStartRobot(x, y)) || (!hitObject(x, y) && onEndRobot(x, y));
    const act = onStart ? null : planClick(x, y, e);
    const h = act && act.kind === 'pick' ? act.id : hitObject(x, y);
    app.hover = h;
    app.hoverRing = !h && !hitGoal(x, y) && !atLoader(app.sim.res[app.sim.res.length - 1].pose) ? (hitRing(x, y) || {}).id || null : null;
    app.hoverLoader = act && act.kind === 'segs' && !h && RED_LOADERS.find(([lx, ly]) => Math.abs(x - lx) <= 6 && y - ly <= 8) || null;
    hoverPreview = previewOf(act);
    cv.style.cursor = h ? (act && act.kind === 'pick' ? 'pointer' : 'cell') : onStart ? 'move' : 'crosshair';
    requestDraw();
  }
});

cv.addEventListener('pointerleave', () => { $('#coordLbl').textContent = ''; app.hover = null; app.hoverRing = null; app.hoverLoader = null; hoverPreview = null; requestDraw(); });

cv.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  const [x, y] = evIn(e);
  if (d.kind === 'start' || d.kind === 'bezH' || d.kind === 'bezPull' || d.kind === 'end') { resimulate(); return; }
  if (d.kind === 'piece') {
    app.dragPiece = null;
    const X = Math.round(Math.min(143, Math.max(1, x)) * 10) / 10, Y = Math.round(Math.min(143, Math.max(1, y)) * 10) / 10;
    edit((p) => { const s = p.steps[app.sel]; s.moves = s.moves || {}; s.moves[d.piece] = [X, Y]; });
    toast(`Moved ${labelOf(app.sim.F.defs[d.piece])} at step ${app.sel}.`, 'ok');
    return;
  }
  if (d.kind === 'press') {
    hoverPreview = null;
    runAction(planClick(x, y, e));
    return;
  }
  if (d.kind === 'draw') {
    app.hoverRing = null;
    app.hoverLoader = null;
    const segs = buildFreehand(d);
    if (!segs) return;
    runAction({ kind: 'segs', segs });
    if (d.goal) toast(`Aligned to ${GOALS.find((g) => g.id === d.goal).name} — ${curEnd() === 'front' ? 'driving in so the front scores' : 'backing in so the back scores'}.`, 'ok');
    if (d.loader) toast(`Lined up with the loader — ${backOnly() ? 'back' : 'front'} facing it.`, 'ok');
  }
});

cv.addEventListener('wheel', (e) => {
  const [x, y] = evIn(e);
  if (app.sel !== 0 || !onStartRobot(x, y)) return;
  e.preventDefault();
  edit((p) => { p.start.h = ((p.start.h + (e.deltaY > 0 ? 5 : -5)) % 360 + 360) % 360; }, 'wheel');
}, { passive: false });

$('#side').addEventListener('click', (e) => {
  const t = e.target.closest('[data-i],[data-rev],[data-c],[data-unpick],[data-pick],[data-flip],[data-flipat],[data-drop],[data-fit],[data-arcdir],[data-arcface],[data-unmove],[data-align],[data-newpath],[data-libdel],[data-libren],button');
  if (!t) return;
  const p = plan(), step = p.steps[app.sel];
  if (t.dataset.i != null) {
    stopPlay();
    app.view = 'edit';
    const i = +t.dataset.i;
    if (e.shiftKey && i > 0) {
      const a = Math.max(1, Math.min(app.sel || 1, i)), b = Math.max(app.sel, i);
      app.multi = new Set();
      for (let k = a; k <= b; k++) app.multi.add(k);
    } else if ((e.ctrlKey || e.metaKey) && i > 0) {
      if (!app.multi.size && app.sel > 0) app.multi.add(app.sel);
      if (app.multi.has(i)) app.multi.delete(i); else app.multi.add(i);
    } else app.multi = new Set();
    app.sel = i;
    renderAll();
    return;
  }
  if (t.dataset.rev != null) return edit(() => { step.reverse = t.dataset.rev === '1'; });
  if (t.dataset.arcdir) {
    return edit(() => {
      const H = thToH(arcEndTh(step));
      step.arc.s = +t.dataset.arcdir;
      setArcEnd(step, H);
      reattach(p.steps[app.sel + 1], step.pts[step.pts.length - 1]);
    });
  }
  if (t.dataset.arcface) {
    return edit(() => {
      const H = thToH(arcEndTh(step));
      step.arc.face = t.dataset.arcface;
      setArcEnd(step, H);
      reattach(p.steps[app.sel + 1], step.pts[step.pts.length - 1]);
    });
  }
  if (t.dataset.unmove) return edit(() => { delete step.moves[t.dataset.unmove]; });
  if (t.dataset.newpath) return newPath(t.dataset.newpath);
  if (t.dataset.libdel) return deleteSaved(t.dataset.libdel);
  if (t.dataset.libren) return renameSaved(t.dataset.libren);
  if (t.dataset.align) return edit(() => { ensureShape(step); step.shape.goal = t.dataset.align; step.shape.loader = null; step.reverse = endAt(app.sel) !== 'front'; });
  if (t.dataset.alignld) return edit(() => { ensureShape(step); step.shape.loader = RED_LOADERS[+t.dataset.alignld].slice(); step.shape.goal = null; step.reverse = backOnly(); });
  if (t.dataset.c) {
    const tid = t.parentElement.dataset.tg;
    return edit(() => { step.toggles = step.toggles || {}; step.toggles[tid] = t.dataset.c; });
  }
  if (t.dataset.unpick) return edit(() => { step.pickups = step.pickups.filter((x) => x !== t.dataset.unpick); });
  if (t.dataset.pick) return pickObject(t.dataset.pick);
  if (t.dataset.send) {
    const inh = app.sel > 0 ? endAt(app.sel - 1) : 'back';
    return edit(() => { if (t.dataset.send === inh) delete step.scoreEnd; else step.scoreEnd = t.dataset.send; });
  }
  if (t.dataset.flip || t.dataset.flipat) {
    const id = t.dataset.flip || t.dataset.flipat;
    return edit(() => { step.flip = step.flip || {}; if (step.flip[id]) delete step.flip[id]; else step.flip[id] = true; });
  }
  if (t.dataset.drop) return edit(() => { step.drops = step.drops || []; if (!step.drops.includes(t.dataset.drop)) step.drops.push(t.dataset.drop); });
  if (t.dataset.fit) {
    const cup = app.sim.res[app.sel].snap.held.cup;
    return edit(() => { p.fit[cup] = t.dataset.fit; });
  }
  switch (t.id) {
    case 'undoBtn': return undo();
    case 'clearBtn':
      ask(`Clear the whole ${app.mode} path? (Ctrl+Z brings it back.)`, { ok: 'Clear', danger: true }).then((yes) => {
        if (yes) edit(() => { const al = plan().alliance; app.plans[app.mode] = newPlan(app.mode, al); app.sel = 0; });
      });
      return;
    case 'delStep': return deleteStep(app.sel);
    case 'copyBtn': return copySteps();
    case 'redoBtn': return redo();
    case 'mCopy': return copySteps();
    case 'mRepeat': return traceMoves(selIdx(), false);
    case 'mBack': return traceMoves(selIdx(), true);
    case 'traceBtn': return traceMoves(selIdx().length ? selIdx() : [plan().steps.length - 1], true);
    case 'mDel': return deleteSteps(selIdx());
    case 'mNone': app.multi = new Set(); return renderSide();
    case 'myPaths': location.hash = '#paths'; return;
    case 'dupPath': return duplicatePath(null);
    case 'toOther': return duplicatePath(null, app.mode === 'match' ? 'skills' : 'match');
    case 'uploadLocal': return uploadLocal();
    case 'bezEdit': return edit(() => { makeBez(step, app.sim.res[app.sel].prof.P); });
    case 'bezReset': return edit(() => { clearBez(step); });
    case 'pasteBtn': return pasteStep();
    case 'straighten':
      return edit(() => {
        step.pts = [step.pts[0], step.pts[step.pts.length - 1]];
        delete step.raw; delete step.shape; delete step.ends;
        step.curve = false;
      });
    case 'unalign': return edit(() => { step.shape.goal = null; step.shape.loader = null; });
    case 'repBtn': return repeatMoves(app.repN || 1, false);
    case 'backBtn': return repeatMoves(app.repN || 1, true);
    case 'saveJson': return saveJson();
    case 'loadJson': return $('#loadFile').click();
  }
});

$('#side').addEventListener('change', (e) => {
  const t = e.target, p = plan(), step = p.steps[app.sel];
  if (t.id === 'pathName') return renamePath(t.value);
  if (t.id === 'delay') return edit(() => { delete step.delay; if (t.value.trim() === '') delete step.gap; else step.gap = Math.max(0, Math.round(+t.value || 0)); });
  if (t.id === 'pgap') { record('pgap'); p.gap = Math.max(0, Math.round(+t.value || 0)); return resimulate(); }
  if (t.id === 'noScore') return edit(() => { step.noScore = t.checked; });
  if (t.id === 'push') return edit(() => { step.push = t.checked; });
  if (t.id === 'repN') { app.repN = Math.max(1, Math.min(app.sel, Math.round(+t.value || 1))); return renderSide(); }
  if (t.id === 'polish') return edit(() => { ensureShape(step); step.shape.polish = +t.value; });
  if (t.id === 'smoothStart') return edit(() => { ensureShape(step); step.shape.smoothStart = t.checked; });
  if (t.id === 'endLock') return edit(() => { ensureShape(step); step.shape.endH = t.checked ? Math.round(thToH(app.sim.res[app.sel].pose.th)) : null; });
  if (t.id === 'endH' || t.id === 'endTol') {
    return edit(() => {
      ensureShape(step);
      step.shape.endH = ((+$('#endH').value % 360) + 360) % 360;
      step.shape.endTol = Math.max(0, Math.min(180, +$('#endTol').value || 0));
    });
  }
  if (t.id === 'global' || t.id === 'globalR') {
    record('global');
    p.speed = Math.round(Math.min(3, Math.max(0.1, +t.value || 1)) * 100) / 100;
    return resimulate();
  }
  if (t.id === 'speed' || t.id === 'speedR') {
    const v = Math.round(Math.min(3, Math.max(0.1, +t.value || 1)) * 100) / 100;
    return edit(() => { step.speed = v; });
  }
  if (t.id === 'arcH') {
    return edit(() => {
      setArcEnd(step, ((+t.value % 360) + 360) % 360);
      reattach(p.steps[app.sel + 1], step.pts[step.pts.length - 1]);
    });
  }
  if (t.id === 'scPin') return edit(() => { step.scorePin = t.checked; });
  if (t.id === 'scCup') return edit(() => { step.scoreCup = t.checked; });
  if (t.id === 'sx' || t.id === 'sy' || t.id === 'sh') {
    return edit(() => {
      [p.start.x, p.start.y] = fromUser(+$('#sx').value, +$('#sy').value);
      p.start.h = ((+$('#sh').value % 360) + 360) % 360;
      reattach(p.steps[1], [p.start.x, p.start.y]);
    });
  }
  if (t.dataset.cfg) {
    const [a, b] = t.dataset.cfg.split('.');
    const v = +t.value;
    if (!(v > 0)) return renderSide();
    setCfg(a, b, v);
  }
});

function setCfg(a, b, v) {
  if (a === 'robot') v = Math.min(24, Math.max(4, v));
  if (app.cfg[a][b] === v) return renderAll();
  record();
  app.cfg[a][b] = v;
  resimulate();
}
document.querySelectorAll('#robotSize input').forEach((inp) => inp.addEventListener('change', () => {
  const v = +inp.value;
  if (!(v > 0)) return renderAll();
  setCfg('robot', inp.dataset.rs, Math.round(v * 2) / 2);
}));

function ensureShape(step) {
  if (step.shape) return;
  step.raw = step.curve ? step.pts.map((q) => q.slice()) : [step.pts[0].slice(), step.pts[step.pts.length - 1].slice()];
  step.shape = { polish: 0, endH: null, endTol: 0, smoothStart: false, goal: null };
  step.curve = true;
}

function repeatMoves(n, back) {
  const p = plan(), i1 = app.sel, i0 = Math.max(1, i1 - n + 1), idx = [];
  for (let i = i0; i <= i1; i++) if (p.steps[i].type === 'seg') idx.push(i);
  traceMoves(idx, back);
}

const r2 = (v) => Math.round(v * 100) / 100;
function selIdx() {
  const p = plan();
  const list = app.multi && app.multi.size ? [...app.multi] : [app.sel];
  return list.filter((i) => p.steps[i] && p.steps[i].type === 'seg').sort((a, b) => a - b);
}
function moveData(i, back) {
  const s = plan().steps[i], P = app.sim.res[i].prof.P;
  let pts = s.curve ? P.map((q) => [r2(q[0]), r2(q[1])]) : [s.pts[0], s.pts[s.pts.length - 1]];
  if (back) pts = pts.slice().reverse();
  const o = pts[0];
  const m = { pts: pts.map(([x, y]) => [x - o[0], y - o[1]]), straight: !s.curve, reverse: back ? !s.reverse : !!s.reverse, speed: s.speed, push: s.push, delay: back ? 0 : s.delay || 0 };
  if (s.arc) {
    const a = s.arc;
    m.arc = back ? { ...a, a0: a.a0 + a.s * a.sweep, s: -a.s } : { ...a };
    m.arc.cx -= o[0];
    m.arc.cy -= o[1];
    if (back && a.face === 'pivot') m.reverse = !!s.reverse;
  } else if (s.curve) {
    const ang = app.sim.res[i].prof.ang, a0 = ang[0], a1 = ang[ang.length - 1];
    m.ends = back ? [a1 + Math.PI, a0 + Math.PI] : [a0, a1];
  }
  return m;
}
function chainSegs(moves, start) {
  let cur = start.slice();
  return moves.map((m) => {
    const st = { curve: !m.straight, reverse: m.reverse, speed: m.speed, push: m.push, delay: m.delay || 0 };
    if (m.arc) {
      st.arc = { ...m.arc, cx: m.arc.cx + cur[0], cy: m.arc.cy + cur[1] };
      st.curve = true;
      st.pts = [cur.slice()];
      reattach(st, cur);
    } else {
      st.pts = m.pts.map(([x, y]) => [r2(cur[0] + x), r2(cur[1] + y)]);
      st.pts[0] = cur.slice();
      if (m.ends) st.ends = m.ends.slice();
    }
    cur = st.pts[st.pts.length - 1].slice();
    return st;
  });
}
function appendChain(p, moves, start) {
  for (const st of chainSegs(moves, start)) p.steps.push({ type: 'seg', ...st, pickups: [], drops: [], toggles: {} });
}
function lastTrip(g, ld) {
  const res = app.sim.res;
  for (let k = res.length - 1; k > 0; k--) {
    if (atLoader(res[k].pose) !== ld) continue;
    for (let j = k - 1; j >= 0; j--) {
      const st = plan().steps[j];
      if ((res[j].goal && res[j].goal.id === g.id) || (st.arc && st.arc.g === g.id)) {
        const idx = [];
        for (let i = j + 1; i <= k; i++) if (plan().steps[i].type === 'seg') idx.push(i);
        return idx.length ? idx : null;
      }
      if (j < k && atLoader(res[j].pose) === ld) break;
    }
  }
  return null;
}
function traceMoves(idx, back) {
  if (!idx.length) return toast('Select one or more moves first.', 'err');
  const p = plan(), end = endPoint();
  const order = back ? idx.slice().reverse() : idx;
  const moves = order.map((i) => moveData(i, back));
  const from = back ? app.sim.res[order[0]].pose : null;
  const need = back && Math.hypot(from.x - end[0], from.y - end[1]) > 0.5;
  edit((p) => {
    let start = end;
    if (need) {
      p.steps.push({ type: 'seg', curve: false, reverse: false, pts: [end.slice(), [r2(from.x), r2(from.y)]], delay: 0, pickups: [], drops: [], toggles: {} });
      start = [r2(from.x), r2(from.y)];
    }
    appendChain(p, moves, start);
    app.sel = p.steps.length - 1;
  });
  const n = idx.length, w = `${n} move${n > 1 ? 's' : ''}`;
  toast(back ? `Traced back along ${w}${need ? ' (drove to where it ended first)' : ''}.` : `Repeated ${w}.`, 'ok');
}

function deleteStep(i) {
  deleteSteps([i]);
}
function deleteSteps(list) {
  const p = plan(), idx = [...new Set(list)].filter((i) => i > 0 && i < p.steps.length).sort((a, b) => b - a);
  if (!idx.length) return;
  edit(() => {
    for (const i of idx) {
      const prevEnd = i > 1 ? p.steps[i - 1].pts[p.steps[i - 1].pts.length - 1] : [p.start.x, p.start.y];
      p.steps.splice(i, 1);
      reattach(p.steps[i], prevEnd);
    }
    app.sel = Math.min(idx[idx.length - 1], p.steps.length - 1);
  });
}

document.querySelectorAll('#modeTabs button').forEach((b) => b.addEventListener('click', () => {
  stopPlay();
  app.mode = b.dataset.mode;
  app.view = 'edit';
  app.sel = plan().steps.length - 1;
  resimulate();
}));
document.querySelectorAll('#allianceTabs button').forEach((b) => b.addEventListener('click', () => {
  const p = plan();
  if (p.alliance === b.dataset.al) return;
  edit(() => {
    p.alliance = b.dataset.al;
    if (p.steps.length === 1) p.start = { ...START[p.alliance] };
  });
}));

document.querySelectorAll('#pieceMode button').forEach((b) => b.addEventListener('click', () => { app.cfg.ui.pieceMode = b.dataset.pm; save(); renderAll(); }));
document.querySelectorAll('#snapPt button').forEach((b) => b.addEventListener('click', () => { app.cfg.ui.snapPoint = b.dataset.sp; save(); renderAll(); }));
document.querySelectorAll('#cornerSeg button').forEach((b) => b.addEventListener('click', () => { app.cfg.ui.corner = b.dataset.cn; save(); renderAll(); }));
document.querySelectorAll('#scoreSeg button').forEach((b) => b.addEventListener('click', () => {
  if (app.cfg.robot.scoring === b.dataset.sc) return;
  record();
  app.cfg.robot.scoring = b.dataset.sc;
  save();
  renderAll();
  toast(b.dataset.sc === 'backBack' ? 'Back to back: loads go in the back and score from the back.' : 'Front to back: loads go in the front and score from the back.', 'ok');
}));
$('#f2fChk').addEventListener('change', (e) => {
  record();
  app.cfg.robot.f2f = e.target.checked;
  save();
  renderAll();
  toast(e.target.checked ? 'Front scoring allowed. Moves still score with the back — pick "Front" under "Scores with" on a move to switch it (and the moves after it). Front scoring puts each held piece in upside down (the pin goes in top-first).' : 'Front scoring off: only the back scores.', 'ok');
});
document.querySelectorAll('#clickDraw button').forEach((b) => b.addEventListener('click', () => { app.cfg.ui.clickDraw = b.dataset.cd; save(); renderAll(); }));

const rangeLabel = (idx) => (idx.length === 1 ? String(idx[0]) : idx.every((v, k) => !k || v === idx[k - 1] + 1) ? `${idx[0]}–${idx[idx.length - 1]}` : idx.join(', '));
function copySteps() {
  const idx = selIdx();
  if (!idx.length) return toast('Select a move to copy (Shift/Ctrl+click in the list for several).', 'err');
  app.clip = { from: rangeLabel(idx), moves: idx.map((i) => moveData(i, false)) };
  toast(`Copied move${idx.length > 1 ? 's' : ''} ${app.clip.from}.`, 'ok');
  renderSide();
}
function pasteStep() {
  const c = app.clip;
  if (!c) return toast('Copy a move first.', 'err');
  const first = plan().steps.length;
  edit((p) => {
    appendChain(p, c.moves, endPoint());
    app.sel = p.steps.length - 1;
  });
  toast(`Pasted ${c.moves.length > 1 ? 'moves' : 'move'} ${c.from} as step${c.moves.length > 1 ? `s ${first}–${app.sel}` : ' ' + app.sel}.`, 'ok');
}

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input') || document.querySelector('.dlgWrap')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && app.view === 'edit') { e.preventDefault(); app.multi = new Set(plan().steps.map((_, k) => k).filter((k) => k > 0)); renderSide(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { if (!String(window.getSelection())) copySteps(); }
  else if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey) traceMoves(selIdx().length ? selIdx() : [plan().steps.length - 1], true);
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteStep(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { if (app.multi.size) deleteSteps(selIdx()); else if (app.sel > 0) deleteStep(app.sel); }
  else if (e.key === 'Escape' && app.multi.size) { app.multi = new Set(); renderSide(); }
  else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'Escape') { drag = null; app.dragPiece = null; requestDraw(); }
});

$('#scrub').addEventListener('input', (e) => {
  stopPlay();
  app.view = 'time';
  app.playT = +e.target.value;
  requestDraw();
});

/* ---------- playback ---------- */

let playStart = 0;
function togglePlay() { if (app.playing) stopPlay(); else startPlay(); }
function startPlay() {
  if (app.recording) return;
  if (app.view !== 'time' || app.playT >= app.sim.total - 1e-3) app.playT = 0;
  app.view = 'time';
  app.playing = true;
  playStart = performance.now() - app.playT * 1000;
  $('#playBtn').textContent = '❚❚ Pause';
  requestAnimationFrame(tick);
}
function stopPlay() {
  app.playing = false;
  $('#playBtn').textContent = '▶ Play';
}
function tick(now) {
  if (!app.playing) return;
  app.playT = Math.min((now - playStart) / 1000, app.sim.total);
  drawMain();
  if (app.playT >= app.sim.total) { stopPlay(); return; }
  requestAnimationFrame(tick);
}
$('#playBtn').addEventListener('click', togglePlay);

/* ---------- video export ---------- */

function drawVideoFrame(c, W, HDR, t) {
  const f = frameAt(t), p = plan();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#0f1115';
  c.fillRect(0, 0, W, W + HDR);
  const sc = scoreState(f.st, f.pose, app.mode, p.alliance);
  c.textBaseline = 'middle';
  c.fillStyle = '#8b93a3';
  c.font = '600 22px Inter, sans-serif';
  c.textAlign = 'left';
  c.fillText(app.mode === 'skills' ? 'SKILLS' : `MATCH AUTO · ${p.alliance.toUpperCase()}`, 28, HDR / 2 - 16);
  c.fillStyle = '#e8eaef';
  c.font = '800 44px Inter, sans-serif';
  const sTxt = String(sc.conf);
  c.fillText(sTxt, 28, HDR / 2 + 18);
  if (sc.tent) {
    const w = c.measureText(sTxt).width;
    c.fillStyle = COL.yellow;
    c.font = '700 30px Inter, sans-serif';
    c.fillText(`(+${sc.tent})`, 28 + w + 12, HDR / 2 + 20);
  }
  if (app.mode === 'match') {
    c.fillStyle = '#8b93a3';
    c.font = '600 20px Inter, sans-serif';
    c.textAlign = 'center';
    c.fillText(`${cap(other(p.alliance))}: ${sc.opp}`, W / 2, HDR / 2 + 18);
  }
  const lim = LIMIT[app.mode];
  c.textAlign = 'right';
  c.fillStyle = t > lim ? '#ff5a5f' : '#e8eaef';
  c.font = '800 44px Inter, sans-serif';
  c.fillText(fmtT(t), W - 28, HDR / 2 + 18);
  c.fillStyle = '#8b93a3';
  c.font = '600 20px Inter, sans-serif';
  c.fillText(`/ ${lim}s`, W - 28, HDR / 2 - 18);
  drawScene(c, 0, HDR, W, 1, { st: f.st, pose: f.pose, sel: -1, dimPath: true, flips: flipsAt(t) });
}

async function exportVideo() {
  if (app.recording) return;
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return toast('This browser cannot record video. Try Chrome or Edge.', 'err');
  stopPlay();
  const total = app.sim.total;
  if (total <= 0) return toast('Draw a path first.', 'err');
  const W = 1000, HDR = 110;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = W + HDR;
  const cc = c.getContext('2d');
  const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = types.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const dur = total + 1.5;
  const bps = Math.max(400000, Math.min(6000000, Math.floor(17 * 8e6 / dur)));
  drawVideoFrame(cc, W, HDR, 0);
  const stream = c.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: bps });
  const chunks = [];
  rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
  const done = new Promise((res) => (rec.onstop = res));
  app.recording = true;
  const ov = $('#recOverlay');
  ov.classList.add('show');
  rec.start(500);
  const t0 = performance.now();
  await new Promise((resolve) => {
    const step = () => {
      const t = (performance.now() - t0) / 1000;
      drawVideoFrame(cc, W, HDR, Math.min(Math.max(t - 0.5, 0), total));
      ov.textContent = `● Recording ${Math.min(t, dur).toFixed(1)}s / ${dur.toFixed(1)}s — keep this tab visible`;
      if (t >= dur) return resolve();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  rec.stop();
  await done;
  app.recording = false;
  ov.classList.remove('show');
  const type = rec.mimeType || mime || 'video/webm';
  const blob = new Blob(chunks, { type });
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `override-${app.mode}-path.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  const mb = blob.size / 1e6;
  toast(`Exported ${ext.toUpperCase()} · ${mb.toFixed(1)} MB`, mb < 20 ? 'ok' : 'err');
}
$('#exportBtn').addEventListener('click', exportVideo);

/* ---------- save / load ---------- */

function saveJson() {
  const blob = new Blob([JSON.stringify({ mode: app.mode, plan: plan(), cfg: app.cfg }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `override-${app.mode}-path.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('#loadFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!d.plan || !Array.isArray(d.plan.steps)) throw new Error('bad file');
    app.mode = d.mode === 'skills' ? 'skills' : 'match';
    record();
    app.plans[app.mode] = d.plan;
    mergeCfg(d.cfg);
    app.sel = d.plan.steps.length - 1;
    app.view = 'edit';
    resimulate();
    toast('Path loaded.', 'ok');
  } catch (err) {
    toast("Couldn't read that file.", 'err');
  }
});

/* ---------- boot ---------- */

function renderAcct() {
  const el = $('#acct');
  if (!window.Auth || !Auth.enabled) { el.innerHTML = ''; return; }
  el.innerHTML = Auth.user
    ? `<span class="muted saveState">${saveStateText()}</span><button class="btn small acctName" id="acctHome" title="Your paths">☁ ${esc(userName())}</button><button class="btn small" id="signOut">Sign out</button>`
    : `<span class="muted saveState">${saveStateText()}</span><button class="btn small" id="acctHome">My paths</button><a class="btn small" href="login.html">Sign in</a>`;
}
$('#acct').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.id === 'signOut') Auth.signOut();
  if (t.id === 'acctHome') location.hash = '#paths';
});
window.addEventListener('auth:change', () => { renderAcct(); Cloud.refresh(); });

load();
app.sel = plan().steps.length - 1;
app.sim = simulate();
renderAll();
renderAcct();
if (Cloud.on()) Cloud.refresh();
route();
fitCanvas();
window.addEventListener('resize', fitCanvas);
new ResizeObserver(fitCanvas).observe($('#canvasWrap'));
