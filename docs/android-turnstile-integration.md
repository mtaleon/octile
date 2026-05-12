# Android Turnstile Integration Guide

## Overview
This guide implements Cloudflare Turnstile in Android WebView to pass the Worker security gate for `/events` endpoint.

## Prerequisites
- Cloudflare Turnstile site key (get from Cloudflare Dashboard)
- Android project with WebView

## Implementation Steps

### Step 1: Get Turnstile Site Key
1. Go to Cloudflare Dashboard → Turnstile
2. Create new site or use existing
3. Note down:
   - Site key (public, goes in client)
   - Secret key (already in Worker as `CF_TURNSTILE_SECRET`)

### Step 2: Choose Implementation Approach

#### Option A: Invisible Widget in WebView (Recommended)
Best for PWAs loaded in WebView where you control the HTML.

**Pros:**
- Works with existing web code
- No native bridge complexity
- Token automatically attached to fetch requests

**Cons:**
- Requires JS injection if PWA doesn't include it

#### Option B: Native Token Acquisition + Injection
Get token from native code and inject into WebView requests.

**Pros:**
- More control from native side
- Can cache tokens longer

**Cons:**
- Requires JavaScript interface bridge
- More complex implementation

### Step 3: Implement Option A (Invisible Widget)

#### 3.1 Update Transport PWA HTML
Add to each transport PWA's `index.html` (bus, mrt, etc.):

```html
<!-- In <head> -->
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>

<!-- Before </body> -->
<div id="cf-turnstile" style="position:fixed;top:-9999px;left:-9999px;"></div>

<script>
(function() {
  let turnstileToken = null;
  let widgetId = null;
  const SITE_KEY = '0x4AAAAAAAA...'; // Replace with your site key
  
  // Initialize Turnstile when script loads
  function initTurnstile() {
    if (typeof turnstile === 'undefined') {
      setTimeout(initTurnstile, 100);
      return;
    }
    
    widgetId = turnstile.render('#cf-turnstile', {
      sitekey: SITE_KEY,
      callback: function(token) {
        turnstileToken = token;
        console.log('[Turnstile] Token obtained');
      },
      'error-callback': function() {
        console.error('[Turnstile] Verification failed');
        turnstileToken = null;
      },
      'expired-callback': function() {
        console.warn('[Turnstile] Token expired, refreshing...');
        turnstileToken = null;
        turnstile.reset(widgetId);
      },
      size: 'invisible',
      theme: 'light',
    });
    
    // Auto-execute on load
    turnstile.execute('#cf-turnstile');
  }
  
  // Wait for Turnstile script to load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTurnstile);
  } else {
    initTurnstile();
  }
  
  // Get token (with retry logic)
  async function getTurnstileToken() {
    if (turnstileToken) return turnstileToken;
    
    // Wait up to 5 seconds for token
    for (let i = 0; i < 50; i++) {
      if (turnstileToken) return turnstileToken;
      await new Promise(r => setTimeout(r, 100));
    }
    
    throw new Error('Turnstile token not available');
  }
  
  // Intercept fetch to add token
  const originalFetch = window.fetch;
  window.fetch = async function(url, options = {}) {
    const urlStr = typeof url === 'string' ? url : url.url || url.href;
    
    // Add token for /events endpoint
    if (urlStr.includes('/events')) {
      try {
        const token = await getTurnstileToken();
        options.headers = options.headers || {};
        if (options.headers instanceof Headers) {
          options.headers.set('X-Turnstile-Token', token);
        } else {
          options.headers['X-Turnstile-Token'] = token;
        }
      } catch (e) {
        console.error('[Turnstile] Failed to attach token:', e);
        // Continue anyway, let server decide
      }
    }
    
    return originalFetch(url, options);
  };
})();
</script>
```

#### 3.2 Android WebView Setup

