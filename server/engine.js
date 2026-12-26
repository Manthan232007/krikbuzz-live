// Pure match engine: the scorecard is a fold over deliveries.
const BATTERS = ['Arjun','Dev','Kabir','Rohan','Ishaan','Vivaan','Neel','Aarav','Yash','Om','Zayn'];
const BOWLERS = ['Sameer','Harsh','Nikhil','Tariq','Ravi'];
const TEXT = {0:'No run.',1:'A single.',2:'Two runs.',3:'Three runs.',4:'Four!',6:'Six!',wd:'Wide.',
  bowled:'Bowled!',caught:'Caught!',stumped:'Stumped!',runout:'Run out!'};
const newInnings = (innings = 1) => ({innings, runs:0, wickets:0, legal:0, s:0, n:1, next:2, bat:{}, bowl:{}, over:[], overRuns:0});
const finished = m => m.wickets >= 10 || m.legal >= 120;

function randomDelivery(rng = Math.random) {
  const p = [0,0,0,1,1,1,1,2,2,3,4,4,6,'W','wd'][Math.floor(rng()*15)];
  if (p === 'W') return {runs:0, wicket:['bowled','caught','stumped','runout'][Math.floor(rng()*4)], extra:null};
  if (p === 'wd') return {runs:1, wicket:false, extra:'wd'};
  return {runs:p, wicket:false, extra:null};
}

function apply(prev, d) {
  const m = finished(prev) ? newInnings(prev.innings + 1) : structuredClone(prev);
  if (m.legal % 6 === 0 && m.over.length && m.over.at(-1) !== 'Wd') { m.over = []; m.overRuns = 0; }
  const over = Math.floor(m.legal/6) + 1;
  const bowler = BOWLERS[(over-1) % 5];
  const fig = m.bowl[bowler] ??= {runs:0, wickets:0};
  const batter = BATTERS[m.s];
  m.runs += d.runs; m.overRuns += d.runs; fig.runs += d.runs;
  if (!d.extra) { m.legal++; m.bat[batter] = (m.bat[batter] || 0) + d.runs; }
  m.over.push(d.wicket ? 'W' : d.extra ? 'Wd' : d.runs);
  if (d.wicket) {
    m.wickets++;
    if (d.wicket === 'runout') m.n = m.next++; else { m.s = m.next++; fig.wickets++; }
  } else if (!d.extra && d.runs % 2) [m.s, m.n] = [m.n, m.s];
  const ball = m.legal - (over-1)*6;
  if (!d.extra && m.legal % 6 === 0) [m.s, m.n] = [m.n, m.s];
  const who = i => ({name: BATTERS[i] ?? null, runs: m.bat[BATTERS[i]] || 0});
  const top = Object.entries(m.bat).sort((a,b) => b[1]-a[1])[0];
  const event = {innings:m.innings, over, ball, ...d, batter, bowler,
    text: TEXT[d.wicket || d.extra || d.runs],
    state: {runs:m.runs, wickets:m.wickets, legal:m.legal, over:[...m.over], overRuns:m.overRuns,
      striker:who(m.s), nonStriker:who(m.n), bowler:{name:bowler, ...fig},
      top: top ? {name:top[0], runs:top[1]} : null}};
  return {match:m, event};
}
module.exports = {newInnings, apply, randomDelivery};
