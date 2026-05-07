# UUID Migration Plan - Secure Legacy Client Support

## Problem Statement

Backend unified endpoint requires `X-Player-UUID` header (strict security), but old Android clients only send UUID in request body. This causes:
- ❌ Score submission fails (400 error)
- ❌ Even if worker generates new UUID, old clients can't see their scores (identity fragmented)

## Solution: Option 2 with Security Guardrails

### UUID Priority Chain (Secure)

```
1. Cookie (octile_uid)           → Most secure, automatic
2. Query param (?uuid=)          → New clients, file:// fallback
3. Body (browser_uuid)           → Legacy clients ONLY
   └─ Constraints:
      ✓ Only for POST /score endpoint
      ✓ Only if cookie AND query both missing
      ✓ Must pass UUID validation (36 chars, v4 format)
4. Generate new UUID              → Last resort
```

### Security Guardrails

#### 1. Scope Limitation
```javascript
// Body UUID ONLY used for:
if (request.method === "POST" && url.pathname === "/score" && !existingUUID && !queryUUID) {
  // Read body UUID
}
```

#### 2. Format Validation
```javascript
function isValidUUID(uuid) {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return typeof uuid === 'string' && uuid.length === 36 && uuidRegex.test(uuid);
}
```

**Rejects:**
- Non-UUID strings (SQL injection attempts)
- Wrong length (buffer overflow attempts)
- Invalid characters

#### 3. Identity Persistence (Natural Migration)
```javascript
// If we read body UUID (old client), try to set cookie for next time
const isNewCookie = !existingUUID && cookieUUID !== null;
```

**Result:**
- Old Android client sends body UUID → Worker sets cookie
- Next request: Cookie present → Uses cookie (no body needed)
- Gradual migration from body → cookie

#### 4. Backend Security Preserved
- Backend still **only trusts** `X-Player-UUID` header
- Body UUID never directly reaches backend
- Worker validates, sanitizes, then forwards as header

---

## Test Plan (3 Critical Paths)

### A) Old Android APK (v1.8.1, v1.16.0 without fix)

**Setup:**
```javascript
// Simulate old client: body UUID only, no cookie, no query
POST /score
{
  "browser_uuid": "old-uuid-123",
  "puzzle_number": 42,
  "resolve_time": 30
}
```

**Expected Behavior:**
1. ✅ Worker reads `body.browser_uuid = "old-uuid-123"`
2. ✅ Validates UUID format (passes)
3. ✅ Forwards as `X-Player-UUID: old-uuid-123` header
4. ✅ Backend saves score with UUID = `old-uuid-123`
5. ✅ Worker attempts to set cookie `octile_uid=old-uuid-123`
6. ✅ Client queries `/scoreboard?uuid=old-uuid-123` → **Sees new score!**

**Validation:**
```bash
# Check backend logs
grep "old-uuid-123" /path/to/backend.log
# Should show: 201 Created with UUID old-uuid-123

# Check database
SELECT * FROM octile_scores WHERE browser_uuid = 'old-uuid-123';
# Should show new score entry
```

---

### B) New Android APK (with query param fix)

**Setup:**
```javascript
// New client: query param
POST /score?uuid=new-uuid-456
{
  "browser_uuid": "ignored-value",  // This will be ignored
  "puzzle_number": 42,
  "resolve_time": 30
}
```

**Expected Behavior:**
1. ✅ Worker reads `queryUUID = "new-uuid-456"`
2. ✅ Ignores body UUID (query takes priority)
3. ✅ Forwards as `X-Player-UUID: new-uuid-456` header
4. ✅ Backend saves score with UUID = `new-uuid-456`
5. ✅ Client queries `/scoreboard?uuid=new-uuid-456` → **Sees new score!**

---

### C) Web (Cookie exists)

**Setup:**
```http
POST /score
Cookie: octile_uid=web-uuid-789
{
  "browser_uuid": "ignored-value",
  "puzzle_number": 42,
  "resolve_time": 30
}
```

**Expected Behavior:**
1. ✅ Worker reads `cookieUUID = "web-uuid-789"`
2. ✅ Ignores body and query (cookie takes priority)
3. ✅ Forwards as `X-Player-UUID: web-uuid-789` header
4. ✅ Backend saves score with UUID = `web-uuid-789`
5. ✅ Client queries `/scoreboard?uuid=web-uuid-789` → **Sees new score!**

---

## Negative Tests (Security)

### D) Invalid UUID in Body

**Setup:**
```javascript
POST /score
{
  "browser_uuid": "'; DROP TABLE scores; --",  // SQL injection attempt
  "puzzle_number": 42,
  "resolve_time": 30
}
```

**Expected Behavior:**
1. ✅ Worker validates UUID format → **Fails validation**
2. ✅ Ignores malicious string
3. ✅ Generates new random UUID instead
4. ✅ Backend never sees malicious input

---

### E) Body UUID on Non-Legacy Endpoint

**Setup:**
```javascript
POST /scores  // Unified endpoint, not legacy /score
{
  "browser_uuid": "attempt-spoof",
  "game_id": "octile",
  ...
}
```

**Expected Behavior:**
1. ✅ Worker ignores body UUID (only works for `/score`)
2. ✅ Uses cookie or generates new UUID
3. ✅ Spoof attempt blocked

---

## Deployment Checklist

### Pre-Deploy
- [ ] Worker code updated with UUID validation
- [ ] isValidUUID() function tested locally
- [ ] Security review completed

### Deploy
- [ ] Deploy worker: `wrangler deploy`
- [ ] Wait for propagation (~30 seconds)

### Post-Deploy Validation
- [ ] Test A (old APK): Score visible in "My Scores" ✅
- [ ] Test B (new APK): Score visible in "My Scores" ✅
- [ ] Test C (web): Score visible in "My Scores" ✅
- [ ] Test D (invalid UUID): Rejected, new UUID generated ✅
- [ ] Check backend logs: No invalid UUID values stored ✅
- [ ] Monitor error rate: Should drop to near zero ✅

### Monitoring (First 24 hours)
```bash
# Check backend logs for legacy body UUID usage
grep "Using body UUID" /path/to/backend.log | wc -l

# Check for validation failures
grep "Invalid body UUID" /path/to/backend.log

# Check score submission success rate
# Should be >99% after deployment
```

---

## Rollback Plan

If critical issue detected:

1. **Immediate:** Revert worker deployment
   ```bash
   wrangler rollback
   ```

2. **Backend remains strict:** No backend changes needed (rollback is worker-only)

3. **User impact:**
   - Old clients: Return to 400 errors (same as before fix)
   - New clients: Unaffected (use query param)
   - Web: Unaffected (use cookie)

---

## Future: Remove Legacy Fallback

**Criteria for removal:**
- Old APK usage < 5% of total traffic
- At least 90 days since deployment (users had time to update)

**Removal process:**
1. Add logging for body UUID usage
2. Monitor for 30 days
3. If usage < 5%, remove body fallback code
4. Keep UUID validation (still useful for query param)

---

## Security Model Summary

| Source | Trust Level | Validation | Priority |
|--------|-------------|------------|----------|
| Cookie | High | Implicit (HttpOnly, Secure) | 1st |
| Query | Medium | Format validation | 2nd |
| Body | **Low** | Format validation + scope limited | 3rd (legacy only) |
| Generated | High | Cryptographic random | Fallback |

**Key Insight:** Body UUID is the **least trusted** source, only used as temporary backward compatibility, with strict validation and scope limitation.
