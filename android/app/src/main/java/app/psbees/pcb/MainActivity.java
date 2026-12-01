package app.psbees.pcb;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentValues;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Android-обёртка PSBees: весь редактор лежит в assets/www внутри APK и
 * работает офлайн — сервер не нужен.
 *
 * Как это устроено:
 *  - WebView грузит https://appassets.androidplatform.net/index.html —
 *    безопасный «https»-адрес без сети, чтобы работали localStorage и модули;
 *  - shouldInterceptRequest отдаёт файлы из assets/www (index.html собирается
 *    с внедрением /android-bridge.js — мост для сохранения файлов);
 *  - /sw.js подменяется пустым: service worker PWA здесь не нужен, всё локально;
 *  - сохранение (клик по <a download href="blob:…">) уходит через JS-мост в
 *    «Загрузки», выбор файла — штатный диалог Android.
 */
public class MainActivity extends Activity {

  private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
  private static final String APP_URL = APP_ORIGIN + "/index.html";
  private static final int REQUEST_FILE_CHOOSER = 101;
  private static final int REQUEST_SAVE_PERMISSION = 102;

  private WebView web;
  private ValueCallback<Uri[]> fileCallback;
  private final List<PendingSave> pendingSaves = new ArrayList<>();

  private static final class PendingSave {
    final String name;
    final String base64;
    final String mime;

    PendingSave(String name, String base64, String mime) {
      this.name = name;
      this.base64 = base64;
      this.mime = mime;
    }
  }

  // ------------------------------------------------------------------ жизненный цикл

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    // экран не гаснет во время черчения
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

    web = new WebView(this);
    setContentView(web);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    // масштабом и жестами рулит само приложение — встроенное pinch-зумирование выключено
    s.setSupportZoom(false);
    s.setBuiltInZoomControls(false);
    s.setDisplayZoomControls(false);
    s.setUseWideViewPort(true);
    s.setLoadWithOverviewMode(true);
    s.setCacheMode(WebSettings.LOAD_NO_CACHE);

    web.addJavascriptInterface(new Bridge(), "AndroidBridge");
    web.setWebViewClient(new LocalClient());
    web.setWebChromeClient(new LocalChrome());
    WebView.setWebContentsDebuggingEnabled(
        (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);

    web.loadUrl(APP_URL);

    // автообновление с GitHub: тихо проверяет версию и предлагает обновиться
    UpdateChecker.start(this);
  }

  @Override
  protected void onResume() {
    super.onResume();
    // после выдачи разрешения на установку — повторить установку обновления
    UpdateChecker.onActivityResume(this);
  }

  @Override
  protected void onDestroy() {
    if (web != null) {
      web.destroy();
      web = null;
    }
    super.onDestroy();
  }

  @Override
  @SuppressWarnings("deprecation")
  public void onBackPressed() {
    if (web != null && web.canGoBack()) {
      web.goBack();
    } else {
      super.onBackPressed();
    }
  }

  // ------------------------------------------------------- отдача файлов из assets

  private static final Map<String, String> MIME = new HashMap<>();

  static {
    MIME.put("html", "text/html");
    MIME.put("htm", "text/html");
    MIME.put("js", "text/javascript");
    MIME.put("mjs", "text/javascript");
    MIME.put("css", "text/css");
    MIME.put("json", "application/json");
    MIME.put("webmanifest", "application/manifest+json");
    MIME.put("svg", "image/svg+xml");
    MIME.put("png", "image/png");
    MIME.put("jpg", "image/jpeg");
    MIME.put("jpeg", "image/jpeg");
    MIME.put("webp", "image/webp");
    MIME.put("gif", "image/gif");
    MIME.put("ico", "image/x-icon");
    MIME.put("woff", "font/woff");
    MIME.put("woff2", "font/woff2");
    MIME.put("ttf", "font/ttf");
    MIME.put("otf", "font/otf");
    MIME.put("wasm", "application/wasm");
    MIME.put("txt", "text/plain");
    MIME.put("map", "application/json");
    MIME.put("pdf", "application/pdf");
  }

  private static String mimeFor(String path) {
    int dot = path.lastIndexOf('.');
    if (dot < 0) return "application/octet-stream";
    String ext = path.substring(dot + 1).toLowerCase(Locale.ROOT);
    String mime = MIME.get(ext);
    if (mime != null) return mime;
    String bySystem = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
    return bySystem != null ? bySystem : "application/octet-stream";
  }

  private static boolean isText(String mime) {
    return mime.startsWith("text/") || mime.equals("application/javascript")
        || mime.equals("application/json") || mime.equals("application/manifest+json");
  }

  private WebResourceResponse assetResponse(String assetPath, String mime) throws IOException {
    InputStream in = getAssets().open(assetPath);
    return new WebResourceResponse(mime, isText(mime) ? "UTF-8" : null, in);
  }

