'use strict';
const { makeBody, lowerAt, benchAt, lowerAngles, deg } = window.Model;

// ---------- State ----------
const DEFAULTS = {
  ex: 'squat',
  body: { H: 176, M: 80, preset: 'avg', k: { thigh: 1, shank: 1, trunk: 1, upper: 1, fore: 1, foot: 1, shW: 1 } },
  q: {
    squat: { ex: 'squat', barKg: 100, barPos: 'high', depth: -8, shin: 32, stance: 42, toe: 25, knee: 0, grip: 60, mode: 'auto', cop: 50, trunk: 40, pushY: 0, spread: 0 },
    dl: { ex: 'dl', barKg: 140, depth: 15, shin: 15, stance: 26, toe: 10, knee: 0, grip: 50, mode: 'auto', cop: 50, trunk: 50, pushY: 0, spread: 0 },
    sumo: { ex: 'sumo', barKg: 140, depth: 0, shin: 10, stance: 80, toe: 45, knee: 0, grip: 40, mode: 'auto', cop: 50, trunk: 40, pushY: 0, spread: 12 },
    bench: { ex: 'bench', barKg: 80, grip: 85, flare: 60, touchY: -10, arch: 4, lockY: 0, path: 'line', pushY: 0, spread: 0 },
  },
  phase: 0,
  str: { level: 1, j: {} },
};
let state;
try { state = JSON.parse(localStorage.getItem('lift-analyzer')) || null; } catch (e) { state = null; }
if (!state || !state.q || !state.q.bench) state = structuredClone(DEFAULTS);
if (!state.str) state.str = structuredClone(DEFAULTS.str);
if (!state.mob) state.mob = { ...window.Model.MOB_DEF };
if (state.useMob === undefined) state.useMob = true;
for (const k in state.q) if (state.q[k].mult === undefined) state.q[k].mult = 1;
let saved = null;

const EX = [['squat', 'Присед'], ['dl', 'Становая классика'], ['sumo', 'Становая сумо'], ['bench', 'Жим лёжа']];

const PRESETS = {
  avg: ['Средние пропорции', {}],
  longFemur: ['Длинные бёдра, короткий корпус', { thigh: 1.08, trunk: 0.95 }],
  shortFemur: ['Короткие бёдра, длинный корпус', { thigh: 0.93, trunk: 1.05 }],
  longShank: ['Длинные голени', { shank: 1.07 }],
  longArms: ['Длинные руки', { upper: 1.07, fore: 1.07 }],
  shortArms: ['Короткие руки', { upper: 0.93, fore: 0.93 }],
  wideSh: ['Широкие плечи', { shW: 1.12 }],
};
const SEG = [ // key, label, fraction of height
  ['thigh', 'Бедро (таз–колено)', 0.245], ['shank', 'Голень (колено–голеностоп)', 0.246],
  ['trunk', 'Корпус (таз–плечо)', 0.288], ['upper', 'Плечо (плечо–локоть)', 0.186],
  ['fore', 'Предплечье (локоть–запястье)', 0.146], ['foot', 'Стопа', 0.152],
  ['shW', 'Ширина плеч (между суставами)', 0.20],
];

const sel = (key, label, options, hint) => ({ type: 'select', key, label, options, hint });
const rng = (key, label, min, max, step, unit, hint, show) => ({ type: 'range', key, label, min, max, step, unit, hint, show });
const auto = q => q.mode === 'auto', manual = q => q.mode !== 'auto';

const BALANCE = [
  sel('mode', 'Наклон корпуса', [['auto', 'Автобаланс: подобрать под точку давления'], ['manual', 'Вручную']]),
  rng('cop', 'Куда упираться (центр давления)', 0, 100, 1, '%', '0 — пятка, 50 — середина стопы, 100 — носок', auto),
  rng('trunk', 'Наклон корпуса от вертикали (в нижней точке)', -10, 85, 1, '°', 'Давление на стопу посчитается само', manual),
];
const PUSH_LEGS = [
  rng('pushY', 'Толкать пол стопами', -15, 15, 1, '°', '+ назад (от себя к пяткам), − вперёд. Наклон реакции опоры; тело при этом разгоняется по горизонтали'),
  rng('spread', 'Раздвигать пол', -15, 20, 1, '°', '+ «разрываю пол» наружу, − свожу стопы'),
];
const STANCE = [
  rng('stance', 'Ширина стойки (между голеностопами)', 15, 110, 1, 'см'),
  rng('toe', 'Разворот стоп наружу', 0, 55, 1, '°'),
  rng('knee', 'Колени относительно носков', -20, 25, 1, '°', '+ наружу от линии носков, − внутрь (вальгус)'),
];
const CONTROLS = {
  squat: [
    ['Штанга', [rng('barKg', 'Вес штанги', 0, 350, 2.5, 'кг'),
      sel('barPos', 'Положение грифа', [['high', 'Высокий гриф (на трапеции)'], ['low', 'Низкий гриф (на задних дельтах)'], ['front', 'Фронтальный присед']]),
      rng('grip', 'Хват (ширина)', 40, 110, 1, 'см')]],
    ['Нижняя точка', [rng('depth', 'Глубина: угол бедра к горизонту', -35, 40, 1, '°', '0 — параллель, минус — ниже параллели'),
      rng('shin', 'Наклон голени (колени вперёд)', 0, 50, 1, '°')]],
    ['Постановка ног', STANCE],
    ['Баланс', BALANCE],
    ['Куда толкаться', PUSH_LEGS],
  ],
  dl: null, sumo: null,
  bench: [
    ['Штанга', [rng('barKg', 'Вес штанги', 0, 300, 2.5, 'кг')]],
    ['Руки', [rng('grip', 'Ширина хвата (центры ладоней)', 40, 110, 1, 'см', 'Соревновательный максимум — 81 см между указательными, это примерно 89 см по центрам ладоней'),
      rng('flare', 'Разведение локтей от корпуса', 15, 90, 1, '°', '90 — локти в стороны, 45 — прижаты')]],
    ['Траектория', [rng('touchY', 'Точка касания', -25, 5, 1, 'см', 'от плечевого сустава; минус — ниже, к животу'),
      rng('arch', 'Прогиб (подъём груди)', 0, 15, 1, 'см'),
      rng('lockY', 'Точка дожима', -10, 15, 1, 'см', '0 — над плечами, + к голове'),
      sel('path', 'Путь грифа', [['line', 'Прямая от касания к дожиму'], ['J', 'J-траектория (сразу уходит к голове)']])]],
    ['Куда толкаться', [rng('pushY', 'Толкать гриф', -15, 15, 1, '°', '+ к голове, − к ногам (гриф разгоняется по горизонтали)'),
      rng('spread', 'Разрывать гриф', -20, 20, 1, '°', '+ тяну гриф наружу, − сжимаю внутрь')]],
  ],
};
const DL_CONTROLS = [
  ['Штанга', [rng('barKg', 'Вес штанги', 0, 400, 2.5, 'кг'), rng('grip', 'Хват (ширина)', 30, 90, 1, 'см')]],
  ['Старт', [rng('depth', 'Высота таза: угол бедра к горизонту', -10, 60, 1, '°', 'Наклон голени подбирается так, чтобы гриф стоял на высоте блинов')]],
  ['Постановка ног', STANCE],
  ['Баланс', BALANCE],
  ['Куда толкаться', PUSH_LEGS],
];
CONTROLS.dl = DL_CONTROLS; CONTROLS.sumo = DL_CONTROLS;

