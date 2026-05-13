/**
 * Octile Score Proxy — Cloudflare Worker
 *
 * Sits between the client and backend to provide:
 *   1. Turnstile verification (proves real browser, not curl/bot)
 *   2. IP-based rate limiting via KV (fast, no DB query)
 *   3. HMAC request signing (backend trusts only Worker-signed requests)
 *   4. Cookie-based player UUID (HttpOnly, Secure — replaces client-side browser_uuid)
 *
 * Environment variables (set via wrangler secret put):
 *   CF_TURNSTILE_SECRET  — Turnstile secret key
 *   WORKER_HMAC_SECRET   — shared secret for HMAC signing
 *   BACKEND_ORIGIN       — backend URL (e.g. https://m.taleon.work.gd)
 *
 * KV namespace binding:
 *   RATE_LIMIT — for IP-based rate limiting
 */

// Endpoints exempt from force-update version gate (minimum viable path)
const VERSION_GATE_WHITELIST = ["/health", "/version", "/auth/magic-link/verify"];

const COOKIE_NAME = "octile_uid";
const COOKIE_MAX_AGE = 10 * 365 * 24 * 3600; // ~10 years

const ALLOWED_ORIGINS = [
  "https://app.octile.eu.cc",
  "https://octileapp.gitlab.io",
  "https://mtaleon.github.io",
  "https://sol.octile.eu.cc",
  "https://2048.octile.eu.cc",
  "https://mine.octile.eu.cc",
  "https://mj.octile.eu.cc",
  "https://map.octile.eu.cc",
  // Transport PWAs (10 apps)
  "https://iilha.github.io",
  "https://bus.transport-pwa.com",
  "https://etf.transport-pwa.com",
  "https://mrt.transport-pwa.com",
  "https://oil.transport-pwa.com",
  "https://rail.transport-pwa.com",
  "https://stock.transport-pwa.com",
  "https://thsr.transport-pwa.com",
  "https://youbike.transport-pwa.com",
  "https://weather.transport-pwa.com",
  "https://earthquake.transport-pwa.com",
  // Dev origins
  "http://localhost:8080",
  "http://localhost:8371",
  "http://127.0.0.1:8080",
  "http://127.0.0.1:8371",
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Debug endpoint to verify request.cf is populated
    if (url.pathname === "/whereami") {
      return Response.json({ cf: request.cf || null });
    }

    // --- Per-request context (no module-level mutable state) ---
    const reqOrigin = request.headers.get("Origin");
    const corsOrigin = (reqOrigin && ALLOWED_ORIGINS.some(o => reqOrigin === o)) ? reqOrigin : "*";
    const existingUUID = getCookieUUID(request);
    // Fallback for Android/iOS file:// protocol: extract UUID from query string
    const queryUUID = url.searchParams.get("uuid");

    // Legacy fallback: read body UUID for old Android clients (only for /score endpoint)
    // This preserves identity continuity for old APKs that don't send ?uuid or cookie
    let bodyUUID = null;
    if (request.method === "POST" && url.pathname === "/score" && !existingUUID && !queryUUID) {
      try {
        const body = await request.clone().json();
        const candidateUUID = body.browser_uuid;
        // Validate UUID format (36 chars, standard UUID v4 pattern)
        if (candidateUUID && isValidUUID(candidateUUID)) {
          bodyUUID = candidateUUID;
        }
      } catch {
        // Invalid JSON or missing field - ignore and generate new UUID
      }
    }

    // Priority: cookie > query > body (legacy) > generate new
    // Consolidate UUID selection and source determination in one place
    const needsUUID = !existingUUID && !queryUUID && !bodyUUID;
    let cookieUUID;
    let uuidSource;

    if (existingUUID) {
      cookieUUID = existingUUID;
      uuidSource = "cookie";
    } else if (queryUUID) {
      cookieUUID = queryUUID;
      uuidSource = "query";
    } else if (bodyUUID) {
      cookieUUID = bodyUUID;
      uuidSource = "body";
    } else {
      cookieUUID = crypto.randomUUID();
      uuidSource = "generated";
    }

    // isNewCookie = true if we didn't have a cookie before (includes body UUID case for migration)
    // This allows old Android clients to get a cookie set, enabling natural migration
    const isNewCookie = !existingUUID && cookieUUID !== null;
    const isAllowedOrigin = corsOrigin !== "*";

    // Save request.cf to ctx so it survives Request reconstruction (e.g., legacy /score transform)
    const cf = request.cf || {};

    const ctx = { corsOrigin, cookieUUID, isNewCookie, isAllowedOrigin, uuidSource, cf };

    // CORS preflight
    if (request.method === "OPTIONS") {
      // Special handling for /events endpoint (custom headers)
      if (url.pathname === "/events") {
        return handleEventsOptions(ctx);
      }
      return corsResponse(ctx, new Response(null, { status: 204 }));
    }

    // --- Force update version gate (Layer 2) ---
    // MIN_VERSION_CODE is set via wrangler secret; 0 or absent = disabled
    const minVersion = parseInt(env.MIN_VERSION_CODE || "0", 10);
    if (minVersion > 0) {
      const clientVersion = parseInt(request.headers.get("X-App-Version") || "0", 10);
      const isWhitelisted = VERSION_GATE_WHITELIST.some(p => url.pathname === p || url.pathname.startsWith(p));
      if (clientVersion > 0 && clientVersion < minVersion && !isWhitelisted) {
        return withCookieUUID(ctx, corsResponse(ctx, new Response(JSON.stringify({
          error: "UPDATE_REQUIRED",
          minVersionCode: minVersion,
          forceReason: env.FORCE_REASON || "",
        }), {
          status: 426,
          headers: { "Content-Type": "application/json" },
        })));
      }
    }

    // Route: GET /config/steam — feature flags for Steam client
    if (request.method === "GET" && url.pathname === "/config/steam") {
      return handleSteamConfig(env, ctx);
    }

    // Route: POST /score — submit score (proxied + validated) [Octile legacy]
    if (request.method === "POST" && url.pathname === "/score") {
      return handleScoreSubmit(request, env, ctx);
    }

    // Route: POST /scores — unified score submission for all games
    if (request.method === "POST" && url.pathname === "/scores") {
      return handleUnifiedScoreSubmit(request, env, ctx);
    }

    // Route: POST /sudoku/score — Sudoku game score (redirects to /scores)
    if (request.method === "POST" && url.pathname === "/sudoku/score") {
      return handleUnifiedScoreSubmit(request, env, ctx, "sudoku");
    }

    // Route: POST /2048/score — 2048 game score (redirects to /scores)
    if (request.method === "POST" && url.pathname === "/2048/score") {
      return handleUnifiedScoreSubmit(request, env, ctx, "2048");
    }

    // Route: GET /health — lightweight backend health check
    if (request.method === "GET" && url.pathname === "/health") {
      return handleHealth(env, ctx);
    }

    // Route: GET /puzzle/{n} — proxy individual puzzle
    const puzzleMatch = url.pathname.match(/^\/puzzle\/(\d+)$/);
    if (request.method === "GET" && puzzleMatch) {
      return proxyToBackend(request, env, ctx, url.pathname);
    }

    // Route: GET /levels — level counts
    if (request.method === "GET" && url.pathname === "/levels") {
      return proxyToBackend(request, env, ctx, url.pathname);
    }

    // Route: GET /level/{name}/puzzle/{slot} — level-based puzzle
    const levelMatch = url.pathname.match(/^\/level\/(easy|medium|hard|hell)\/puzzle\/(\d+)$/);
    if (request.method === "GET" && levelMatch) {
      return proxyToBackend(request, env, ctx, url.pathname);
    }

    // Route: GET /scoreboard, GET /puzzles, GET /leaderboard, GET /version — pass through to backend
    if (request.method === "GET" && (url.pathname === "/scoreboard" || url.pathname === "/puzzles" || url.pathname === "/leaderboard" || url.pathname === "/version")) {
      return proxyToBackend(request, env, ctx, url.pathname);
    }

    // Route: GET /player/{uuid}/stats, GET /player/{uuid}/elo — player stats
    const playerMatch = url.pathname.match(/^\/player\/[^/]+\/(stats|elo)$/);
    if (request.method === "GET" && playerMatch) {
      return proxyToBackend(request, env, ctx, url.pathname);
    }

    // Route: POST /auth/session — exchange Turnstile token for session JWT
    // MUST come before generic /auth/* catch-all
    if (request.method === "POST" && url.pathname === "/auth/session") {
      return handleSessionBootstrap(request, env, ctx);
    }

    // Route: /auth/*, /sync/*, /league/* — proxy auth, sync, and league endpoints
    if (url.pathname.startsWith("/auth/") || url.pathname.startsWith("/sync/") || url.pathname.startsWith("/league/")) {
      return proxyAuthToBackend(request, env, ctx, url.pathname);
    }

    // Route: GET /daily-challenge/* — daily challenge puzzle + scoreboard
    if (request.method === "GET" && url.pathname.startsWith("/daily-challenge/")) {
      return proxyToBackend(request, env, ctx, url.pathname);
    }

    // Route: POST /feedback — submit feedback
    if (request.method === "POST" && url.pathname === "/feedback") {
      return proxyAuthToBackend(request, env, ctx, url.pathname);
    }

    // Route: POST /events — event tracking for transport PWAs
    if (request.method === "POST" && url.pathname === "/events") {
      return handleEventSubmission(request, env, ctx);
    }

    return withCookieUUID(ctx, corsResponse(ctx, new Response(JSON.stringify({ error: "not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    })));
  },
};

// ---------------------------------------------------------------------------
// Steam config — KV-backed feature flags with hardcoded fallback
// ---------------------------------------------------------------------------

const STEAM_CONFIG_KV_KEY = "steam_config_v1";

const DEFAULT_STEAM_FLAGS = {
  config_version: 1,
  demo: false,
  steam: {
    phase: "phase1",
    ttl_seconds: 300,
    features: {
      energy: false,
      diamond_multiplier: false,
      daily_tasks: false,
      league: false,
      inbox: false,
      elo_profile: false,
      rating_leaderboard: false,
      gamepad: true,
    }
  }
};

async function handleSteamConfig(env, ctx) {
  let flags = null;
  if (env.STEAM_CONFIG) {
    try {
      flags = await env.STEAM_CONFIG.get(STEAM_CONFIG_KV_KEY, { type: "json" });
    } catch (_) {
      flags = null;
    }
  }
  if (!flags) flags = DEFAULT_STEAM_FLAGS;
  return withCookieUUID(ctx, corsResponse(ctx, new Response(JSON.stringify(flags), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=60"
    }
  })));
}

// ---------------------------------------------------------------------------
// Health check — proxy to backend, return only { status }
// ---------------------------------------------------------------------------

async function handleHealth(env, ctx) {
  const cacheKey = new Request("https://cache.internal/health", { method: "GET" });
  const cache = caches.default;
  let cached = await cache.match(cacheKey);
  if (cached) return withCookieUUID(ctx, corsResponse(ctx, cached.clone()));

  try {
    const origin = env.BACKEND_ORIGIN || "https://m.taleon.work.gd";
    const versionResp = await fetch(origin + "/octile/version", { signal: AbortSignal.timeout(5000) });
    if (!versionResp.ok) {
      // Don't cache errors — bypass cache and return immediately
      await cache.delete(cacheKey);
      return corsResponse(ctx, new Response(JSON.stringify({ status: "error" }), {
        status: 502, headers: { "Content-Type": "application/json" },
      }));
    }
    const vd = await versionResp.json();
    const body = { status: "ok" };
    if (vd.data_version) body.data_version = vd.data_version;
    if (vd.ordering_id) body.ordering_id = vd.ordering_id;
    const response = new Response(JSON.stringify(body), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60, stale-while-revalidate=30",
      },
    });
    // Only cache successful responses
    if (body.status === "ok") {
      await cache.put(cacheKey, response.clone());
    }
    return withCookieUUID(ctx, corsResponse(ctx, response));
  } catch {
    // Don't cache errors
    await cache.delete(cacheKey);
    return corsResponse(ctx, new Response(JSON.stringify({ status: "error" }), {
      status: 502, headers: { "Content-Type": "application/json" },
    }));
  }
}

