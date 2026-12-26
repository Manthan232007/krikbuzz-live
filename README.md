# Krikbuzz Live
    npm install
    npm test
    npm start            # http://localhost:3000
Env: `DATABASE_URL` (Postgres; without it balls are lost on restart), `PORT`, `TICK_MS` (default 2500).

Reconnect: the client sends its last `seq`; the server sends every later ball before marking the socket live.

Current limit: one server process, all balls held in memory. Trim or page the history before long-running use; add Redis pub/sub to scale.
Still demo-only in the UI: predictions, leaderboard, chat, ask.