// Series: key, label, color var, muscle text for (+) and (−)
const SERIES_LEGS = [
  ['knee', 'Колено — разгибание', '--s1', 'квадрицепс', 'сгибатели колена (бицепс бедра, икроножная)'],
  ['hip', 'Таз — разгибание бедра', '--s2', 'ягодичные, задняя поверхность бедра, большая приводящая', 'сгибатели бедра'],
  ['lumbar', 'Поясница (L5/S1)', '--s3', 'разгибатели спины', 'мышцы живота'],
  ['ankle', 'Голеностоп', '--s4', 'икры (подошвенное сгибание)', 'передняя большеберцовая'],
  ['hipAbd', 'Таз — отведение / приведение', '--s5', 'отводящие (средняя ягодичная) — не дают коленям завалиться внутрь', 'приводящие мышцы бедра'],
];
const SECONDARY_LEGS = [
  ['hipRot', 'Таз — ротация бедра', 'внутренние ротаторы', 'наружные ротаторы (большая ягодичная, глубокие ротаторы)'],
  ['kneeValgus', 'Колено — во фронтальной плоскости', 'колено тянет внутрь (вальгус), держат связки и мышцы', 'колено тянет наружу (варус)'],
];
const SERIES_BENCH = [
  ['shAdd', 'Плечо — горизонтальное приведение', '--s1', 'грудные', 'задняя дельта (гриф внутри плеч)'],
  ['shFlex', 'Плечо — сгибание', '--s2', 'передняя дельта, ключичная часть грудной', 'широчайшая, задняя дельта'],
  ['elbow', 'Локоть — разгибание', '--s3', 'трицепс', 'сгибатели локтя'],
];

// ---------- Helpers ----------
const $ = id => document.getElementById(id);
const fmt = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const save = () => localStorage.setItem('lift-analyzer', JSON.stringify(state));
const q = () => state.q[state.ex];
const series = () => state.ex === 'bench' ? SERIES_BENCH : SERIES_LEGS;
const strObj = (qq = q()) => ({ mult: state.str.level * (qq.mult || 1), j: state.str.j });

const MOB_SHORT = { dorsi: 'голеностоп', hipFlex: 'сгибание бедра', hipAbd: 'отведение бедра', kneeFlex: 'колено', shExt: 'плечо' };
const MOB_SLIDERS = [ // key, label, min, max, step, hint
  ['dorsi', 'Голеностоп: тыльное сгибание', 15, 55, 1, 'Тест «колено к стене»: угол голени от вертикали, пятка на полу'],
  ['hipFlex', 'Таз: сгибание при узкой стойке', 95, 150, 1, 'Угол корпус–бедро от прямой линии (180° минус угол между корпусом и бедром)'],
  ['hipFlexAbd', 'Прибавка сгибания на 1° отведения', 0, 1, 0.05, 'Шире стойка и колени наружу — глубже можно сесть'],
  ['hipAbd', 'Таз: отведение бедра', 25, 80, 1, ''],
  ['kneeFlex', 'Колено: сгибание', 110, 160, 1, ''],
  ['shExt', 'Плечо: локоть ниже корпуса (жим)', 10, 70, 1, 'Насколько локоть уходит ниже уровня плеча на скамье'],
];
const LEVELS = [[0.7, 'Новичок'], [0.85, 'Начинающий любитель'], [1, 'Любитель со стажем'], [1.2, 'Продвинутый'], [1.45, 'Сильный спортсмен']];
const STR_SLIDERS = [ // key, direction, label
  ['knee', 'pos', 'Колено — разгибание (квадрицепс)'], ['hip', 'pos', 'Таз — разгибание (ягодицы, задняя поверхность)'],
  ['lumbar', 'pos', 'Поясница — разгибание (на всё тело)'], ['ankle', 'pos', 'Голеностоп — икры'],
  ['hipAbd', 'pos', 'Таз — отведение (средняя ягодичная)'], ['hipAbd', 'neg', 'Таз — приведение (приводящие)'],
  ['shAdd', 'pos', 'Плечо — горизонтальное приведение (грудные)'], ['shFlex', 'pos', 'Плечо — сгибание (передняя дельта)'],
  ['elbow', 'pos', 'Локоть — разгибание (трицепс)'],
];
const OPT_LABEL = {
  shin: ['Наклон голени', '°'], stance: ['Ширина стойки', 'см'], toe: ['Разворот стоп', '°'], cop: ['Точка давления на стопе', '%'],
  spread: ['Раздвигать пол', '°'], grip: ['Хват', 'см'], depth: ['Высота таза на старте (угол бедра)', '°'],
  barPos: ['Положение грифа', ''], flare: ['Разведение локтей', '°'], touchY: ['Точка касания', 'см'],
  lockY: ['Точка дожима', 'см'], path: ['Путь грифа', ''],
};
const OPT_VALUE = { high: 'высокий', low: 'низкий', front: 'фронтальный', line: 'прямая', J: 'J-траектория' };
const jointStr = (k, dir) => (state.str.j[k] && state.str.j[k][dir] !== undefined) ? state.str.j[k][dir] : window.Model.STR_DEF[k][dir];

// Effort colour: grey (idle) -> orange -> dark red (at the limit).
const RAMP = {
  light: [[0, '#c9c6bd'], [0.3, '#f4b990'], [0.55, '#eb6834'], [0.8, '#c2361b'], [1, '#7a1408']],
  dark: [[0, '#4d4b47'], [0.3, '#8a5a3c'], [0.55, '#d95926'], [0.8, '#ef4a2a'], [1, '#ff9b85']],
};
const darkMode = () => matchMedia('(prefers-color-scheme: dark)').matches;
function effortColor(e) {
  const r = RAMP[darkMode() ? 'dark' : 'light'], x = Math.max(0, Math.min(1, e));
  let i = 1; while (i < r.length - 1 && r[i][0] < x) i++;
  const [x0, c0] = r[i - 1], [x1, c1] = r[i], k = (x - x0) / (x1 - x0 || 1);
  const h = c => [1, 3, 5].map(j => parseInt(c.slice(j, j + 2), 16));
  const a = h(c0), b = h(c1);
  return '#' + a.map((v, j) => Math.round(v + (b[j] - v) * k).toString(16).padStart(2, '0')).join('');
}

// ---------- Compute ----------
function compute(t, qq = q()) {
  const b = makeBody(state.body);
  if (qq.ex === 'bench') return { b, ...benchAt(b, qq, t) };
  const cache = compute.cache.key === JSON.stringify([state.body, qq]) ? compute.cache : (compute.cache = { key: JSON.stringify([state.body, qq]) });
  return { b, ...lowerAt(b, qq, t, cache) };
}
compute.cache = {};

function curve(qq = q()) {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, r = compute(t, qq);
    pts.push({ t, res: r.res });
  }
  return pts;
}

