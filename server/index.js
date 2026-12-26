const http = require('http'), path = require('path');
const express = require('express'), {WebSocketServer} = require('ws');
const {newInnings, apply, randomDelivery} = require('./engine');
const createStore = require('./store');

async function start({port = process.env.PORT || 3000, tick = Number(process.env.TICK_MS) || 2500} = {}) {
  const store = await createStore();
  const balls = await store.load();
  // Rebuild the current innings from stored balls after a restart.
  const innings = balls.at(-1)?.innings ?? 1;
  let match = balls.filter(b => b.innings === innings).reduce((m, b) => apply(m, b.delivery).match, newInnings(innings));
  const after = seq => balls.filter(b => b.seq > seq);
  const parseSeq = v => /^\d+$/.test(v) ? Number(v) : null;

  const app = express();
  app.use(express.json({limit:'10kb'}));
  app.use(express.static(path.join(__dirname, '../public')));
  app.get('/api/health', (req, res) => res.json({status:'ok'}));
  app.get('/api/matches', (req, res) => res.json({matches:[{id:'demo', name:'Krikbuzz demo match', status:'live',
    lastSeq: balls.at(-1)?.seq ?? 0, state: balls.at(-1)?.state ?? null}]}));
  app.get('/api/matches/:id/balls', (req, res) => {
    if (req.params.id !== 'demo') return res.status(404).json({error:'Match not found'});
    const since = parseSeq(req.query.since ?? '0');
    if (since === null) return res.status(400).json({error:'since must be a whole number'});
    res.json({balls: after(since)});
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({server, path:'/ws', maxPayload:1024});
  wss.on('connection', (ws, req) => {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('matchId') !== 'demo') return ws.close(1008, 'unknown match');
    ws.alive = true; ws.on('pong', () => ws.alive = true); ws.on('error', () => ws.terminate());
    // Replay runs in one synchronous step, so no live ball can slip in between.
    const since = parseSeq(q.get('since'));
    if (since !== null) for (const b of after(since)) ws.send(JSON.stringify(b));
    ws.ready = true;
  });

  function publish(ball) {
    balls.push(ball);
    const msg = JSON.stringify(ball);
    for (const ws of wss.clients) {
      if (!ws.ready || ws.readyState !== 1) continue;
      if (ws.bufferedAmount > 8e6) ws.terminate(); else ws.send(msg);  // slow client reconnects and replays
    }
  }

  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const delivery = randomDelivery();
      const next = apply(match, delivery);
      const ball = {type:'ball', matchId:'demo', seq:(balls.at(-1)?.seq ?? 0) + 1, ts:Date.now(), ...next.event, delivery};
      await store.save(ball);          // store first, then publish
      match = next.match; publish(ball);
    } catch (e) {
      if (e.code !== '23505') console.error('ball not saved:', e.message);
      else try {  // another instance saved this seq (e.g. during a redeploy): catch up
        for (const b of await store.load(balls.at(-1)?.seq ?? 0)) { match = apply(match, b.delivery).match; publish(b); }
      } catch (err) { console.error('catch-up failed:', err.message); }
    }
    finally { busy = false; }
  }, tick);

  const beat = setInterval(() => wss.clients.forEach(ws => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false; ws.ping();
  }), 30000);

  await new Promise(r => server.listen(port, r));
  return {port: server.address().port, close: () => { clearInterval(timer); clearInterval(beat); wss.clients.forEach(w => w.terminate()); server.close(); }};
}
module.exports = {start};
if (require.main === module) start().then(s => console.log(`http://localhost:${s.port}`));
