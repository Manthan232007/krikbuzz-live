const bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken'), crypto = require('crypto');

module.exports = async function setupAuth(app, store) {
  if (process.env.DATABASE_URL && !process.env.JWT_SECRET) throw new Error('Set JWT_SECRET');
  const secret = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
  const {ADMIN_EMAIL, ADMIN_PASSWORD} = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) await store.saveAdmin({email:ADMIN_EMAIL.trim().toLowerCase(), name:'Admin',
    hash:await bcrypt.hash(ADMIN_PASSWORD, 10), role:'admin'});

  const reply = (res, u) => res.json({token:jwt.sign({sub:u.id, role:u.role}, secret, {expiresIn:'12h'}),
    user:{id:u.id, email:u.email, name:u.name, role:u.role}});
  const safe = fn => (req, res) => fn(req, res).catch(e => { console.error(e.message); res.status(500).json({error:'Server error'}); });
  const fails = new Map();   // failed logins per address and email

  app.post('/api/auth/signup', safe(async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase(), name = String(req.body?.name ?? '').trim(), password = String(req.body?.password ?? '');
    if (!/^\S+@\S+\.\S+$/.test(email) || !name || name.length > 40 || password.length < 8 || password.length > 72)
      return res.status(400).json({error:'Enter a valid email, a name and a password of 8 to 72 characters'});
    // role is fixed here; anything sent by the browser is ignored
    const user = await store.createUser({email, name, hash:await bcrypt.hash(password, 10), role:'fan'});
    if (!user) return res.status(409).json({error:'That email is already registered'});
    reply(res, user);
  }));

  app.post('/api/auth/login', safe(async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase(), key = req.ip + email, now = Date.now();
    const recent = (fails.get(key) || []).filter(t => now - t < 600000);
    if (recent.length >= 10) return res.status(429).json({error:'Too many attempts. Try again in 10 minutes'});
    const user = await store.findUser(email);
    if (!user || !await bcrypt.compare(String(req.body?.password ?? ''), user.hash)) {
      fails.set(key, [...recent, now]);
      return res.status(401).json({error:'Wrong email or password'});
    }
    fails.delete(key); reply(res, user);
  }));

  const requireAuth = (req, res, next) => {
    try { req.user = jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), secret, {algorithms:['HS256']}); next(); }
    catch { res.status(401).json({error:'Log in first'}); }
  };
  const requireAdmin = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({error:'Admins only'});
  return {requireAuth, requireAdmin};
};