// ---------- Controls ----------
function buildTabs() {
  $('tabs').innerHTML = EX.map(([k, l]) => `<button role="tab" data-ex="${k}" aria-selected="${state.ex === k}">${l}</button>`).join('');
  $('tabs').onclick = e => {
    const k = e.target.dataset.ex; if (!k) return;
    state.ex = k; saved = saved && saved.ex === k ? saved : null;
    buildTabs(); buildControls(); render();
  };
}

function ctlHTML(c, obj, id) {
  const hint = c.hint ? `<div class="hint">${c.hint}</div>` : '';
  if (c.type === 'select') {
    return `<div class="ctl" data-id="${id}"><label for="${id}">${c.label}</label>
      <select id="${id}">${c.options.map(([v, l]) => `<option value="${v}"${obj[c.key] === v ? ' selected' : ''}>${l}</option>`).join('')}</select>${hint}</div>`;
  }
  return `<div class="ctl" data-id="${id}"><div class="row"><label for="${id}">${c.label}</label><output id="${id}-o"></output></div>
    <input id="${id}" type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${obj[c.key]}">${hint}</div>`;
}

function buildControls() {
  const qq = q(), bd = state.body, H = bd.H;
  let html = `<div class="group"><h3>Тело</h3>
    ${ctlHTML(rng('H', 'Рост', 145, 210, 1, 'см'), bd, 'b-H')}
    ${ctlHTML(rng('M', 'Вес тела', 40, 170, 1, 'кг'), bd, 'b-M')}
    ${ctlHTML(sel('preset', 'Телосложение', [...Object.entries(PRESETS).map(([k, v]) => [k, v[0]]), ['custom', 'Своё (ползунки ниже)']]), bd, 'b-preset')}
    <details><summary class="muted" style="cursor:pointer;font-size:13px">Длины сегментов</summary>
    ${SEG.map(([k, l, f]) => {
      const base = f * H;
      const c = rng(k, l, Math.round(base * 0.8), Math.round(base * 1.2), 0.5, 'см');
      return ctlHTML(c, { [k]: Math.round(base * bd.k[k] * 2) / 2 }, 'k-' + k);
    }).join('')}
    <button type="button" id="resetSeg">Сбросить по росту</button></details>
    ${ctlHTML(sel('level', 'Уровень силы', LEVELS.map(([v, l]) => [String(v), l])), { level: String(state.str.level) }, 's-level')}
    <details><summary class="muted" style="cursor:pointer;font-size:13px">Сила суставов (Н·м на кг веса тела)</summary>
    <div class="hint" style="font-size:12px;color:var(--muted)">Примерные значения для любителя; на одну ногу или руку. Важнее соотношение между суставами — общий уровень подгоняется по твоему максимуму.</div>
    ${STR_SLIDERS.map(([k, d, l]) => ctlHTML(rng(k + '.' + d, l, 0.3, 12, 0.05, ''), { [k + '.' + d]: jointStr(k, d) }, 'j-' + k + '-' + d)).join('')}
    <button type="button" id="resetStr">Сбросить силу</button></details>
    <details><summary class="muted" style="cursor:pointer;font-size:13px">Подвижность суставов</summary>
    <div class="hint" style="font-size:12px;color:var(--muted)">Поиск оптимальной техники не выходит за эти пределы.</div>
    ${MOB_SLIDERS.map(([k, l, mn, mx, st, h]) => ctlHTML(rng(k, l, mn, mx, st, '', h), state.mob, 'm-' + k)).join('')}
    <button type="button" id="resetMob">Сбросить подвижность</button></details></div>`;
  for (const [title, list] of CONTROLS[state.ex]) {
    html += `<div class="group"><h3>${title}</h3>${list.map(c => ctlHTML(c, qq, 'q-' + c.key)).join('')}</div>`;
  }
  html += `<div class="group"><button type="button" id="resetEx">Сбросить настройки упражнения</button></div>`;
  $('controls').innerHTML = html;
  updateOutputs();

  $('controls').oninput = $('controls').onchange = e => {
    const el = e.target, id = el.id;
    if (!id) return;
    const val = el.tagName === 'SELECT' ? el.value : parseFloat(el.value);
    if (id.startsWith('q-')) qq[id.slice(2)] = val;
    else if (id === 'b-preset') {
      bd.preset = val;
      if (val !== 'custom') { bd.k = { thigh: 1, shank: 1, trunk: 1, upper: 1, fore: 1, foot: 1, shW: 1, ...PRESETS[val][1] }; buildControls(); }
    } else if (id.startsWith('b-')) {
      bd[id.slice(2)] = val;
      if (id === 'b-H' && e.type === 'change') buildControls();
    } else if (id.startsWith('m-')) {
      state.mob[id.slice(2)] = val;
    } else if (id === 's-level') {
      state.str.level = parseFloat(val);
    } else if (id.startsWith('j-')) {
      const [, k, d] = id.split('-');
      state.str.j[k] = { ...(state.str.j[k] || {}), [d]: val };
    } else if (id.startsWith('k-')) {
      const key = id.slice(2), f = SEG.find(s => s[0] === key)[2];
      bd.k[key] = val / (f * bd.H); bd.preset = 'custom';
      $('b-preset').value = 'custom';
    }
    updateOutputs(); render();
  };
  $('resetMob').onclick = () => { state.mob = { ...window.Model.MOB_DEF }; buildControls(); render(); };
  $('resetStr').onclick = () => { state.str = structuredClone(DEFAULTS.str); buildControls(); render(); };
  $('resetSeg').onclick = () => { bd.k = structuredClone(DEFAULTS.body.k); bd.preset = 'avg'; buildControls(); render(); };
  $('resetEx').onclick = () => { state.q[state.ex] = structuredClone(DEFAULTS.q[state.ex]); buildControls(); render(); };
}

function updateOutputs() {
  const qq = q(), bd = state.body;
  for (const [title, list] of CONTROLS[state.ex]) for (const c of list) {
    const box = document.querySelector(`.ctl[data-id="q-${c.key}"]`);
    if (c.show && box) box.hidden = !c.show(qq);
    const o = $('q-' + c.key + '-o');
    if (o) o.textContent = fmt(qq[c.key], c.step < 1 ? 1 : 0) + ' ' + c.unit;
  }
  $('b-H-o').textContent = bd.H + ' см';
  $('b-M-o').textContent = bd.M + ' кг';
  for (const [k, , f] of SEG) { const o = $('k-' + k + '-o'); if (o) o.textContent = fmt(f * bd.H * bd.k[k], 1) + ' см'; }
  for (const [k, , , , st] of MOB_SLIDERS) { const o = $('m-' + k + '-o'); if (o) o.textContent = fmt(state.mob[k], st < 1 ? 2 : 0) + (st < 1 ? '' : '°'); }
  for (const [k, d] of STR_SLIDERS) { const o = $('j-' + k + '-' + d + '-o'); if (o) o.textContent = fmt(jointStr(k, d), 2); }
}

