# Backward Compatibility Analysis — Unified Score System

**Date:** 2026-05-03  
**Impact Assessment:** ✅ **ZERO BREAKING CHANGES for old Octile clients**

---

## Executive Summary

**Old Octile clients (pre-unified-score) will continue working WITHOUT any updates required.**

The unified score system adds **new endpoints** but preserves all legacy infrastructure:
- ✅ Legacy endpoint `/octile/score` unchanged
- ✅ Legacy database table `octile_scores` unchanged
- ✅ Legacy worker routing unchanged
- ✅ Legacy validation logic unchanged

**Recommendation:** No forced update needed, but new clients should migrate to `/scores` for cross-game analytics.

---

## Impact Matrix

| Component | Old Octile Client | New Octile Client (future) | Sol/2048 |
|-----------|-------------------|----------------------------|----------|
| **Endpoint** | `/octile/score` (legacy) | `/scores` (unified) | `/scores` (unified) |
| **Worker Route** | `handleScoreSubmit` | `handleUnifiedScoreSubmit` | `handleUnifiedScoreSubmit` |
| **Backend Endpoint** | `@octile_router.post("/score")` | `@octile_router.post("/scores")` | `@octile_router.post("/scores")` |
| **Database Table** | `octile_scores` | `game_scores` | `game_scores` |
| **UUID Validation** | Optional (header preferred) | **Required** (header only) | **Required** (header only) |
| **Rate Limiting** | ❌ None | ✅ 3s window | ✅ 3s window |
| **Idempotency** | Code-level check | DB-level constraint | DB-level constraint |
| **Payload Limits** | ❌ None | ✅ 100KB max | ✅ 100KB max |
| **Game Whitelist** | N/A (Octile only) | ✅ Enforced | ✅ Enforced |
| **Correlation ID** | ❌ None | ✅ X-Request-ID | ✅ X-Request-ID |

---

## Detailed Analysis

### 1. Legacy Endpoint (`/octile/score`) — Fully Preserved ✅

**Code Location:**
- Worker: `workers/octile-proxy/index.js` line 82-84
- Backend: `octile_api.py` line 1876-2050

**Behavior:**
```javascript
// Worker (unchanged)
if (request.method === "POST" && url.pathname === "/score") {
  return handleScoreSubmit(request, env, ctx);  // Legacy handler
}
```

```python
# Backend (unchanged)
@octile_router.post("/score")
async def submit_score(request: Request):
    """Submit a puzzle solve score."""
    # ... original Octile validation logic
    # Uses octile_scores table
    # UUID from header is OPTIONAL (not required)
```

**Key Differences from New Endpoint:**
- ✅ UUID validation is **optional** (accepts body UUID if header missing)
- ✅ No rate limiting (preserves old behavior)
- ✅ No payload size limits (preserves old behavior)
- ✅ Uses `octile_scores` table (separate from `game_scores`)

**Impact:** **ZERO** — Old clients work exactly as before.

---

### 2. Database Tables — Separate and Isolated ✅

**Old Table (unchanged):**
```sql
CREATE TABLE octile_scores (
    id INTEGER PRIMARY KEY,
    puzzle_number INTEGER NOT NULL,
    resolve_time FLOAT NOT NULL,
    browser_uuid TEXT NOT NULL,
    solution TEXT,
    moves TEXT,
    exp INTEGER DEFAULT 0,
    -- ... other fields
);
```

**New Table (added):**
```sql
CREATE TABLE game_scores (
    id INTEGER PRIMARY KEY,
    game_id TEXT NOT NULL,  -- 'octile', 'sudoku', '2048'
    browser_uuid TEXT NOT NULL,
    score_value FLOAT NOT NULL,
    game_data TEXT NOT NULL,  -- JSON
    submission_id TEXT UNIQUE,
    -- ... other fields
);
```

**Migration Impact:**
- ✅ `octile_scores` table **not modified** by migration
- ✅ Old scores remain accessible
- ✅ New `game_scores` table is **separate** (no foreign keys, no constraints linking them)

**Impact:** **ZERO** — Old data and new data coexist peacefully.

---

### 3. Worker Routing — Dual-Mode Support ✅

**Old Route (preserved):**
```javascript
// Route: POST /score — Octile legacy
if (url.pathname === "/score") {
  return handleScoreSubmit(request, env, ctx);
}
```

**New Routes (added):**
```javascript
// Route: POST /scores — Unified endpoint
if (url.pathname === "/scores") {
  return handleUnifiedScoreSubmit(request, env, ctx);
}

// Route: POST /sudoku/score — Alias
if (url.pathname === "/sudoku/score") {
  return handleUnifiedScoreSubmit(request, env, ctx, "sudoku");
}

// Route: POST /2048/score — Alias
if (url.pathname === "/2048/score") {
  return handleUnifiedScoreSubmit(request, env, ctx, "2048");
}
```

