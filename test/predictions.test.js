delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert');
const {start} = require('../server');
const {bucketOf} = require('../server/predictions');
Object.assign(process.env, {ADMIN_EMAIL:'admin@test.com', ADMIN_PASSWORD:'admin-pass-123'});

test('lock, one prediction per over, scoring and leaderboard', async () => {
  const s = await start({port:0, tick:100000});
  const call = (path, body, token) => fetch(`http://localhost:${s.port}/api/${path}`, {method:body ? 'POST' : 'GET',
    headers:{'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token})}, body:body && JSON.stringify(body)});
  try {
    const fan = await (await call('auth/signup', {email:'p@test.com', password:'password123', name:'Pia'})).json();
    const admin = await (await call('auth/login', {email:'admin@test.com', password:'admin-pass-123'})).json();
    const predict = (over, bucket) => call('matches/demo/predictions', {innings:1, over, bucket}, fan.token);
    assert.strictEqual((await predict(1, '6-10')).status, 200);
    assert.strictEqual((await predict(1, '0-5')).status, 409);    // second try
    assert.strictEqual((await predict(3, '0-5')).status, 409);    // not open yet
    assert.strictEqual((await predict(1, 'lots')).status, 400);
    let ball;
    do ball = (await (await call('matches/demo/simulate', {}, admin.token)).json()).ball;
    while (ball.extra || ball.state.legal % 6);
    assert.strictEqual((await predict(1, '6-10')).status, 409);   // locked
    const {leaderboard} = await (await call('matches/demo/leaderboard')).json();
    const gap = Math.abs(1 - bucketOf(ball.state.overRuns));
    assert.deepStrictEqual([leaderboard[0].name, leaderboard[0].points], ['Pia', [10, 3, 0][gap]]);
  } finally { s.close(); }
});
