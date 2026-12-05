package jp.receptplanner.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.ClipData;
import android.provider.MediaStore;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.net.URI;
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final int FILE_CHOOSER = 1;
    private static final int SURFACE = Color.rgb(244, 248, 247);

    private LinearLayout root;
    private WebView webView;
    private URI server;
    private ValueCallback<Uri[]> fileCallback;
    private Uri pendingPhoto;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(SURFACE);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        setContentView(root);

        server = parseServer(getPreferences(MODE_PRIVATE).getString("server", ""));
        if (server == null) showConnection(null);
        else openPlanner(state);
    }

    private URI parseServer(String address) {
        try {
            URI uri = URI.create(address.trim());
            if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) return null;
            if (uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null ||
                uri.getFragment() != null || (!uri.getPath().isEmpty() && !uri.getPath().equals("/")) ||
                uri.getPort() == 0 || uri.getPort() > 65535) return null;
            return uri.resolve("/");
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private int dp(int size) {
        return Math.round(getResources().getDisplayMetrics().density * size);
    }

    private void showConnection(String error) {
        closeWebView();
        root.removeAllViews();
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(24), dp(36), dp(24), dp(24));
        root.addView(panel);

        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextSize(28);
        title.setTextColor(Color.rgb(20, 53, 47));
        panel.addView(title);
        TextView description = new TextView(this);
        description.setText(error == null
            ? "レシートプランナーのサーバーに接続します。"
            : error);
        description.setPadding(0, dp(12), 0, dp(18));
        description.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        panel.addView(description);

        EditText address = new EditText(this);
        address.setSingleLine();
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setHint("http://192.168.1.10:3000");
        address.setContentDescription("サーバー URL");
        if (server != null) address.setText(server.toString());
        panel.addView(address);

        Button connect = new Button(this);
        connect.setText("接続");
        connect.setOnClickListener(view -> {
            URI candidate = parseServer(address.getText().toString());
            if (candidate == null) {
                address.setError("http:// または https:// で始まるサーバー URL を入力してください");
                return;
            }
            server = candidate;
            getPreferences(MODE_PRIVATE).edit().putString("server", server.toString()).apply();
            ((android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE))
                .hideSoftInputFromWindow(address.getWindowToken(), 0);
            openPlanner(null);
        });
        panel.addView(connect);
    }

    private boolean sameServer(Uri address) {
        if (address == null || server == null) return false;
        String scheme = server.getScheme();
        return scheme.equalsIgnoreCase(address.getScheme()) &&
            server.getHost().equalsIgnoreCase(address.getHost()) &&
            effectivePort(scheme, server.getPort()) == effectivePort(scheme, address.getPort());
    }

    private int effectivePort(String scheme, int port) {
        return port == -1 ? ("https".equalsIgnoreCase(scheme) ? 443 : 80) : port;
    }

    private void openPlanner(Bundle state) {
        root.removeAllViews();
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(16), 0, dp(8), 0);
        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextColor(Color.rgb(20, 53, 47));
        title.setTextSize(16);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        Button connection = new Button(this, null, android.R.attr.borderlessButtonStyle);
        connection.setText("接続先");
        connection.setOnClickListener(view -> showConnection(null));
        toolbar.addView(connection);
        root.addView(toolbar);

        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setUserAgentString(
            webView.getSettings().getUserAgentString() + " ReceptPlannerAndroid/1.0");
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !sameServer(request.getUrl());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) connectionError(view);
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) connectionError(view);
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                if (params.isCaptureEnabled()) {
                    try {
                        pendingPhoto = CameraFileProvider.createPhoto(MainActivity.this);
                        Intent capture = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        capture.putExtra(MediaStore.EXTRA_OUTPUT, pendingPhoto);
                        capture.setClipData(ClipData.newRawUri("receipt", pendingPhoto));
                        capture.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivityForResult(capture, FILE_CHOOSER);
                        return true;
                    } catch (ActivityNotFoundException | IOException exception) {
                        discardPendingPhoto();
                    }
                }
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER);
                } catch (ActivityNotFoundException exception) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        root.addView(webView, new LinearLayout.LayoutParams(-1, 0, 1));
        if (state == null || webView.restoreState(state) == null) webView.loadUrl(server.toString());
    }

    private void connectionError(WebView failedView) {
        root.post(() -> {
            if (webView == failedView) showConnection("サーバーに接続できません。URL とサーバーの稼働状況を確認してください。");
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == FILE_CHOOSER && fileCallback != null) {
            ValueCallback<Uri[]> callback = fileCallback;
            fileCallback = null;
            if (pendingPhoto != null && result == RESULT_OK) {
                Uri photo = pendingPhoto;
                pendingPhoto = null;
                callback.onReceiveValue(new Uri[]{photo});
            } else {
                discardPendingPhoto();
                callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            }
        }
    }

    private void discardPendingPhoto() {
        if (pendingPhoto != null) {
            getContentResolver().delete(pendingPhoto, null, null);
            pendingPhoto = null;
        }
    }

    @Override
    public void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (webView != null) webView.saveState(state);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    private void closeWebView() {
        discardPendingPhoto();
        if (fileCallback != null) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
        }
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
    }

    @Override
    protected void onDestroy() {
        closeWebView();
        super.onDestroy();
    }
}
