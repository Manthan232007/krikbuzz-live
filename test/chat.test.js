delete process.env.DATABASE_URL; delete process.env.GEMINI_API_KEY;
const test = require('node:test'), assert = require('node:assert');
const WebSocket = require('ws');
const {start} = require('../server');
const isAbusive = require('../server/moderate');

test('chat is broadcast, moderated and rate limited', async () => {
  const s = await start({port:0, tick:100000});
  const base = `http://localhost:${s.port}/api/`;
  const post = (path, body, token) => fetch(base + path, {method:'POST',
    headers:{'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token})}, body:JSON.stringify(body)});
  try {
    const {token} = await (await post('auth/signup', {email:'c@test.com', password:'password123', name:'Chet'})).json();
    const say = text => post('matches/demo/chat', {text}, token);
    const ws = new WebSocket(`ws://localhost:${s.port}/ws?matchId=demo`);
    await new Promise(r => ws.on('open', r));
    const heard = new Promise(r => ws.on('message', m => r(JSON.parse(m))));
    assert.strictEqual((await say('What a shot')).status, 200);
    assert.strictEqual((await heard).message.text, 'What a shot');
    assert.strictEqual((await say('you idiot')).status, 422);
    for (let i = 0; i < 3; i++) assert.strictEqual((await say('go ' + i)).status, 200);
    assert.strictEqual((await say('one too many')).status, 429);
    ws.close();
  } finally { s.close(); }
});

test('the AI verdict blocks a message, and failure is not treated as clean', async () => {
  process.env.GEMINI_API_KEY = 'fake';
  const reply = async () => ({ok:true, json:async () => ({candidates:[{content:{parts:[{text:'{"abusive":true}'}]}}]})});
  assert.strictEqual(await isAbusive('nobody likes you, loser', reply), true);
  await assert.rejects(isAbusive('hello', async () => ({ok:false, status:429})));
  delete process.env.GEMINI_API_KEY;
});
