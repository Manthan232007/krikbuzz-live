const gemini = require('./gemini');
const RULES = 'Write one lively cricket commentary line (under 100 characters) for EACH ball in the JSON. Use only that ball\'s batter, bowler, runs, wicket and extra. ' +
  'No numbers in digits, no scores, totals, milestones or history. Do not guess shot direction. A runout dismisses the non-striker, not the batter. ' +
  'Reply as JSON: {"lines":[{"seq":1,"line":"..."}]}';
const RISKY = /\d|\b(fifty|hundred|century|hat.?trick|record|total)\b/i;   // claims one ball cannot support
const generate = balls => gemini(RULES, JSON.stringify(balls.map(({seq, batter, bowler, runs, wicket, extra}) => ({seq, batter, bowler, runs, wicket, extra}))));

// Balls are published first; AI lines follow in batches, so the live feed never waits.
module.exports = function createCommentator({store, broadcast, watched, make = generate,
    every = Number(process.env.COMMENTARY_MS) || 15000, enabled = () => !!process.env.GEMINI_API_KEY}) {
  let pending = [], busy = false;
  async function flush() {
    if (busy || !pending.length) return;
    busy = true;
    const batch = pending.splice(0);
    try {
      for (const {seq, line} of (await make(batch)).lines) {
        const ball = batch.find(b => b.seq === seq);
        if (!ball || typeof line !== 'string' || line.length > 140 || RISKY.test(line)) continue;  // keep the built-in line
        ball.commentary = line;
        await store.setCommentary(seq, line);
        broadcast({type:'commentary', ballSeq:seq, line});
      }
    } catch (e) { console.error('commentary:', e.message); }
    finally { busy = false; }
  }
  const timer = setInterval(flush, every);
  return {flush, stop:() => clearInterval(timer),
    push:ball => { if (enabled() && watched()) pending = [...pending, ball].slice(-10); }};
};
