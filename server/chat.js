const isAbusive = require('./moderate');

module.exports = function setupChat(app, {store, requireAuth, broadcast}) {
  const sent = new Map();   // user id -> send times in the last 10 seconds
  const safe = fn => async (req, res) => {
    if (req.params.id !== 'demo') return res.status(404).json({error:'Match not found'});
    try { await fn(req, res); } catch (e) { console.error('chat:', e.message); res.status(500).json({error:'Server error'}); }
  };
  app.get('/api/matches/:id/chat', safe(async (req, res) => res.json({messages:await store.recentChat()})));
  app.post('/api/matches/:id/chat', requireAuth, safe(async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 200) return res.status(400).json({error:'Message must be 1 to 200 characters'});
    const now = Date.now(), recent = (sent.get(req.user.sub) || []).filter(t => now - t < 10000);
    if (recent.length >= 5) return res.set('Retry-After', '10').status(429).json({error:'Too fast. 5 messages per 10 seconds.'});
    sent.set(req.user.sub, [...recent, now]);
    let blocked;
    try { blocked = await isAbusive(text); }
    catch (e) { console.error('moderation:', e.message); return res.status(503).json({error:'Moderation is busy. Try again shortly.'}); }
    if (blocked) return res.status(422).json({error:'Message blocked as abusive'});
    const user = await store.userById(req.user.sub);
    if (!user) return res.status(401).json({error:'Log in again'});
    const message = await store.addChat({userId:user.id, name:user.name, text, ts:now});
    broadcast({type:'chat', message});
    res.json({message});
  }));
};
