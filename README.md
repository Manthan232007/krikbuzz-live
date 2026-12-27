# Krikbuzz Live
A real-time cricket match centre with a looping demo match, predictions, fan chat and AI.
Live: https://krikbuzz-live-4sff.onrender.com

## Run
    npm install
    npm test
    npm start          # http://localhost:3000
    node live-check.js <url>   # 50 clients and a reconnect

| Variable | Use |
|---|---|
| DATABASE_URL | Postgres. Without it data is lost on restart |
| JWT_SECRET | Required with a database |
| ADMIN_EMAIL, ADMIN_PASSWORD | Creates the admin account at startup |
| GEMINI_API_KEY, GEMINI_MODEL | Moderation, commentary, question routing |
| PORT, TICK_MS, CACHE_BALLS, COMMENTARY_MS | Optional tuning |

## Design
    simulator -> engine -> Postgres -> WebSocket -> browsers
                                          \-> AI commentary (later, never blocking)

- `server/engine.js` is a pure function: the scorecard is built one delivery at a time.
- Tables: `balls` (match, seq, JSON), `users`, `predictions` (one row per user, innings, over), `chat`.
- Each ball carries the score, so a client can draw the screen from the latest one.

## API
`GET /api/health` · `POST /api/auth/signup|login` · `GET /api/matches` · `GET /api/matches/:id/balls?since=` ·
`POST /api/matches/:id/predictions` · `GET .../leaderboard` · `GET|POST .../chat` · `POST .../ask` ·
`POST .../simulate` (admin) · `WS /ws?matchId=demo&since=`

## Walkthrough
**How does a reconnecting fan get missed balls?** The client sends its last `seq`. The server pages older balls
from Postgres, then sends the newest from memory and marks the socket live with no pause in between,
so nothing is skipped or reordered. The client ignores any `seq` it already has.

**How is the AI stopped from inventing stats?** For questions, the AI only chooses the question type.
The server calculates the number from stored balls and writes the sentence, and refuses the rest.
Commentary receives only the fields of a small batch of balls, and lines with digits or milestone words are dropped.
This filter cannot catch every invented detail, such as the direction of a shot.

**What breaks first at 100,000 fans?** The single Node process: memory and CPU for that many sockets, on a
small instance long before 100,000. At about 700 bytes a ball every 2.5 s, fan-out alone is roughly 28 MB/s
(an estimate). Next come chat (every message goes to everyone), mass reconnects after a restart, a burst of
predictions each over and the leaderboard query. Fixes: several socket servers behind a load balancer with
Redis pub/sub, one separate simulator, smaller messages, running leaderboard totals and chat slow mode.

## Voice
"Ask the match" accepts spoken questions where the browser supports speech recognition (for example Chrome).
The answer is read aloud. The browser may send the audio to its own speech service.

## Known limits
- One instance. Rate limits are kept in memory.
- AI commentary is written only while someone is watching; otherwise the built-in line stays.
- "Ask the match" covers the current innings only.
- No no-balls, byes or innings summary yet.
