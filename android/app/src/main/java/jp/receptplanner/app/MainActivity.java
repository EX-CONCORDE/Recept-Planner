package jp.receptplanner.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.util.Base64;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions;

import org.json.JSONObject;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private static final int FILE_CHOOSER = 1;
    private static final int SAVE_BACKUP = 2;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private Uri pendingPhoto;
    private String pendingBackup;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(244, 248, 247));
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(244, 248, 247));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            }
            return insets;
        });
        configureLocalWebView();
        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (state == null || webView.restoreState(state) == null) webView.loadUrl(ORIGIN);
    }

    private void configureLocalWebView() {
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.addJavascriptInterface(new LocalBridge(), "ReceptPlanner");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return !isLocal(url) || !"/".equals(url.getPath()) || !request.isForMainFrame();
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!isLocal(url)) return missingAsset();
                String asset;
                String mime;
                switch (url.getPath()) {
                    case "/":
                        asset = "index.html";
                        mime = "text/html";
                        break;
                    case "/main.css":
                        asset = "main.css";
                        mime = "text/css";
                        break;
                    case "/main.js":
                        asset = "main.js";
                        mime = "application/javascript";
                        break;
                    default:
                        return missingAsset();
                }
                try {
                    return new WebResourceResponse(mime, "UTF-8", 200, "OK",
                        Collections.singletonMap("Cache-Control", "no-store"),
                        getAssets().open(asset));
                } catch (IOException exception) {
                    return missingAsset();
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                discardPendingPhoto();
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
    }

    private boolean isLocal(Uri url) {
        return "https".equals(url.getScheme()) && "appassets.androidplatform.net".equals(url.getAuthority());
    }

    private WebResourceResponse missingAsset() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private final class LocalBridge {
        @JavascriptInterface
        public void recognizeReceipt(String requestId, String encodedImage) {
            if (encodedImage.length() > 5_000_000 || !requestId.matches("[a-f0-9-]{36}")) return;
            new Thread(() -> {
                try {
                    byte[] bytes = Base64.decode(encodedImage, Base64.DEFAULT);
                    Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    if (bitmap == null) {
                        deliverRecognition(requestId, null);
                        return;
                    }
                    TextRecognizer reader = TextRecognition.getClient(new JapaneseTextRecognizerOptions.Builder().build());
                    reader.process(InputImage.fromBitmap(bitmap, 0))
                        .addOnSuccessListener(text -> deliverRecognition(requestId, text.getText()))
                        .addOnFailureListener(error -> deliverRecognition(requestId, null))
                        .addOnCompleteListener(task -> {
                            reader.close();
                            bitmap.recycle();
                        });
                } catch (RuntimeException exception) {
                    deliverRecognition(requestId, null);
                }
            }, "receipt-ocr").start();
        }


        @JavascriptInterface
        public void saveBackup(String json) {
            runOnUiThread(() -> {
                if (pendingBackup != null || isFinishing()) return;
                pendingBackup = json;
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                create.addCategory(Intent.CATEGORY_OPENABLE);
                create.setType("application/json");
                create.putExtra(Intent.EXTRA_TITLE, "recept-planner-" + LocalDate.now() + ".json");
                try {
                    startActivityForResult(create, SAVE_BACKUP);
                } catch (ActivityNotFoundException ignored) {
                    pendingBackup = null;
                    Toast.makeText(MainActivity.this, "保存先を選べませんでした", Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    private void deliverRecognition(String requestId, String text) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            String detail = "{id:" + JSONObject.quote(requestId)
                + ",text:" + (text == null ? "null" : JSONObject.quote(text)) + "}";
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('receipt-recognized',{detail:" + detail + "}))", null);
        });
    }

    private void writeBackup(Uri destination, String json) {
        new Thread(() -> {
            String message;
            try (OutputStreamWriter writer = new OutputStreamWriter(
                getContentResolver().openOutputStream(destination, "wt"), StandardCharsets.UTF_8)) {
                writer.write(json);
                message = "データを書き出しました";
            } catch (IOException | NullPointerException | SecurityException exception) {
                message = "データを書き出せませんでした";
            }
            String result = message;
            runOnUiThread(() -> Toast.makeText(this, result, Toast.LENGTH_LONG).show());
        }, "backup-writer").start();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SAVE_BACKUP) {
            String json = pendingBackup;
            pendingBackup = null;
            if (result == RESULT_OK && data != null && data.getData() != null && json != null) {
                writeBackup(data.getData(), json);
            }
        } else if (request == FILE_CHOOSER && fileCallback != null) {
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
        webView.saveState(state);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        discardPendingPhoto();
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        webView.removeJavascriptInterface("ReceptPlanner");
        webView.destroy();
        super.onDestroy();
    }
}
