delete process.env.DATABASE_URL; delete process.env.GEMINI_API_KEY;
Object.assign(process.env, {ADMIN_EMAIL:'admin@test.com', ADMIN_PASSWORD:'admin-pass-123'});
const test = require('node:test'), assert = require('node:assert');
const {start} = require('../server');
const createCommentator = require('../server/commentary');

test('ask answers from stored balls and refuses the rest', async () => {
  const s = await start({port:0, tick:100000});
  const post = async (path, body, token) => (await fetch(`http://localhost:${s.port}/api/${path}`, {method:'POST',
    headers:{'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token})}, body:JSON.stringify(body)})).json();
  try {
    const {token} = await post('auth/login', {email:'admin@test.com', password:'admin-pass-123'});
    const runs = {};
    for (let i = 0; i < 12; i++) { const {ball} = await post('matches/demo/simulate', {}, token); runs[ball.batter] = (runs[ball.batter] || 0) + (ball.extra ? 0 : ball.runs); }
    const ask = async question => (await post('matches/demo/ask', {question}, token)).answer;
    assert.match(await ask('Who is the top scorer?'), new RegExp(`with ${Math.max(...Object.values(runs))}\\.`));
    assert.match(await ask('Who will win?'), /can't answer/);
    assert.match(await ask('What is the weather?'), /can't answer/);
  } finally { s.close(); }
});

test('AI lines are stored, and lines with invented numbers are dropped', async () => {
  const sent = [], balls = [{seq:1}, {seq:2}];
  const c = createCommentator({store:{setCommentary:async () => {}}, broadcast:m => sent.push(m), watched:() => true, enabled:() => true,
    make:async () => ({lines:[{seq:1, line:'Cracked away!'}, {seq:2, line:'That brings up 50!'}]})});
  balls.forEach(c.push); await c.flush(); c.stop();
  assert.deepStrictEqual(sent.map(m => m.ballSeq), [1]);
  assert.strictEqual(balls[1].commentary, undefined);
});