// ---------- Drawing ----------
const S = v => `${(v[1] * 100).toFixed(1)},${(-v[2] * 100).toFixed(1)}`;   // side: y→right, z→up
const F = v => `${(v[0] * 100).toFixed(1)},${(-v[2] * 100).toFixed(1)}`;   // front: x→right, z→up
const line = (P, a, b, cls = 'seg') => `<line class="${cls}" x1="${P(a).split(',')[0]}" y1="${P(a).split(',')[1]}" x2="${P(b).split(',')[0]}" y2="${P(b).split(',')[1]}"/>`;
const poly = (P, pts, cls = 'seg') => `<polyline class="${cls}" points="${pts.map(P).join(' ')}"/>`;
const circ = (P, c, r, attrs) => { const [x, y] = P(c).split(','); return `<circle cx="${x}" cy="${y}" r="${r}" ${attrs}/>`; };
const label = (P, c, txt, dx = 0, dy = 0, anchor = 'start') => { const [x, y] = P(c).split(','); return `<text class="lbl" x="${+x + dx}" y="${+y + dy}" text-anchor="${anchor}">${txt}</text>`; };
const mirror = p => [-p[0], p[1], p[2]];
const loadDot = (P, c, M, color) => {
  const r = 2 + 0.4 * Math.sqrt(Math.abs(M));
  return circ(P, c, r.toFixed(1), `fill="var(${color})" fill-opacity="0.12" stroke="var(${color})" stroke-width="1.3"`);
};
const arrow = (P, from, vec, scale, cls = 'grf') => {
  const to = [from[0] + vec[0] * scale, from[1] + vec[1] * scale, from[2] + vec[2] * scale];
  const [x1, y1] = P(from).split(',').map(Number), [x2, y2] = P(to).split(',').map(Number);
  const a = Math.atan2(y2 - y1, x2 - x1), h = 5;
  return `<line class="${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>
    <path class="${cls}" d="M${x2 - h * Math.cos(a - 0.45)},${y2 - h * Math.sin(a - 0.45)} L${x2},${y2} L${x2 - h * Math.cos(a + 0.45)},${y2 - h * Math.sin(a + 0.45)}"/>`;
};
// Foot of perpendicular from point J to line (p0, dir) in projection P (2D)
const perp = (P, J, p0, dir) => {
  const [jx, jy] = P(J).split(',').map(Number), [ax, ay] = P(p0).split(',').map(Number);
  const [bx, by] = P([p0[0] + dir[0], p0[1] + dir[1], p0[2] + dir[2]]).split(',').map(Number);
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
  const k = ((jx - ax) * dx + (jy - ay) * dy) / L2;
  const fx = ax + k * dx, fy = ay + k * dy;
  return { svg: `<line class="thin" x1="${jx}" y1="${jy}" x2="${fx}" y2="${fy}"/>`, d: Math.hypot(jx - fx, jy - fy) };
};

function svgWrap(vb, inner) { return `<svg viewBox="${vb.join(' ')}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`; }

// Muscle band along segment a-b, offset to the side facing ref ('in') or away from it ('out').
function muscle(P, a, b, ref, side, e, name, o = {}) {
  const off = o.off ?? 5, w = (o.w ?? 7) * 1.25, f0 = o.f0 ?? 0.12, f1 = o.f1 ?? 0.88;
  const [ax, ay] = P(a).split(',').map(Number), [bx, by] = P(b).split(',').map(Number), [rx, ry] = P(ref).split(',').map(Number);
  let dx = bx - ax, dy = by - ay; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
  let nx = -dy, ny = dx;
  if ((rx - ax) * nx + (ry - ay) * ny < 0) { nx = -nx; ny = -ny; }
  if (side === 'out') { nx = -nx; ny = -ny; }
  const x1 = ax + dx * L * f0 + nx * off, y1 = ay + dy * L * f0 + ny * off;
  const x2 = ax + dx * L * f1 + nx * off, y2 = ay + dy * L * f1 + ny * off;
  return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${effortColor(e)}" stroke-width="${w}" stroke-linecap="round"><title>${name}: ${Math.round(e * 100)} % от максимума</title></line>`;
}
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function drawLower(r, qq, eff) {
  const { pose: p, res, b } = r, R = p.R, H = b.H * 100;
  const L = { A: mirror(R.A), K: mirror(R.K), H: mirror(R.H), heel: mirror(R.heel), toe: mirror(R.toe) };
  const grfDir = res.grf.map(v => v / res.grf[2]);
  const grfL = [-res.grf[0], res.grf[1], res.grf[2]].map(v => v / res.grf[2]);
  const copL = mirror(res.cop);
  // total COM
  let m = 0, c = [0, 0, 0];
  for (const s of p.masses) { m += s.m; c = c.map((v, i) => v + s.p[i] * s.m); }
  c = c.map(v => v / m);
  const midfoot = [R.heel[0] + 0.5 * b.foot * R.d[0], R.heel[1] + 0.5 * b.foot * R.d[1], 0];
  const headC = [0, p.S[1] + 0.6 * b.head * p.t[1], p.S[2] + 0.6 * b.head * p.t[2]];
  const plates = qq.ex !== 'bench';

  // side
  let s = `<line class="floor" x1="${-0.7 * H}" y1="0" x2="${0.7 * H}" y2="0"/>`;
  s += `<line class="thin" x1="${midfoot[1] * 100}" y1="4" x2="${midfoot[1] * 100}" y2="${-1.05 * H}"/>`;
  s += label(S, midfoot, 'середина стопы', 2, 11);
  s += perp(S, R.K, res.cop, grfDir).svg + perp(S, R.H, res.cop, grfDir).svg;
  s += `<line class="thin" x1="${p.L5[1] * 100}" y1="${-p.L5[2] * 100}" x2="${p.bar[1] * 100}" y2="${-p.L5[2] * 100}"/>`;
  const E = (k, sg) => (res[k] * sg > 2 ? eff[k] : 0);
  const ant = [0, Math.cos(p.psi), -Math.sin(p.psi)];
  const antRef = lerp3(p.P, [0, p.P[1] + ant[1], p.P[2] + ant[2]], 0.3);
  const inHip = lerp3(p.S, R.K, 0.5);
  s += muscle(S, R.A, R.K, R.H, 'in', E('ankle', 1), 'Икры', { f0: 0.15, f1: 0.75 });
  if (res.ankle < -2) s += muscle(S, R.A, R.K, R.H, 'out', E('ankle', -1), 'Передняя большеберцовая', { f0: 0.2, f1: 0.8, w: 4 });
  s += muscle(S, R.H, R.K, R.A, 'out', E('knee', 1), 'Квадрицепс', { w: 9 });
  s += muscle(S, R.H, R.K, R.A, 'in', Math.max(E('hip', 1), E('knee', -1)), 'Задняя поверхность бедра', { f0: 0.2 });
  s += muscle(S, lerp3(p.P, p.S, 0.1), lerp3(R.H, R.K, 0.3), inHip, 'out', E('hip', 1), 'Ягодичные', { w: 10, f0: 0, f1: 1, off: 5 });
  s += muscle(S, p.P, p.S, antRef, 'out', E('lumbar', 1), 'Разгибатели спины', { f0: 0.1, f1: 0.85, w: 7 });
  if (res.lumbar < -2) s += muscle(S, p.P, p.S, antRef, 'in', E('lumbar', -1), 'Мышцы живота', { f0: 0.15, f1: 0.7 });
  s += poly(S, [R.heel, R.A, R.toe]) + poly(S, [R.A, R.K, R.H]) + poly(S, [p.P, p.S]);
  s += circ(S, headC, (0.06 * H).toFixed(1), 'class="seg" fill="none"');
  s += poly(S, [p.Sr, p.elbow, p.hand]);
  if (plates) s += circ(S, p.bar, 22.5, 'class="plate"');
  s += circ(S, p.bar, 2.2, 'class="barc"');
  s += arrow(S, res.cop, grfDir, 0.35 * H / 100);
  s += `<line class="thin" x1="${c[1] * 100}" y1="${-c[2] * 100}" x2="${c[1] * 100}" y2="0"/>` + circ(S, c, 3, 'class="com"');
  s += loadDot(S, R.A, res.ankle, '--s4') + loadDot(S, R.K, res.knee, '--s1') + loadDot(S, R.H, res.hip, '--s2') + loadDot(S, p.L5, res.lumbar, '--s3');
  s += label(S, c, 'ЦМ', 5, -4);
  const side = svgWrap([-0.62 * H, -1.12 * H, 1.24 * H, 1.2 * H], s);

  // front
  let f = `<line class="floor" x1="${-0.7 * H}" y1="0" x2="${0.7 * H}" y2="0"/>`;
  const SrL = mirror(p.Sr), eL = mirror(p.elbow), hL = mirror(p.hand);
  for (const g of [R, L]) {
    const mid = [0, 0, g.H[2]];
    f += muscle(F, g.H, g.K, mid, 'in', 0, '', { off: 0, w: 9, f0: 0.15, f1: 0.85 }).replace(/stroke="[^"]+"/, `stroke="${effortColor(E('knee', 1))}"`).replace(/<title>.*<\/title>/, `<title>Квадрицепс: ${Math.round(E('knee', 1) * 100)} % от максимума</title>`);
    f += muscle(F, g.H, g.K, mid, 'in', E('hipAbd', -1), 'Приводящие', { off: 5, w: 5, f0: 0.05, f1: 0.7 });
    f += muscle(F, [g.H[0], 0, g.H[2] + 0.1], lerp3(g.H, g.K, 0.25), mid, 'out', E('hipAbd', 1), 'Средняя ягодичная', { off: 6, w: 6, f0: 0, f1: 1 });
  }
  f += poly(F, [R.heel, R.toe]) + poly(F, [L.heel, L.toe]);
  f += poly(F, [R.A, R.K, R.H, L.H, L.K, L.A]);
  f += poly(F, [[0, 0, p.P[2]], [0, 0, p.S[2]]]) + poly(F, [SrL, p.Sr]);
  f += circ(F, [0, 0, headC[2]], (0.06 * H).toFixed(1), 'class="seg" fill="none"');
  f += poly(F, [p.Sr, p.elbow, p.hand]) + poly(F, [SrL, eL, hL]);
  f += `<line class="seg" x1="-110" y1="${-p.bar[2] * 100}" x2="110" y2="${-p.bar[2] * 100}" style="stroke-width:2.5"/>`;
  if (plates) for (const x of [-1, 1]) f += `<rect class="plate" x="${x > 0 ? 82 : -88}" y="${-p.bar[2] * 100 - 22.5}" width="6" height="45" rx="1.5"/>`;
  f += arrow(F, res.cop, grfDir, 0.3 * H / 100) + arrow(F, copL, grfL, 0.3 * H / 100);
  for (const side of [1, -1]) {
    const g = side > 0 ? R : L;
    f += loadDot(F, g.K, res.knee, '--s1') + loadDot(F, g.H, res.hipAbd, '--s5');
  }
  const front = svgWrap([-0.62 * H, -1.12 * H, 1.24 * H, 1.2 * H], f);
  return { side, front };
}

