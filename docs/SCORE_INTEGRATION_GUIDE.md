# Octile Universe — Score Submission Integration Guide

**Version:** 1.1  
**Last Updated:** 2026-05-03  
**Security Review:** P0/P1 hardening complete

---

## 📋 Overview

This guide explains how to integrate score submission for **any new game** in the Octile Universe. All games use a **unified score submission system** with:

- Single backend endpoint: `POST /octile/scores`
- Shared infrastructure (queue, retry, UUID, auth)
- Game-specific data in flexible JSONB column
- Cross-game analytics and player tracking
- **Production-grade security** (rate limiting, idempotency, UUID validation)

**Supported games:**
- Octile (puzzle game) — `game_id: "octile"`
- Sudoku — `game_id: "sudoku"`
- 2048 — `game_id: "2048"`
- *Your new game here!*

---

## 🔒 Security Features (Production-Ready)

All score submissions are protected by:

✅ **DB-level idempotency** — Unique constraint on `submission_id` prevents duplicate scores even under high concurrency  
✅ **Rate limiting** — Max 1 submission per 3 seconds per (game + UUID) to prevent abuse/exp farming  
✅ **UUID validation** — `browser_uuid` MUST come from server (`X-Player-UUID` header), never trusted from client body  
✅ **Payload size limits** — Max 100KB body, 10KB solution, 50KB moves_data  
✅ **Game whitelist** — Only registered `game_id` values accepted (octile/sudoku/2048)  
✅ **Correlation ID** — `X-Request-ID` header for end-to-end request tracing  
✅ **Structured logging** — JSON logs with request_id, game_id, browser_uuid for debugging

---

## 🚀 Quick Start (5 Steps)

### 1. Choose Your Game ID

Pick a unique, lowercase identifier for your game:

```javascript
const GAME_ID = 'yourGame';  // e.g., 'minesweeper', 'solitaire', 'chess'
```

**Rules:**
- ✅ Lowercase, alphanumeric + hyphens
- ✅ Under 20 characters
- ✅ Descriptive (e.g., `match3` not `game1`)
- ❌ No spaces or special chars

---

### 2. Define Your `game_data` Schema

Decide what game-specific fields you need to track. This goes in the `game_data` JSONB column.

**Examples:**

<table>
<tr>
<th>Game</th>
<th>game_data Schema</th>
</tr>
<tr>
<td><strong>Octile</strong></td>
<td>

```json
{
  "puzzle_number": 12345,
  "difficulty": 3,
  "grade": "A",
  "hints_used": 0
}
```

</td>
</tr>
<tr>
<td><strong>Sudoku</strong></td>
<td>

```json
{
  "difficulty": "medium",
  "clues": 35,
  "mistakes": 2,
  "hints_used": 1,
  "moves": 120
}
```

</td>
</tr>
<tr>
<td><strong>2048</strong></td>
<td>

```json
{
  "max_tile": 2048,
  "final_score": 24680,
  "moves": 450
}
```

</td>
</tr>
<tr>
<td><strong>Your Game</strong></td>
<td>

```json
{
  "level": 10,
  "your_custom_field": "...",
  // Add any game-specific fields
}
```

</td>
</tr>
</table>

**Guidelines:**
- Keep it simple (5-10 fields max)
- Use snake_case for keys
- Store numbers as numbers, not strings
- Don't duplicate data already in common fields (e.g., `time_seconds`)

---

### 3. Implement Client-Side Submission

Create `core/api.js` in your game repo:

```javascript
import { getBrowserUUID, captureCookieUUID, generateSubmissionID } from './uuid.js';

let API_URL = 'https://api.octile.eu.cc';
let SCORE_URL = API_URL + '/scores';  // Unified endpoint
let _scoreEnabled = true;

const QUEUE_KEY = 'yourGame_score_queue_v1';
const MAX_QUEUE = 200;
const FETCH_TIMEOUT_MS = 8000;

export function applyConfig(config) {
  if (config.workerUrl) {
    API_URL = config.workerUrl;
    SCORE_URL = API_URL + '/scores';
  }
  if (config.features?.score_submission === false) {
    _scoreEnabled = false;
  }
}

export async function submitScore(entry) {
  if (!_scoreEnabled) return;

  // Transform to unified format
  const payload = {
    game_id: 'yourGame',  // ⚠️ CHANGE THIS
    browser_uuid: entry.browser_uuid || getBrowserUUID(),
    submission_id: entry.submission_id || generateSubmissionID(),
    score_value: entry.yourPrimaryMetric,  // ⚠️ CHANGE THIS (time/points/score)
    time_seconds: entry.time_seconds,  // Optional: duration
    platform: entry.platform || 'web',
    ota_version: entry.ota_version_code || null,
    game_data: {
      // ⚠️ ADD YOUR GAME-SPECIFIC FIELDS HERE
      level: entry.level,
      your_custom_field: entry.your_custom_field,
    },
    client_timestamp: entry.timestamp_utc || new Date().toISOString(),
  };

  // Offline queue
  if (!navigator.onLine) {
    _queueScore(payload);
    return;
  }

  // Try to send immediately
  try {
    await _sendScore(payload);
  } catch (e) {
    console.warn('Score submission failed, queuing:', e.message);
    _queueScore(payload);
  }
}

async function _sendScore(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(SCORE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Player-UUID': payload.browser_uuid,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    captureCookieUUID(res);

    // Don't retry on client errors (400, 422)
    if (res.status === 400 || res.status === 422) {
      console.warn('Score submission rejected:', res.status);
      return null;
    }

    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }

    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

function _queueScore(payload) {
  try {
    const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    queue.push(payload);
    while (queue.length > MAX_QUEUE) queue.shift();
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    console.log('Score queued. Queue size:', queue.length);
  } catch (e) {
    console.error('Failed to queue score:', e);
  }
}

export async function flushQueue() {
  if (!_scoreEnabled) return;

  const raw = localStorage.getItem(QUEUE_KEY);
  if (!raw) return;

  let queue;
  try {
    queue = JSON.parse(raw);
  } catch (e) {
    console.error('Failed to parse score queue:', e);
    localStorage.removeItem(QUEUE_KEY);
    return;
  }

  if (queue.length === 0) return;

  console.log('Flushing score queue:', queue.length, 'entries');

  let delay = 1000;
  const maxDelay = 300000; // 5 minutes

  while (queue.length > 0) {
    try {
      await _sendScore(queue[0]);
      queue.shift();
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
      delay = 1000; // Reset delay on success
    } catch (e) {
      console.warn('Queue flush failed, retrying with backoff:', e.message);
      delay = Math.min(delay * 2, maxDelay) + Math.random() * 1000;
      await new Promise(r => setTimeout(r, delay));
    }
  }

  console.log('Score queue flushed successfully');
}

function generateSubmissionID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}
```

**Key Points:**
- ⚠️ **Change `game_id`** to your game identifier
- ⚠️ **Change `score_value`** to your primary metric (time/points/score)
- ⚠️ **Customize `game_data`** with your fields
- ⚠️ **Change `QUEUE_KEY`** to avoid localStorage collisions

---

### 4. Hook Up Score Submission in Your Game

Call `submitScore()` when the player finishes a game:

```javascript
import { submitScore, flushQueue, applyConfig } from './core/api.js';

// On game completion
eventBus.on('game:completed', ({ score, time, level }) => {
  submitScore({
    yourPrimaryMetric: score,  // or time, depending on game
    time_seconds: time,
    level: level,
    platform: 'web',  // or detect via Capacitor
    ota_version_code: 1,
    timestamp_utc: new Date().toISOString(),
  });
});

// Flush offline queue on reconnect
window.addEventListener('online', flushQueue);

// Load config on startup
fetch('/config.json')
  .then(r => r.json())
  .then(applyConfig)
  .catch(console.error);
```

---

### 5. Add Backend Validation (Optional)

If you want server-side validation, add a validator to `octile_api.py`:

