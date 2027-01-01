// Интерфейс для телефона: верхняя строка, нижние кнопки и выдвижные панели
const ui = (() => {
  const KINDS = [['candles', 'Свечи'], ['bars', 'Бары'], ['line', 'Линия'], ['area', 'Область']];
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const make = (html, click, on) => { const b = document.createElement('button'); b.innerHTML = html; b.onclick = click; if (on !== undefined) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on) } return b };
  let conf = {symbols:{}, intervals:[]}, quotes = {}, list = [], log = false;
  const sign = v => (v > 0 ? '+' : '') + v.toFixed(2) + '%', tone = v => v >= 0 ? 'up' : 'down';

  function open(id){ close(); $(id).hidden = false; $('shade').hidden = false }
  function close(){ document.querySelectorAll('.sheet').forEach(s => { s.hidden = true }); $('shade').hidden = true }
  $('shade').onclick = close;
  document.querySelectorAll('.sheet').forEach(s => {                    // смахнуть панель вниз
    let y = null; s.addEventListener('touchstart', e => { y = s.scrollTop <= 0 ? e.touches[0].clientY : null }, {passive:true});
    s.addEventListener('touchend', e => { if (y !== null && e.changedTouches[0].clientY - y > 70) close() }, {passive:true}) });

  const icon = (id, label, d, text = '') => { $(id).innerHTML = svg(d) + text; $(id).setAttribute('aria-label', label) };
  const PEN = 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', STOP = 'M6 6l12 12M18 6L6 18';
  icon('moreBtn', 'Настройки графика', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4'); icon('undoBtn', 'Отменить', 'M9 6L4 11l5 5M4 11h10a5 5 0 010 9h-3'); icon('clearBtn', 'Удалить все рисунки', 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13');
  icon('magnetBtn', 'Магнит: прилипать к ценам свечи', 'M7 4v8a5 5 0 0010 0V4h-4v8a1 1 0 01-2 0V4zM7 8h4M13 8h4');
  window.onTool = t => { const busy = t !== 'cursor'; icon('drawBtn', busy ? 'Выключить инструмент' : 'Рисовать', busy ? STOP : PEN, busy ? 'Выключить' : 'Рисовать'); $('drawBtn').classList.toggle('on', busy) };
  window.onTool('cursor');
  const dock = show => { store.set('dock', show); $('dock').hidden = !show; if (show) spot() };
  $('drawBtn').onclick = () => drawings.tool === 'cursor' ? dock($('dock').hidden) : drawings.pick('cursor');
  // Боковая панель: таскать за точки сверху. Место хранится долями экрана, чтобы пережить поворот
  let at = store.get('dockAt', {x:0, y:.3});
  function spot(){ const d = $('dock'), w = $('wrap'); w.classList.toggle('right', at.x > .5); d.style.left = 6 + at.x * Math.max(0, w.clientWidth - d.offsetWidth - 12) + 'px'; d.style.top = 6 + at.y * Math.max(0, w.clientHeight - d.offsetHeight - 12) + 'px' }
  const handle = $('dock').querySelector('.grip');
  handle.addEventListener('pointerdown', e => {
    e.preventDefault(); handle.setPointerCapture(e.pointerId); const d = $('dock'), w = $('wrap').getBoundingClientRect(), b = d.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, part = (v, max) => max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
    handle.onpointermove = v => { at = {x: part(v.clientX - w.left - x - 6, w.width - b.width - 12), y: part(v.clientY - w.top - y - 6, w.height - b.height - 12)}; spot() };
    handle.onpointerup = handle.onpointercancel = () => { handle.onpointermove = null; store.set('dockAt', at) };
  });
  new ResizeObserver(() => { spot(); const p = $('palette').style; p.left = p.top = p.right = '' }).observe($('wrap'));
  const magnet = () => { $('magnetBtn').classList.toggle('on', drawings.magnet); $('magnetBtn').setAttribute('aria-pressed', drawings.magnet) };
  $('magnetBtn').onclick = () => { drawings.flip(); magnet() }; magnet();
  $('undoBtn').onclick = () => drawings.undo(); $('clearBtn').onclick = () => drawings.clear();
  $('symbolBtn').onclick = () => open('symbolSheet'); $('moreBtn').onclick = () => { more(); open('moreSheet') };

  const showVolume = () => volume.applyOptions({visible: !hidden.includes('Объём')});
  function more(){
    $('kinds').replaceChildren(...KINDS.map(([k, t]) => make(t, () => { setKind(k); more() }, store.get('kind', 'candles') === k)));
    $('inds').replaceChildren(...['Объём', ...list].map(n => make(n, () => { hidden = hidden.includes(n) ? hidden.filter(x => x !== n) : [...hidden, n]; store.set('hidden', hidden); if (n === 'Объём') showVolume(); else connect(); more() }, !hidden.includes(n))));
    const light = store.get('light', false);
    $('opts').replaceChildren(make('Светлая тема', () => { theme(!light); more() }, light), make('Логарифм', () => { log = !log; chart.priceScale('right').applyOptions({mode: log ? 1 : 0}); more() }, log),
      make('Автомасштаб', () => { chart.priceScale('right').applyOptions({autoScale:true}); close() }), make('Поделиться картинкой', share));
    $('sim').replaceChildren(make(replay.on ? 'Выйти из симулятора' : 'Запустить симулятор', () => { close(); replay.on ? replay.exit() : replay.open() }, replay.on));
  }
  async function share(){
    close(); const blob = await new Promise(ok => chart.takeScreenshot(true).toBlob(ok)), file = new File([blob], `${symbol}_${interval}.png`, {type:'image/png'});
    try { if (navigator.canShare?.({files:[file]})) await navigator.share({files:[file]}); else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click() } } catch {}
  }
  function theme(light){
    store.set('light', light); document.documentElement.classList.toggle('light', light); const grid = light ? '#eef1f5' : '#1b2029', edge = light ? '#d8dde5' : '#2a313e';
    chart.applyOptions({layout:{fontSize:11, background:{color: light ? '#ffffff' : '#12151b'}, textColor: light ? '#5d6675' : '#98a1b0', panes:{separatorColor:edge}}, grid:{vertLines:{color:grid}, horzLines:{color:grid}}, timeScale:{borderColor:edge}, rightPriceScale:{borderColor:edge}});
  }
  function row(k){
    const el = document.querySelector(`#symbols [data-v="${k}"]`), q = quotes[k]; if (!el || !q) return;
    el.children[1].textContent = fmt(q.last); el.children[2].textContent = sign(q.pct); el.children[2].className = tone(q.pct);
    if (k !== symbol) return;
    $('change').textContent = sign(q.pct); $('change').className = tone(q.pct); $('high').textContent = fmt(q.high); $('low').textContent = fmt(q.low); $('vol').textContent = Math.round(q.volume).toLocaleString('ru-RU');
  }
  async function poll(){
    try { for (const [k, q] of Object.entries(await api.quotes())) if (q) { q.open = q.last / (1 + q.pct / 100); quotes[k] = q; row(k) } } catch {}
    setTimeout(poll, 8000);
  }
  async function start(){
    conf = await api.config(); const v = store.get('view', {});
    symbol = v.symbol in conf.symbols ? v.symbol : 'XAUUSDT'; interval = conf.intervals.includes(v.interval) ? v.interval : '15m';
    $('symbols').append(...Object.entries(conf.symbols).map(([k, t]) => { const b = make('<span></span><span>–</span><span></span>', () => { close(); symbol = k; connect() }); b.children[0].textContent = t; b.dataset.v = k; return b }));
    $('intervals').append(...conf.intervals.map(i => { const b = make(name(i), () => { interval = i; connect() }); b.dataset.v = i; return b }));
    dock(store.get('dock', true)); theme(store.get('light', false)); setKind(store.get('kind', 'candles')); showVolume(); connect(); poll();
    document.querySelector(`#intervals [data-v="${interval}"]`).scrollIntoView({inline:'center', block:'nearest'});
  }
  return {start, get intervals(){ return conf.intervals }, names(n){ list = n }, title(){ const d = document.createElement('div'); d.className = 't'; return d },
    price(p){ const q = quotes[symbol]; if (q && !replay.on) { q.last = p; q.pct = (p / q.open - 1) * 100; row(symbol) } },
    changed(){ $('symbolBtn').textContent = conf.symbols[symbol] + ' ▾'; $('sideName').textContent = `${conf.symbols[symbol]} · фьючерс Binance`; for (const i of ['change', 'high', 'low', 'vol']) $(i).textContent = ''; row(symbol) }};
})();
ui.start();
