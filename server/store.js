// Postgres when DATABASE_URL is set; memory only otherwise (local development and tests).
module.exports = async function createStore(url = process.env.DATABASE_URL) {
  if (!url) {
    const users = new Map(), preds = [], chat = [];
    const points = d => d === 0 ? 10 : d === 1 ? 3 : 0;
    return {recent: async () => [], setCommentary: async () => {},
      userById: async id => [...users.values()].find(u => u.id === id),
      addChat: async ({userId, ...m}) => { const row = {id:(chat.at(-1)?.id ?? 0) + 1, ...m}; chat.push(row); if (chat.length > 50) chat.shift(); return row; },
      recentChat: async () => [...chat],
      addPrediction: async p => !preds.some(x => x.userId === p.userId && x.innings === p.innings && x.over === p.over) && !!preds.push({...p, points:null}),
      score: async (innings, over, bucket) => preds.filter(p => p.innings === innings && p.over === over && p.points === null)
        .map(p => p.points = points(Math.abs(p.bucket - bucket))).length,
      mine: async id => preds.filter(p => p.userId === id).slice(-5).reverse().map(({userId, ...p}) => p),
      leaderboard: async () => [...users.values()].map(u => ({u, done:preds.filter(p => p.userId === u.id && p.points !== null)}))
        .filter(x => x.done.length).map(x => ({userId:x.u.id, name:x.u.name, points:x.done.reduce((n, p) => n + p.points, 0)}))
        .sort((a, b) => b.points - a.points || a.userId - b.userId).slice(0, 20).map((r, i) => ({rank:i+1, ...r})), range: async () => [], save: async () => {},
      findUser: async email => users.get(email),
      createUser: async u => { if (users.has(u.email)) return null; const row = {id:users.size+1, ...u}; users.set(u.email, row); return row; },
      saveAdmin: async u => { users.set(u.email, {id:users.get(u.email)?.id ?? users.size+1, ...u}); }};
  }
  const {Pool} = require('pg');
  const db = new Pool({connectionString:url});
  db.on('error', e => console.error('database connection:', e.message));
  await db.query('CREATE TABLE IF NOT EXISTS balls (match_id text, seq int, data jsonb NOT NULL, PRIMARY KEY (match_id, seq))');
  await db.query('CREATE TABLE IF NOT EXISTS users (id serial PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, hash text NOT NULL, role text NOT NULL)');
  await db.query('CREATE TABLE IF NOT EXISTS predictions (user_id int REFERENCES users(id), innings int, over_no int, bucket smallint NOT NULL, points int, PRIMARY KEY (user_id, innings, over_no))');
  await db.query('CREATE TABLE IF NOT EXISTS chat (id serial PRIMARY KEY, user_id int REFERENCES users(id), name text NOT NULL, text text NOT NULL, ts bigint NOT NULL)');
  const rows = async (sql, args) => (await db.query(sql, args)).rows;
  const insert = 'INSERT INTO users (email,name,hash,role) VALUES ($1,$2,$3,$4) ON CONFLICT (email) ';
  const vals = u => [u.email, u.name, u.hash, u.role];
  return {
    recent: async n => (await rows("SELECT data FROM balls WHERE match_id='demo' ORDER BY seq DESC LIMIT $1", [n])).map(r => r.data).reverse(),
    range: async (since, n = null) => (await rows("SELECT data FROM balls WHERE match_id='demo' AND seq > $1 ORDER BY seq LIMIT $2", [since, n])).map(r => r.data),
    save: async b => { await db.query('INSERT INTO balls VALUES ($1,$2,$3)', [b.matchId, b.seq, b]); },
    addPrediction: async p => (await db.query('INSERT INTO predictions (user_id,innings,over_no,bucket) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [p.userId, p.innings, p.over, p.bucket])).rowCount === 1,
    score: async (innings, over, bucket) => (await db.query('UPDATE predictions SET points = CASE abs(bucket - $3::int) WHEN 0 THEN 10 WHEN 1 THEN 3 ELSE 0 END WHERE innings=$1 AND over_no=$2 AND points IS NULL', [innings, over, bucket])).rowCount,
    mine: async id => rows('SELECT innings, over_no AS over, bucket, points FROM predictions WHERE user_id=$1 ORDER BY innings DESC, over_no DESC LIMIT 5', [id]),
    leaderboard: async () => (await rows('SELECT u.id AS "userId", u.name, SUM(p.points)::int AS points FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.points IS NOT NULL GROUP BY u.id ORDER BY points DESC, u.id LIMIT 20', [])).map((r, i) => ({rank:i+1, ...r})),
    setCommentary: async (seq, line) => { await db.query("UPDATE balls SET data = jsonb_set(data, '{commentary}', to_jsonb($2::text)) WHERE match_id='demo' AND seq=$1", [seq, line]); },
    userById: async id => (await rows('SELECT * FROM users WHERE id=$1', [id]))[0],
    addChat: async m => ({id:(await rows('INSERT INTO chat (user_id,name,text,ts) VALUES ($1,$2,$3,$4) RETURNING id', [m.userId, m.name, m.text, m.ts]))[0].id, name:m.name, text:m.text, ts:m.ts}),
    recentChat: async () => (await rows('SELECT id, name, text, ts::float8 AS ts FROM chat ORDER BY id DESC LIMIT 50', [])).reverse(),
    findUser: async email => (await rows('SELECT * FROM users WHERE email=$1', [email]))[0],
    createUser: async u => (await rows(insert + 'DO NOTHING RETURNING *', vals(u)))[0] ?? null,
    saveAdmin: async u => { await db.query(insert + 'DO UPDATE SET hash=$3, role=$4', vals(u)); },
  };
};