// ---------------------------------------------------------------------------
// Score submission handler
// ---------------------------------------------------------------------------

async function handleScoreSubmit(request, env, ctx) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(ctx, 400, "invalid JSON");
  }

  // Transform legacy Octile payload to unified format
  const unifiedBody = {
    game_id: "octile",
    browser_uuid: body.browser_uuid || crypto.randomUUID(),
    submission_id: body.submission_id || crypto.randomUUID(),
    score_value: body.resolve_time,
    time_seconds: body.resolve_time,
    platform: body.platform || "web",
    ota_version: body.ota_version_code || null,
    game_data: {
      puzzle_number: body.puzzle_number,
      solution: body.solution,
      moves: body.moves,
      resolve_time: body.resolve_time,
      elo_before: body.elo_before,
      elo_after: body.elo_after,
      elo_change: body.elo_change,
    },
    client_timestamp: body.timestamp_utc || new Date().toISOString(),
  };

  // Create a new request with unified format
  const unifiedRequest = new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: JSON.stringify(unifiedBody),
  });

  // Forward to unified handler (bypasses Turnstile, uses HMAC only)
  return handleUnifiedScoreSubmit(unifiedRequest, env, ctx);
}

// ---------------------------------------------------------------------------
// Unified score submission (all games)
// ---------------------------------------------------------------------------