  private static WebResourceResponse textResponse(String mime, String body) {
    return new WebResourceResponse(mime, "UTF-8",
        new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
  }

  /** index.html — с внедрением моста перед скриптами приложения. */
  private WebResourceResponse indexResponse() throws IOException {
    ByteArrayOutputStream buf = new ByteArrayOutputStream();
    try (InputStream in = getAssets().open("www/index.html")) {
      byte[] chunk = new byte[8192];
      int n;
      while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
    }
    String html = buf.toString("UTF-8");
    if (!html.contains("/android-bridge.js")) {
      html = html.replaceFirst("<head>", "<head><script src=\"/android-bridge.js\"></script>");
    }
    return textResponse("text/html", html);
  }

  private static WebResourceResponse notFound() {
    WebResourceResponse res = textResponse("text/plain", "404");
    res.setStatusCodeAndReasonPhrase(404, "Not Found");
    return res;
  }

  private class LocalClient extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      Uri uri = request.getUrl();
      if (!"https".equals(uri.getScheme()) || !APP_ORIGIN.equals(uri.getScheme() + "://" + uri.getHost())) {
        return null;
      }
      String path = uri.getPath();
      if (path == null || path.isEmpty()) path = "/index.html";
      try {
        if (path.equals("/index.html") || path.equals("/")) {
          return indexResponse();
        }
        // PWA-сервис-воркер здесь не нужен: все файлы и так локальные.
        if (path.equals("/sw.js") || path.equals("/service-worker.js")) {
          return textResponse("text/javascript", "/* PSBees APK: офлайн без service worker */\n");
        }
        if (path.equals("/android-bridge.js")) {
          return assetResponse("bridge/android-bridge.js", "text/javascript");
        }
        if (path.contains("..")) {
          return notFound();
        }
        return assetResponse("www" + path, mimeFor(path));
      } catch (IOException e) {
        return notFound();
      }
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      Uri uri = request.getUrl();
      String host = uri.getHost();
      if ("https".equals(uri.getScheme()) && APP_ORIGIN.equals(uri.getScheme() + "://" + host)) {
        return false; // наши адреса отдаются перехватчиком
      }
      // внешние ссылки (GitHub, документация) — в системный браузер
      if ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme())) {
        try {
          startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) { /* браузера нет */ }
        return true;
      }
      return true;
    }

    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      // рендер-процесс упал — пересоздаём WebView, приложение не исчезает с экрана
      if (web != null) {
        web.destroy();
        web = null;
      }
      recreate();
      return true;
    }
  }

  // ------------------------------------------------- диалоги JS и выбор файлов

  private class LocalChrome extends WebChromeClient {

    @Override
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback,
                                     FileChooserParams params) {
      if (fileCallback != null) {
        fileCallback.onReceiveValue(null);
      }
      fileCallback = callback;
      Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
      intent.addCategory(Intent.CATEGORY_OPENABLE);
      intent.setType("*/*"); // в приложении accept задан расширениями (.lay6, .json)
      if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
      }
      try {
        startActivityForResult(intent, REQUEST_FILE_CHOOSER);
      } catch (Exception e) {
        fileCallback = null;
        return false;
      }
      return true;
    }

    @Override
    public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
      dialog(message, false, (d, w) -> result.confirm(), (d) -> result.cancel());
      return true;
    }

    @Override
    public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
      dialog(message, true, (d, w) -> result.confirm(), (d) -> result.cancel());
      return true;
    }

    @Override
    public boolean onJsPrompt(WebView view, String url, String message, String defaultValue,
                              JsPromptResult result) {
      EditText input = new EditText(view.getContext());
      if (defaultValue != null) input.setText(defaultValue);
      new AlertDialog.Builder(view.getContext())
          .setMessage(message)
          .setView(input)
          .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm(input.getText().toString()))
          .setNegativeButton(android.R.string.cancel, (d, w) -> result.cancel())
          .setOnCancelListener(d -> result.cancel())
          .show();
      return true;
    }

    @Override
    public boolean onConsoleMessage(ConsoleMessage msg) {
      return false; // стандартный вывод в logcat
    }

    private void dialog(String message, boolean withCancel,
                        DialogInterface.OnClickListener onOk,
                        DialogInterface.OnCancelListener onCancel) {
      AlertDialog.Builder builder = new AlertDialog.Builder(MainActivity.this)
          .setMessage(message)
          .setPositiveButton(android.R.string.ok, onOk)
          .setOnCancelListener(onCancel);
      if (withCancel) {
        builder.setNegativeButton(android.R.string.cancel, (d, w) -> onCancel.onCancel(d));
      }
      builder.show();
    }
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == REQUEST_FILE_CHOOSER) {
      Uri[] results = null;
      if (resultCode == Activity.RESULT_OK && data != null) {
        if (data.getClipData() != null) {
          int count = data.getClipData().getItemCount();
          results = new Uri[count];
          for (int i = 0; i < count; i++) {
            results[i] = data.getClipData().getItemAt(i).getUri();
          }
        } else if (data.getData() != null) {
          results = new Uri[]{data.getData()};
        }
      }
      if (fileCallback != null) {
        fileCallback.onReceiveValue(results);
        fileCallback = null;
      }
      return;
    }
    super.onActivityResult(requestCode, resultCode, data);
  }

  // ------------------------------------------------------------- мост (JS ↔ Java)

  private class Bridge {

    @android.webkit.JavascriptInterface
    public void saveFile(String name, String base64, String mime) {
      PendingSave job = new PendingSave(sanitizeName(name), base64, mime == null ? "" : mime);
      if (Build.VERSION.SDK_INT < 29
          && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
              != PackageManager.PERMISSION_GRANTED) {
        pendingSaves.add(job);
        requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
            REQUEST_SAVE_PERMISSION);
        return;
      }
      writeSave(job);
    }

    @android.webkit.JavascriptInterface
    public void closeApp() {
      runOnUiThread(MainActivity.this::finish);
    }

    /** Ручная проверка обновлений из приложения (window.psbees.checkUpdate). */
    @android.webkit.JavascriptInterface
    public void checkUpdate() {
      UpdateChecker.checkNow(MainActivity.this);
    }
  }

  @Override
  public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
    if (requestCode == REQUEST_SAVE_PERMISSION) {
      boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
      for (PendingSave job : new ArrayList<>(pendingSaves)) {
        if (granted) {
          writeSave(job);
        } else {
          toast(getString(R.string.save_error, "нет разрешения на запись"));
        }
      }
      pendingSaves.clear();
      return;
    }
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);
  }

  private static String sanitizeName(String name) {
    if (name == null || name.trim().isEmpty()) return "file.bin";
    String clean = name.trim().replace('/', '_').replace('\\', '_');
    int zero = clean.indexOf('\0');
    return zero >= 0 ? clean.substring(0, zero) : clean;
  }

  private void writeSave(PendingSave job) {
    new Thread(() -> {
      try {
        byte[] bytes = Base64.decode(job.base64, Base64.DEFAULT);
        String savedName;
        if (Build.VERSION.SDK_INT >= 29) {
          savedName = saveWithMediaStore(job.name, job.mime, bytes);
        } else {
          savedName = saveToDownloadsDir(job.name, bytes);
        }
        final String shown = savedName;
        runOnUiThread(() -> toast(getString(R.string.saved_to, shown)));
      } catch (Exception e) {
        final String err = String.valueOf(e.getMessage());
        runOnUiThread(() -> toast(getString(R.string.save_error, err)));
      }
    }).start();
  }

  /** Android 10+ — без разрешений, через MediaStore. */
  private String saveWithMediaStore(String name, String mime, byte[] bytes) throws IOException {
    ContentValues values = new ContentValues();
    values.put(MediaStore.Downloads.DISPLAY_NAME, name);
    values.put(MediaStore.Downloads.MIME_TYPE,
        mime.isEmpty() ? "application/octet-stream" : mime);
    values.put(MediaStore.Downloads.IS_PENDING, 1);
    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
    if (uri == null) throw new IOException("MediaStore отказал в записи");
    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
      if (out == null) throw new IOException("нет потока записи");
      out.write(bytes);
    }
    values.clear();
    values.put(MediaStore.Downloads.IS_PENDING, 0);
    getContentResolver().update(uri, values, null, null);
    return name;
  }

  /** Android 7–9 — файлом в публичную папку «Загрузки». */
  private String saveToDownloadsDir(String name, byte[] bytes) throws IOException {
    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
    if (!dir.exists() && !dir.mkdirs()) throw new IOException("нет папки «Загрузки»");
    File target = uniqueFile(dir, name);
    try (FileOutputStream out = new FileOutputStream(target)) {
      out.write(bytes);
    }
    // чтобы файл сразу появился в файловом менеджере
    android.media.MediaScannerConnection.scanFile(
        this, new String[]{target.getAbsolutePath()}, null, null);
    return target.getName();
  }

  private static File uniqueFile(File dir, String name) {
    File candidate = new File(dir, name);
    if (!candidate.exists()) return candidate;
    int dot = name.lastIndexOf('.');
    String base = dot > 0 ? name.substring(0, dot) : name;
    String ext = dot > 0 ? name.substring(dot) : "";
    for (int i = 1; i < 1000; i++) {
      File next = new File(dir, base + " (" + i + ")" + ext);
      if (!next.exists()) return next;
    }
    return new File(dir, base + "-" + System.currentTimeMillis() + ext);
  }

  private void toast(String message) {
    Toast.makeText(this, message, Toast.LENGTH_LONG).show();
  }
}
