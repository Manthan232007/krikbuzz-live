delete process.env.DATABASE_URL;
Object.assign(process.env, {ADMIN_EMAIL:'admin@test.com', ADMIN_PASSWORD:'admin-pass-123'});
const test = require('node:test'), assert = require('node:assert');
const {start} = require('../server');

test('signup, login and roles', async () => {
  const s = await start({port:0, tick:100000});
  const post = (path, body, token) => fetch(`http://localhost:${s.port}/api/${path}`, {method:'POST',
    headers:{'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token})}, body:JSON.stringify(body)});
  try {
    const fan = {email:'fan@test.com', password:'password123', name:'Fan', role:'admin'};
    const made = await (await post('auth/signup', fan)).json();
    assert.strictEqual(made.user.role, 'fan');
    assert.strictEqual((await post('auth/signup', fan)).status, 409);
    assert.strictEqual((await post('auth/login', {...fan, password:'wrong-password'})).status, 401);
    assert.strictEqual((await post('matches/demo/simulate', {})).status, 401);
    assert.strictEqual((await post('matches/demo/simulate', {}, made.token)).status, 403);
    const admin = await (await post('auth/login', {email:'admin@test.com', password:'admin-pass-123'})).json();
    assert.strictEqual((await post('matches/demo/simulate', {}, admin.token)).status, 200);
  } finally { s.close(); }
});
