// Postgres when DATABASE_URL is set; memory only otherwise (local development).
module.exports = async function createStore(url = process.env.DATABASE_URL) {
  if (!url) return {load: async () => [], save: async () => {}};
  const {Pool} = require('pg');
  const db = new Pool({connectionString:url});
  db.on('error', e => console.error('database connection:', e.message));
  await db.query('CREATE TABLE IF NOT EXISTS balls (match_id text, seq int, data jsonb NOT NULL, PRIMARY KEY (match_id, seq))');
  return {
    load: async (since = 0) => (await db.query("SELECT data FROM balls WHERE match_id='demo' AND seq > $1 ORDER BY seq", [since])).rows.map(r => r.data),
    save: async b => { await db.query('INSERT INTO balls VALUES ($1,$2,$3)', [b.matchId, b.seq, b]); },
  };
};