function drawBench(r, qq, eff) {
  const { pose: p, res, b } = r, H = b.H / 1.76;
  const benchTop = -0.12 * H;
  const E = p.E, hand = p.hand;
  const Wv = p.W;
  // side: y → right (toward head), z up
  const c = v => (v * 100).toFixed(1);               // m -> svg units (cm)
  const zc = p.zT, yT = qq.touchY / 100, fl = benchTop - 0.42;
  let s = `<line class="floor" x1="${c(-0.95 * H)}" y1="${c(-fl)}" x2="${c(0.55 * H)}" y2="${c(-fl)}"/>`;
  s += `<rect class="bench" x="${c(-0.95 * H)}" y="${c(-benchTop)}" width="${c(1.25 * H)}" height="5" rx="2"/>`;
  for (const y of [-0.8 * H, 0.15 * H]) s += `<rect class="bench" x="${c(y)}" y="${c(-benchTop)}" width="4" height="${c(benchTop - fl)}"/>`;
  s += `<path class="torso" d="M${c(-0.6 * H)},${c(-benchTop)} L${c(-0.6 * H)},${c(-0.03)} Q${c(-0.3 * H)},${c(-(zc - 0.03))} ${c(yT)},${c(-zc)} Q${c(0.05)},${c(-zc)} ${c(0.1 * H)},${c(-0.03)} L${c(0.1 * H)},${c(-benchTop)} Z"/>`;
  s += circ(S, [0, 0.22 * H, -0.01], (9 * H).toFixed(1), 'class="seg" fill="none"');
  s += `<line class="thin" x1="0" y1="${c(-hand[2]) - 10}" x2="0" y2="${c(-benchTop)}"/>`;
  s += `<line class="thin" x1="${c(E[1])}" y1="${c(-E[2])}" x2="${c(E[1])}" y2="${c(-hand[2]) - 10}"/>`;
  const Eb = (k, sg) => (res[k] * sg > 1 ? eff[k] : 0);
  const sternum = [0, qq.touchY / 100, zc - 0.03];
  s += muscle(S, sternum, p.S, [0, 0, -1], 'in', Eb('shAdd', 1), 'Грудные', { off: 0, w: 9, f0: 0, f1: 0.9 });
  s += muscle(S, p.S, E, Wv, 'out', Eb('elbow', 1), 'Трицепс', { w: 6 });
  s += muscle(S, p.S, E, [0, 0.6, 0.4], 'in', Eb('shFlex', 1), 'Передняя дельта', { f0: 0, f1: 0.4, w: 8 });
  s += poly(S, [p.S, E, Wv, hand]);
  s += circ(S, p.bar, 22.5, 'class="plate" stroke-opacity="0.5"') + circ(S, p.bar, 2.2, 'class="barc"');
  s += arrow(S, hand, res.P.map(v => -v / res.P[2]), 0.2, 'grf');
  s += loadDot(S, p.S, res.shFlex, '--s2') + loadDot(S, E, res.elbow, '--s3');
  s += label(S, [0, 0, 0], 'плечо', -6, -10, 'end') + label(S, E, 'локоть', 8, 4);
  const side = svgWrap([-95 * H, -92 * H, 150 * H, 150 * H], s);

  // front (from the feet): x → right, z up
  let f = `<rect class="bench" x="${-16 * H}" y="${-benchTop * 100}" width="${32 * H}" height="5" rx="2"/>`;
  f += `<ellipse class="torso" cx="0" cy="${-(benchTop + zc) * 50}" rx="${(b.shW / 2 + 0.06) * 100}" ry="${(zc - benchTop) * 50}"/>`;
  const SL = mirror(p.S), EL = mirror(E), WL = mirror(Wv), hL = mirror(hand);
  f += poly(F, [p.S, SL], 'seg');
  for (const [e, h] of [[E, hand], [EL, hL]]) f += `<line class="thin" x1="${e[0] * 100}" y1="${-e[2] * 100}" x2="${e[0] * 100}" y2="${-h[2] * 100 - 8}"/>`;
  for (const [Sh, El, Wr] of [[p.S, E, Wv], [SL, EL, WL]]) {
    f += muscle(F, [Math.sign(Sh[0]) * 0.03, 0, zc - 0.03], Sh, [0, 0, -1], 'in', Eb('shAdd', 1), 'Грудные', { off: 0, w: 10, f0: 0, f1: 0.95 });
    f += muscle(F, Sh, El, Wr, 'out', Eb('elbow', 1), 'Трицепс', { w: 6 });
  }
  f += poly(F, [p.S, E, Wv, hand]) + poly(F, [SL, EL, WL, hL]);
  f += `<line class="seg" x1="-110" y1="${-hand[2] * 100}" x2="110" y2="${-hand[2] * 100}" style="stroke-width:2.5"/>`;
  for (const x of [-1, 1]) f += `<rect class="plate" x="${x > 0 ? 82 : -88}" y="${-hand[2] * 100 - 22.5}" width="6" height="45" rx="1.5"/>`;
  f += arrow(F, hand, res.P.map(v => -v / res.P[2]), 0.25);
  f += loadDot(F, p.S, res.shAdd, '--s1') + loadDot(F, SL, res.shAdd, '--s1') + loadDot(F, E, res.elbow, '--s3') + loadDot(F, EL, res.elbow, '--s3');
  const front = svgWrap([-95 * H, -92 * H, 190 * H, 150 * H], f);
  return { side, front };
}