```python
# In GameValidator class (around line 1510)

@staticmethod
def validate_yourGame(game_data: dict, score_value: float) -> tuple[bool, str]:
    """Validate YourGame submission."""
    
    # Example validations
    level = game_data.get("level")
    if not level or level < 1 or level > 100:
        return False, "Invalid level"
    
    if not (0 <= score_value <= 999999):
        return False, "Invalid score"
    
    return True, ""
```

Then register it in the `validate()` method:

```python
@staticmethod
def validate(game_id: str, game_data: dict, score_value: float) -> tuple[bool, str]:
    validators = {
        "octile": GameValidator.validate_octile,
        "sudoku": GameValidator.validate_sudoku,
        "2048": GameValidator.validate_2048,
        "yourGame": GameValidator.validate_yourGame,  # ⬅️ ADD THIS
    }
    
    validator = validators.get(game_id)
    if not validator:
        return False, f"Unsupported game_id: {game_id}"
    
    return validator(game_data, score_value)
```

**Add reward calculation:**

```python
# In calc_game_rewards() function (around line 1580)

elif game_id == "yourGame":
    # Example: EXP based on level
    level = game_data.get("level", 1)
    exp = level * 10
    return {"exp": exp, "diamonds": 0, "coins": exp}
```

---

## 🛡️ Security Requirements (READ THIS FIRST)

### Critical Rules for Production Safety

**❌ NEVER** do these:
1. **Never send `browser_uuid` from client code** — The worker sets this via `X-Player-UUID` header. Client-provided UUIDs are **ignored** (security: prevent impersonation).
2. **Never reuse `submission_id`** — Generate a **unique UUID** for each submission. Reusing IDs triggers idempotent response (returns existing score).
3. **Never bypass rate limits** — Backend enforces max 1 submission per 3 seconds per (game + UUID). Faster submissions get 429 errors.
4. **Never send oversized payloads** — Max 100KB body. Keep `solution` under 10KB, `moves_data` under 50KB.
5. **Never invent custom `game_id`** — Only whitelisted games accepted: `octile`, `sudoku`, `2048`. Unknown IDs get 400 errors.

### How UUID Security Works

```
Client                Worker                Backend
   |                     |                     |
   | POST /scores        |                     |
   | body: {...}         |                     |
   |-------------------->|                     |
   |                     | Extract cookie UUID |
   |                     | Add X-Player-UUID   |
   |                     |-------------------->|
   |                     |                     | REQUIRE X-Player-UUID
   |                     |                     | IGNORE body.browser_uuid
   |                     |                     | Use X-Player-UUID only
   |                     |<--------------------|
   |<--------------------|                     |
```

**What this means:**
- ✅ All requests MUST go through the worker (which sets `X-Player-UUID`)
- ✅ Direct backend hits without `X-Player-UUID` are rejected (400 error)
- ✅ Client cannot impersonate other players by sending fake UUIDs
- ✅ Worker manages UUID lifecycle (cookie-based, persistent across sessions)

### Rate Limiting

Backend tracks submissions per `(game_id, browser_uuid)` tuple:

```python
# Rate limit check (backend)
cutoff = now() - 3 seconds
if any(score.created_at > cutoff WHERE game_id=X AND uuid=Y):
    return 429  # Too many requests
```