async function handleUnifiedScoreSubmit(request, env, ctx, forceGameId = null) {
  // Parse request body
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return errorResponse(ctx, 400, "invalid json body");
  }

  // If forceGameId is provided (e.g., from /sudoku/score alias), inject it
  if (forceGameId) {
    body.game_id = forceGameId;
  }

  // Validate required fields
  if (!body.game_id || !body.browser_uuid || !body.submission_id || body.score_value === undefined) {
    return errorResponse(ctx, 400, "missing required fields (game_id, browser_uuid, submission_id, score_value)");
  }

  // Generate correlation ID for request tracing (or reuse client-provided one)
  const requestId = request.headers.get("X-Request-ID") || crypto.randomUUID();

  // Extract Cloudflare geo data from ctx.cf (survives Request reconstruction)
  const cf = ctx.cf || {};
  const geoData = {
    country: cf.country || null,       // ISO 3166-1 alpha-2 (e.g., 'US', 'CN')
    region: cf.region || null,         // Region/state (e.g., 'California', 'Beijing')
    city: cf.city || null,             // City name (e.g., 'San Francisco')
    colo: cf.colo || null,             // Cloudflare colo code (e.g., 'SJC', 'LAX')
    timezone: cf.timezone || null,     // IANA timezone (e.g., 'America/Los_Angeles')
  };

  // UUID source already determined in ctx (for backend logging)
  const uuidSource = ctx.uuidSource || "unknown";

  // Prepare payload for backend
  const payload = JSON.stringify(body);

  // CRITICAL SECURITY: Generate HMAC signature to prove request came from worker
  // Prevents direct backend bypass attacks
  if (!env.WORKER_HMAC_SECRET) {
    return errorResponse(ctx, 500, "server misconfigured (missing HMAC secret)");
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = await hmacSign(payload + timestamp, env.WORKER_HMAC_SECRET);

  // Forward to backend unified endpoint
  const backendURL = (env.BACKEND_ORIGIN || "https://m.taleon.work.gd") + "/octile/scores";
  const headers = buildForwardHeaders(request, ctx, { json: true, includeAuth: true }, geoData, uuidSource);

  // Add security and tracing headers
  headers["X-Request-ID"] = requestId;
  headers["X-Worker-Signature"] = signature;
  headers["X-Worker-Timestamp"] = timestamp;

  const backendResp = await fetch(backendURL, {
    method: "POST",
    headers,
    body: payload,
  });

  const respBody = await backendResp.text();

  // Include Request-ID in response headers for client debugging
  const responseHeaders = {
    "Content-Type": "application/json",
    "X-Request-ID": requestId,
  };

  return withCookieUUID(ctx, corsResponse(ctx, new Response(respBody, {
    status: backendResp.status,
    headers: responseHeaders,
  })));
}