// ---------- Results ----------
function renderTable(r) {
  const res = r.res, ser = series();
  const sv = saved && saved.ex === state.ex ? saved.res : null;
  const max = Math.max(1, ...ser.map(s => Math.abs(res[s[0]])));
  const eff = r.eff || {};
  const effCell = k => eff[k] === undefined ? '<td class="num">—</td>' :
    `<td class="num"><span class="chip" style="background:${effortColor(eff[k])};color:${eff[k] > 0.5 ? '#fff' : 'var(--ink)'}">${fmt(eff[k] * 100)} %</span></td>`;
  let h = `<tr><th>Сустав</th><th style="text-align:right">Н·м</th><th style="text-align:right" title="Доля от максимального момента этого сустава в этой позе">% силы</th>${sv ? '<th style="text-align:right">было, Н·м</th>' : ''}</tr>`;
  for (const [k, l, col, pos, neg] of ser) {
    const v = res[k];
    h += `<tr><td><span class="sw" style="background:var(${col})"></span>${l}
      <div class="mus">${Math.abs(v) < 2 ? 'почти без нагрузки' : (v > 0 ? pos : neg)}</div>
      <div class="mag" style="width:${(Math.abs(v) / max * 100).toFixed(0)}%;background:var(${col})"></div></td>
      <td class="num">${fmt(v)}</td>${effCell(k)}${sv ? `<td class="cmp">${fmt(sv[k])}</td>` : ''}</tr>`;
  }
  if (state.ex !== 'bench') for (const [k, l, pos, neg] of SECONDARY_LEGS) {
    const v = res[k];
    h += `<tr class="sec"><td>${l}<div class="mus">${Math.abs(v) < 2 ? 'почти без нагрузки' : (v > 0 ? pos : neg)}</div></td>
      <td class="num">${fmt(v)}</td>${effCell(k)}${sv ? `<td class="cmp">${fmt(sv[k])}</td>` : ''}</tr>`;
  }
  $('mtable').innerHTML = h;

  let share = '';
  if (state.ex === 'bench') {
    const a = Math.abs(res.shAdd) + Math.abs(res.shFlex), e = Math.abs(res.elbow), tot = a + e || 1;
    share = `Плечо (грудь + дельта) : локоть (трицепс) = <b>${fmt(a / tot * 100)} %</b> : <b>${fmt(e / tot * 100)} %</b>
      <div class="bar"><span style="width:${a / tot * 100}%;background:var(--s1)"></span><span style="width:${e / tot * 100}%;background:var(--s3)"></span></div>`;
  } else {
    const k = Math.max(0, res.knee), hp = Math.max(0, res.hip), tot = k + hp || 1;
    share = `Разгибание: колено (квадрицепс) : таз (ягодицы, задняя поверхность) = <b>${fmt(k / tot * 100)} %</b> : <b>${fmt(hp / tot * 100)} %</b>
      <div class="bar"><span style="width:${k / tot * 100}%;background:var(--s1)"></span><span style="width:${hp / tot * 100}%;background:var(--s2)"></span></div>
      <div class="muted" style="margin-top:4px">Значения — на одну ногу; поясница — на всё тело.</div>`;
  }
  $('share').innerHTML = share;
}

function renderAngles(r) {
  let items;
  if (state.ex === 'bench') {
    const x = r.res;
    items = [['Угол в локте', x.elbowAngle, '°'], ['Плечо от корпуса', x.abd, '°'], ['Предплечье от вертикали', x.forearmTilt, '°'],
      ['Гриф над грудью', r.pose.hand[2] * 100 - r.pose.zT * 100, 'см']];
  } else {
    const a = lowerAngles(r.pose), x = r.res;
    items = [['Колено', a.knee, '°'], ['Таз (корпус–бедро)', a.hip, '°'], ['Бедро к горизонту', a.thighElev, '°'],
      ['Голень', a.shin, '°'], ['Корпус', a.trunk, '°'], ['Давление на стопу', x.copPct, '%'],
      ['Гриф от середины стопы', (r.pose.bar[1] - (r.pose.R.heel[1] + 0.5 * r.b.foot * r.pose.R.d[1])) * 100, 'см'],
      ['Высота грифа', r.pose.bar[2] * 100, 'см']];
    if (Math.abs(x.ay) > 0.01) items.push(['Разгон по горизонтали', x.ay, 'м/с²']);
  }
  const mob = window.Model.mobility(r, state.mob);
  for (const m of mob) if (!m.ok) r.warn.push(`Не хватает подвижности: ${m.label.toLowerCase()} — нужно ${fmt(m.need)}°, у тебя ${fmt(m.limit)}°.`);
  $('warn').innerHTML = [...new Set(r.warn)].map(w => `<p>${w}</p>`).join('');
  $('angles').innerHTML = `<div class="mobline">Подвижность: ${mob.map(m => `<span class="${m.ok ? 'ok' : 'bad'}">${MOB_SHORT[m.key]} ${fmt(m.need)}/${fmt(m.limit)}° ${m.ok ? '✓' : '✗'}</span>`).join('')}</div>` + items.map(([l, v, u]) => `<span>${l}: <b>${fmt(v, u === 'м/с²' ? 2 : 0)} ${u}</b></span>`).join('');
}

