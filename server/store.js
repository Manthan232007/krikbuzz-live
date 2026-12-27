// Postgres when DATABASE_URL is set; memory only otherwise (local development and tests).
module.exports = async function createStore(url = process.env.DATABASE_URL) {
  if (!url) {
    const users = new Map();
    return {recent: async () => [], range: async () => [], save: async () => {},
      findUser: async email => users.get(email),
      createUser: async u => { if (users.has(u.email)) return null; const row = {id:users.size+1, ...u}; users.set(u.email, row); return row; },
      saveAdmin: async u => { users.set(u.email, {id:users.get(u.email)?.id ?? users.size+1, ...u}); }};
  }
  const {Pool} = require('pg');
  const db = new Pool({connectionString:url});
  db.on('error', e => console.error('database connection:', e.message));
  await db.query('CREATE TABLE IF NOT EXISTS balls (match_id text, seq int, data jsonb NOT NULL, PRIMARY KEY (match_id, seq))');
  await db.query('CREATE TABLE IF NOT EXISTS users (id serial PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, hash text NOT NULL, role text NOT NULL)');
  const rows = async (sql, args) => (await db.query(sql, args)).rows;
  const insert = 'INSERT INTO users (email,name,hash,role) VALUES ($1,$2,$3,$4) ON CONFLICT (email) ';
  const vals = u => [u.email, u.name, u.hash, u.role];
  return {
    recent: async n => (await rows("SELECT data FROM balls WHERE match_id='demo' ORDER BY seq DESC LIMIT $1", [n])).map(r => r.data).reverse(),
    range: async (since, n = null) => (await rows("SELECT data FROM balls WHERE match_id='demo' AND seq > $1 ORDER BY seq LIMIT $2", [since, n])).map(r => r.data),
    save: async b => { await db.query('INSERT INTO balls VALUES ($1,$2,$3)', [b.matchId, b.seq, b]); },
    findUser: async email => (await rows('SELECT * FROM users WHERE email=$1', [email]))[0],
    createUser: async u => (await rows(insert + 'DO NOTHING RETURNING *', vals(u)))[0] ?? null,
    saveAdmin: async u => { await db.query(insert + 'DO UPDATE SET hash=$3, role=$4', vals(u)); },
  };
};
