delete process.env.DATABASE_URL; delete process.env.GEMINI_API_KEY;
Object.assign(process.env, {ADMIN_EMAIL:'admin@test.com', ADMIN_PASSWORD:'admin-pass-123'});
const test = require('node:test'), assert = require('node:assert');
const WebSocket = require('ws');
const {start} = require('../server');

test('every route in the required contract', async () => {
  const s = await start({port:0, tick:100000});
  const base = `http://localhost:${s.port}/api/`;
  let token;
  const call = async (path, body) => {
    const r = await fetch(base + path, {method:body === undefined ? 'GET' : 'POST',
      headers:{'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token})},
      body:typeof body === 'string' ? body : body && JSON.stringify(body)});
    return {status:r.status, body:await r.json()};
  };
  try {
    assert.strictEqual((await call('health')).body.status, 'ok');
    assert.strictEqual((await call('matches/demo/predictions', {})).status, 401);
    const user = {email:'r@test.com', password:'password123', name:'Ria'};
    assert.ok((await call('auth/signup', user)).body.token);
    assert.strictEqual((await call('auth/login', '{broken')).status, 400);
    token = (await call('auth/login', {email:'admin@test.com', password:'admin-pass-123'})).body.token;
    assert.strictEqual((await call('matches')).body.matches[0].id, 'demo');

    const ws = new WebSocket(`ws://localhost:${s.port}/ws?matchId=demo`);
    await new Promise(r => ws.on('open', r));
    const live = new Promise(r => ws.once('message', m => r(JSON.parse(m))));
    assert.strictEqual((await call('matches/demo/simulate', {})).status, 200);
    const ball = await live;
    assert.deepStrictEqual([ball.type, ball.seq], ['ball', 1]);
    ws.close();

    assert.strictEqual((await call('matches/demo/balls?since=0')).body.balls.length, 1);
    assert.strictEqual((await call('matches/demo/predictions', {innings:1, over:2, bucket:'0-5'})).status, 200);
    assert.ok(Array.isArray((await call('matches/demo/leaderboard')).body.leaderboard));
    assert.strictEqual((await call('matches/demo/chat', {text:'Good ball'})).status, 200);
    assert.ok((await call('matches/demo/ask', {question:'What is the score?'})).body.answer);
    assert.strictEqual((await call('matches/nope/balls')).status, 404);
  } finally { s.close(); }
});
