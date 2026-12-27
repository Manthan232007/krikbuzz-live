const BUCKETS = ['0-5', '6-10', '11+'];
const bucketOf = runs => runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
// The only over open for predictions is the one that has not started yet.
const nextOver = b => !b ? {innings:1, over:1}
  : b.over >= 20 || b.state.wickets >= 10 ? {innings:b.innings+1, over:1} : {innings:b.innings, over:b.over+1};
const endsOver = b => b.state.wickets >= 10 || (!b.extra && b.state.legal % 6 === 0);

module.exports = function setupPredictions(app, {store, requireAuth, latest}) {
  const safe = fn => async (req, res) => {
    if (req.params.id !== 'demo') return res.status(404).json({error:'Match not found'});
    try { await fn(req, res); } catch (e) { console.error(e.message); res.status(500).json({error:'Server error'}); }
  };
  app.post('/api/matches/:id/predictions', requireAuth, safe(async (req, res) => {
    const {innings, over, bucket} = req.body ?? {}, i = BUCKETS.indexOf(bucket);
    if (!Number.isInteger(innings) || !Number.isInteger(over) || i < 0)
      return res.status(400).json({error:'Send innings, over and a bucket of 0-5, 6-10 or 11+'});
    const next = nextOver(latest());          // the server decides what is locked
    if (innings !== next.innings || over !== next.over) return res.status(409).json({error:'That over is locked or not open yet', next});
    if (!await store.addPrediction({userId:req.user.sub, innings, over, bucket:i})) return res.status(409).json({error:'You already predicted this over'});
    res.json({prediction:{innings, over, bucket}});
  }));
  app.get('/api/matches/:id/predictions/mine', requireAuth, safe(async (req, res) =>
    res.json({predictions:(await store.mine(req.user.sub)).map(p => ({...p, bucket:BUCKETS[p.bucket]}))})));
  app.get('/api/matches/:id/leaderboard', safe(async (req, res) => res.json({leaderboard:await store.leaderboard()})));

  // Safe to repeat: only unscored predictions change.
  return async ball => endsOver(ball) ? store.score(ball.innings, ball.over, bucketOf(ball.state.overRuns)) : 0;
};
module.exports.nextOver = nextOver;
module.exports.bucketOf = bucketOf;
