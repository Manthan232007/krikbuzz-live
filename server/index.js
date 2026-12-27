const http = require('http'), path = require('path');
const express = require('express'), {WebSocketServer} = require('ws');
const {newInnings, apply, randomDelivery} = require('./engine');
const createStore = require('./store');
const setupAuth = require('./auth');
const setupChat = require('./chat');
const setupAsk = require('./ask');
const createCommentator = require('./commentary');
const setupPredictions = require('./predictions');
const CACHE = Number(process.env.CACHE_BALLS) || 2000;   // recent balls kept in memory

async function start({port = process.env.PORT || 3000, tick = Number(process.env.TICK_MS) || 2500} = {}) {
  const store = await createStore();
  const balls = await store.recent(CACHE);
  // Rebuild the current innings from stored balls after a restart.
  const innings = balls.at(-1)?.innings ?? 1;
  let match = balls.filter(b => b.innings === innings).reduce((m, b) => apply(m, b.delivery).match, newInnings(innings));
  const after = seq => balls.filter(b => b.seq > seq);
  const parseSeq = v => /^\d+$/.test(v) ? Number(v) : null;

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit:'10kb'}));
  app.use(express.static(path.join(__dirname, '../public')));
  const {requireAuth, requireAdmin} = await setupAuth(app, store);
  const score = setupPredictions(app, {store, requireAuth, latest:() => balls.at(-1)});
  for (const b of balls.slice(-50)) await score(b);   // finish any scoring cut off by a restart
  const broadcast = data => { const msg = JSON.stringify(data);
    for (const ws of wss.clients) if (ws.ready && ws.readyState === 1) ws.send(msg); };
  setupChat(app, {store, requireAuth, broadcast});
  setupAsk(app, {requireAuth, balls:() => balls});
  const commentator = createCommentator({store, broadcast, watched:() => wss.clients.size > 0});
  app.get('/api/health', (req, res) => res.json({status:'ok'}));
  app.get('/api/matches', (req, res) => res.json({matches:[{id:'demo', name:'Krikbuzz demo match', status:'live', nextOver:setupPredictions.nextOver(balls.at(-1)),
    lastSeq: balls.at(-1)?.seq ?? 0, state: balls.at(-1)?.state ?? null}]}));
  app.get('/api/matches/:id/balls', async (req, res) => {
    if (req.params.id !== 'demo') return res.status(404).json({error:'Match not found'});
    const since = parseSeq(req.query.since ?? '0');
    if (since === null) return res.status(400).json({error:'since must be a whole number'});
    try { res.json({balls: since + 1 < (balls[0]?.seq ?? 1) ? await store.range(since) : after(since)}); }
    catch { res.status(500).json({error:'Server error'}); }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({server, path:'/ws', maxPayload:1024});
  wss.on('connection', async (ws, req) => {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('matchId') !== 'demo') return ws.close(1008, 'unknown match');
    ws.alive = true; ws.on('pong', () => ws.alive = true); ws.on('error', () => ws.terminate());
    // Replay runs in one synchronous step, so no live ball can slip in between.
    const since = parseSeq(q.get('since'));
    if (since !== null) {
      let sent = since;
      try {   // older than memory: page through the database first
        while (balls.length && sent + 1 < balls[0].seq && ws.readyState === 1) {
          const page = await store.range(sent, 500);
          if (!page.length) break;
          for (const b of page) ws.send(JSON.stringify(b));
          sent = page.at(-1).seq;
        }
      } catch { return ws.terminate(); }
      for (const b of after(sent)) ws.send(JSON.stringify(b));   // no await from here to ready
    }
    ws.ready = true;
  });

  function publish(ball) {
    balls.push(ball);
    if (balls.length > CACHE) balls.shift();
    const msg = JSON.stringify(ball);
    for (const ws of wss.clients) {
      if (!ws.ready || ws.readyState !== 1) continue;
      if (ws.bufferedAmount > 8e6) ws.terminate(); else ws.send(msg);  // slow client reconnects and replays
    }
  }

  async function bowlOne() {
    try {
      const delivery = randomDelivery();
      const next = apply(match, delivery);
      const ball = {type:'ball', matchId:'demo', seq:(balls.at(-1)?.seq ?? 0) + 1, ts:Date.now(), ...next.event, delivery};
      await store.save(ball);          // store first, then publish
      match = next.match; publish(ball); commentator.push(ball);
      try {
        if (await score(ball)) {
          const msg = JSON.stringify({type:'leaderboard', leaderboard:await store.leaderboard()});
          for (const ws of wss.clients) if (ws.ready && ws.readyState === 1) ws.send(msg);
        }
      } catch (e) { console.error('scoring failed:', e.message); }
      return ball;
    } catch (e) {
      if (e.code !== '23505') console.error('ball not saved:', e.message);
      else try {  // another instance saved this seq (e.g. during a redeploy): catch up
        for (const b of await store.range(balls.at(-1)?.seq ?? 0)) { match = apply(match, b.delivery).match; publish(b); }
      } catch (err) { console.error('catch-up failed:', err.message); }
    }
    return null;
  }
  // One ball at a time, shared by the timer and the admin route.
  let queue = Promise.resolve(), waiting = 0;
  const bowl = () => { waiting++; return queue = queue.then(bowlOne).finally(() => waiting--); };
  const timer = setInterval(() => { if (!waiting) bowl(); }, tick);
  app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
    if (req.params.id !== 'demo') return res.status(404).json({error:'Match not found'});
    const ball = await bowl();
    ball ? res.json({ball}) : res.status(503).json({error:'Try again'});
  });

  // Always answer in JSON, including malformed request bodies.
  app.use((err, req, res, next) => res.status(err.status || 500).json({error: err.status ? 'Bad request' : 'Server error'}));

  const beat = setInterval(() => wss.clients.forEach(ws => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false; ws.ping();
  }), 30000);

  await new Promise(r => server.listen(port, r));
  return {port: server.address().port, close: () => { commentator.stop(); clearInterval(timer); clearInterval(beat); wss.clients.forEach(w => w.terminate()); server.close(); }};
}
module.exports = {start};
if (require.main === module) start().then(s => console.log(`http://localhost:${s.port}`));
