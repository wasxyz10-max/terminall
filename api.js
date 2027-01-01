// Телефонная версия: данные напрямую с Binance, рисунки хранятся в самом телефоне
const SAVED = (() => { try { return JSON.parse(localStorage.getItem('terminal')) || {} } catch { return {} } })();
if (!('hidden' in SAVED)) SAVED.hidden = ['Объём', 'Большая вверх', 'Большая вниз'];
try { localStorage.setItem('moved', '1') } catch {}
const api = (() => {
  const REST = window.BINANCE_REST || 'https://fapi.binance.com', WS = window.BINANCE_WS || 'wss://fstream.binance.com/market';
  const SYMBOLS = {XAUUSDT:'Золото', XAGUSDT:'Серебро', BTCUSDT:'Биткоин'};
  const INTERVALS = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'];
  const BIG = 2.5, AVG = 20;                         // «большая» свеча: во столько раз больше средней за 20 свечей
  async function get(path){
    const r = await fetch(REST + '/fapi/v1/' + path, {cache:'no-store'});
    if (!r.ok) throw Object.assign(new Error(r.status), {code:r.status}); return r.json();
  }
  const load = async (s, i, n, from) => (await get(`klines?symbol=${s}&interval=${i}&limit=${n}` + (from === undefined ? '' : `&startTime=${from * 1000}`))).map(k => [k[0] / 1000, +k[1], +k[2], +k[3], +k[4], +k[5]]);
  function signals(rows){
    const out = []; let sum = 0;
    rows.forEach((r, i) => { const size = r[2] - r[3];
      if (i >= AVG) { const avg = sum / AVG; if (avg > 0 && size > avg * BIG && r[4] !== r[1]) { const up = r[4] > r[1]; out.push({name: up ? 'Большая вверх' : 'Большая вниз', color: up ? '#26a69a' : '#ef5350', side: up ? 'up' : 'down', time:r[0]}) }
        sum -= rows[i - AVG][2] - rows[i - AVG][3] }
      sum += size }); return out }
  const merge = (rows, r) => { const t = rows.at(-1)?.[0]; if (t === r[0]) rows[rows.length - 1] = r; else if (!(r[0] < t)) rows.push(r) };

  function feed(symbol, interval, onData){
    let rows = [], ws = null, alive = true, last = 0, sent = 0, later = 0, run = 0;
    const push = (type, status) => { sent = Date.now(); onData({type, status, rows: type === 'full' ? rows.slice() : rows.slice(-2), lines:[], signals:signals(rows), errors:[], names:['Большая вверх', 'Большая вниз']}) };
    async function open(){
      const id = ++run, mine = () => alive && id === run;
      clearTimeout(later); if (ws) { ws.onmessage = ws.onclose = null; ws.close(); ws = null }
      try {
        const got = await load(symbol, interval, 1000); if (!mine()) return;
        rows = got; last = Date.now(); push('full', 'live');
        ws = new WebSocket(`${WS}/ws/${symbol.toLowerCase()}@kline_${interval}`);
        ws.onmessage = e => { const k = JSON.parse(e.data).k; if (!k || !mine()) return; last = Date.now();
          merge(rows, [k.t / 1000, +k.o, +k.h, +k.l, +k.c, +k.v]); if (last - sent > 240) push('tick', 'live') };
        ws.onclose = () => { if (mine()) poll(id, 15) };
      } catch (e) {
        if (!mine()) return;
        const text = {418:'Binance временно заблокировал IP', 429:'Слишком много запросов', 451:'Binance недоступен из этой страны'}[e.code] || (navigator.onLine ? 'Нет связи с Binance' : 'Нет интернета');
        onData({type:'error', text}); later = setTimeout(open, e.code ? 60000 : 4000);
      }
    }
    async function poll(id, left){                   // поток оборвался: обычные запросы раз в 3 секунды, потом снова поток
      if (!alive || id !== run) return;
      if (!left || document.hidden) return open();
      try { for (const r of await load(symbol, interval, 3)) merge(rows, r); if (!alive || id !== run) return; last = Date.now(); push('tick', 'poll') } catch { return open() }
      later = setTimeout(() => poll(id, left - 1), 3000);
    }
    const wake = () => { if (!document.hidden && alive && Date.now() - last > 4000) open() };     // приложение снова на экране
    const watch = setInterval(() => { if (!document.hidden && ws && Date.now() - last > 20000) open() }, 5000);
    document.addEventListener('visibilitychange', wake); addEventListener('online', open); open();
    return {close(){ alive = false; clearTimeout(later); clearInterval(watch); document.removeEventListener('visibilitychange', wake); removeEventListener('online', open); if (ws) { ws.onmessage = ws.onclose = null; ws.close() } }};
  }
  return {feed,
    async history(symbol, interval, start){ const rows = await load(symbol, interval, 1500, start); return {rows, lines:[], signals:signals(rows), names:['Большая вверх', 'Большая вниз']} },
    config: async () => ({symbols:SYMBOLS, intervals:INTERVALS}),
    async quotes(){
      if (document.hidden) return {};
      return Object.fromEntries(await Promise.all(Object.keys(SYMBOLS).map(async s => { try { const d = await get('ticker/24hr?symbol=' + s); return [s, {last:+d.lastPrice, pct:+d.priceChangePercent, high:+d.highPrice, low:+d.lowPrice, volume:+d.volume}] } catch { return [s, null] } })));
    },
    async save(){ localStorage.setItem('terminal', JSON.stringify(SAVED)) }};
})();