**What this means:**
- ✅ Legitimate gameplay never hits limit (games take longer than 3s)
- ✅ Script-based abuse is throttled (429 errors)
- ✅ Rate limit is per-game (submitting to different games doesn't conflict)

### Idempotency

Database enforces uniqueness on `submission_id`:

```sql
CREATE UNIQUE INDEX ON game_scores(submission_id);
```

**What this means:**
- ✅ Same `submission_id` submitted twice → returns existing score (200 OK)
- ✅ Concurrent requests with same ID → one succeeds, others get existing (no duplicates)
- ✅ Network retries are safe (client can retry on failure without creating duplicates)

**Correct usage:**
```javascript
// Generate unique ID per submission
const submissionId = crypto.randomUUID();

submitScore({
  submission_id: submissionId,  // ✅ Unique per submission
  // ... other fields
});

// On network error, retry with SAME submissionId
// Backend will return existing score if it already succeeded
```

**Incorrect usage:**
```javascript
// ❌ WRONG: Reusing same ID for different games
const submissionId = "fixed-id-123";
submitScore({ submission_id: submissionId, ... });  // Creates duplicate risk

// ❌ WRONG: Not providing submission_id
submitScore({ /* no submission_id */ });  // Rejected by backend (400)
```

---

## 📡 API Reference

### Request Format

**Endpoint:** `POST https://api.octile.eu.cc/scores`

**Headers:**
```
Content-Type: application/json
X-Player-UUID: <browser_uuid>  (optional, auto-set by worker)
Authorization: Bearer <jwt_token>  (optional, for authenticated users)
```

**Body:**
```json
{
  "game_id": "yourGame",
  "browser_uuid": "uuid-123",
  "submission_id": "sub-abc-456",
  "score_value": 12345,
  "time_seconds": 180.5,
  "platform": "android",
  "ota_version": 5,
  "game_data": {
    "level": 10,
    "your_custom_field": "value"
  },
  "client_timestamp": "2026-05-03T10:00:00Z"
}
```

**Field Reference:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `game_id` | string | ✅ Yes | Unique game identifier (lowercase, alphanumeric) |
| `browser_uuid` | string | ✅ Yes | Player UUID (auto-set by `getBrowserUUID()`) |
| `submission_id` | string | ✅ Yes | Client-generated UUID for idempotency |
| `score_value` | float | ✅ Yes | Primary metric (time/points/score) |
| `time_seconds` | float | ❌ No | Game duration in seconds |
| `platform` | string | ❌ No | `'web'`, `'android'`, or `'ios'` |
| `ota_version` | int | ❌ No | OTA bundle version code |
| `game_data` | object | ✅ Yes | Game-specific fields (flexible JSONB) |
| `solution` | string | ❌ No | Anti-cheat solution encoding (advanced) |
| `moves_data` | string | ❌ No | Anti-cheat move log (advanced) |
| `client_timestamp` | string | ❌ No | ISO 8601 timestamp |

---

### Response Format

**Success (201 Created):**
```json
{
  "id": 12345,
  "game_id": "yourGame",
  "score_value": 12345,
  "time_seconds": 180.5,
  "exp": 100,
  "diamonds": 0,
  "coins": 100,
  "flagged": 0,
  "flagged_reason": null,
  "created_at": "2026-05-03T10:00:15Z"
}
```

**Idempotent (200 OK):**
If `submission_id` already exists, returns the existing score (same format as 201).

**Error (400 Bad Request):**
```json
{
  "detail": "Invalid game_data: missing required field 'level'"
}
```

**Error (422 Unprocessable Entity):**
```json
{
  "detail": "Invalid request body: ..."
}
```

---

## 🔍 Testing Your Integration

### 1. Local Testing

Start your dev server and test submission:

```javascript
// In browser console
import { submitScore } from './core/api.js';

submitScore({
  yourPrimaryMetric: 100,
  time_seconds: 60,
  level: 1,
  platform: 'web',
  ota_version_code: 1,
  timestamp_utc: new Date().toISOString(),
});

// Check network tab for POST to /scores
// Check localStorage for queue: sudoku_score_queue_v1 (or yourGame_score_queue_v1)
```

### 2. Verify Payload

Check the Network tab in DevTools:

- ✅ `game_id` is correct
- ✅ `submission_id` is unique per submission
- ✅ `score_value` is correct
- ✅ `game_data` contains your custom fields
- ✅ Response status is 201 or 200

### 3. Test Offline Queue

1. Disconnect from network
2. Complete a game (score should queue)
3. Check localStorage: `yourGame_score_queue_v1`
4. Reconnect network
5. Verify queue flushes automatically

### 4. Test Idempotency

Submit the same `submission_id` twice:

```javascript
const entry = {
  submission_id: 'test-123',
  yourPrimaryMetric: 100,
  // ... other fields
};

await submitScore(entry);  // 201 Created
await submitScore(entry);  // 200 OK (idempotent, returns existing)
```

---

## 🎯 Best Practices

### ✅ Do

1. **Always generate unique `submission_id`** (use `generateSubmissionID()`)
2. **Use offline queue** for resilience
3. **Validate locally first** (range checks, required fields)
4. **Keep `game_data` simple** (5-10 fields max)
5. **Use snake_case** for `game_data` keys
6. **Store numbers as numbers** (not strings)
7. **Set `platform`** correctly (`'web'`, `'android'`, `'ios'`)
8. **Test offline mode** before launch

### ❌ Don't

1. **Don't skip `submission_id`** (breaks idempotency)
2. **Don't submit on every action** (only on game completion)
3. **Don't store large data** in `game_data` (use separate storage)
4. **Don't duplicate common fields** (e.g., `time_seconds` already exists)
5. **Don't use uppercase** in `game_id` or keys
6. **Don't retry 400/422 errors** (client error, fix payload)
7. **Don't submit if score is invalid** (validate first)

---

## 🗂️ File Structure

Your game repo should follow this structure:

```
yourGame/
├── core/
│   ├── api.js           # Score submission (copy from template)
│   └── uuid.js          # UUID helpers (copy from Sol/2048)
├── app.js               # Main game logic
├── config.json          # Feature flags
└── README.md
```

**Required files:**

1. **`core/api.js`** — Score submission logic (copy template above)
2. **`core/uuid.js`** — UUID helpers ([copy from Sol/2048](https://github.com/octileapp/sol/blob/main/core/uuid.js))
3. **`config.json`** — Feature flags:

```json
{
  "workerUrl": "https://api.octile.eu.cc",
  "features": {
    "score_submission": true
  }
}
```

---

## 🔗 Worker Routing (Optional Alias)

If you want a game-specific endpoint (e.g., `/yourGame/score` instead of `/scores`), add routing to `workers/octile-proxy/index.js`:

```javascript
// Route: POST /yourGame/score — alias to /scores
if (request.method === "POST" && url.pathname === "/yourGame/score") {
  return handleUnifiedScoreSubmit(request, env, ctx, "yourGame");
}
```

This is **optional** — the unified `/scores` endpoint works for all games.

---

## 📊 Database Schema

All scores are stored in the `game_scores` table:

```sql
CREATE TABLE game_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  browser_uuid TEXT NOT NULL,
  user_id INTEGER,
  score_value REAL NOT NULL,
  time_seconds REAL,
  game_data JSON NOT NULL,
  platform TEXT,
  ota_version INTEGER,
  submission_id TEXT UNIQUE NOT NULL,
  solution TEXT,
  moves_data TEXT,
  flagged INTEGER DEFAULT 0,
  flagged_reason TEXT,
  exp INTEGER DEFAULT 0,
  diamonds INTEGER DEFAULT 0,
  coins INTEGER DEFAULT 0,
  client_ip TEXT,
  user_agent TEXT,
  client_timestamp DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_game_scores_game_id ON game_scores(game_id);
CREATE INDEX idx_game_scores_uuid ON game_scores(browser_uuid);
CREATE INDEX idx_game_scores_game_uuid ON game_scores(game_id, browser_uuid);
CREATE INDEX idx_game_scores_game_score ON game_scores(game_id, score_value);
```

**Queries:**

```sql
-- Get top 10 scores for your game
SELECT * FROM game_scores 
WHERE game_id = 'yourGame' 
ORDER BY score_value DESC 
LIMIT 10;

-- Get player history across all games
SELECT game_id, COUNT(*), AVG(score_value) 
FROM game_scores 
WHERE browser_uuid = 'uuid-123' 
GROUP BY game_id;

-- Get player total EXP across all games
SELECT browser_uuid, SUM(exp) as total_exp 
FROM game_scores 
GROUP BY browser_uuid 
ORDER BY total_exp DESC;
```

---

## 🆘 Troubleshooting

### Error: "Unsupported game_id: yourGame"

**Cause:** Backend doesn't recognize your game_id.

**Fix:** Add validator to `octile_api.py` (Step 5 above) or use without validation (backend will accept but not validate).

---

### Error: "Invalid request body"

**Cause:** Payload is malformed (missing required fields, invalid JSON).

**Fix:**
1. Check payload format matches API reference
2. Ensure all required fields are present: `game_id`, `browser_uuid`, `submission_id`, `score_value`, `game_data`
3. Check browser console for errors

---

### Score not submitted (no network request)

**Cause:** `score_submission` feature flag disabled in `config.json`.

**Fix:** Set `features.score_submission: true` in `config.json`.

---

### Score queued but never flushes

**Cause:** `flushQueue()` not called on reconnect.

**Fix:** Add event listener:

```javascript
window.addEventListener('online', flushQueue);
```

---

### Response 409 (Duplicate submission)

**Cause:** Same `browser_uuid` + `submission_id` submitted multiple times.

**Fix:** This is **expected** for idempotent retries. If it's a new game, generate a new `submission_id`.

---

## 🚀 Deployment Steps

### Backend Deployment (xsw repo)

**⚠️ IMPORTANT: Run migration BEFORE deploying code**

```bash
# Step 1: Run database migration
cd /Users/oouyang/ws/xsw
python scripts/run_migrations.py

# Expected output:
# 📂 Database: data/octile.db
# 🔧 Running 001_create_game_scores.sql...
#    ✅ 001_create_game_scores.sql completed
# ✅ Verification: game_scores table exists
# ✅ Verification: 6 indexes created
# 🎉 All migrations completed successfully!

# Step 2: Deploy backend code
source .deploy
xbuild  # or cbuild
xdeploy

# Step 3: Verify deployment
curl https://m.taleon.work.gd/octile/scores \
  -X POST \
  -H "Content-Type: application/json" \
  -H "X-Player-UUID: test-uuid-123" \
  -d '{
    "game_id": "sudoku",
    "browser_uuid": "ignored",
    "submission_id": "test-001",
    "score_value": 120,
    "game_data": {"difficulty": "easy"}
  }'

# Expected: 201 Created or 400 if validation fails
```

### Worker Deployment (octile repo)

```bash
cd /Users/oouyang/ws/octile/workers/octile-proxy
wrangler deploy

# Expected output:
# ✨ Built successfully
# 🚀 Published octile-proxy
```

### Client Deployment (Sol/2048/etc)

```bash
# Test locally first
cd /Users/oouyang/ws/sol  # or 2048
npm run dev
# Complete a game, check network tab for POST to /scores

# Build and deploy
npm run build
./scripts/make-ota-bundle.sh
git add src/web/version.json
git commit -m "feat: integrate unified score submission"
git push
```

---

## 📚 Reference Implementations

Study these for examples:

- **Octile** (puzzle game) — `/Users/oouyang/ws/octile/src/js/04-infra.js`
- **Sudoku** — `/Users/oouyang/ws/sol/core/api.js`
- **2048** — `/Users/oouyang/ws/2048/core/api.js`

---

## 📝 Checklist

Before launching your game, verify:

- [ ] `game_id` is unique and lowercase
- [ ] `game_data` schema documented
- [ ] `core/api.js` copied and customized
- [ ] `submitScore()` called on game completion
- [ ] `flushQueue()` hooked to `online` event
- [ ] Offline queue tested
- [ ] Idempotency tested (same `submission_id` twice)
- [ ] Backend validator added (optional)
- [ ] Reward calculation added (optional)
- [ ] Worker routing added (optional)
- [ ] Local testing passed
- [ ] `config.json` created with `score_submission: true`

---

## 🎉 You're Done!

Your game is now integrated with Octile Universe score submission. Players can:

- ✅ Submit scores online/offline
- ✅ Track progress across all Octile Universe games
- ✅ Earn EXP and rewards
- ✅ See their stats on leaderboards (if implemented)

**Questions?** Check the [backend code](https://github.com/octileapp/xsw/blob/master/octile_api.py) or [worker routing](https://github.com/octileapp/octile/blob/main/workers/octile-proxy/index.js).

**Happy coding! 🚀**
