// Usage: node live-check.js https://your-app.onrender.com
const WebSocket = require('ws');
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const url = base.replace(/^http/, 'ws') + '/ws?matchId=demo';
const wait = ms => new Promise(r => setTimeout(r, ms));
const connect = (query, onBall) => new Promise((res, rej) => {
  const ws = new WebSocket(url + query);
  ws.on('message', m => { const d = JSON.parse(m); if (d.type === 'ball') onBall(d.seq); });
  ws.on('open', () => res(ws)).on('error', rej);
});
(async () => {
  console.log('health:', await (await fetch(base + '/api/health')).json());
  const seen = new Map();
  const clients = await Promise.all(Array.from({length:50}, () => connect('', seq => {
    const e = seen.get(seq) || {count:0, first:Date.now()};
    e.count++; e.last = Date.now(); seen.set(seq, e);
  })));
  await wait(20000);
  clients.forEach(c => c.close());
  const full = [...seen.entries()].sort((a,b) => a[0]-b[0]).slice(1,-1);  // skip partial first and last
  console.log('balls checked:', full.length);
  console.log('every client got every ball:', full.length > 0 && full.every(([,e]) => e.count === 50));
  console.log('worst gap between first and last client (ms):', Math.max(...full.map(([,e]) => e.last - e.first)));

  const from = Math.max(...seen.keys());
  await wait(8000);                       // stay offline and miss some balls
  const got = [];
  const ws = await connect('&since=' + from, seq => got.push(seq));
  await wait(6000); ws.close();
  console.log('replay complete and in order:', got.length > 2 && got.every((s,i) => s === from + i + 1));
  process.exit(0);
})().catch(e => { console.error('check failed:', e.message); process.exit(1); });
