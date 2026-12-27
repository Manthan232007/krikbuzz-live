const test = require('node:test'), assert = require('node:assert');
delete process.env.DATABASE_URL;   // tests never touch a real database
const WebSocket = require('ws');
const {start} = require('../server');
const {newInnings, apply} = require('../server/engine');

test('wides add a run but not a ball', () => {
  const {match} = apply(newInnings(), {runs:1, wicket:false, extra:'wd'});
  assert.deepStrictEqual([match.runs, match.legal], [1, 0]);
});

test('health, balls since and ordered WebSocket replay', async () => {
  const s = await start({port:0, tick:30});
  const base = `http://localhost:${s.port}`;
  try {
    assert.deepStrictEqual(await (await fetch(base + '/api/health')).json(), {status:'ok'});
    await new Promise(r => setTimeout(r, 200));
    const {balls} = await (await fetch(base + '/api/matches/demo/balls?since=2')).json();
    assert.strictEqual(balls[0].seq, 3);
    const seqs = await new Promise((res, rej) => {
      const got = [], ws = new WebSocket(`ws://localhost:${s.port}/ws?matchId=demo&since=1`);
      ws.on('error', rej);
      ws.on('message', m => { got.push(JSON.parse(m).seq); if (got.length === 10) { ws.close(); res(got); } });
    });
    assert.deepStrictEqual(seqs, [2,3,4,5,6,7,8,9,10,11]);
  } finally { s.close(); }
});
