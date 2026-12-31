package com.octile.app;

import android.os.Build;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.graphics.Insets;

import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import org.json.JSONObject;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class MainActivity extends Activity {

    private WebView webView;
    private static final String TAG = "Octile";
    private static final String PREFS_NAME = "octile_data";
    private static final String SITE_URL = "https://mtaleon.github.io/octile/";
    private int bundledVersionCode;
    private String bundledVersionName = "";

    // Stored between startGoogleLogin and handleGoogleSignInResult
    private String pendingBrowserUUID = "";
    private BillingClient billingClient;
    private final Map<String, ProductDetails> billingProducts = new HashMap<>();
    private static final String[] IAP_PRODUCT_IDS = {
        "world_medium", "world_hard", "world_hell", "world_all",
        "diamonds_300", "diamonds_1000", "diamonds_3600"
    };

    // WindowInsets listener installed flag
    private boolean insetsListenerInstalled = false;

    // File upload for WebView (feedback form screenshot)
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private android.webkit.ValueCallback<Uri[]> filePathCallback;

    /** JS bridge: exposes native SharedPreferences to the WebView */
    public class OctileStorage {
        private final SharedPreferences prefs;

        OctileStorage(SharedPreferences prefs) {
            this.prefs = prefs;
        }

        @JavascriptInterface
        public void setItem(String key, String value) {
            prefs.edit().putString(key, value).apply();
        }

        @JavascriptInterface
        public String getItem(String key) {
            return prefs.getString(key, null);
        }

        @JavascriptInterface
        public void removeItem(String key) {
            prefs.edit().remove(key).apply();
        }

        /** Return all keys as JSON array */
        @JavascriptInterface
        public String getAllKeys() {
            Set<String> keys = prefs.getAll().keySet();
            StringBuilder sb = new StringBuilder("[");
            boolean first = true;
            for (String k : keys) {
                if (!first) sb.append(",");
                sb.append("\"").append(k.replace("\"", "\\\"")).append("\"");
                first = false;
            }
            sb.append("]");
            return sb.toString();
        }
    }


    /** JS bridge: Google Sign-In via Credential Manager (native bottom sheet) */
    public class OctileBridge {
        @JavascriptInterface
        public void startGoogleLogin(String browserUUID) {
            pendingBrowserUUID = (browserUUID != null) ? browserUUID : "";
            runOnUiThread(() -> startGoogleSignIn());
        }

        @JavascriptInterface
        public void billingBuy(String productId) {
            runOnUiThread(() -> launchBilling(productId));
        }

        @JavascriptInterface
        public void billingRestore() {
            runOnUiThread(() -> queryOwnedPurchases());
        }

        @JavascriptInterface
        public void shareText(String text, String url) {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("text/plain");
                intent.putExtra(Intent.EXTRA_TEXT,
                    (url == null || url.isEmpty()) ? text : text + "\n" + url);
                startActivity(Intent.createChooser(intent, null));
            });
        }

        @JavascriptInterface
        public void billingConsume(String purchaseToken) {
            if (billingClient == null) return;
            ConsumeParams params = ConsumeParams.newBuilder()
                .setPurchaseToken(purchaseToken).build();
            billingClient.consumeAsync(params, (result, token) -> {});
        }

        @JavascriptInterface
        public String getDeviceInfo() {
            String sha1 = "unknown", sha256 = "unknown";
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(
                    getPackageName(), android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES);
                byte[] cert = pi.signingInfo.getApkContentsSigners()[0].toByteArray();
                java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-1");
                byte[] hash = md.digest(cert);
                StringBuilder sb = new StringBuilder();
                for (byte b : hash) sb.append(String.format("%02X:", b));
                sha1 = sb.substring(0, sb.length() - 1);
                byte[] hash256 = java.security.MessageDigest.getInstance("SHA-256").digest(cert);
                StringBuilder sb2 = new StringBuilder();
                for (byte b : hash256) sb2.append(String.format("%02X:", b));
                sha256 = sb2.substring(0, sb2.length() - 1);
            } catch (Exception e) { /* ignore */ }
            return "{\"package\":\"" + getPackageName() + "\",\"sha1\":\"" + sha1 + "\",\"sha256\":\"" + sha256 +
                   "\",\"versionCode\":" + bundledVersionCode + ",\"versionName\":\"" + bundledVersionName + "\"" +
                   ",\"webClientId\":\"" + getString(R.string.default_web_client_id).trim() + "\"}";
        }
    }

    // --- Play Billing ---
    private void initBilling() {
        billingClient = BillingClient.newBuilder(this)
            .setListener((result, purchases) -> {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
                    for (Purchase purchase : purchases) handlePurchase(purchase);
                } else if (result.getResponseCode() != BillingClient.BillingResponseCode.USER_CANCELED) {
                    jsCall("onBillingError", "\"" + result.getDebugMessage().replace("\"", "'") + "\"");
                }
            })
            .enablePendingPurchases(PendingPurchasesParams.newBuilder()
                .enableOneTimeProducts().build())
            .build();
        billingClient.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    queryProductDetails();
                    queryOwnedPurchases();
                }
            }
            @Override public void onBillingServiceDisconnected() { /* retry on next buy */ }
        });
    }

    private void queryProductDetails() {
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (String id : IAP_PRODUCT_IDS) {
            products.add(QueryProductDetailsParams.Product.newBuilder()
                .setProductId(id).setProductType(BillingClient.ProductType.INAPP).build());
        }
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
            .setProductList(products).build();
        billingClient.queryProductDetailsAsync(params, (result, queryResult) -> {
            java.util.List<ProductDetails> detailsList = queryResult.getProductDetailsList();
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) return;
            StringBuilder json = new StringBuilder("{");
            boolean first = true;
            for (ProductDetails d : detailsList) {
                billingProducts.put(d.getProductId(), d);
                if (d.getOneTimePurchaseOfferDetails() != null) {
                    if (!first) json.append(",");
                    first = false;
                    json.append("\"").append(d.getProductId()).append("\":\"")
                        .append(d.getOneTimePurchaseOfferDetails().getFormattedPrice())
                        .append("\"");
                }
            }
            json.append("}");
            jsCall("onBillingPrices", json.toString());
        });
    }

    private void launchBilling(String productId) {
        ProductDetails details = billingProducts.get(productId);
        if (details == null) { jsCall("onBillingError", "\"product_not_loaded\""); return; }
        BillingFlowParams params = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(java.util.Collections.singletonList(
                BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(details).build()))
            .build();
        billingClient.launchBillingFlow(this, params);
    }

    private void queryOwnedPurchases() {
        if (billingClient == null) return;
        QueryPurchasesParams params = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP).build();
        billingClient.queryPurchasesAsync(params, (result, purchases) -> {
            if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                for (Purchase purchase : purchases) handlePurchase(purchase);
            }
        });
    }

    private void handlePurchase(Purchase purchase) {
        if (purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED) return;
        for (String productId : purchase.getProducts()) {
            jsCall("onBillingPurchase", "\"" + productId + "\",\""
                + purchase.getPurchaseToken() + "\",\""
                + (purchase.getOrderId() == null ? "" : purchase.getOrderId()) + "\","
                + org.json.JSONObject.quote(purchase.getOriginalJson()) + ","
                + org.json.JSONObject.quote(purchase.getSignature()) + "");
        }
        // Non-consumables: acknowledge. Consumables are consumed by JS
        // after backend receipt, via billingConsume.
        if (!purchase.isAcknowledged()
                && !purchase.getProducts().toString().contains("diamonds_")) {
            AcknowledgePurchaseParams params = AcknowledgePurchaseParams.newBuilder()
                .setPurchaseToken(purchase.getPurchaseToken()).build();
            billingClient.acknowledgePurchase(params, result -> {});
        }
    }

    private void jsCall(String fn, String args) {
        if (webView == null) return;
        webView.post(() -> webView.evaluateJavascript(
            "if(window." + fn + ")" + fn + "(" + args + ")", null));
    }

    private void startGoogleSignIn() {
        String webClientId = getString(R.string.default_web_client_id).trim();
        Log.i(TAG, "Google Sign-In starting");

        try {
            GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(webClientId)
                .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build();

            CredentialManager credentialManager = CredentialManager.create(this);
            credentialManager.getCredentialAsync(
                this,
                request,
                new CancellationSignal(),
                getMainExecutor(),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse result) {
                        handleGoogleSignInResult(result);
                    }
                    @Override
                    public void onError(GetCredentialException e) {
                        String type = e.getType();
                        Log.w(TAG, "Google Sign-In failed: " + type + " — " + e.getMessage());
                        final String msg = type.replace("'", "\\'");
                        webView.post(() -> webView.evaluateJavascript(
                            "if(window.onGoogleAuthError)window.onGoogleAuthError('" + msg + "')", null));
                    }
                }
            );
        } catch (Exception e) {
            Log.e(TAG, "startGoogleSignIn exception: " + e.getMessage(), e);
            final String errMsg = (e.getMessage() != null ? e.getMessage() : "Unknown error").replace("'", "\\'");
            webView.post(() -> webView.evaluateJavascript(
                "if(window.onGoogleAuthError)window.onGoogleAuthError('" + errMsg + "')", null));
        }
    }

    private void handleGoogleSignInResult(GetCredentialResponse response) {
        try {
            GoogleIdTokenCredential credential = GoogleIdTokenCredential.createFrom(
                response.getCredential().getData()
            );
            String idToken = credential.getIdToken();
            String displayName = credential.getDisplayName() != null ? credential.getDisplayName() : "";
            String safeName = displayName.replace("'", "\\'");

            // Send ID token to backend for verification and JWT exchange
            final String browserUUID = pendingBrowserUUID;
            new Thread(() -> {
                try {
                    String backendUrl = getString(R.string.worker_url) + "/auth/google/verify";
                    URL url = new URL(backendUrl);
                    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setDoOutput(true);
                    // Include browser_uuid so backend can link anonymous scores
                    JSONObject bodyJson = new JSONObject();
                    bodyJson.put("id_token", idToken);
                    if (!browserUUID.isEmpty()) {
                        bodyJson.put("browser_uuid", browserUUID);
                    }
                    conn.getOutputStream().write(bodyJson.toString().getBytes("UTF-8"));
                    conn.getOutputStream().close();

                    if (conn.getResponseCode() == 200) {
                        String resp = readStream(conn.getInputStream());
                        JSONObject json = new JSONObject(resp);
                        String jwtToken = json.getString("access_token");
                        String name = json.optString("display_name", safeName);
                        String safeJwtName = name.replace("'", "\\'");

                        webView.post(() -> webView.evaluateJavascript(
                            "if(window.onGoogleAuthSuccess)window.onGoogleAuthSuccess('" + jwtToken + "','" + safeJwtName + "')",
                            null
                        ));
                    } else {
                        Log.w(TAG, "Google auth backend returned: " + conn.getResponseCode());
                    }
                    conn.disconnect();
                } catch (Exception e) {
                    Log.e(TAG, "Google auth backend error: " + e.getMessage());
                }
            }).start();
        } catch (Exception e) {
            Log.e(TAG, "Failed to parse Google credential: " + e.getMessage());
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Get bundled version code from package info
        try {
            android.content.pm.PackageInfo _pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            bundledVersionCode = _pi.versionCode;
            bundledVersionName = _pi.versionName;
        } catch (Exception e) {
            bundledVersionCode = 0;
        }

        // Full-screen immersive with dark status/nav bars
        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#1a1a2e"));
        window.setNavigationBarColor(Color.parseColor("#1a1a2e"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(true);
        }

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);

        // Prevent zoom
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);

        // Load local assets
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);

        webView.setBackgroundColor(Color.parseColor("#1a1a2e"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        // Register native storage bridge
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        webView.addJavascriptInterface(new OctileStorage(prefs), "NativeStorage");
        webView.addJavascriptInterface(new OctileBridge(), "OctileBridge");
        initBilling();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                // Open external links in browser
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    startActivity(intent);
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                injectSystemBarPadding(view);
                injectStorageBridge(view);
                checkForOtaUpdate(prefs);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView webView,
                    android.webkit.ValueCallback<Uri[]> callback,
                    FileChooserParams fileChooserParams) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST_CODE);
                } catch (Exception e) {
                    Log.w(TAG, "File chooser failed: " + e.getMessage());
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        // Load OTA or bundled assets
        String loadUrl = getWebLoadUrl(prefs);
        Log.i(TAG, "Loading: " + loadUrl);
        webView.loadUrl(loadUrl);

        // Handle deep link if app was launched (not resumed) via octile://auth
        handleAuthDeepLink(getIntent());
    }

    // --- OTA Update System ---

    /** Determine which web root to load: OTA dir or bundled assets */
    private String getWebLoadUrl(SharedPreferences prefs) {
        int otaVersion = prefs.getInt("ota_version", 0);
        File otaDir = new File(getFilesDir(), "ota");
        File otaIndex = new File(otaDir, "index.html");

        if (otaVersion > bundledVersionCode && otaIndex.exists()) {
            Log.i(TAG, "OTA v" + otaVersion + " available, loading from ota/");
            return "file://" + otaIndex.getAbsolutePath();
        }

        // Bundled version caught up — clean up stale OTA dir
        if (otaVersion > 0 && otaVersion <= bundledVersionCode) {
            Log.i(TAG, "Bundled v" + bundledVersionCode + " >= OTA v" + otaVersion + ", cleaning up ota/");
            deleteDir(otaDir);
            prefs.edit().remove("ota_version").apply();
        }

        return "file:///android_asset/index.html";
    }

    // Required files in OTA bundle — must all exist after extraction
    private static final String[] OTA_REQUIRED_FILES = {
        "index.html", "app.min.js", "style.css", "themes.css",
        "translations.json", "sw.js", "favicon.svg"
    };

    /** Background check for OTA updates (hardened) */
    private void checkForOtaUpdate(SharedPreferences prefs) {
        new Thread(() -> {
            try {
                int otaVersion = prefs.getInt("ota_version", 0);
                int localMax = Math.max(bundledVersionCode, otaVersion);

                // Fetch version.json
                URL url = new URL(SITE_URL + "version.json?t=" + System.currentTimeMillis());
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                String body = readStream(conn.getInputStream());
                conn.disconnect();

                JSONObject json = new JSONObject(body);
                int remoteVersion = json.optInt("otaVersionCode", json.optInt("versionCode", 0));

                if (remoteVersion <= localMax) {
                    Log.d(TAG, "OTA: up to date (local=" + localMax + ", remote=" + remoteVersion + ")");
                    return;
                }

                // C. Skip if this version previously failed
                int lastFailed = prefs.getInt("ota_last_failed", 0);
                if (remoteVersion == lastFailed) {
                    Log.d(TAG, "OTA: v" + remoteVersion + " previously failed, skipping");
                    return;
                }

                // Backend compatibility: check minApiVersion against /version endpoint
                int minApi = json.optInt("minApiVersion", 0);
                if (minApi > 0) {
                    try {
                        String workerUrl = getString(R.string.worker_url);
                        URL versionUrl = new URL(workerUrl + "/version");
                        HttpURLConnection hc = (HttpURLConnection) versionUrl.openConnection();
                        hc.setConnectTimeout(5000);
                        hc.setReadTimeout(5000);
                        String hBody = readStream(hc.getInputStream());
                        hc.disconnect();
                        JSONObject ver = new JSONObject(hBody);
                        int backendApi = ver.optInt("apiVersion", 0);
                        if (backendApi < minApi) {
                            Log.w(TAG, "OTA: backend apiVersion " + backendApi + " < required " + minApi + ", skipping");
                            return;
                        }
                    } catch (Exception e) {
                        Log.w(TAG, "OTA: backend version check failed, skipping OTA: " + e.getMessage());
                        return;
                    }
                }

                String bundleUrl = json.optString("bundleUrl", "");
                String expectedHash = json.optString("bundleHash", "");
                if (bundleUrl.isEmpty()) {
                    Log.d(TAG, "OTA: no bundleUrl in version.json");
                    return;
                }

                Log.i(TAG, "OTA: downloading v" + remoteVersion + " from " + bundleUrl);

                // Download zip
                File zipFile = new File(getCacheDir(), "ota-bundle.zip");
                downloadFile(bundleUrl, zipFile);

                // Verify zip hash
                if (!expectedHash.isEmpty()) {
                    String actualHash = "sha256:" + sha256(zipFile);
                    if (!expectedHash.equals(actualHash)) {
                        Log.e(TAG, "OTA: hash mismatch! expected=" + expectedHash + " actual=" + actualHash);
                        zipFile.delete();
                        prefs.edit().putInt("ota_last_failed", remoteVersion).apply();
                        return;
                    }
                    Log.d(TAG, "OTA: hash verified");
                }

                // B. Atomic swap: extract to ota_tmp/ first, then rename to ota/
                File otaTmp = new File(getFilesDir(), "ota_tmp");
                deleteDir(otaTmp);
                otaTmp.mkdirs();
                unzip(zipFile, otaTmp);
                zipFile.delete();

                // Verify all required files exist
                boolean allPresent = true;
                for (String fname : OTA_REQUIRED_FILES) {
                    if (!new File(otaTmp, fname).exists()) {
                        Log.e(TAG, "OTA: missing required file: " + fname);
                        allPresent = false;
                        break;
                    }
                }

                // A. Manifest-based verify: check ota_manifest.json if present
                File manifest = new File(otaTmp, "ota_manifest.json");
                if (allPresent && manifest.exists()) {
                    try {
                        JSONObject mf = new JSONObject(readStream(new FileInputStream(manifest)));
                        JSONObject files = mf.getJSONObject("files");
                        java.util.Iterator<String> keys = files.keys();
                        while (keys.hasNext()) {
                            String fname = keys.next();
                            String expectedFileHash = files.getString(fname);
                            File f = new File(otaTmp, fname);
                            if (!f.exists()) {
                                Log.e(TAG, "OTA: manifest file missing: " + fname);
                                allPresent = false;
                                break;
                            }
                            String actual = "sha256:" + sha256(f);
                            if (!expectedFileHash.equals(actual)) {
                                Log.e(TAG, "OTA: file hash mismatch: " + fname);
                                allPresent = false;
                                break;
                            }
                        }
                    } catch (Exception e) {
                        Log.e(TAG, "OTA: manifest verify failed: " + e.getMessage());
                        allPresent = false;
                    }
                }

                if (!allPresent) {
                    Log.e(TAG, "OTA: verification failed, cleaning up");
                    deleteDir(otaTmp);
                    prefs.edit().putInt("ota_last_failed", remoteVersion).apply();
                    return;
                }

                // Atomic swap: delete old ota/, rename ota_tmp/ → ota/
                File otaDir = new File(getFilesDir(), "ota");
                deleteDir(otaDir);
                if (!otaTmp.renameTo(otaDir)) {
                    Log.e(TAG, "OTA: atomic swap failed (rename)");
                    deleteDir(otaTmp);
                    prefs.edit().putInt("ota_last_failed", remoteVersion).apply();
                    return;
                }

                // Save version, clear failed marker
                prefs.edit()
                    .putInt("ota_version", remoteVersion)
                    .remove("ota_last_failed")
                    .apply();
                Log.i(TAG, "OTA: v" + remoteVersion + " ready, will load on next launch");

                // Notify WebView
                webView.post(() -> webView.evaluateJavascript(
                    "if(window.onOtaUpdateReady)window.onOtaUpdateReady(" + remoteVersion + ")",
                    null
                ));

            } catch (Exception e) {
                Log.w(TAG, "OTA: check failed: " + e.getMessage());
            }
        }).start();
    }

    // --- Utility methods ---

    private void injectSystemBarPadding(WebView view) {
        // Install listener only once to avoid duplicates on page reload/rotation
        if (!insetsListenerInstalled) {
            insetsListenerInstalled = true;
            // Attach to WebView directly (not decorView) for more reliable behavior
            ViewCompat.setOnApplyWindowInsetsListener(view, (v, insets) -> {
                // System bars + displayCutout for notched devices
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                // IME (keyboard) insets for input fields
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());

                float density = getResources().getDisplayMetrics().density;
                int top = Math.round(bars.top / density);
                int bottom = Math.round(bars.bottom / density);
                int imeBottom = Math.round(ime.bottom / density);

                // Inject CSS variables for both system bars and keyboard
                view.evaluateJavascript(
                    "document.documentElement.style.setProperty('--safe-top','" + top + "px');" +
                    "document.documentElement.style.setProperty('--safe-bottom','" + bottom + "px');" +
                    "document.documentElement.style.setProperty('--ime-bottom','" + imeBottom + "px');",
                    null
                );
                return insets;
            });
        }
        // Trigger inset application (even if listener already installed)
        ViewCompat.requestApplyInsets(view);
    }

    private void injectStorageBridge(WebView view) {
        view.evaluateJavascript(
            "(function(){" +
            "  if(!window.NativeStorage)return;" +
            "  try{" +
            "    var keys=JSON.parse(NativeStorage.getAllKeys());" +
            "    for(var i=0;i<keys.length;i++){" +
            "      var k=keys[i];" +
            "      if(localStorage.getItem(k)===null){" +
            "        var v=NativeStorage.getItem(k);" +
            "        if(v!==null)localStorage.setItem(k,v);" +
            "      }" +
            "    }" +
            "  }catch(e){}" +
            "  var origSet=localStorage.setItem.bind(localStorage);" +
            "  var origRemove=localStorage.removeItem.bind(localStorage);" +
            "  localStorage.setItem=function(k,v){" +
            "    origSet(k,v);" +
            "    try{NativeStorage.setItem(k,String(v));}catch(e){}" +
            "  };" +
            "  localStorage.removeItem=function(k){" +
            "    origRemove(k);" +
            "    try{NativeStorage.removeItem(k);}catch(e){}" +
            "  };" +
            "})();",
            null
        );
    }

    private static String readStream(InputStream is) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] tmp = new byte[4096];
        int n;
        while ((n = is.read(tmp)) != -1) {
            buf.write(tmp, 0, n);
        }
        is.close();
        return buf.toString("UTF-8");
    }

    private static void downloadFile(String urlStr, File dest) throws Exception {
        URL url = new URL(urlStr);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(30000);
        InputStream is = new BufferedInputStream(conn.getInputStream());
        FileOutputStream fos = new FileOutputStream(dest);
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) != -1) {
            fos.write(buf, 0, n);
        }
        fos.close();
        is.close();
        conn.disconnect();
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        FileInputStream fis = new FileInputStream(file);
        byte[] buf = new byte[8192];
        int n;
        while ((n = fis.read(buf)) != -1) {
            digest.update(buf, 0, n);
        }
        fis.close();
        byte[] hash = digest.digest();
        StringBuilder sb = new StringBuilder();
        for (byte b : hash) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    private static void unzip(File zipFile, File destDir) throws Exception {
        ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)));
        ZipEntry entry;
        byte[] buf = new byte[8192];
        while ((entry = zis.getNextEntry()) != null) {
            if (entry.isDirectory()) continue;
            // Flatten: extract to destDir directly (zip -j was used)
            String name = new File(entry.getName()).getName();
            File out = new File(destDir, name);
            // Guard against zip slip
            if (!out.getCanonicalPath().startsWith(destDir.getCanonicalPath())) continue;
            FileOutputStream fos = new FileOutputStream(out);
            int n;
            while ((n = zis.read(buf)) != -1) {
                fos.write(buf, 0, n);
            }
            fos.close();
            zis.closeEntry();
        }
        zis.close();
    }

    private static void deleteDir(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] files = dir.listFiles();
        if (files != null) {
            for (File f : files) {
                if (f.isDirectory()) deleteDir(f);
                else f.delete();
            }
        }
        dir.delete();
    }

    // --- Deep link handler (Google OAuth callback, fallback for web flow) ---

    private void handleAuthDeepLink(Intent intent) {
        if (intent == null) return;
        Uri uri = intent.getData();
        if (uri == null) return;

        String token = null;
        String name = null;

        // Custom scheme: octile://auth?token=xxx&name=xxx
        if ("octile".equals(uri.getScheme()) && "auth".equals(uri.getHost())) {
            token = uri.getQueryParameter("token");
            name = uri.getQueryParameter("name");
        }
        // App Links: https://mtaleon.github.io/octile/?auth_token=xxx
        else if ("https".equals(uri.getScheme()) && uri.getHost() != null
                 && uri.getPath() != null && uri.getPath().startsWith("/octile")) {
            token = uri.getQueryParameter("auth_token");
            name = uri.getQueryParameter("auth_name");
        }

        String puzzle = uri.getQueryParameter("p");
        if (puzzle != null && puzzle.matches("[0-9]+") && webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                "if(window.openDeepLinkPuzzle){openDeepLinkPuzzle(" + puzzle + ")}" +
                "else{window._pendingPuzzle=" + puzzle + "}",
                null
            ));
        }

        if (token != null && webView != null) {
            String safeName = (name != null ? name : "").replace("'", "\\'");
            final String t = token;
            webView.post(() -> webView.evaluateJavascript(
                "if(window.onGoogleAuthSuccess){window.onGoogleAuthSuccess('" + t + "','" + safeName + "')}" +
                "else{window._pendingAuth={token:'" + t + "',name:'" + safeName + "'}}",
                null
            ));
        }
        intent.setData(null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAuthDeepLink(intent);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST_CODE && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    // --- Lifecycle ---

    @Override
    public void onBackPressed() {
        // Let JS handle back: close modals, return to welcome, or exit
        webView.evaluateJavascript("typeof handleAndroidBack === 'function' ? handleAndroidBack() : null", result -> {
            if (!"true".equals(result)) {
                // JS didn't handle it — let Android handle (exit app)
                runOnUiThread(() -> super.onBackPressed());
            }
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onDestroy() {
        webView.destroy();
        super.onDestroy();
    }
}
