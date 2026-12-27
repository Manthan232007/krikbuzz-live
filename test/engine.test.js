const test = require('node:test'), assert = require('node:assert');
const {newInnings, apply} = require('../server/engine');
const run = (m, runs, wicket = false) => apply(m, {runs, wicket, extra:null}).match;

test('strike changes on odd runs and at the end of an over', () => {
  let m = run(newInnings(), 1);
  assert.strictEqual(m.s, 1);
  for (let i = 0; i < 5; i++) m = run(m, 0);
  assert.deepStrictEqual([m.legal, m.s], [6, 0]);
});

test('ten wickets end the innings', () => {
  let m = newInnings();
  for (let i = 0; i < 10; i++) m = run(m, 0, 'bowled');
  assert.strictEqual(m.wickets, 10);
  assert.deepStrictEqual([run(m, 4).innings, run(m, 4).runs], [2, 4]);
});
