// Инструменты рисования. Фигура: {type, color, width, dash, pts:[{t: время, p: цена}], text, notes:{место: текст}, size}
const drawings = (() => {
  const COLORS = ['#4aa3ff', '#26a69a', '#ef5350', '#e0b040', '#c58bff', '#d5d9e0'];
  const FIB = [0, .236, .382, .5, .618, .786, 1];
  const TOOLS = [
    ['cursor', 'Курсор: выбрать и двигать (Esc)', 'M6 4l12 8-5 1 3 6-2 1-3-6-4 3z'],
    ['trend', 'Линия тренда', 'M5 18L18 5M4 19h.01M19 4h.01', 2],
    ['ray', 'Луч', 'M5 17L20 7M5 17h.01M12 12.3h.01', 2],
    ['h', 'Уровень со звуком при пересечении', 'M3 12h18M12 12h.01', 1],
    ['v', 'Вертикальная линия', 'M12 3v18M12 12h.01', 1],
    ['rect', 'Прямоугольник (зона)', 'M4 7h16v10H4z', 2],
    ['fib', 'Уровни Фибоначчи', 'M4 5h16M4 10h16M4 14h16M4 19h16', 2],
    ['long', 'Длинная позиция (лонг): вход, цель, стоп', 'M4 4h16v9H4zM4 13v6h16v-6M12 11V7M10 9l2-2 2 2', 1],
    ['short', 'Короткая позиция (шорт): вход, цель, стоп', 'M4 11h16v9H4zM4 11V5h16v6M12 13v4M10 15l2 2 2-2', 1],
    ['path', 'Траектория: клики по точкам, двойной клик - закончить', 'M3 18l5-7 5 4 7-10M15 5h5v5', 0],
    ['brush', 'Кисть', 'M4 18c4-1 3-7 7-7s2 5 5 4 3-6 4-9', 0],
    ['text', 'Текст', 'M6 6h12M12 6v13', 1],
    ['ruler', 'Линейка: разница цены и время', 'M3 15L15 3l6 6L9 21zM7 11l2 2M10 8l3 3M13 5l2 2', 2],
    ['level', 'Выпрямить линию: клик по точке на ней, ещё клик - вертикально', 'M4 17h16M4 17L17 5M4 17h.01M20 9v4M18 11.5l2 2 2-2', 0],
  ];
  const need = Object.fromEntries(TOOLS.map(t => [t[0], t[3]]));
  const isPos = d => d.type === 'long' || d.type === 'short';
  const DASH = {solid:[], dashed:[9, 6], dotted:[1.5, 5]};
  const NOTED = ['trend', 'ray', 'h', 'v', 'rect'];                 // у этих фигур бывают подписи
  const look = {width:2, dash:'solid', size:14, ...store.get('look', {})};   // последний выбранный стиль
  const UNIT = {XAUUSDT:'унц.', XAGUSDT:'унц.', BTCUSDT:'BTC'};
  const risk = {balance:1000, percent:1, ...store.get('risk', {})};   // депозит в $ и риск на сделку в %
  const GREEN = '#26a69a', RED = '#ef5350';
  const wrap = $('wrap'), ts = chart.timeScale();
  let list = [], tool = 'cursor', draft = null, sel = null, drag = null, busy = false, redraw = () => {};
  let magnet = store.get('magnet', false), color = store.get('color', COLORS[0]), undo = [], audio, downAt = null, pin = null, over = null, hoverPos = null, popup = '', spot = 'tc';
  let angle = TOUCH && store.get('angle', false);        // телефон: кнопка «°», начало линии закреплено, углы кратны 15

  // ---- координаты: фигуры хранятся по времени и цене, поэтому видны на всех таймфреймах ----
  function toLogical(t){
    const n = rows.length, s = step();
    if (t <= rows[0][0]) return (t - rows[0][0]) / s;
    if (t >= rows[n - 1][0]) return n - 1 + (t - rows[n - 1][0]) / s;
    let a = 0, b = n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; rows[m][0] <= t ? a = m : b = m }
    return a + (t - rows[a][0]) / (rows[b][0] - rows[a][0]);
  }
  function toTime(i){
    const n = rows.length, s = step();
    if (i <= 0) return rows[0][0] + i * s;
    if (i >= n - 1) return rows[n - 1][0] + (i - n + 1) * s;
    const a = Math.floor(i); return rows[a][0] + (i - a) * (rows[a + 1][0] - rows[a][0]);
  }
  function xy(q){
    const l = toLogical(q.t), a = Math.floor(l), x = ts.logicalToCoordinate(a);
    return {x: x + (l - a) * (ts.logicalToCoordinate(a + 1) - x), y: candles.priceToCoordinate(q.p)};
  }
  function at(x, y, free){
    const a = ts.coordinateToLogical(x), xa = ts.logicalToCoordinate(a), w = ts.logicalToCoordinate(a + 1) - xa;
    let l = a + (x - xa) / w, p = candles.coordinateToPrice(y);
    if (!free) {
      l = Math.round(l);
      const r = rows[l];
      if (magnet && r) { const near = r.slice(1, 5).map(v => [Math.abs(candles.priceToCoordinate(v) - y), v]).sort((m, n) => m[0] - n[0])[0]; if (near[0] < 25) p = near[1] }
    }
    return {t: toTime(l), p: Math.round(p * 1000) / 1000};
  }

  // ---- отрисовка ----
  function label(c, text, x, y, bg, fg = '#fff'){
    c.font = '12px system-ui'; const w = c.measureText(text).width;
    if (bg) { c.fillStyle = bg; c.fillRect(x - 5, y - 10, w + 10, 20) }
    c.fillStyle = fg; c.textBaseline = 'middle'; c.fillText(text, x, y);
  }
  const line = (c, a, b) => { c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke() };
  function rayEnd(a, b, w, h){
    const dx = b.x - a.x, dy = b.y - a.y, k = (w + h) * 4 / (Math.hypot(dx, dy) || 1); return {x: a.x + dx * k, y: a.y + dy * k} }
  // ---- подписи. Место: строка t/m/b (над, на линии, под) + столбец l/c/r (слева, по центру, справа) ----
  const font = d => `${d.size || 15}px system-ui`;
  const notes = d => Object.entries(d.notes || {}).filter(n => n[1]);
  // Линия вдоль оси x от 0 до len с разрывами под текстом, который стоит прямо на ней
  function gapped(c, len, gaps, put){
    let from = 0; for (const [g0, g1] of gaps.sort((m, n) => m[0] - n[0])) { if (g0 > from) put(from, Math.min(g0, len)); from = Math.max(from, g1) }
    if (from < len) put(from, len) }
  function noted(c, d, a, b){
    if (!notes(d).length) return line(c, a, b);
    if (b.x < a.x - .5 || (Math.abs(b.x - a.x) <= .5 && b.y > a.y)) [a, b] = [b, a];       // чтобы текст не был вверх ногами
    const len = Math.hypot(b.x - a.x, b.y - a.y), gaps = [], off = (d.size || 15) * .5 + (d.width || 2) / 2 + 5;
    c.save(); c.translate(a.x, a.y); c.rotate(Math.atan2(b.y - a.y, b.x - a.x)); c.font = font(d); c.textBaseline = 'middle'; c.fillStyle = d.color;
    for (const [[row, col], text] of notes(d)) {
      const w = c.measureText(text).width, x = col === 'l' ? 10 : col === 'c' ? (len - w) / 2 : len - w - 10;
      c.fillText(text, x, row === 't' ? -off : row === 'b' ? off : 0); if (row === 'm') gaps.push([x - 6, x + w + 6]);
    }
    gapped(c, len, gaps, (x0, x1) => line(c, {x:x0, y:0}, {x:x1, y:0})); c.restore();
  }
  function upright(c, d, x, H){                                  // вертикальная линия: текст не поворачиваем
    const gaps = [], h = d.size || 15; c.font = font(d); c.textBaseline = 'middle'; c.fillStyle = d.color;
    for (const [[row, col], text] of notes(d)) {
      const w = c.measureText(text).width, y = row === 't' ? h + 78 : row === 'm' ? H / 2 - (d === sel && col === 'c' ? 20 : 0) : H - h;
      c.fillText(text, col === 'l' ? x - w - 9 : col === 'c' ? x - w / 2 : x + 9, y); if (col === 'c') gaps.push([y - h * .7, y + h * .7]);
    }
    gapped(c, H, gaps, (y0, y1) => line(c, {x, y:y0}, {x, y:y1}));
  }
  function inside9(c, d, a, b){
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), h = d.size || 15;
    c.font = font(d); c.textBaseline = 'middle'; c.fillStyle = d.color;
    for (const [[row, col], text] of notes(d)) { const w = c.measureText(text).width;
      c.fillText(text, col === 'l' ? x0 + 8 : col === 'c' ? (x0 + x1 - w) / 2 : x1 - w - 8, row === 't' ? y0 + h * .5 + 7 : row === 'm' ? (y0 + y1) / 2 : y1 - h * .5 - 7) }
  }
  function edge(a, b, W, H){                                     // где луч выходит за край графика
    let k = 1; const dx = b.x - a.x, dy = b.y - a.y;
    if (dx > 0) k = Math.min(k, (W - a.x) / dx); if (dx < 0) k = Math.min(k, -a.x / dx);
    if (dy > 0) k = Math.min(k, (H - a.y) / dy); if (dy < 0) k = Math.min(k, -a.y / dy);
    return k > 0 ? {x: a.x + dx * k, y: a.y + dy * k} : b;
  }
  function shape(c, d, W, H){
    const q = d.pts.map(xy); if (q.some(z => z.x == null || z.y == null)) return;
    const [a, b = a] = q; c.strokeStyle = d.color; c.lineWidth = (d.width || 2) + (d === over ? 2 : 0); c.lineJoin = c.lineCap = 'round';
    c.setLineDash(isPos(d) || d.type === 'ruler' ? [] : (DASH[d.dash] || []).map(v => v * Math.max(1, (d.width || 2) / 2)));
    if (d.type === 'trend') noted(c, d, a, b);
    if (d.type === 'ray') noted(c, d, a, edge(a, rayEnd(a, b, W, H), W, H));
    if (d.type === 'h') noted(c, d, {x:0, y:a.y}, {x:W, y:a.y});
    if (d.type === 'v') upright(c, d, a.x, H);
    if (d.type === 'rect') { c.fillStyle = d.color + '26'; c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); inside9(c, d, a, b) }
    if (d.type === 'brush') { c.beginPath(); q.forEach((z, i) => i ? c.lineTo(z.x, z.y) : c.moveTo(z.x, z.y)); c.stroke() }
    if (d.type === 'text') { c.font = font(d); c.fillStyle = d.color; c.textBaseline = 'middle'; c.fillText(d.text, a.x, a.y); d.w = c.measureText(d.text).width }
    if (d.type === 'fib') {
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), [s, e] = d.pts; let was;
      c.save(); c.setLineDash([4, 4]); c.globalAlpha = .6; line(c, a, b); c.restore();
      FIB.forEach((f, i) => { const p = e.p + (s.p - e.p) * f, y = candles.priceToCoordinate(p);
        if (i) { c.fillStyle = d.color + (i % 2 ? '1c' : '10'); c.fillRect(x0, was, x1 - x0, y - was) }
        line(c, {x:x0, y}, {x:x1, y}); label(c, `${f}  ${fmt(p)}`, x0 + 4, y - 9, null, d.color); was = y });
    }
    if (isPos(d)) position(c, d, q);
    if (d.type === 'path') {
      c.beginPath(); q.forEach((z, i) => i ? c.lineTo(z.x, z.y) : c.moveTo(z.x, z.y)); c.stroke();
      const e = q.at(-1), f = q.slice(0, -1).findLast(z => Math.hypot(z.x - e.x, z.y - e.y) > 2);
      if (f) { c.setLineDash([]); const g = Math.atan2(e.y - f.y, e.x - f.x); c.beginPath(); c.moveTo(e.x - 13 * Math.cos(g - .45), e.y - 13 * Math.sin(g - .45)); c.lineTo(e.x, e.y); c.lineTo(e.x - 13 * Math.cos(g + .45), e.y - 13 * Math.sin(g + .45)); c.stroke() }
    }
    if (d.type === 'ruler') {
      const [s, e] = d.pts, diff = e.p - s.p, col = diff >= 0 ? '#26a69a' : '#ef5350', bars = Math.round(toLogical(e.t) - toLogical(s.t));
      c.fillStyle = col + '2e'; c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); c.strokeStyle = col;
      const mx = (a.x + b.x) / 2; line(c, {x:mx, y:a.y}, {x:mx, y:b.y});
      label(c, `${diff >= 0 ? '+' : ''}${fmt(diff)}  (${(diff / s.p * 100).toFixed(2)}%)  свечей: ${bars}`, Math.max(8, mx - 80), b.y + (diff >= 0 ? -16 : 16), col);
    }
    c.setLineDash([]);
    if (pin && d === sel) { const z = xy(pin); c.beginPath(); c.arc(z.x, z.y, 9, 0, 7); c.fillStyle = d.color + '66'; c.fill() }
    if (angle && (d === sel || d === draft) && (d.type === 'trend' || d.type === 'ray')) {
      const g = Math.round(Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI); tag(c, [g + '°'], Math.max(24, Math.min(W - 24, b.x)), b.y - 42 < 4 ? b.y + 18 : b.y - 42, '#2a313e');
      c.beginPath(); c.arc(a.x, a.y, 13, 0, 7); c.fillStyle = d.color + '55'; c.fill();
    }
    if (d === sel && d.type !== 'brush') handles(d, q, W, H).forEach(z => { c.beginPath(); c.arc(z.x, z.y, TOUCH ? 7 : 5, 0, 7); c.fillStyle = '#12151b'; c.fill(); c.lineWidth = 2; c.strokeStyle = d.color; c.stroke() });
  }
  // Позиция: pts[0] - вход (слева), pts[1] - цель, pts[2] - стоп (оба справа)
  function span(sec){ const m = Math.round(sec / 60), D = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
    return [D && D + ' д', h && h + ' ч', !D && m % 60 && m % 60 + ' мин'].filter(Boolean).join(' ') || '0 мин' }
  // Что было с позицией: цена коснулась входа, потом цели или стопа. Если в одной свече оба - считаем стоп
  function outcome(d){
    const [e, t, l] = d.pts, k = d.type === 'long' ? 1 : -1, n = rows.length, end = Math.min(n - 1, Math.floor(toLogical(t.t)));
    let i = Math.max(0, Math.ceil(toLogical(e.t) - .01));
    while (i <= end && !(rows[i][3] <= e.p && rows[i][2] >= e.p)) i++;
    if (i > end) return {state: toLogical(t.t) < n - 1 ? 'Вход не сработал' : 'Ждёт входа'};
    for (let j = i; j <= end; j++) {
      const [, , high, low] = rows[j];
      if (k > 0 ? low <= l.p : high >= l.p) return {state:'Закрыта по стопу', i, j, p:l.p, k};
      if (j > i && (k > 0 ? high >= t.p : low <= t.p)) return {state:'Закрыта по цели', i, j, p:t.p, k};
    }
    return {state: toLogical(t.t) < n - 1 ? 'Закрыта по времени' : 'Открыта', i, j:end, p: end === n - 1 && cur ? cur[4] : rows[end][4], k};
  }
  const size$ = d => risk.balance * risk.percent / 100 / Math.abs(d.pts[0].p - d.pts[2].p);
  const money = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v)) + ' $';
  function tag(c, text, x, y, bg){            // подпись по центру, y - верхний край
    c.font = '12px system-ui'; const w = Math.max(...text.map(z => c.measureText(z).width)) + 16, h = text.length * 17 + 6;
    c.fillStyle = bg; c.beginPath(); c.roundRect(x - w / 2, y, w, h, 4); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; text.forEach((z, i) => c.fillText(z, x, y + 12 + i * 17)); c.textAlign = 'left';
  }
  function position(c, d, [a, g, x]){
    const [e, t, l] = d.pts, w = g.x - a.x, mid = a.x + w / 2, long = d.type === 'long', show = d === sel || d === hoverPos;
    c.fillStyle = GREEN + '30'; c.fillRect(a.x, a.y, w, g.y - a.y); c.fillStyle = RED + '30'; c.fillRect(a.x, a.y, w, x.y - a.y);
    const o = outcome(d), pl = o.k ? (o.p - e.p) * o.k : 0;
    if (o.k) {                                // пройденный путь цены
      const p0 = {x: Math.max(a.x, xy({t:rows[o.i][0], p:e.p}).x), y:a.y}, p1 = {x: Math.min(g.x, xy({t:rows[o.j][0], p:o.p}).x), y: candles.priceToCoordinate(o.p)};
      c.fillStyle = (pl >= 0 ? GREEN : RED) + '4d'; c.fillRect(p0.x, a.y, p1.x - p0.x, p1.y - a.y);
      c.save(); c.setLineDash([5, 4]); c.lineWidth = 1; c.strokeStyle = '#d5d9e0'; line(c, p0, p1); c.restore();
    }
    c.lineWidth = 1; c.strokeStyle = '#98a1b0'; line(c, a, {x:g.x, y:a.y});
    if (!show) return;
    const q = size$(d), up = Math.abs(t.p - e.p), down = Math.abs(e.p - l.p), pct = v => (v / e.p * 100).toFixed(2) + '%';
    const bars = Math.round(toLogical(t.t) - toLogical(e.t)), count = q.toLocaleString('ru-RU', {maximumFractionDigits: q < 1 ? 4 : 2});
    tag(c, [`Цель: ${fmt(up)} (${pct(up)})  ${money(up * q)}`], mid, long ? g.y - 27 : g.y + 4, GREEN);
    tag(c, [`Стоп: ${fmt(down)} (${pct(down)})  ${money(-down * q)}`], mid, long ? x.y + 4 : x.y - 27, RED);
    tag(c, [`${o.state}${o.k ? `, П/У: ${money(pl * q)}` : ''}  ·  Кол-во: ${count} ${UNIT[symbol] || ''}`, `Риск/прибыль: 1 : ${(up / down).toFixed(2)}  ·  ${bars} св., ${span(t.t - e.t)}`],
      mid, a.y + 4, !o.k ? '#4b5566' : pl >= 0 ? GREEN : RED);
  }
  // Цель и стоп всегда по разные стороны от входа, правый край общий
  function pull(d, i, z){
    const [e, t, l] = d.pts;
    if (i === 0) t.p = z.p; if (i === 1) Object.assign(e, z); if (i === 2) l.p = z.p; if (i === 3) t.t = l.t = z.t;
    tidy(d, i === 1 ? 0 : 1);
  }
  function tidy(d, i){
    const [e, t, l] = d.pts, k = d.type === 'long' ? 1 : -1, min = .01, s = step();
    if (i === 2) t.t = l.t; else l.t = t.t;
    if (i === 0) { e.t = Math.min(e.t, t.t - s); e.p = k > 0 ? Math.min(Math.max(e.p, l.p + min), t.p - min) : Math.max(Math.min(e.p, l.p - min), t.p + min) }
    else { t.t = l.t = Math.max(t.t, e.t + s);
      t.p = k > 0 ? Math.max(t.p, e.p + min) : Math.min(t.p, e.p - min); l.p = k > 0 ? Math.min(l.p, e.p - min) : Math.max(l.p, e.p + min) }
  }
  // Точки прямоугольника: 4 угла и середины 4 сторон (на коротких сторонах середину не показываем)
  function corners([a, b]){
    const mx = Math.abs(b.x - a.x) > 36 ? (a.x + b.x) / 2 : NaN, my = Math.abs(b.y - a.y) > 36 ? (a.y + b.y) / 2 : NaN;
    return [a, b, {x:a.x, y:b.y}, {x:b.x, y:a.y}, {x:mx, y:a.y}, {x:mx, y:b.y}, {x:a.x, y:my}, {x:b.x, y:my}];
  }
  function stretch(d, i, z){
    const [a, b] = d.pts;
    if ([0, 2, 6].includes(i)) a.t = z.t; if ([1, 3, 7].includes(i)) b.t = z.t;
    if ([0, 3, 4].includes(i)) a.p = z.p; if ([1, 2, 5].includes(i)) b.p = z.p;
  }
  // Точки позиции: 0 - цель, 1 - вход, 2 - стоп (слева), 3 - длина (справа)
  const handles = (d, q, W, H) => d.type === 'rect' ? corners(q) : isPos(d) ? [{x:q[0].x, y:q[1].y}, q[0], {x:q[0].x, y:q[2].y}, {x:q[1].x, y:q[0].y}] : d.type === 'h' ? [{x:W / 2, y:q[0].y}] : d.type === 'v' ? [{x:q[0].x, y:H / 2}] : d.type === 'text' ? [] : q;
  const all = () => rows.length ? [...list, ...(draft ? [draft] : [])] : [];
  candles.attachPrimitive({
    attached(p){ redraw = p.requestUpdate },
    paneViews: () => [{zOrder: () => 'top', renderer: () => ({draw: t => t.useMediaCoordinateSpace(({context:c, mediaSize:m}) => {
      c.save(); all().forEach(d => shape(c, d, m.width, m.height)); c.restore() })})}],
    priceAxisViews: () => all().flatMap(d => d.type === 'h' ? [[d.pts[0].p, d.color]] : isPos(d) && d === sel ? d.pts.map((q, i) => [q.p, ['#d5d9e0', GREEN, RED][i]]) : [])
      .map(([p, color]) => ({coordinate: () => candles.priceToCoordinate(p) ?? -99, text: () => fmt(p), textColor: () => '#12151b', backColor: () => color}))
  });

  // ---- попадание мышью ----
  function gap(m, a, b){
    const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((m.x - a.x) * dx + (m.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(m.x - a.x - k * dx, m.y - a.y - k * dy) }
  const R = TOUCH ? 16 : 7, GRAB = TOUCH ? 24 : 10;                // насколько точно нужно попасть
  const near = (m, a, b) => gap(m, a, b) < R;
  // Ближайшая линия для выпрямления: целиться точно не нужно
  function nearest(m){
    const {W, H} = size(); let best = null, min = TOUCH ? 34 : 22;
    for (const d of list) {
      const q = d.pts.map(xy), [a, b = a] = q;
      const g = d.type === 'h' ? Math.abs(m.y - a.y) : d.type === 'v' ? Math.abs(m.x - a.x) : d.type === 'trend' ? gap(m, a, b)
        : d.type === 'ray' ? gap(m, a, rayEnd(a, b, W, H)) : d.type === 'brush' ? Math.min(...q.slice(1).map((z, i) => gap(m, q[i], z))) : 1e9;
      if (g < min) { min = g; best = d }
    }
    return best;
  }
  const size = () => ({W: ts.width(), H: chart.panes()[0].getHeight()});
  function hit(m){
    const {W, H} = size();
    if (sel) { const i = handles(sel, sel.pts.map(xy), W, H).findIndex(z => Math.hypot(z.x - m.x, z.y - m.y) < GRAB);
      if (i >= 0 && sel.type !== 'brush') return {d:sel, i} }
    for (const d of [...list].reverse()) {
      const q = d.pts.map(xy), [a, b = a] = q, box = [{x:a.x, y:a.y}, {x:b.x, y:a.y}, {x:b.x, y:b.y}, {x:a.x, y:b.y}];
      const ok = d.type === 'h' ? Math.abs(m.y - a.y) < R : d.type === 'v' ? Math.abs(m.x - a.x) < R
        : d.type === 'ray' ? near(m, a, rayEnd(a, b, W, H)) : d.type === 'rect' ? box.some((z, i) => near(m, z, box[(i + 1) % 4]))
        : isPos(d) ? m.x > a.x - 4 && m.x < q[1].x + 4 && m.y > Math.min(q[1].y, q[2].y) - 4 && m.y < Math.max(q[1].y, q[2].y) + 4
        : d.type === 'brush' || d.type === 'path' ? q.some((z, i) => i && near(m, q[i - 1], z))
        : d.type === 'text' ? m.x > a.x - 5 && m.x < a.x + (d.w || 40) + 5 && Math.abs(m.y - a.y) < (d.size || 15) * .9
        : d.type === 'fib' ? FIB.some(f => { const y = candles.priceToCoordinate(d.pts[1].p + (d.pts[0].p - d.pts[1].p) * f); return near(m, {x:a.x, y}, {x:b.x, y}) })
        : near(m, a, b);
      if (ok) return {d, i:-1};
    }
  }

  // Ctrl: горизонтально, вертикально или под 45° от закреплённой точки anchor
  function place(m, anchor, ctrl, type){
    if (!(ctrl || angle) || !anchor || !['trend', 'ray', 'ruler', 'path'].includes(type)) return at(m.x, m.y);
    const a = xy(anchor), dx = m.x - a.x, dy = m.y - a.y, s = ctrl ? 45 : 15, n = ((Math.round(Math.atan2(dy, dx) * 180 / Math.PI / s) * s) % 180 + 180) % 180;      // угол в градусах, 0..165
    if (n === 0) return {t: at(m.x, m.y).t, p: anchor.p};
    if (n === 90) return {t: anchor.t, p: at(m.x, m.y).p};
    const t = toTime(Math.round(toLogical(at(m.x, m.y).t))), x = xy({t, p:anchor.p}).x;
    return {t, p: at(x, a.y + Math.tan(n * Math.PI / 180) * (x - a.x), true).p};
  }

  // ---- действия ----
  const key = () => 'draw:' + symbol;
  const save = () => { store.set(key(), list.map(({w, ...d}) => d)); redraw() };
  const remember = () => { undo.push(JSON.stringify(list)); undo = undo.slice(-50) };
  const hint = t => { if (TOUCH && t && tool !== 'cursor' && !t.includes('акреплен') && !t.startsWith('Свобод')) { const n = TOOLS.find(x => x[0] === tool)[1].split(/[:(]/)[0].trim(); if (!t.startsWith('Кисть')) t = n + ': ' + t[0].toLowerCase() + t.slice(1) }
    $('hint').textContent = t; $('hint').hidden = !t };
  function select(d){ if (d !== sel) { pin = null; popup = ''; spot = 'tc' } sel = d; palette(); redraw() }
  function pick(t){ if (draft?.type === 'path') keepPath(); tool = t; draft = null; if (t !== 'cursor') sel = null; $('text').hidden = true;
    pin = over = hoverPos = null; hint(t === 'level' ? list.length ? 'Кликни по точке на линии' : 'Сначала нарисуй линию' : t === 'trend' || t === 'ray' ? (TOUCH ? 'Проведи пальцем по графику' : 'Зажми Ctrl, чтобы линия была ровной') : t === 'path' ? (TOUCH ? 'Нажимай по точкам. Ещё раз на последнюю - закончить' : 'Кликай по точкам. Двойной клик - закончить') : t === 'long' || t === 'short' ? 'Кликни по цене входа, потом подвинь цель и стоп' : t === 'brush' ? (TOUCH ? 'Кисть включена. Выключить: кнопка внизу' : 'Кисть включена. Выключить: курсор слева или Esc') : TOUCH && t !== 'cursor' ? need[t] === 2 ? 'Проведи пальцем по графику' : 'Нажми на график' : ''); wrap.classList.toggle('draw', t !== 'cursor' && t !== 'level'); bar(); palette(); redraw();
    if (t === 'h' && window.Notification && Notification.permission === 'default') Notification.requestPermission() }
  function keepPath(){ const d = draft; draft = null; d.pts.pop();       // последняя точка - та, что шла за мышью
    if (d.pts.length < 2) return; remember(); list.push(d); save(); return d }
  function endPath(){ const d = keepPath(); pick('cursor'); if (d) select(d) }
  function finish(){ const d = draft; draft = null;
    if (d.type === 'brush') { remember(); list.push(d); return save() }      // кисть остаётся включённой
    if (d.type === 'ruler') { draft = d; d.done = true; tool = 'cursor'; wrap.classList.remove('draw'); bar(); redraw(); return }
    remember(); list.push(d); save(); pick('cursor'); select(d) }
  // Повернуть линию вокруг точки клика: наклонная -> горизонтальная -> вертикальная -> горизонтальная
  function straighten(d, m){
    remember();
    if (d.type === 'h' || d.type === 'v') {                                               // уровень <-> вертикаль
      const c = at(m.x, m.y), old = d.pts[0]; d.pts = [d.type === 'h' ? {t:c.t, p:old.p} : {t:old.t, p:c.p}]; d.type = d.type === 'h' ? 'v' : 'h';
      select(d); pin = d.pts[0]; return save();
    }
    if (d.type === 'brush') { d.type = 'trend'; d.pts = [d.pts[0], d.pts.at(-1)] }        // кисть сначала становится прямой
    const q = d.pts.map(xy), flat = Math.abs(q[0].y - q[1].y) < .5;
    const end = q.findIndex(z => Math.hypot(z.x - m.x, z.y - m.y) < 14);                  // рядом с концом берём сам конец
    const dx = q[1].x - q[0].x, dy = q[1].y - q[0].y, k = Math.max(0, Math.min(1, ((m.x - q[0].x) * dx + (m.y - q[0].y) * dy) / (dx * dx + dy * dy || 1)));
    const round = z => ({...z, t: toTime(Math.round(toLogical(z.t)))});
    const a = end >= 0 ? round(d.pts[end]) : round(at(q[0].x + dx * k, q[0].y + dy * k, true)), o = xy(a);
    const dir = Math.abs(dx) > .5 ? Math.sign(dx) : -Math.sign(dy) || 1;
    d.pts = q.map((z, i) => {
      if (i === end) return {...a};
      const len = Math.hypot(z.x - o.x, z.y - o.y) * (end === 1 || (end < 0 && i === 0) ? -dir : dir);
      return flat ? {t: a.t, p: at(o.x, o.y - len, true).p} : {t: round(at(o.x + len, o.y, true)).t, p: a.p};
    });
    select(d); pin = a; save();
  }
  function remove(){ if (!sel) return; remember(); list = list.filter(d => d !== sel); select(null); save() }
  function back(){ if (!undo.length) return; list = JSON.parse(undo.pop()); draft = null; select(null); save() }

  const pos = e => { const b = $('chart').getBoundingClientRect(); return {x:e.clientX - b.left, y:e.clientY - b.top} };
  const inside = m => { const {W, H} = size(); return rows.length && m.x >= 0 && m.y >= 0 && m.x < W && m.y < H };
  wrap.addEventListener('pointerdown', e => {
    audio ??= new AudioContext(); audio.resume(); busy = false;
    if (!$('chart').contains(e.target) || e.button || !e.isPrimary) { tap = null; return }
    const m = pos(e); if (!inside(m)) return;
    if (draft?.done) { draft = null; redraw() }
    if (tool === 'cursor') {
      const h = hit(m), line = e.ctrlKey && !h && nearest(m);
      if (line) { busy = true; return straighten(line, m) }
      if (TOUCH && (!h || h.d !== sel)) { tap = {m, d: h?.d}; return }      // палец: сначала нажать и выбрать, потом двигать
      if (!h) { if (sel) select(null); return }
      busy = true; select(h.d); drag = {...h, m, from: h.d.pts.map(xy), before: JSON.stringify(list), moved: false, ctrl: e.ctrlKey}; return;
    }
    if (tool === 'level') {
      const d = nearest(m);                                   // мимо линии: график двигается как обычно
      if (!d) return hint(hit(m) ? 'Выпрямляются только линии' : 'Здесь нет линии. Кликни ближе к ней');
      busy = true; straighten(d, m); return hint('Готово. Ещё клик повернёт линию на 90°');
    }
    busy = true; downAt = m;
    if (tool === 'text') { const i = $('text'); i.hidden = false; i.value = ''; i.style.left = m.x + 'px'; i.style.top = m.y - 14 + 'px'; i.at = at(m.x, m.y); setTimeout(() => i.focus()); return }
    if (tool === 'path') {
      if (!draft) { const z = at(m.x, m.y); draft = {type:'path', color, width:look.width, dash:look.dash, pts:[z, {...z}]}; return redraw() }
      const was = draft.pts.at(-2), o = xy(was); if (Math.hypot(o.x - m.x, o.y - m.y) < (TOUCH ? 22 : 9)) return endPath();
      const z = place(m, was, e.ctrlKey, 'path'); draft.pts[draft.pts.length - 1] = z; draft.pts.push({...z}); return redraw();
    }
    const q = at(m.x, m.y, tool === 'brush');
    if (draft) { draft.pts[1] = place(m, draft.pts[0], e.ctrlKey, tool); return }
    draft = {type:tool, color, width:look.width, dash:look.dash, size:look.size, pts: need[tool] === 2 ? [q, {...q}] : [q]};
    if (isPos(draft)) {                                       // размер по умолчанию: цель вдвое дальше стопа
      const k = tool === 'long' ? -1 : 1, o = xy(q), w = ts.getVisibleLogicalRange(), t = toTime(Math.round(toLogical(q.t) + Math.max(5, (w.to - w.from) / 6)));
      draft.pts.push({t, p: at(o.x, o.y + k * 100, true).p}, {t, p: at(o.x, o.y - k * 50, true).p}); tidy(draft, 1);
    }
    if (need[tool] === 1) { downAt = null; finish() } else redraw();
  }, true);
  for (const n of ['mousedown', 'touchstart']) wrap.addEventListener(n, e => { if (busy) { e.stopPropagation(); if (e.cancelable && $('chart').contains(e.target)) e.preventDefault() } }, {capture:true, passive:false});
  let mouse = null, tap = null;
  window.addEventListener('pointermove', e => { if (!e.isPrimary) return; mouse = {clientX:e.clientX, clientY:e.clientY, target:e.target, buttons:e.buttons}; move(mouse, e.ctrlKey) });
  for (const n of ['keydown', 'keyup']) window.addEventListener(n, e => { if (e.key === 'Control' && !e.repeat && mouse && (draft || drag?.moved)) move(mouse, n === 'keydown') });
  function move(e, ctrl){
    const m = pos(e);
    if (drag) {
      if (!drag.moved && Math.hypot(m.x - drag.m.x, m.y - drag.m.y) < 3) return;
      drag.moved = true; pin = null; const {d, i, from} = drag, dx = m.x - drag.m.x, dy = m.y - drag.m.y;
      if (angle && ['trend', 'ray', 'path'].includes(d.type)) {
        if (i === 0) { hint('Начало закреплено. Выключи «°», чтобы двигать'); drag.moved = false; return }
        if (d.type !== 'path') { d.pts[1] = place({x: from[1].x + dx, y: from[1].y + dy}, d.pts[0], false, d.type); return redraw() }
      }
      if (i >= 0) { if (isPos(d)) pull(d, i, at(m.x, m.y)); else if (d.type === 'rect') stretch(d, i, at(m.x, m.y)); else d.pts[i] = place(m, d.pts[i - 1] ?? d.pts[i + 1], ctrl, d.type) } else d.pts = from.map(z => at(z.x + dx, z.y + dy, true));
      if (i < 0 && d.type !== 'brush') d.pts = d.pts.map(z => ({...z, t: toTime(Math.round(toLogical(z.t)))}));
      return redraw();
    }
    if (draft && !draft.done) {
      if (tool === 'brush') { if (downAt) { const l = draft.pts.at(-1), z = xy(l); if (Math.hypot(z.x - m.x, z.y - m.y) > 3) draft.pts.push(at(m.x, m.y, true)) } }
      else if (tool === 'path') draft.pts[draft.pts.length - 1] = place(m, draft.pts.at(-2), ctrl, 'path');
      else draft.pts[1] = place(m, draft.pts[0], ctrl, tool);
      return redraw();
    }
    if (tool === 'level' && !e.buttons) {
      const d = inside(m) && $('chart').contains(e.target) ? nearest(m) : null;
      if (d !== over) { over = d; redraw() }
      return wrap.classList.toggle('grab', !!d);
    }
    if (tool === 'cursor' && !e.buttons) {
      const h = inside(m) && $('chart').contains(e.target) ? hit(m) : null, p = h && isPos(h.d) ? h.d : null;
      wrap.classList.toggle('grab', !!h); wrap.style.setProperty('--cur', h?.d.type === 'rect' && h.i > 3 ? h.i < 6 ? 'ns-resize' : 'ew-resize' : 'pointer'); if (p !== hoverPos) { hoverPos = p; redraw() }
    }
  }
  window.addEventListener('pointerup', e => {
    if (!e.isPrimary) return;
    if (tap) { const m = pos(e), t = tap; tap = null; if (Math.hypot(m.x - t.m.x, m.y - t.m.y) < 9) select(t.d || null); return }
    if (drag) { const g = drag; drag = null;
      if (g.moved) { undo.push(g.before); save() }
      else if (g.ctrl && ['trend', 'ray', 'brush', 'h', 'v'].includes(g.d.type)) straighten(g.d, g.m);   // Ctrl + клик
      return }
    if (!draft || draft.done || !downAt || tool === 'path') return;
    const m = pos(e), far = Math.hypot(m.x - downAt.x, m.y - downAt.y) > 6; downAt = null;
    if (tool === 'brush') return draft.pts.length > 1 ? finish() : (draft = null);
    if (far || draft.placed) finish(); else draft.placed = true;      // протянуть мышью или два клика
  });
  wrap.addEventListener('contextmenu', e => { if (draft?.type === 'path') { e.preventDefault(); endPath() } });
  window.addEventListener('pointercancel', () => { drag = downAt = tap = null });
  // iPhone показывает клавиатуру и включает звук только в ответ на отпускание пальца
  window.addEventListener('touchend', () => { audio?.resume(); if (tool === 'text' && !$('text').hidden) $('text').focus() });
  $('text').addEventListener('keydown', e => { e.stopPropagation(); const i = $('text');
    if (e.key === 'Escape') pick('cursor');
    if (e.key === 'Enter') { const text = i.value.trim(); if (!text) return pick('cursor'); draft = {type:'text', color, size:look.size, text, pts:[i.at]}; finish() } });
  document.addEventListener('keydown', e => {
    if (e.target.matches?.('input, select')) return;
    if (draft?.type === 'path' && (e.key === 'Escape' || e.key === 'Enter')) return endPath();
    if (e.key === 'Escape') { pick('cursor'); select(null) }
    if (e.key === 'Delete' || e.key === 'Backspace') remove();
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); back() } });

  // ---- панели ----
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  function button(title, icon, click, on){ const b = document.createElement('button'); b.title = title; b.setAttribute('aria-label', title); b.innerHTML = svg(icon); b.onclick = click;
    if (on !== undefined) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on) } return b }
  function bar(){ window.onTool?.(tool); $('tools').replaceChildren(...TOOLS.map(([id, t, i]) => { const b = button(t, i, () => pick(id), tool === id); b.dataset.tool = id; b.dataset.name = t.split(/[:(]/)[0].trim(); return b }), document.createElement('hr'),
    button('Магнит: прилипать к ценам свечи', 'M7 4v8a5 5 0 0010 0V4h-4v8a1 1 0 01-2 0V4zM7 8h4M13 8h4', () => { magnet = !magnet; store.set('magnet', magnet); bar() }, magnet),
    button('Отменить (Ctrl+Z)', 'M9 6L4 11l5 5M4 11h10a5 5 0 010 9h-3', back),
    button('Удалить все рисунки (можно отменить)', 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', () => { if (list.length) { remember(); list = []; select(null); save() } })) }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e };
  const stroke = (w, dash) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h20" style="stroke-width:${w};stroke-dasharray:${(DASH[dash] || []).map(v => v * .6).join(' ')}"/></svg>`;
  // Кнопка панели с выпадающим окошком
  function drop(p, id, title, html, fill){
    const box = el('div', 'pp'), b = el('button', popup === id ? 'on' : ''); b.innerHTML = html; b.title = title; b.setAttribute('aria-label', title); b.setAttribute('aria-expanded', popup === id);
    b.onclick = () => { popup = popup === id ? '' : id; palette() }; box.append(b);
    if (popup === id) { const m = el('div', 'ppm'); fill(m); box.append(m) }
    p.append(box);
  }
  const target = () => sel || (tool === 'brush' || (TOUCH && ['trend', 'ray', 'path'].includes(tool)) ? {type:tool, color, ...look} : null);   // выбранная фигура или включённая кисть
  function restyle(k, v){ if (sel) { remember(); sel[k] = v } if (k === 'color') store.set('color', color = v); else { look[k] = v; store.set('look', look) } if (sel) save(); palette() }
  function colors(m){
    m.classList.add('row');
    for (const c of COLORS) { const b = el('button', 'c' + (target().color === c ? ' on' : '')); b.style.background = c; b.setAttribute('aria-label', 'Цвет ' + c); b.onclick = () => restyle('color', c); m.append(b) }
    const i = el('input'); i.type = 'color'; i.value = target().color; i.title = 'Свой цвет'; i.setAttribute('aria-label', 'Свой цвет'); i.onchange = () => restyle('color', i.value); m.append(i);
  }
  function choices(m, k, items){ for (const [v, text, html] of items) { const b = el('button', (target()[k] || look[k]) === v ? 'on' : ''); b.innerHTML = html; b.append(text); b.onclick = () => restyle(k, v); m.append(b) } }
  function texts(m){
    const own = sel.type === 'text', i = el('input', 'note'), get = () => own ? sel.text : sel.notes?.[spot] || ''; let fresh = true;
    if (!own) { const g = el('div', 'grid'); m.append(g);
      const R = {t:'сверху', m:'посередине', b:'снизу'}, C = {l:'слева', c:'по центру', r:'справа'};
      for (const a of 'tmb') for (const b of 'lcr') { const k = a + b, x = el('button', spot === k ? 'on' : '', sel.notes?.[k] ? 'Т' : '·'); x.title = `${R[a]}, ${C[b]}`; x.setAttribute('aria-label', 'Текст ' + x.title);
        x.dataset.spot = k; x.onclick = () => { spot = k; palette() }; g.append(x) } }
    i.value = get(); i.maxLength = 80; i.placeholder = 'Текст'; i.setAttribute('aria-label', 'Текст подписи');
    i.oninput = () => { if (fresh) { remember(); fresh = false } if (own) { if (i.value.trim()) sel.text = i.value } else { sel.notes = {...sel.notes, [spot]: i.value}; const x = m.querySelector(`[data-spot=${spot}]`); x.textContent = i.value ? 'Т' : '·' } save() };
    i.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { popup = ''; palette() } };
    const z = el('select'); z.title = 'Размер текста'; z.setAttribute('aria-label', 'Размер текста');
    for (const n of [12, 14, 16, 20, 28]) { const o = el('option', '', n); o.value = n; o.selected = (sel.size || 14) === n; z.append(o) }
    z.onchange = () => restyle('size', +z.value); const l = el('div', 'row'); l.append(i, z); m.append(l); setTimeout(() => i.isConnected && i.focus());
  }
  function grip(p){                                              // панель можно перетащить за точки
    const g = el('span', 'grip', '⠿'); g.title = 'Перетащить панель'; p.append(g);
    g.onpointerdown = e => { e.preventDefault(); const b = p.getBoundingClientRect(), w = wrap.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; g.setPointerCapture(e.pointerId);
      g.onpointermove = v => { p.style.right = 'auto'; p.style.left = Math.max(0, Math.min(w.width - b.width, v.clientX - w.left - x)) + 'px'; p.style.top = Math.max(0, Math.min(w.height - b.height, v.clientY - w.top - y)) + 'px' };
      g.onpointerup = () => { g.onpointermove = null } };
  }
  function palette(){ const p = $('palette'); const d = target(); p.hidden = !d; if (!d) return;
    p.replaceChildren(); grip(p);
    if (!isPos(d)) {
      drop(p, 'color', 'Цвет', `<span class="ink" style="background:${d.color}"></span>`, colors);
      if (d.type !== 'text') {
        drop(p, 'width', 'Толщина', stroke(d.width || 2), m => choices(m, 'width', [1, 2, 3, 4, 6].map(w => [w, w + ' px', stroke(w)])));
        drop(p, 'dash', 'Вид линии', stroke(2, d.dash), m => choices(m, 'dash', [['solid', 'Сплошная', stroke(2)], ['dashed', 'Штрихи', stroke(2, 'dashed')], ['dotted', 'Точки', stroke(2, 'dotted')]]));
      }
      if (TOUCH && ['trend', 'ray', 'path'].includes(d.type)) {
        const b = el('button', angle ? 'on' : ''); b.innerHTML = svg('M4 19h16M4 19L15 5M12 19a8 8 0 00-3-6.300M20 5.500a1.700 1.700 0 10.010 0'); b.title = 'Ровный угол, начало закреплено'; b.setAttribute('aria-label', 'Градусы'); b.setAttribute('aria-pressed', angle);
        b.onclick = () => { angle = !angle; store.set('angle', angle); hint(angle ? 'Начало закреплено, угол кратен 15°' : 'Свободный угол'); palette(); redraw() }; p.append(b);
      }
      if (sel && (d.type === 'text' || NOTED.includes(d.type))) drop(p, 'note', 'Текст', svg('M6 6h12M12 6v13'), texts);
    }
    if (!sel) return;
    if (isPos(sel)) {
      for (const [k, t] of [['balance', 'Депозит, $'], ['percent', 'Риск, %']]) {
        const l = document.createElement('label'), i = document.createElement('input'); l.textContent = t; i.type = 'number'; i.min = 0; i.step = 'any'; i.value = risk[k]; i.name = k;
        i.oninput = () => { const v = parseFloat(i.value); if (v > 0) { risk[k] = v; store.set('risk', risk); redraw() } };
        i.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') i.blur() }; l.append(i); p.append(l);
      }
      const f = document.createElement('button'); f.textContent = 'Развернуть'; f.title = 'Поменять лонг на шорт и обратно';
      f.onclick = () => { remember(); const [e, t, l] = sel.pts; sel.type = sel.type === 'long' ? 'short' : 'long';
        t.p = Math.round((2 * e.p - t.p) * 1000) / 1000; l.p = Math.round((2 * e.p - l.p) * 1000) / 1000; save() }; p.append(f);
    }
    const x = document.createElement('button'); if (TOUCH) x.innerHTML = svg('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'); else x.textContent = 'Удалить'; x.setAttribute('aria-label', 'Удалить'); x.onclick = remove; p.append(x) }

  function check(was, now){
    list.filter(d => d.type === 'h').forEach(d => { const p = d.pts[0].p;
      if (!((was < p && now >= p) || (was > p && now <= p))) return;
      const text = `${symbol}: цена пересекла ${fmt(p)}`; $('status').textContent = text; hold = Date.now() + 8000;
      if (audio) { const o = audio.createOscillator(), g = audio.createGain(); g.gain.value = .15; o.connect(g).connect(audio.destination); o.frequency.value = 880; o.start(); o.stop(audio.currentTime + .4) }
      try { if (window.Notification && Notification.permission === 'granted') new Notification('Терминал', {body:text}) } catch {} });
  }
  bar();
  return {check, pick, undo: back, clear(){ if (list.length) { remember(); list = []; select(null); save() } }, get tool(){ return tool }, get magnet(){ return magnet }, flip(){ magnet = !magnet; store.set('magnet', magnet); bar() }, load(){ draft = null; list = store.get(key(), []); undo = []; pick('cursor'); select(null) }, get list(){ return list }};
})();