```kotlin
// app/src/main/java/com/example/transport/MainActivity.kt
package com.example.transport

import android.os.Bundle
import android.webkit.*
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        
        webView = WebView(this).apply {
            settings.apply {
                javaScriptEnabled = true // Required for Turnstile
                domStorageEnabled = true // Required for token storage
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    return false // Load URLs in WebView
                }
                
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    // Verify Turnstile initialized
                    view?.evaluateJavascript("typeof turnstile !== 'undefined'") { result ->
                        if (result == "true") {
                            android.util.Log.d("Turnstile", "Turnstile loaded successfully")
                        } else {
                            android.util.Log.w("Turnstile", "Turnstile not loaded")
                        }
                    }
                }
            }
            
            webChromeClient = WebChromeClient()
        }
        
        setContentView(webView)
        
        // Load your transport PWA
        webView.loadUrl("https://bus.transport-pwa.com")
    }
    
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
```

#### 3.3 AndroidManifest.xml Permissions

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.example.transport">
    
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    
    <application
        android:allowBackup="true"
        android:usesCleartextTraffic="false"
        android:networkSecurityConfig="@xml/network_security_config"
        ...>
        
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
```

### Step 4: Testing

#### Test 1: Verify Token Injection
```javascript
// Run in WebView DevTools (chrome://inspect on desktop)
fetch('https://api.octile.eu.cc/events', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    app_id: 'bus',
    event_type: 'test',
    event_name: 'android_turnstile_test'
  })
}).then(r => r.json()).then(console.log);

// Expected: 200 OK (not 403)
```

#### Test 2: Verify Worker Gate
```bash
# Without token (should fail)
curl -X POST https://api.octile.eu.cc/events \
  -H "Content-Type: application/json" \
  -d '{"app_id":"bus","event_type":"test","event_name":"curl_test"}'

# Expected: 403 "Turnstile token required for originless requests"
```

#### Test 3: Check Logs
```kotlin
// In WebView onPageFinished
view?.evaluateJavascript("""
  console.log('Turnstile token:', typeof turnstileToken !== 'undefined' ? 'exists' : 'missing');
""".trimIndent(), null)
```

### Step 5: Production Checklist

- [ ] Replace `SITE_KEY` with production Turnstile key
- [ ] Test on real devices (not just emulator)
- [ ] Verify token refresh on expiration
- [ ] Check network error handling
- [ ] Monitor 403 rates in production logs
- [ ] Add fallback for Turnstile script load failures

### Troubleshooting

#### Issue: "Turnstile token required" error
**Cause**: Token not being attached to request  
**Fix**: Check fetch interceptor, verify `X-Turnstile-Token` header in Network tab

#### Issue: Token always null
**Cause**: Turnstile script not loading or site key mismatch  
**Fix**: Verify site key, check CSP headers, enable DevTools to see errors

#### Issue: Works in browser, fails in WebView
**Cause**: WebView missing permissions or settings  
**Fix**: Enable `javaScriptEnabled`, `domStorageEnabled`, check Android 11+ restrictions

## Alternative: Temporary Bypass for Development

If you need immediate unblocking while implementing Turnstile:

### Worker Temporary Dev Bypass (DO NOT USE IN PRODUCTION)
```javascript
// In handleEventSubmission(), Path B section
// TEMPORARY: Allow no-origin requests without token from specific test IPs
const DEV_BYPASS_IPS = ['YOUR_DEV_IP']; // Get from /whereami endpoint
if (!hasOrigin && DEV_BYPASS_IPS.includes(clientIP)) {
  console.log('[DEV] Bypassing Turnstile for dev IP:', clientIP);
  // Skip Turnstile check, still apply rate limit
}
```

**Remove this before production deployment!**

## Next Steps
1. Implement Option A in one transport PWA (e.g., bus)
2. Test thoroughly with test site key
3. Deploy to production with production site key
4. Monitor success/failure rates
5. Roll out to remaining transport PWAs

## References
- [Cloudflare Turnstile Docs](https://developers.cloudflare.com/turnstile/)
- [Android WebView Guide](https://developer.android.com/develop/ui/views/layout/webapps/webview)
- Worker security plan: `/Users/oouyang/.claude/plans/check-worker-1-fancy-scone.md`
