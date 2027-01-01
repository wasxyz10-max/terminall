// График, живая цена и плавное движение. Рисование - в drawings.js, меню и панели - в ui.js
const $ = id => document.getElementById(id), L = LightweightCharts;
const TOUCH = matchMedia('(pointer: coarse)').matches;      // телефон: крупнее точки, проще попасть
const SMOOTH = 90;   // плавность свечи, мс: больше - мягче, 0 - без анимации
const UP = '#26a69a', DOWN = '#ef5350';
const store = {
  get(k, d){ return k in SAVED ? structuredClone(SAVED[k]) : d },
  set(k, v){ SAVED[k] = this.fresh[k] = structuredClone(v); this.note({...this.sending, ...this.fresh}); clearTimeout(this.timer); this.timer = setTimeout(() => this.send(), 40) },
  fresh: {}, sending: {}, timer: 0, busy: false,
  note(data){ try { data ? localStorage.setItem('pending', JSON.stringify({at:Date.now(), data})) : localStorage.removeItem('pending') } catch {} },   // ещё не записанное
  async send(now){                              // запись в файл, строго по очереди, чтобы старое не затёрло новое
    if (this.busy && !now) return; this.busy = true; let wait = 0;
    const body = this.fresh; if (!Object.keys(body).length) { this.busy = false; return } this.fresh = {}; this.sending = body;
    try { await api.save(body) }
    catch { this.fresh = {...body, ...this.fresh}; wait = 2000 }
    this.busy = false; this.sending = {}; if (!Object.keys(this.fresh).length) this.note(); else { clearTimeout(this.timer); this.timer = setTimeout(() => this.send(), wait) }
  }
};
try {                                           // страницу закрыли раньше, чем изменения дошли до файла
  const p = JSON.parse(localStorage.getItem('pending')); if (p && Date.now() - p.at < 60000) for (const [k, v] of Object.entries(p.data)) store.set(k, v);
} catch {}
addEventListener('pagehide', () => store.send(true));
try {                                           // один раз перенести рисунки, которые раньше хранил браузер
  if (!localStorage.getItem('moved')) {
    for (const k of Object.keys(localStorage)) {
      let v; try { v = JSON.parse(localStorage.getItem(k)) } catch { continue }
      if (k.startsWith('draw:') ? v?.length && !SAVED[k]?.length : ['view', 'light', 'side', 'kind', 'hidden', 'magnet', 'color', 'look', 'risk'].includes(k) && !(k in SAVED)) store.set(k, v);
    }
    localStorage.setItem('moved', '1');
  }
} catch {}
const local = (t, o) => new Date(t * 1000).toLocaleString('ru-RU', o);
const fmt = p => p.toLocaleString('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2});
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const chart = L.createChart($('chart'), {
  autoSize: true,
  layout: {background:{color:'#12151b'}, textColor:'#98a1b0', panes:{separatorColor:'#2a313e'}},
  grid: {vertLines:{color:'#1b2029'}, horzLines:{color:'#1b2029'}},
  crosshair: {mode: 0},
  kineticScroll: {mouse: true, touch: true},
  localization: {timeFormatter: t => local(t, 'dwM'.includes(interval.at(-1)) ? {day:'2-digit', month:'short', year:'numeric'} : {day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit'})},
  timeScale: {timeVisible: true, rightOffset: TOUCH ? 5 : 12, tickMarkFormatter: (t, type) => local(t,
    type === 0 ? {year:'numeric'} : type === 1 ? {month:'short'} : type === 2 ? {day:'numeric', month:'short'} : {hour:'2-digit', minute:'2-digit'})}
});
const candles = chart.addSeries(L.CandlestickSeries, {upColor:UP, downColor:DOWN, borderVisible:false, wickUpColor:UP, wickDownColor:DOWN});
const volume = chart.addSeries(L.HistogramSeries, {priceScaleId:'vol', priceFormat:{type:'volume'}, lastValueVisible:false, priceLineVisible:false});
chart.priceScale('vol').applyOptions({scaleMargins:{top:.85, bottom:0}});
const markers = L.createSeriesMarkers(candles, []);
// Вид графика: свечи остаются основой для рисунков, остальные виды рисуются поверх, а свечи становятся прозрачными
let alt = null, want = null, hidden = store.get('hidden', []);
const shape2 = r => alt?.kind === 'bars' ? bar(r) : {time:r[0], value:r[4]};
function setKind(kind){
  store.set('kind', kind); if (alt) chart.removeSeries(alt.s); alt = null;
  const c = kind === 'candles' ? [UP, DOWN] : ['transparent', 'transparent'];
  candles.applyOptions({upColor:c[0], downColor:c[1], wickUpColor:c[0], wickDownColor:c[1], lastValueVisible: kind === 'candles', priceLineVisible: kind === 'candles'});
  if (kind === 'candles') return;
  const o = {lastValueVisible:true, priceLineVisible:true}, blue = '#4aa3ff';
  alt = {kind, s: kind === 'bars' ? chart.addSeries(L.BarSeries, {...o, upColor:UP, downColor:DOWN, thinBars:false})
    : kind === 'line' ? chart.addSeries(L.LineSeries, {...o, color:blue, lineWidth:2})
    : chart.addSeries(L.AreaSeries, {...o, lineColor:blue, topColor:blue + '55', bottomColor:blue + '05', lineWidth:2})};
  if (rows.length) { alt.s.setData(rows.map(shape2)); if (cur) alt.s.update(shape2(cur)) }
}

let symbol, interval, feed, retry, lines = [], rows = [], last = null, fitted = false, hold = 0;
let cur = null, goal = null, frame = 0, prev = 0, hover = null;   // cur - что нарисовано, goal - настоящая цена
const bar = r => ({time:r[0], open:r[1], high:r[2], low:r[3], close:r[4]});
const vol = r => ({time:r[0], value:r[5], color: r[4] >= r[1] ? UP + '55' : DOWN + '55'});
const point = (t, v) => v == null ? {time:t} : {time:t, value:v};
const step = () => parseInt(interval) * {m:60, h:3600, d:86400, w:604800, M:2629800}[interval.at(-1)];   // месяц - в среднем
const closes = t => { if (interval !== '1M') return t + step(); const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1) / 1000 };
const name = i => parseInt(i) + {m:'м', h:'ч', d:'д', w:'нед', M:'мес'}[i.at(-1)];
const showError = t => { $('error').textContent = t; $('error').style.display = t ? 'block' : 'none' };

function connect(){
  clearTimeout(retry);
  feed?.close();
  store.set('view', {symbol, interval});
  document.querySelectorAll('[data-v]').forEach(b => {
    const on = b.dataset.v === symbol || b.dataset.v === interval;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on) });
  cancelAnimationFrame(frame); frame = 0; cur = goal = last = hover = null; rows = []; fitted = false; hold = 0;
  $('price').textContent = '–'; $('status').textContent = 'Загрузка…'; $('legend').replaceChildren();
  ui.changed(); alt?.s.setData([]);
  candles.setData([]); volume.setData([]); markers.setMarkers([]); lines.forEach(l => l.s.setData([]));
  drawings.load();
  if (replay.on) replay.reload();
  feed = api.feed(symbol, interval, onData, () => { $('status').textContent = 'Программа остановлена, жду запуска…'; retry = setTimeout(connect, 2000) });
}

function onData(m){ if (!replay.on) show(m) }          // в симуляторе живые цены не показываем
function show(m){
  if (m.type === 'error') { showError(m.text); $('status').textContent = 'Нет данных'; return }
  showError(m.errors.join('\n'));
  if (Date.now() > hold) $('status').textContent = m.status === 'replay' ? '◆ Симулятор' : m.status === 'live' ? '● Онлайн' : '● Обновление раз в 3 с';
  ui.names(m.names || []);
  m.lines = m.lines.filter(l => !hidden.includes(l.name)); m.signals = m.signals.filter(s => !hidden.includes(s.name));
  const r = m.rows.at(-1); if (!r) return;
  const next = [...r, ...m.lines.map(l => l.values.at(-1))];
  if (m.type === 'full') {
    rows = m.rows;
    candles.setData(rows.map(bar)); volume.setData(rows.map(vol)); alt?.s.setData(rows.map(shape2));
    lines.forEach(l => chart.removeSeries(l.s));
    lines = m.lines.map(l => ({name:l.name, color:l.color, values:l.values, s: chart.addSeries(L.LineSeries,
      {color:l.color, lineWidth:2, priceLineVisible:false, lastValueVisible:l.pane > 0, crosshairMarkerVisible:false}, l.pane)}));
    lines.forEach(l => l.s.setData(rows.map((x, j) => point(x[0], l.values[j]))));
    chart.panes().forEach((p, i) => p.setStretchFactor(i ? 1 : 4));
    if (!fitted) { chart.timeScale().setVisibleLogicalRange({from:Math.max(-5, rows.length - (want ? want / step() : TOUCH ? 55 : 140)), to:rows.length + (TOUCH ? 5 : 12)}); fitted = true; want = null }
    cur = next.slice(); goal = next;
  } else if (cur && cur[0] === r[0]) {
    goal = next; rows[rows.length - 1] = r; lines.forEach((l, i) => l.values[rows.length - 1] = m.lines[i].values.at(-1));
  } else {                                   // новая свеча: точно дорисовать старую и начать с цены открытия
    m.rows.forEach((x, j) => {
      const lastOne = j === m.rows.length - 1, k = rows.findLastIndex(y => y[0] === x[0]);
      if (!lastOne) { candles.update(bar(x), true); volume.update(vol(x), true); alt?.s.update(shape2(x), true);
        lines.forEach((l, i) => l.s.update(point(x[0], m.lines[i].values[j]), true)) }
      const at = k < 0 ? rows.length : k;
      rows[at] = x; lines.forEach((l, i) => l.values[at] = m.lines[i].values[j]);
    });
    goal = next; cur = next.slice(); cur[2] = cur[3] = cur[4] = r[1]; paint();
  }
  markers.setMarkers(m.signals.map(s => ({time:s.time, color:s.color, position: s.side === 'up' ? 'belowBar' : 'aboveBar', shape: s.side === 'up' ? 'arrowUp' : 'arrowDown'})));
  if (last !== null && !replay.on) drawings.check(last, r[4]);
  last = r[4];
  document.title = fmt(last) + ' ' + symbol;
  if (!frame) { prev = performance.now(); frame = requestAnimationFrame(animate) }
}

function paint(){
  candles.update(bar(cur)); volume.update(vol(cur)); alt?.s.update(shape2(cur)); ui.price(cur[4]);
  lines.forEach((l, i) => l.s.update(point(cur[0], cur[6 + i])));
  $('price').textContent = fmt(cur[4]); $('price').style.color = cur[4] >= cur[1] ? UP : DOWN;
  legend();
}
function animate(now){
  const k = calm.matches || !SMOOTH ? 1 : 1 - Math.exp(-(now - prev) / SMOOTH); prev = now;
  let moving = false;
  for (let i = 1; i < goal.length; i++) {
    const d = goal[i] - cur[i];
    if (goal[i] == null || cur[i] == null || Math.abs(d) < Math.abs(goal[i]) * 1e-7) cur[i] = goal[i];
    else { cur[i] += d * k; moving = true }
  }
  paint();
  frame = moving ? requestAnimationFrame(animate) : 0;
}

function legend(){
  const i = hover ?? rows.length - 1, r = hover == null ? cur : rows[i]; if (!r) return;
  const row = (text, color) => { const d = document.createElement('div'); d.textContent = text; d.style.color = color; return d };
  const ch = r[4] - r[1];
  $('legend').replaceChildren(ui.title(),
    row(`О ${fmt(r[1])}  М ${fmt(r[2])}  Н ${fmt(r[3])}  З ${fmt(r[4])}  ${ch >= 0 ? '+' : ''}${fmt(ch)}${TOUCH ? '' : ` (${(ch / r[1] * 100).toFixed(2)}%)`}`, ch >= 0 ? UP : DOWN),
    ...lines.map(l => row(`${l.name}  ${l.values[i] == null ? '–' : fmt(l.values[i])}`, l.color)));
}
chart.subscribeCrosshairMove(e => {
  const i = e.time == null ? -1 : rows.findLastIndex(r => r[0] === e.time);
  hover = i < 0 || i === rows.length - 1 ? null : i; legend() });
chart.timeScale().subscribeVisibleLogicalRangeChange(r => { $('latest').hidden = !r || r.to > rows.length - 2 });
$('latest').onclick = () => chart.timeScale().scrollToRealTime();
// ---- до закрытия свечи. Свечи Binance считаются по UTC: день с 06:00 по Бишкеку, неделя с понедельника ----
function closeAt(tf, now){
  if (tf === '1M') { const d = new Date(now * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1) / 1000 }
  const s = parseInt(tf) * {m:60, h:3600, d:86400, w:604800}[tf.at(-1)], from = tf === '1w' ? 345600 : 0;      // 5 января 1970 - понедельник
  return Math.floor((now - from) / s) * s + from + s;
}
function left(tf, now = Date.now() / 1000){
  const s = Math.max(0, Math.ceil(closeAt(tf, now) - now)), p = x => String(x).padStart(2, '0'), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24;
  return d ? `${d}д ${h}ч` : (h ? h + ':' : '') + p(Math.floor(s / 60) % 60) + ':' + p(s % 60);
}
let tickAxis = () => {};
candles.attachPrimitive({attached(p){ tickAxis = p.requestUpdate },                 // отсчёт на шкале под текущей ценой
  priceAxisViews: () => !cur || replay.on ? [] : [{coordinate: () => (candles.priceToCoordinate(cur[4]) ?? -99) + 19, text: () => left(interval), textColor: () => '#fff', backColor: () => cur[4] >= cur[1] ? UP : DOWN}]});
function closings(list){                                                             // таблица для всех таймфреймов
  const box = $('closings'); if (!box || !box.offsetParent) return;
  if (box.children.length !== list.length) box.replaceChildren(...list.map(() => { const d = document.createElement('div'); d.append(...[0, 1, 2].map(() => document.createElement('span'))); return d }));
  const now = Date.now() / 1000;
  list.forEach((tf, i) => { const d = box.children[i], t = closeAt(tf, now), soon = t - now < 86400;
    d.classList.toggle('cur', tf === interval); d.children[0].textContent = name(tf);
    d.children[1].textContent = local(t, soon ? {hour:'2-digit', minute:'2-digit'} : {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'}); d.children[2].textContent = left(tf, now) });
}
setInterval(() => { if (rows.length) tickAxis(); closings(ui.intervals) }, 500);