**Impact:** **ZERO** — Both old and new routes coexist.

---

### 4. Security Differences (Why Old Clients Don't Break)

#### Old Endpoint (`/octile/score`) Security:
- **UUID Validation:** Optional (prefers header, falls back to body)
  ```python
  player_uuid = request.headers.get("X-Player-UUID")
  if player_uuid:
      body.browser_uuid = player_uuid  # Only override if header present
  ```

- **Rate Limiting:** ❌ None (preserves old behavior for fast players)

- **Payload Limits:** ❌ None (large move logs still accepted)

#### New Endpoint (`/scores`) Security:
- **UUID Validation:** **REQUIRED** (header only, rejects if missing)
  ```python
  player_uuid = request.headers.get("X-Player-UUID")
  if not player_uuid:
      return 400  # Reject immediately
  body.browser_uuid = player_uuid  # Always override
  ```

- **Rate Limiting:** ✅ 3s window (prevents abuse)

- **Payload Limits:** ✅ 100KB max (prevents DOS)

**Why This Works:**
- Old Octile clients always go through worker (which sets `X-Player-UUID`)
- So old clients always have the header (even though it's optional in legacy endpoint)
- If old client somehow bypasses worker, legacy endpoint accepts body UUID (backward compat)
- New clients MUST go through worker (strict security)

**Impact:** **ZERO** — Old clients have the header anyway, so optional vs required doesn't matter.

---

### 5. Client-Side Code — No Changes Needed ✅

**Old Octile Client (unchanged):**
```javascript
// src/js/04-infra.js
async function submitScore(puzzleNumber, resolveTime) {
  const entry = {
    puzzle_number: puzzleNumber,
    resolve_time: resolveTime,
    browser_uuid: getBrowserUUID(),
    solution: encodeSolution(),
    moves: encodeMoveLog(),
    // ...
  };
  
  // Posts to /score (legacy endpoint)
  await sendOneScore(entry);
}
```

**Worker sets header automatically:**
```javascript
// Worker always sets X-Player-UUID from cookie
const headers = {
  "X-Player-UUID": ctx.cookieUUID,
  // ...
};
```

**Impact:** **ZERO** — Old client code continues working without modification.

---

## Testing Old Clients After Deployment

### Test 1: Old Client Score Submission ✅

```bash
# Simulate old Octile client submission
curl -X POST https://api.octile.eu.cc/score \
  -H "Content-Type: application/json" \
  -d '{
    "puzzle_number": 12345,
    "resolve_time": 45.3,
    "browser_uuid": "old-client-uuid",
    "solution": "Ab!cd3...",
    "moves": "xy12...",
    "timestamp_utc": "2026-05-03T10:00:00Z"
  }'

# Expected: 201 Created (success)
# Verify: Check octile_scores table for new row
sqlite3 data/octile.db "SELECT * FROM octile_scores WHERE browser_uuid='old-client-uuid' ORDER BY id DESC LIMIT 1;"
```

### Test 2: Old Client Without Header (Edge Case) ✅

```bash
# Simulate old client bypassing worker (shouldn't happen, but test anyway)
curl -X POST https://m.taleon.work.gd/octile/score \
  -H "Content-Type: application/json" \
  -d '{
    "puzzle_number": 12345,
    "resolve_time": 45.3,
    "browser_uuid": "direct-hit-uuid",
    "solution": "Ab!cd3...",
    "timestamp_utc": "2026-05-03T10:00:00Z"
  }'

# Expected: 201 Created (legacy endpoint accepts body UUID)
# Note: New /scores endpoint would reject this with 400
```

### Test 3: Old Client Analytics Still Work ✅

```bash
# Check old leaderboard endpoint
curl https://api.octile.eu.cc/scoreboard?puzzle_number=12345

# Expected: Returns scores from octile_scores table (not game_scores)
# Old and new scores don't mix (separate tables)
```

---

## Migration Path (Optional, Future)

While old clients continue working, you may want to migrate Octile to the unified system eventually:

### Option A: Dual-Write (Safest)

Write to **both** tables during transition:

```python
# In legacy /octile/score endpoint
score_legacy = OctileScore(...)  # Write to old table
score_unified = GameScore(game_id="octile", ...)  # Write to new table

session.add(score_legacy)
session.add(score_unified)
session.commit()
```

**Pros:**
- ✅ Old clients, new clients, and analytics all work
- ✅ Can migrate analytics queries to `game_scores` gradually
- ✅ No data loss

**Cons:**
- ❌ Storage overhead (duplicate data)
- ❌ Need to maintain both write paths

### Option B: Gradual Client Migration

1. **Phase 1 (now):** Old clients use `/score` → `octile_scores`
2. **Phase 2 (OTA update):** New clients use `/scores` → `game_scores`
3. **Phase 3 (3 months later):** Deprecate `/score`, force update

**Pros:**
- ✅ Clean separation
- ✅ No duplicate data
- ✅ Can test new endpoint thoroughly before forcing migration

**Cons:**
- ❌ Analytics split across two tables during transition
- ❌ Need to combine queries: `SELECT * FROM octile_scores UNION SELECT * FROM game_scores WHERE game_id='octile'`

### Option C: Keep Legacy Forever

Just maintain both systems indefinitely.

**Pros:**
- ✅ Zero migration effort
- ✅ Old clients never break

**Cons:**
- ❌ Maintenance burden (two code paths)
- ❌ Confusing for new developers

**Recommendation:** **Option B (Gradual Migration)** after 3-6 months of stable operation.

---

## Cross-Game Analytics Impact

### Old Analytics (Octile-only)

```sql
-- Total scores
SELECT COUNT(*) FROM octile_scores;

-- Player stats
SELECT browser_uuid, COUNT(*) as solves, AVG(resolve_time) as avg_time
FROM octile_scores
GROUP BY browser_uuid;
```

**Impact:** **Still works** — `octile_scores` table unchanged.

### New Analytics (Cross-Game)

```sql
-- Total scores across all games
SELECT game_id, COUNT(*) FROM game_scores GROUP BY game_id;

-- Output:
-- sudoku | 150
-- 2048   | 200
-- (octile not here yet, still in octile_scores)

-- Player activity across games
SELECT browser_uuid, COUNT(DISTINCT game_id) as games_played
FROM game_scores
GROUP BY browser_uuid;
```

**Impact:** Octile scores **not included** in cross-game analytics until:
1. Octile clients migrate to `/scores`, OR
2. You implement dual-write (Option A above)

**Workaround for now:**

```sql
-- Combined query (Octile + other games)
SELECT 'octile' as game_id, COUNT(*) as total FROM octile_scores
UNION ALL
SELECT game_id, COUNT(*) FROM game_scores GROUP BY game_id;
```

---

## Rollback Safety

If the new system has issues:

### Rollback Backend

```bash
git revert HEAD
xbuild && xdeploy
```

**Impact on old clients:** **ZERO** — They never used the new code anyway.

### Rollback Worker

```bash
git revert HEAD
wrangler deploy
```

**Impact on old clients:** **ZERO** — Legacy routes unchanged.

### Rollback Clients (Sol/2048)

```bash
# Revert version.json
git revert HEAD && git push
```

**Impact on old Octile clients:** **ZERO** — They don't use new endpoints.

---

## Monitoring Old vs New Clients

Track which clients use which endpoints:

```python
# Backend logging
if request.url.path == "/octile/score":
    logger.info("Legacy Octile client", extra={"endpoint": "legacy"})
elif request.url.path == "/octile/scores":
    logger.info("New unified client", extra={"endpoint": "unified"})
```

**Metrics to track:**
- `legacy_submissions_per_hour` (old Octile clients)
- `unified_submissions_per_hour` (new clients: Sol/2048/future Octile)
- `legacy_percentage = legacy / (legacy + unified) * 100`

**Target:** `legacy_percentage → 0%` over 3-6 months as users update.

---

## FAQ

### Q1: Do old Octile clients need to update immediately?

**A:** No. They continue working indefinitely with zero changes.

### Q2: What if an old client never updates?

**A:** It keeps working. The legacy endpoint will be maintained for at least 6 months (likely forever).

### Q3: Do old scores get migrated to the new table?

**A:** Not automatically. You can migrate data later if needed, but it's not required for functionality.

### Q4: Can old and new clients coexist on the same device?

**A:** Yes. If a user has old Octile (uses `/score`) and new Sol (uses `/scores`), both work independently.

### Q5: What about leaderboards?

**A:** Old Octile leaderboards query `octile_scores` (unchanged). When Octile migrates to unified system, leaderboards will query `game_scores WHERE game_id='octile'`.

### Q6: Is there any performance impact on old clients?

**A:** No. Legacy endpoint has no new overhead (no rate limiting, no extra validation).

---

## Conclusion

✅ **Zero breaking changes** for old Octile clients  
✅ **Legacy infrastructure fully preserved**  
✅ **New features don't interfere with old code**  
✅ **Migration is optional and can be done gradually**  
✅ **Rollback is safe at any time**

**Deployment is safe.** Old clients will not be affected.

---

**Document Version:** 1.0  
**Last Updated:** 2026-05-03  
**Verified By:** Backward Compatibility Analysis
