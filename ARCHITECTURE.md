# Krikbuzz Live architecture

One Node.js process serves the mobile web client, simulates a looping cricket match (`demo`) and broadcasts updates. The server computes the score and saves each ball before fans see it. Gemini can add commentary later.

## System diagram

```mermaid
flowchart LR
    Fan[Browser]
    subgraph Node[Node.js process]
        API[Express HTTP API]
        Sim[Simulator] --> Engine[Scoring engine]
        Engine --> Writer[Ball writer]
        Writer -->|After save| Cache[Recent balls]
        Cache --> Hub[WebSocket hub]
        Writer -->|After publish| Score[Prediction scoring]
        Writer -->|Queue ball| AI[Commentary worker]
        Score -->|Leaderboard| Hub
        AI -->|Commentary update| Hub
        API -->|Accepted chat| Hub
    end
    Fan <-->|HTTP| API
    Hub -->|Replay and live updates| Fan
    Writer -->|Save| DB[(PostgreSQL or memory)]
    DB -->|Older balls| Hub
    API <--> DB
    Score <--> DB
    AI -->|Update ball| DB
    AI <--> Gemini[Gemini]
    API <-->|Moderation and question routing| Gemini
```

## Delivery and recovery

1. **Generate.** Every 2.5 seconds by default, the simulator produces a delivery. The pure `apply` function in `server/engine.js` computes the next match state and event. The sequence number increases across innings.
2. **Save and publish.** `server/index.js` waits for the store to save the ball before advancing the in-memory match. It caches the event, serializes it once and sends it to ready sockets. Each event includes the scorecard, so browsers can display it immediately.
3. **Catch up.** A browser that last received ball 142 reconnects to `/ws?matchId=demo&since=142`. If ball 143 has left the cache, the server reads older events in pages of 500. It then sends the remaining cached balls and marks the socket ready without yielding to the event loop. This closes the gap between replay and live delivery. The browser ignores duplicate sequence numbers.
4. **Recover after restart.** With PostgreSQL, startup loads the latest `CACHE_BALLS` events (default 2,000), replays deliveries from the latest innings and retries prediction scoring for the last 50 balls. Only unscored rows can change. A cache smaller than the current innings can produce an incomplete reconstruction.

The replay cursor covers balls. Chat history and leaderboard standings are available through separate HTTP endpoints. During ball publication, the server disconnects sockets with more than 8,000,000 bytes queued so slow clients can reconnect and replay.

## Data model

`server/store.js` creates four PostgreSQL tables when `DATABASE_URL` is set. Without it, the store uses process memory and loses its contents on restart.

| Table | Primary key | Other columns and constraints |
| --- | --- | --- |
| `balls` | `(match_id, seq)` | `data JSONB` holds the delivery, event, timestamp, scorecard and commentary. |
| `users` | `id SERIAL` | Unique `email`, display `name`, password `hash` and `role`. |
| `predictions` | `(user_id, innings, over_no)` | `user_id` references `users.id`. `bucket SMALLINT` encodes the predicted run range. `points INT` stays null until scoring. |
| `chat` | `id SERIAL` | `user_id` references `users.id`. Each row includes the display `name`, message `text` and `ts BIGINT`. |

A user can post many messages and make one prediction per innings and over. The server accepts only the next open over and maps the choices `0-5`, `6-10` and `11+` to indices 0, 1 and 2. When the over ends, the server scores pending predictions against the actual runs. The leaderboard sums awarded points by user and returns the top 20, breaking ties by user ID.

Only `balls` includes a match ID. Supporting concurrent matches would require scoping chat, predictions, leaderboard queries and socket broadcasts by match, plus adding `match_id` to the prediction key.

## Trade-offs

| Decision | Benefit | Cost and next step |
| --- | --- | --- |
| Save before broadcast | Fans can replay published balls when using PostgreSQL. | Database latency delays delivery. Track save time separately from socket delivery time. |
| Store a scorecard with every ball | Browsers can render the latest score without rebuilding the innings. | Repeated fields increase storage and bandwidth. At higher volume, consider periodic snapshots with smaller events between them. |
| Keep simulation and sockets in one process | One event loop orders replay and live delivery. | CPU, memory and outbound bandwidth limit fan-out. To scale, run one simulator and multiple socket servers behind a load balancer. Use Redis pub/sub for live events and PostgreSQL for gap recovery. |
| Compute rankings on demand | Scored predictions remain the source of truth. | Aggregation gets more expensive as history grows. Maintain per-user totals if query latency becomes significant. |
| Use Gemini for language tasks | Commentary runs asynchronously while the built-in line remains visible. For Ask the Match, server code computes the answer from current-innings balls. | Questions are limited to supported intents. Commentary filters can still miss invented details, such as shot direction. |

## Verification

Run `npm test` for the automated suite. With the server running, use `node live-check.js http://localhost:3000` to exercise 50 clients and a reconnect. This check does not establish production capacity.
