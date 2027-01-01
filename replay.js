// Симулятор рынка: прошлое проигрывается свеча за свечой, будущее скрыто
const replay = (() => {
  const SPEEDS = [[2000, '0,5 св/с'], [1000, '1 св/с'], [500, '2 св/с'], [200, '5 св/с'], [100, '10 св/с']];
  const BEFORE = 600;                         // сколько свечей истории показать до начала
  const box = $('replay'), ts = chart.timeScale();
  const S = {on:false, picking:false};
  let data = null, n = 0, now = 0, playing = false, timer = 0, speed = store.get('speed', 1000), job = 0, cut = null;
  let pos = null, line = null, total = 0, deals = 0, wins = 0, qty = store.get('simQty', 1);

  // ---- показ ----
  const pack = (type, from) => ({type, status:'replay', rows:data.rows.slice(from, n), lines:data.lines.map(l => ({...l, values:l.values.slice(from, n)})),
    signals:data.signals.filter(s => s.time <= data.rows[n - 1][0]), errors:data.errors || [], names:data.names});
  function full(move = 0){                    // перерисовать всё, сохранив место на графике
    const r = fitted && ts.getVisibleLogicalRange(); show(pack('full', 0));
    if (r) ts.setVisibleLogicalRange({from:r.from + move, to:r.to + move});
  }
  async function load(time){                  // загрузить отрезок вокруг момента time, показать свечи, закрытые к нему
    const id = ++job, old = data?.rows[n - 1]?.[0], oldN = n;
    const got = await api.history(symbol, interval, Math.max(0, Math.floor(time - BEFORE * step())));
    if (id !== job) return false;
    got.rows = got.rows.filter(r => closes(r[0]) <= Date.now() / 1000);
    const k = got.rows.filter(r => closes(r[0]) <= time).length;
    if (k < 2) throw new Error('early');
    data = got; n = k; now = time;            // момент не сдвигаем, даже если крупная свеча ещё не закрылась
    full(old === data.rows[n - 1][0] ? n - oldN : 0); return true;
  }
  const fail = e => { note(e.message === 'early' ? 'За это время истории нет. Выбери дату позже или другой таймфрейм' : 'Не удалось загрузить историю'); pause() };
  let noteTimer = 0;
  function note(t){ $('hint').textContent = t; $('hint').hidden = false; clearTimeout(noteTimer); noteTimer = setTimeout(() => { $('hint').hidden = true }, 5000) }

  async function begin(time){
    unpick(); pause(); const first = !S.on; S.on = true; $('replayBtn')?.classList.add('on'); close(true); draw();
    try { fitted = false; await load(time); draw() } catch (e) { fail(e); if (first) exit() }
  }
  async function forward(){
    if (!data) return false;
    if (n >= data.rows.length) {              // загруженный отрезок кончился: взять следующий
      const was = now; try { if (!await load(now)) return false } catch (e) { fail(e); return false }
      if (n >= data.rows.length) { pause(); note('Дальше уже настоящее время'); now = was; return false }
    }
    n++; now = closes(data.rows[n - 1][0]); show(pack('tick', Math.max(0, n - 2))); profit(); return true;
  }
  function back(){ pause(); if (!data || n <= 2) return; if (pos && pos.n >= n) return note('Сначала закрой сделку'); n--; now = closes(data.rows[n - 1][0]); full(); profit() }
  async function loop(){ if (!playing) return; const t = performance.now(), ok = await forward(); if (playing && ok) timer = setTimeout(loop, Math.max(0, speed - (performance.now() - t))) }
  function play(){ if (!data) return; playing = true; clearTimeout(timer); loop(); draw() }
  function pause(){ playing = false; clearTimeout(timer); if (S.on) draw() }

  // ---- выбор начала ----
  function open(){ pick() }
  function pick(){
    pause(); unpick(); if (rows.length < 3) return; S.picking = true; $('replayBtn')?.classList.add('on');
    cut = document.createElement('div'); cut.id = 'cut'; const l = document.createElement('i'), t = document.createElement('b'); cut.append(l, t); $('wrap').append(cut);
    t.textContent = TOUCH ? 'Веди пальцем и отпусти там, откуда начать' : 'Кликни по свече, с которой начать';
    const width = () => ts.width(), at = e => Math.max(0, Math.min(width(), e.clientX - cut.getBoundingClientRect().left));
    const bar = x => Math.max(2, Math.min(rows.length - 1, Math.round(ts.coordinateToLogical(x))));
    const move = e => { const i = bar(at(e)), x = ts.logicalToCoordinate(i) + ts.options().barSpacing / 2; l.style.left = x + 'px'; l.style.right = cut.clientWidth - width() + 'px'; t.textContent = local(rows[i][0], {day:'numeric', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit'}) };
    l.style.left = width() * .6 + 'px'; l.style.right = cut.clientWidth - width() + 'px';
    cut.onpointermove = move; cut.onpointerdown = e => { cut.setPointerCapture(e.pointerId); move(e) };
    cut.onpointerup = e => { const i = bar(at(e)); begin(closes(rows[i][0])) }; draw();
  }
  function unpick(){ S.picking = false; cut?.remove(); cut = null }
  async function random(){
    try { const d = await api.history(symbol, '1d', 0), a = d.rows[0][0] + 20 * 86400, b = Date.now() / 1000 - 5 * 86400; begin(a + Math.random() * Math.max(0, b - a)) } catch (e) { fail(e) }
  }

  // ---- учебные сделки: по цене закрытия последней показанной свечи ----
  const price = () => data.rows[n - 1][4], result = () => pos ? (price() - pos.price) * pos.k * pos.qty : 0;
  function deal(k){ if (!data || pos) return; pos = {k, qty, price:price(), symbol, n};
    line = candles.createPriceLine({price:pos.price, color: k > 0 ? '#26a69a' : '#ef5350', lineWidth:2, lineStyle:0, title:`${k > 0 ? 'Лонг' : 'Шорт'} ${qty}`}); draw() }
  function close(silent){ if (pos) { if (!silent) { const r = result(); total += r; deals++; if (r > 0) wins++ } candles.removePriceLine(line); pos = line = null } if (!silent) draw() }
  const sum = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v)) + ' $';
  function profit(){ const p = box.querySelector('.pl'); if (p && pos) { p.textContent = sum(result()); p.className = 'pl ' + (result() >= 0 ? 'up' : 'down') }
    const d = box.querySelector('[type=datetime-local]'); if (d && document.activeElement !== d) d.value = stamp(now) }

  // ---- панель ----
  const stamp = s => { const d = new Date(s * 1000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) };
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  function button(title, html, click, cls = '', off = false){ const b = document.createElement('button'); b.innerHTML = html; b.title = title; b.setAttribute('aria-label', title); b.className = cls; b.disabled = off; b.onclick = click; return b }
  const group = (...x) => { const g = document.createElement('div'); g.className = 'g'; g.append(...x); return g };
  const split = () => { const s = document.createElement('span'); s.className = 'bar'; return s };
  function draw(){
    document.body.classList.toggle('sim', S.on);
    box.hidden = !(S.on || S.picking); if (box.hidden) return;
    const date = document.createElement('input'); date.type = 'datetime-local'; date.setAttribute('aria-label', 'Начать с даты'); date.max = stamp(Date.now() / 1000); if (now) date.value = stamp(now);
    date.onchange = () => { const t = new Date(date.value).getTime() / 1000; if (t > 0) begin(t) };
    const pace = document.createElement('select'); pace.setAttribute('aria-label', 'Скорость'); for (const [v, t] of SPEEDS) { const o = document.createElement('option'); o.value = v; o.textContent = t; o.selected = v === speed; pace.append(o) }
    pace.onchange = () => { speed = +pace.value; store.set('speed', speed); pace.blur() };
    const ready = S.on && data, out = button('Выйти из симулятора', svg('M6 6l12 12M18 6L6 18'), exit);
    const start = group(button('Выбрать начало на графике', svg('M6 4v16M10 12h10M16 8l4 4-4 4'), pick, S.picking ? 'on' : ''), date, button('Случайная дата', svg('M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M18 5l2 2-2 2M18 15l2 2-2 2'), random));
    const run = group(button('Свеча назад', svg('M17 6l-8 6 8 6zM6 6v12'), back, '', !ready), button(playing ? 'Пауза' : 'Пуск', svg(playing ? 'M8 5v14M16 5v14' : 'M8 5l11 7-11 7z'), () => playing ? pause() : play(), 'play', !ready), button('Свеча вперёд', svg('M7 6l8 6-8 6zM18 6v12'), () => { pause(); forward() }, '', !ready), pace);
    const trade = group();
    if (pos) { const p = document.createElement('span'); p.className = 'pl'; trade.append(p, button('Закрыть сделку', 'Закрыть', () => close())) }
    else { const q = document.createElement('input'); q.type = 'number'; q.min = 0; q.step = 'any'; q.value = qty; q.setAttribute('aria-label', 'Количество'); q.title = 'Количество: унции или монеты'; q.oninput = () => { const v = parseFloat(q.value); if (v > 0) { qty = v; store.set('simQty', v) } };
      trade.append(button('Открыть шорт', 'Продать', () => deal(-1), 'sell', !ready), q, button('Открыть лонг', 'Купить', () => deal(1), 'buy', !ready)) }
    if (TOUCH) start.append(out);
    const res = document.createElement('span'); res.className = 'sum'; if (deals) res.textContent = `Сделок ${deals}, в плюс ${wins}, итог ${sum(total)}`;
    box.replaceChildren(start, split(), run, split(), trade, res, ...(TOUCH ? [] : [out])); if (ready) profit();
  }
  function exit(){
    unpick(); pause(); close(true); const was = S.on; S.on = false; job++; data = null; n = now = total = deals = wins = 0; box.hidden = true; document.body.classList.remove('sim'); $('replayBtn')?.classList.remove('on'); $('hint').hidden ||= was;
    if (was) connect();
  }
  document.addEventListener('keydown', e => {
    if (e.target.matches?.('input, select') || !(S.on || S.picking)) return;
    if (e.key === 'Escape' && S.picking) { S.on ? (unpick(), draw()) : exit(); return }
    if (!S.on) return;
    if (e.code === 'Space') { e.preventDefault(); e.target.blur?.(); playing ? pause() : play() }
    if (e.key === 'ArrowRight') { pause(); forward() } if (e.key === 'ArrowLeft') back();
  });
  return Object.assign(S, {open, exit,
    async reload(){                           // сменили таймфрейм или инструмент: остаться в том же моменте
      const t = now; pause(); job++; data = null; if (pos && pos.symbol !== symbol) close(true); if (!t) return;
      try { await load(t); if (pos) pos.n = 0; draw() } catch (e) { fail(e); draw() }
    }});
})();