// ---------------------------------------------------------------------------
// Turnstile verification
// ---------------------------------------------------------------------------

async function verifyTurnstile(token, secret, clientIP) {
  const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      secret: secret,
      response: token,
      remoteip: clientIP,
    }),
  });
  const data = await resp.json();
  return data.success === true;
}

// ---------------------------------------------------------------------------
// IP rate limiting via KV
// ---------------------------------------------------------------------------

async function checkIPRateLimit(kv, ip) {
  const key = `rl:${ip}`;
  const record = await kv.get(key);

  if (record) {
    const count = parseInt(record, 10);
    if (count >= 10) {
      // Max 10 submissions per minute per IP
      return true;
    }
    await kv.put(key, (count + 1).toString(), { expirationTtl: 60 });
  } else {
    await kv.put(key, "1", { expirationTtl: 60 });
  }
  return false;
}

async function checkIPRateLimitStrict(kv, ip, maxRequests) {
  const key = `rl:events:${ip}`; // Separate namespace from score rate limit
  const record = await kv.get(key);

  if (record) {
    const count = parseInt(record, 10);
    if (count >= maxRequests) return true; // Rate limited
    await kv.put(key, (count + 1).toString(), { expirationTtl: 60 });
  } else {
    await kv.put(key, "1", { expirationTtl: 60 });
  }
  return false;
}

// ---------------------------------------------------------------------------
// HMAC signing
// ---------------------------------------------------------------------------

async function hmacSign(message, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

// ---------------------------------------------------------------------------
// JWT helpers
// ---------------------------------------------------------------------------

// Base64url encoding (JWT standard - NOT plain base64)
function base64url(str) {
  return btoa(str)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function createJWT(claims, secret) {
  const header = { alg: "HS256", typ: "JWT" };
  const encodedHeader = base64url(JSON.stringify(header));
  const encodedClaims = base64url(JSON.stringify(claims));
  const data = `${encodedHeader}.${encodedClaims}`;

  const signature = await hmacSign(data, secret);
  const encodedSig = base64url(atob(signature)); // hmacSign returns base64, convert to base64url

  return `${data}.${encodedSig}`;
}

async function verifyJWT(token, secret) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedClaims, encodedSig] = parts;
  const data = `${encodedHeader}.${encodedClaims}`;

  const expectedSig = await hmacSign(data, secret);
  const normalizedExpected = base64url(atob(expectedSig));

  // Timing-safe comparison (prevent side-channel attacks)
  const encoder = new TextEncoder();
  const sigBytes = encoder.encode(encodedSig);
  const expectedBytes = encoder.encode(normalizedExpected);

  if (sigBytes.length !== expectedBytes.length) return null;

  try {
    const isValid = await crypto.subtle.timingSafeEqual(sigBytes, expectedBytes);
    if (!isValid) return null;
  } catch {
    return null; // timingSafeEqual throws if lengths mismatch (already checked above)
  }

  try {
    // Decode base64url (convert back to base64 first)
    const base64Claims = encodedClaims
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    const claims = JSON.parse(atob(base64Claims));

    // Verify standard claims
    if (claims.iss !== "octile-worker") return null;
    if (claims.aud !== "events") return null;
    if (claims.exp && claims.exp * 1000 < Date.now()) return null; // Expired

    return claims;
  } catch {
    return null;
  }
}