function renderChart(pts) {
  const ser = series();
  const sv = saved && saved.ex === state.ex ? saved.curve : null;
  const W = 600, Hh = 260, ml = 46, mr = ser.length <= 4 ? 118 : 12, mt = 10, mb = 28;
  const vals = pts.flatMap(p => ser.map(s => p.res[s[0]])).concat(sv ? sv.flatMap(p => ser.map(s => p.res[s[0]])) : []);
  let lo = Math.min(0, ...vals), hi = Math.max(10, ...vals);
  const step = niceStep((hi - lo) / 5);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const X = t => ml + t * (W - ml - mr), Yv = v => mt + (hi - v) / (hi - lo) * (Hh - mt - mb);
  let g = '';
  for (let v = lo; v <= hi + 1e-9; v += step) {
    g += `<line class="${Math.abs(v) < 1e-9 ? 'zero' : 'gridl'}" x1="${ml}" x2="${W - mr}" y1="${Yv(v)}" y2="${Yv(v)}"/>
      <text class="axis" x="${ml - 6}" y="${Yv(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  for (const t of [0, 0.25, 0.5, 0.75, 1]) g += `<text class="axis" x="${X(t)}" y="${Hh - 8}" text-anchor="middle">${t * 100}</text>`;
  const path = (arr, k) => arr.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Yv(p.res[k]).toFixed(1)}`).join('');
  if (sv) for (const [k, , col] of ser) g += `<path class="line" d="${path(sv, k)}" stroke="var(${col})" stroke-dasharray="4 4" opacity=".6"/>`;
  for (const [k, , col] of ser) g += `<path class="line" d="${path(pts, k)}" stroke="var(${col})"/>`;
  if (ser.length <= 4) {
    const ends = ser.map(([k, l, col]) => ({ y: Yv(pts[pts.length - 1].res[k]), l: l.split(' — ')[1] || l, col, k })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
    for (const e of ends) g += `<text class="axis" x="${W - mr + 6}" y="${e.y + 4}" style="fill:var(--ink2)">${e.l}</text>`;
  }
  const ph = state.phase / 100;
  g += `<line class="cursor" x1="${X(ph)}" x2="${X(ph)}" y1="${mt}" y2="${Hh - mb}"/>`;
  g += `<line id="hover" class="cursor" x1="0" x2="0" y1="${mt}" y2="${Hh - mb}" visibility="hidden" style="stroke-dasharray:none;opacity:.4"/>`;
  g += `<rect id="hit" x="${ml}" y="${mt}" width="${W - ml - mr}" height="${Hh - mt - mb}" fill="transparent" style="cursor:crosshair"/>`;
  $('chart').innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Моменты в суставах по фазе движения">${g}</svg>`;
  $('legend').innerHTML = ser.map(([, l, col]) => `<span><i style="background:var(${col})"></i>${l}</span>`).join('') +
    (sv ? '<span class="dash"><i></i>запомненный вариант</span>' : '');

  const svg = $('chart').querySelector('svg'), hit = $('hit'), hov = $('hover'), tip = $('tip');
  const toT = ev => {
    const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * W;
    return Math.max(0, Math.min(1, (x - ml) / (W - ml - mr)));
  };
  hit.onmousemove = ev => {
    const t = toT(ev), i = Math.round(t * (pts.length - 1)), p = pts[i];
    hov.setAttribute('x1', X(p.t)); hov.setAttribute('x2', X(p.t)); hov.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<div class="muted">фаза ${Math.round(p.t * 100)}%</div>` +
      ser.map(([k, l, col]) => `<div class="r"><span><span class="sw" style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(${col});margin-right:5px"></span>${l}</span><b>${fmt(p.res[k])}</b></div>`).join('');
    const r = svg.getBoundingClientRect(), wr = $('chart').parentElement.getBoundingClientRect();
    let left = ev.clientX - wr.left + 14;
    if (left + tip.offsetWidth > wr.width) left = ev.clientX - wr.left - tip.offsetWidth - 14;
    tip.style.left = Math.max(0, left) + 'px'; tip.style.top = (ev.clientY - r.top + 10) + 'px';
  };
  hit.onmouseleave = () => { tip.hidden = true; hov.setAttribute('visibility', 'hidden'); };
  hit.onclick = ev => { state.phase = Math.round(toT(ev) * 100); $('phase').value = state.phase; render(); };
}
function niceStep(x) {
  const p = 10 ** Math.floor(Math.log10(x || 1)), n = x / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

// ---------- Strength panel ----------
let pred = { key: '', val: null }, predTimer = null, opt = null;
const optSel = {};
const optSpace = ex => [...window.Model.OPT_SPACE[ex].filter(p => p[3] > 0).map(p => p[0]), ...(window.Model.OPT_DISCRETE[ex] || []).map(d => d[0])];
const optKeys = () => (optSel[state.ex] ||= optSpace(state.ex));
const jointLabel = k => (series().find(s => s[0] === k) || [k, k])[1];
const optVal = (k, v) => OPT_VALUE[v] || (typeof v === 'number' ? fmt(v, v % 1 ? 1 : 0) + ' ' + OPT_LABEL[k][1] : v);

function schedulePredict() {
  const key = JSON.stringify([state.body, q(), state.str]);
  if (pred.key === key) return renderStrength();
  pred = { key, val: null };
  renderStrength();
  clearTimeout(predTimer);
  predTimer = setTimeout(() => {
    pred.val = window.Model.predictMax(makeBody(state.body), q(), strObj());
    renderStrength();
  }, 150);
}

function renderStrength() {
  const qq = q(), ex = state.ex, v = pred.val;
  let h = '<h3>Сила и оптимальная техника</h3>';
  if (!v) h += '<div class="muted">Считаю прогноз максимума…</div>';
  else if (v.kg <= 0) h += `<div>Прогноз максимума: <span class="big">—</span></div><div class="muted">${v.bad ? 'Техника недостижима: ' + v.bad : 'Сил не хватает даже без штанги — проверь уровень силы.'}</div>`;
  else h += `<div>Прогноз максимума при этой технике: <span class="big">${fmt(v.kg)} кг</span></div>
    <div class="muted">Слабое звено: ${jointLabel(v.k)} (фаза ${Math.round(v.t * 100)} %). ${qq.barKg > v.kg ? 'Текущий вес штанги больше прогноза.' : `Текущий вес — ${fmt(qq.barKg / v.kg * 100)} % от прогноза.`}</div>`;
  h += `<div class="row"><label for="realMax">Мой реальный максимум</label><input id="realMax" type="number" min="1" step="2.5" value="${qq.realMax ?? ''}" placeholder="кг">
    <button id="calib" type="button">Подогнать силу</button>${(qq.mult || 1) !== 1 ? `<span class="muted">сила ×${fmt(qq.mult, 2)}</span>` : ''}</div>`;
  const sel = optKeys();
  h += `<div style="margin-top:10px">Что можно менять при поиске:</div><div class="opts">${optSpace(ex).map(k =>
    `<label><input type="checkbox" data-opt="${k}"${sel.includes(k) ? ' checked' : ''}> ${OPT_LABEL[k][0]}</label>`).join('')}</div>`;
  if (ex === 'squat') h += `<div class="muted">Глубина не меняется — остаётся твоя (${fmt(qq.depth)}°).</div>`;
  if (ex === 'bench') h += '<div class="muted">Хват не шире 89 см по центрам ладоней (правила), прогиб остаётся твой.</div>';
  h += `<div class="opts"><label><input type="checkbox" id="useMob"${state.useMob ? ' checked' : ''}> Не выходить за мою подвижность (настройки в «Тело → Подвижность суставов»)</label></div>`;
  if (opt && opt.running) h += `<div class="row"><progress></progress><span id="optProg">Перебрано: ${opt.n}</span><button id="optStop" type="button">Стоп</button></div>`;
  else h += '<div class="row"><button id="optRun" type="button" class="primary">Найти оптимальную технику</button></div>';
  if (opt && opt.result && !opt.running && opt.ex === ex) {
    const r = opt.result, b0 = opt.before;
    const rows = optSpace(ex).filter(k => r.q[k] !== b0[k]);
    h += `<div style="margin-top:8px">Прогноз: <b>${fmt(opt.kg0)} → ${fmt(r.kg)} кг</b> (${r.kg >= opt.kg0 ? '+' : ''}${fmt(r.kg - opt.kg0)} кг)</div>`;
    h += rows.length ? `<table>${rows.map(k => `<tr><td>${OPT_LABEL[k][0]}</td><td class="n">${optVal(k, b0[k])}</td><td class="n">→ <b>${optVal(k, r.q[k])}</b></td></tr>`).join('')}</table>`
      : '<div class="muted">Текущая техника уже лучшая из найденных.</div>';
    if (!r.kg && opt.useMob) h += '<div class="muted">Ни один вариант не укладывается в подвижность — проверь её настройки или начни с другой техники.</div>';
    if (rows.length) h += '<div class="row"><button id="optApply" type="button" class="primary">Применить</button><button id="optHide" type="button">Скрыть</button><span class="muted">текущий вариант запомнится для сравнения</span></div>';
  }
  $('strength').innerHTML = h;

  $('calib').onclick = () => calibrate();
  $('useMob').onchange = e => { state.useMob = e.target.checked; save(); };
  $('strength').querySelectorAll('[data-opt]').forEach(c => c.onchange = () => {
    const k = c.dataset.opt, list = optKeys();
    if (c.checked) list.includes(k) || list.push(k); else list.splice(list.indexOf(k), 1);
  });
  if ($('optRun')) $('optRun').onclick = runOpt;
  if ($('optStop')) $('optStop').onclick = () => { opt.running = false; opt.result = opt.last; renderStrength(); };
  if ($('optHide')) $('optHide').onclick = () => { opt = null; renderStrength(); };
  if ($('optApply')) $('optApply').onclick = () => {
    const r = compute(state.phase / 100);
    saved = { ex: state.ex, res: r.res, curve: lastCurve };
    $('clearSave').hidden = false;
    state.q[state.ex] = { ...q(), ...opt.result.q, barKg: q().barKg, realMax: q().realMax, mult: q().mult };
    opt = null;
    buildControls(); render();
  };
}

function calibrate() {
  const R = parseFloat($('realMax').value);
  if (!(R > 0)) return;
  const qq = q();
  qq.realMax = R;
  $('calib').textContent = 'Считаю…';
  setTimeout(() => {
    const b = makeBody(state.body);
    let m = qq.mult || 1;
    for (let i = 0; i < 6; i++) {
      const p = window.Model.predictMax(b, qq, { mult: state.str.level * m, j: state.str.j });
      if (!(p.kg > 0)) break;
      const nm = m * R / p.kg;
      if (Math.abs(nm - m) < 0.002) { m = nm; break; }
      m = nm;
    }
    qq.mult = Math.round(m * 1000) / 1000;
    render();
  }, 30);
}

function runOpt() {
  const b = makeBody(state.body), q0 = { ...q() };
  const gen = window.Model.optimizeGen(b, q0, { ...strObj(), mob: state.useMob ? state.mob : null }, optKeys(), true);
  opt = { running: true, useMob: state.useMob, n: 0, ex: state.ex, before: q0, kg0: pred.val ? pred.val.kg : 0, last: null };
  renderStrength();
  const step = () => {
    if (!opt || !opt.running || opt.ex !== state.ex) { if (opt) opt.running = false; return; }
    const t0 = performance.now();
    while (performance.now() - t0 < 60) {
      const r = gen.next();
      if (r.done) { opt.running = false; opt.result = r.value; renderStrength(); return; }
      opt.n = r.value.n; opt.last = { q: r.value.q, kg: r.value.best };
    }
    const el = $('optProg');
    if (el) el.textContent = `Перебрано: ${opt.n}, лучший прогноз ${fmt(opt.last.kg)} кг`;
    setTimeout(step, 0);
  };
  setTimeout(step, 30);
}

function renderEffLegend() {
  const r = RAMP[darkMode() ? 'dark' : 'light'];
  $('effleg').innerHTML = `<span>Цвет мышц — нагрузка от их максимума:</span><span>0 %</span>
    <span class="grad" style="background:linear-gradient(to right, ${r.map(([x, c]) => `${c} ${x * 100}%`).join(', ')})"></span><span>100 %</span>`;
}

// ---------- Main render ----------
let lastCurveKey = '', lastCurve = null;
function render() {
  save();
  const qq = q(), t = state.phase / 100;
  const r = compute(t);
  const eff = window.Model.efforts(r, r.b, strObj());
  r.eff = eff;
  const d = state.ex === 'bench' ? drawBench(r, qq, eff) : drawLower(r, qq, eff);
  $('viewSide').innerHTML = d.side; $('viewFront').innerHTML = d.front;
  $('frontCap').textContent = state.ex === 'bench' ? 'Вид со стороны ног' : 'Вид спереди';
  $('phaseHint').textContent = state.ex === 'bench' ? '0 — гриф на груди, 100 — дожим' : state.ex === 'squat' ? '0 — нижняя точка, 100 — стоя' : '0 — старт с пола, 100 — локаут';
  $('phaseOut').textContent = state.phase + '%';
  $('warn').innerHTML = [...new Set(r.warn)].map(w => `<p>${w}</p>`).join('');
  renderAngles(r);
  renderTable(r);
  const key = JSON.stringify([state.body, qq]);
  if (key !== lastCurveKey) { lastCurve = curve(); lastCurveKey = key; }
  renderChart(lastCurve);
  renderEffLegend();
  schedulePredict();
  if (r.res.hipCheck !== undefined && Math.abs(r.res.hipCheck) > 0.5) console.warn('hip moment mismatch', r.res.hipCheck);
}

$('phase').value = state.phase;
$('phase').oninput = e => { state.phase = +e.target.value; render(); };
let playing = null, dir = 1;
$('play').onclick = () => {
  if (playing) { clearInterval(playing); playing = null; $('play').textContent = '▶'; return; }
  $('play').textContent = '❚❚';
  playing = setInterval(() => {
    state.phase += dir * 2;
    if (state.phase >= 100) { state.phase = 100; dir = -1; } else if (state.phase <= 0) { state.phase = 0; dir = 1; }
    $('phase').value = state.phase; render();
  }, 50);
};
$('save').onclick = () => {
  const r = compute(state.phase / 100);
  saved = { ex: state.ex, res: r.res, curve: lastCurve };
  $('clearSave').hidden = false; render();
};
$('clearSave').onclick = () => { saved = null; $('clearSave').hidden = true; render(); };

buildTabs(); buildControls(); render();