async function sha256(message) {
  const encoder = new TextEncoder();
  const data = encoder.encode(message);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

// ---------------------------------------------------------------------------
// Proxy GET requests to backend
// ---------------------------------------------------------------------------

async function proxyToBackend(request, env, ctx, pathname) {
  const url = new URL(request.url);
  const backendURL = (env.BACKEND_ORIGIN || "https://m.taleon.work.gd") + "/octile" + pathname + url.search;
  const headers = buildForwardHeaders(request, ctx);
  const resp = await fetch(backendURL, { headers });
  const body = await resp.text();
  const ct = resp.headers.get("Content-Type") || "application/json";
  return withCookieUUID(ctx, corsResponse(ctx, new Response(body, {
    status: resp.status,
    headers: { "Content-Type": ct },
  })));
}

// ---------------------------------------------------------------------------
// Proxy auth requests to backend (POST/DELETE body + Authorization header)
// ---------------------------------------------------------------------------

async function proxyAuthToBackend(request, env, ctx, pathname) {
  const url = new URL(request.url);
  const backendURL = (env.BACKEND_ORIGIN || "https://m.taleon.work.gd") + "/octile" + pathname + url.search;
  const headers = buildForwardHeaders(request, ctx, { json: true, includeAuth: true });

  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.text();
  }

  const resp = await fetch(backendURL, init);

  // Pass through redirects (e.g. Google OAuth)
  if (resp.status >= 300 && resp.status < 400) {
    return new Response(null, {
      status: resp.status,
      headers: { "Location": resp.headers.get("Location") || "" },
    });
  }

  const body = await resp.text();
  // Preserve Content-Type from backend (may be text/html for OAuth callback pages)
  const ct = resp.headers.get("Content-Type") || "application/json";
  return withCookieUUID(ctx, corsResponse(ctx, new Response(body, {
    status: resp.status,
    headers: { "Content-Type": ct },
  })));
}

// ---------------------------------------------------------------------------
// Session bootstrap (Turnstile → JWT)
// ---------------------------------------------------------------------------

async function handleSessionBootstrap(request, env, ctx) {
  try {
    const body = await request.json();

    // Validate required fields
    if (!body.turnstile_token || !body.device_info?.browser_uuid) {
      return errorResponse(ctx, 400, "Missing turnstile_token or device_info");
    }

    // Verify Turnstile token
    const clientIP = request.headers.get("CF-Connecting-IP") || "";
    if (!clientIP) {
      return errorResponse(ctx, 403, "Unable to verify request origin");
    }

    if (!env.CF_TURNSTILE_SECRET) {
      return errorResponse(ctx, 500, "Server misconfigured (missing Turnstile secret)");
    }

    const turnstileValid = await verifyTurnstile(body.turnstile_token, env.CF_TURNSTILE_SECRET, clientIP);
    if (!turnstileValid) {
      return errorResponse(ctx, 403, "Invalid Turnstile token");
    }

    // Rate limit: prevent session token farming (stricter than event rate limit)
    if (env.RATE_LIMIT) {
      const key = `rl:session:${clientIP}`;
      const record = await env.RATE_LIMIT.get(key);
      if (record) {
        const count = parseInt(record, 10);
        if (count >= 5) { // Max 5 session requests per minute per IP
          return errorResponse(ctx, 429, "Too many session requests");
        }
        await env.RATE_LIMIT.put(key, (count + 1).toString(), { expirationTtl: 60 });
      } else {
        await env.RATE_LIMIT.put(key, "1", { expirationTtl: 60 });
      }
    }

    // Generate device fingerprint hash
    const fingerprintHash = await sha256(JSON.stringify(body.device_info.fingerprint || {}));

    // Create JWT (P0: 6h expiry for tighter security boundary)
    const jti = crypto.randomUUID();
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + 21600; // 6h (not 24h - reduces token leak impact)

    // Hash IP for privacy (don't store plaintext)
    const ipHash = await sha256(clientIP);

    const claims = {
      iss: "octile-worker",
      aud: "events",
      jti,
      sub: body.device_info.browser_uuid,
      ip_hash: ipHash,
      platform: body.device_info.platform || "web",
      fingerprint: fingerprintHash,
      iat,
      exp,
    };

    if (!env.WORKER_HMAC_SECRET) {
      return errorResponse(ctx, 500, "Server misconfigured (missing HMAC secret)");
    }

    const sessionToken = await createJWT(claims, env.WORKER_HMAC_SECRET);

    // Store session metadata in KV (24h TTL for device trust window)
    if (env.SESSION_STORE) {
      try {
        await env.SESSION_STORE.put(`session:${jti}`, JSON.stringify({
          browser_uuid: body.device_info.browser_uuid,
          ip: clientIP,
          platform: body.device_info.platform || "web",
          fingerprint: fingerprintHash,
          turnstile_issued_at: new Date(iat * 1000).toISOString(),
          created_at: new Date(iat * 1000).toISOString(),
          last_used: new Date(iat * 1000).toISOString(),
          risk_score: 0,
          ip_changes: 0,
        }), { expirationTtl: 86400 }); // Keep 24h for device trust
      } catch (e) {
        console.error('[Session] KV store failed:', e);
        // Continue anyway - session token still works without KV (no revocation capability)
      }
    }

    return withCookieUUID(ctx, corsResponse(ctx, new Response(JSON.stringify({
      session_token: sessionToken,
      expires_at: new Date(exp * 1000).toISOString(),
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
  } catch (e) {
    console.error('[Session] Bootstrap failed:', e);
    return errorResponse(ctx, 500, "Session creation failed");
  }
}

// ---------------------------------------------------------------------------
// Event tracking (transport PWAs)
// ---------------------------------------------------------------------------

async function handleEventsOptions(ctx) {
  // CORS preflight for custom headers (session token + turnstile)
  if (!ctx.isAllowedOrigin) {
    return new Response("Origin not allowed", { status: 403 });
  }

  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": ctx.corsOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Player-UUID, X-Turnstile-Token, X-Session-Token",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Max-Age": "86400"
    }
  });
}

async function handleEventSubmission(request, env, ctx) {
  try {
    const body = await request.json();

    // --- Two-path origin gate (MUST run before forwarding) ---
    const origin = request.headers.get("Origin");
    const hasOrigin = !!origin && origin !== "null"; // "null" string counts as no-origin

    if (hasOrigin) {
      // Path A: Browser with Origin → must be allowlisted
      if (!ctx.isAllowedOrigin) {
        return errorResponse(ctx, 403, "Origin not allowed");
      }

      // Standard rate limit for allowlisted origins (protects against XSS/automation)
      const clientIP = request.headers.get("CF-Connecting-IP") || "";
      if (clientIP && env.RATE_LIMIT) {
        const limited = await checkIPRateLimit(env.RATE_LIMIT, clientIP); // 10/min
        if (limited) {
          return errorResponse(ctx, 429, "Rate limit exceeded");
        }
      }
    } else {
      // Path B: No Origin (WebView/file://) → require session token or Turnstile
      const sessionToken = request.headers.get("X-Session-Token");
      const turnstileToken = request.headers.get("X-Turnstile-Token");

      if (sessionToken) {
        // New path: Verify session JWT
        if (!env.WORKER_HMAC_SECRET) {
          return errorResponse(ctx, 500, "Server misconfigured (missing HMAC secret)");
        }

        const claims = await verifyJWT(sessionToken, env.WORKER_HMAC_SECRET);
        if (!claims) {
          return errorResponse(ctx, 401, "Invalid or expired session token");
        }

        // Optional: Check session in KV (for revocation + risk scoring)
        const clientIP = request.headers.get("CF-Connecting-IP") || "";
        const currentIPHash = await sha256(clientIP);
        let ipMismatch = false;

        if (env.SESSION_STORE) {
          try {
            const session = await env.SESSION_STORE.get(`session:${claims.jti}`);
            if (!session) {
              return errorResponse(ctx, 401, "Session revoked");
            }

            // Update last_used timestamp + track IP changes
            const sessionData = JSON.parse(session);
            sessionData.last_used = new Date().toISOString();

            // P1: IP mismatch → risk signal (compare hashes)
            if (claims.ip_hash !== currentIPHash) {
              ipMismatch = true;
              sessionData.ip_changes = (sessionData.ip_changes || 0) + 1;
              console.warn('[Session] IP changed (hash mismatch), total changes:', sessionData.ip_changes);
            }

            await env.SESSION_STORE.put(`session:${claims.jti}`, JSON.stringify(sessionData), {
              expirationTtl: 86400,
            });
          } catch (e) {
            console.error('[Session] KV check failed:', e);
            // Continue anyway - token is still valid even if KV fails
          }
        } else {
          // No KV available, still check IP for logging
          if (claims.ip_hash !== currentIPHash) {
            ipMismatch = true;
            console.warn('[Session] IP changed (KV unavailable, hash mismatch)');
          }
        }

        // P1: IP mismatch → stricter rate limit (10/min instead of 30/min)
        if (ipMismatch && env.RATE_LIMIT) {
          const limited = await checkIPRateLimitStrict(env.RATE_LIMIT, clientIP, 10);
          if (limited) {
            return errorResponse(ctx, 429, "Rate limit exceeded (IP changed)");
          }
        }

      } else if (turnstileToken) {
        // Legacy path: Verify Turnstile directly
        const clientIP = request.headers.get("CF-Connecting-IP") || "";
        if (!clientIP) {
          return errorResponse(ctx, 403, "Unable to verify request origin");
        }

        if (!env.CF_TURNSTILE_SECRET) {
          return errorResponse(ctx, 500, "Server misconfigured (missing Turnstile secret)");
        }

        const turnstileValid = await verifyTurnstile(turnstileToken, env.CF_TURNSTILE_SECRET, clientIP);
        if (!turnstileValid) {
          return errorResponse(ctx, 403, "Invalid Turnstile token");
        }

        // Stricter rate limit for no-origin requests (30/min vs 10/min for scores)
        if (env.RATE_LIMIT) {
          const limited = await checkIPRateLimitStrict(env.RATE_LIMIT, clientIP, 30);
          if (limited) {
            return errorResponse(ctx, 429, "Rate limit exceeded");
          }
        }
      } else {
        return errorResponse(ctx, 403, "Authentication required (X-Session-Token or X-Turnstile-Token)");
      }
    }

    // Validate required fields (browser_uuid is optional, worker provides it)
    if (!body.app_id || !body.event_type || !body.event_name) {
      return errorResponse(ctx, 400,
        "Missing required fields: app_id, event_type, event_name");
    }

    // Fix #4: Byte size limit (not character count)
    const bodyBytes = new TextEncoder().encode(JSON.stringify(body)).length;
    if (bodyBytes > 4096) {
      return errorResponse(ctx, 413, "Event payload too large (max 4KB)");
    }

    // Worker's cookie UUID is authoritative (prevents identity spoofing)
    // Fallback hierarchy: cookie (trustworthy) > client (migration) > random (new session)
    const effectiveUUID = ctx.cookieUUID || body.browser_uuid || crypto.randomUUID();

    // Transform to unified score format (Fix #1: namespaced game_id)
    const scorePayload = {
      game_id: 'tpwa_' + body.app_id,
      client_type: 'transport-pwa',
      browser_uuid: effectiveUUID, // Worker-controlled, not client
      submission_id: body.submission_id || crypto.randomUUID(),
      score_value: 0,
      time_seconds: 0,  // Fix #6: Not null
      platform: body.platform || 'web',
      ota_version: normalizeOtaVersion(body.event_props?.ota_version),
      game_data: normalizeGameData({
        event_type: body.event_type,
        event_name: body.event_name,
        event_props: body.event_props || {},
        client_timestamp: body.timestamp_utc,
        client_uuid: body.browser_uuid, // Keep original for migration tracking
      }),
      client_timestamp: body.timestamp_utc || new Date().toISOString()
    };

    // Forward to backend /octile/scores
    const backendOrigin = env.BACKEND_ORIGIN || "https://m.taleon.work.gd";
    const backendURL = backendOrigin + "/octile/scores";

    const timestamp = Math.floor(Date.now() / 1000).toString(); // Seconds (match /scores behavior)
    const hmacPayload = JSON.stringify(scorePayload);
    let signature = "";
    if (env.WORKER_HMAC_SECRET) {
      signature = await hmacSign(hmacPayload + timestamp, env.WORKER_HMAC_SECRET);
    }

    const headers = {
      "Content-Type": "application/json",
      "X-Player-UUID": effectiveUUID, // Worker-controlled
      "X-Forwarded-For": request.headers.get("CF-Connecting-IP") || "",
      "X-Real-IP": request.headers.get("CF-Connecting-IP") || "",
      "X-Worker-Signature": signature,
      "X-Worker-Timestamp": timestamp
    };

    // Add geo data if available
    if (ctx.cf) {
      if (ctx.cf.country) headers["X-Geo-Country"] = ctx.cf.country;
      if (ctx.cf.region) headers["X-Geo-Region"] = ctx.cf.region;
      if (ctx.cf.city) headers["X-Geo-City"] = ctx.cf.city;
      if (ctx.cf.colo) headers["X-Geo-Colo"] = ctx.cf.colo;
      if (ctx.cf.timezone) headers["X-Geo-Timezone"] = ctx.cf.timezone;
    }

    const response = await fetch(backendURL, {
      method: "POST",
      headers,
      body: hmacPayload
    });

    const responseData = await response.text();
    return withCookieUUID(ctx, corsResponse(ctx, new Response(responseData, {
      status: response.status,
      headers: { "Content-Type": "application/json" }
    })));

  } catch (e) {
    console.error('Event submission error:', e);
    return errorResponse(ctx, 500, "Event submission failed");
  }
}

function normalizeOtaVersion(val) {
  if (val === null || val === undefined) return null;
  const parsed = parseInt(val);
  return isNaN(parsed) ? null : parsed;
}

function normalizeGameData(data) {
  if (typeof data !== 'object' || data === null) return {};
  if (JSON.stringify(data).length > 3000) return { error: 'game_data_truncated' };
  return data;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildForwardHeaders(request, ctx, opts = {}, geoData = null, uuidSource = null) {
  const clientIP = request.headers.get("CF-Connecting-IP") || "";
  const headers = {
    "User-Agent": request.headers.get("User-Agent") || "",
    "X-Forwarded-For": clientIP,
    "X-Real-IP": clientIP,
  };
  if (opts.json) {
    headers["Content-Type"] = "application/json";
  }
  if (ctx.cookieUUID) {
    headers["X-Player-UUID"] = ctx.cookieUUID;
  }
  if (opts.includeAuth) {
    const auth = request.headers.get("Authorization");
    if (auth) headers["Authorization"] = auth;
  }

  // Forward geo data if provided
  if (geoData) {
    if (geoData.country) headers["X-Geo-Country"] = geoData.country;
    if (geoData.region) headers["X-Geo-Region"] = geoData.region;
    if (geoData.city) headers["X-Geo-City"] = geoData.city;
    if (geoData.colo) headers["X-Geo-Colo"] = geoData.colo;
    if (geoData.timezone) headers["X-Geo-Timezone"] = geoData.timezone;
  }

  // Forward UUID source for backend logging
  if (uuidSource) {
    headers["X-UUID-Source"] = uuidSource;
  }

  return headers;
}

function corsResponse(ctx, response) {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", ctx.corsOrigin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-App-Version, X-Player-UUID, X-Turnstile-Token, X-Session-Token");
  if (ctx.isAllowedOrigin) {
    headers.set("Access-Control-Allow-Credentials", "true");
  }
  headers.set("Access-Control-Expose-Headers", "X-Cookie-UUID");
  return new Response(response.body, {
    status: response.status,
    headers,
  });
}

// ---------------------------------------------------------------------------
// Cookie UUID helpers
// ---------------------------------------------------------------------------

function isValidUUID(uuid) {
  // Validate UUID v4 format: 8-4-4-4-12 hex chars with hyphens
  // Example: 550e8400-e29b-41d4-a716-446655440000
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return typeof uuid === 'string' && uuid.length === 36 && uuidRegex.test(uuid);
}

function getCookieUUID(request) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const match = cookieHeader.match(new RegExp("(?:^|;\\s*)" + COOKIE_NAME + "=([^;]+)"));
  return match ? match[1] : null;
}

function withCookieUUID(ctx, response) {
  if (!ctx.cookieUUID) return response;
  const headers = new Headers(response.headers);
  // Only send UUID header when we generated a new one (prevents Android localStorage overwrite)
  if (ctx.isNewCookie) {
    headers.set("X-Cookie-UUID", ctx.cookieUUID);
  }
  // Only set cookie for allowlisted origins (cookie is ignored on CORS * anyway)
  // Only set when this is a new cookie (no existing octile_uid in request)
  if (ctx.isAllowedOrigin && ctx.isNewCookie) {
    const isLocalhost = ctx.corsOrigin.startsWith("http://localhost") || ctx.corsOrigin.startsWith("http://127.0.0.1");
    const cookieFlags = isLocalhost
      ? "Path=/; HttpOnly; SameSite=Lax"
      : "Path=/; HttpOnly; Secure; SameSite=None";
    headers.append("Set-Cookie",
      `${COOKIE_NAME}=${ctx.cookieUUID}; ${cookieFlags}; Max-Age=${COOKIE_MAX_AGE}`);
  }
  return new Response(response.body, {
    status: response.status,
    headers,
  });
}

function errorResponse(ctx, status, detail) {
  return withCookieUUID(ctx, corsResponse(ctx, new Response(JSON.stringify({ detail }), {
    status,
    headers: { "Content-Type": "application/json" },
  })));
}
