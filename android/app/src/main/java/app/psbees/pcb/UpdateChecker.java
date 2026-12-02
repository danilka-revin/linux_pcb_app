package app.psbees.pcb;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.ZipFile;

/**
 * Автообновление PSBees с GitHub.
 *
 * При запуске (и при каждом возврате в приложение) читает android/update.json
 * в репозитории, сравнивает versionCode с установленным и предлагает скачать
 * новый android/PSBees.apk и установить ПОВЕРХ старого — ключ подписи у всех
 * сборок один (лежит в репозитории), поэтому настройки и черновики сохраняются.
 *
 * raw.githubusercontent.com в некоторых сетях недоступен, поэтому каждый файл
 * пробуется по нескольким зеркалам (raw → jsdelivr → github.com/raw). Ручная
 * проверка (мост window.psbees.checkUpdate и кнопка «Обновить») всегда отвечает
 * тостом с результатом или текстом ошибки — молчания нет.
 */
public final class UpdateChecker {

  private static final String TAG = "PSBees";
  private static final String REPO = "danilka-revin/linux_pcb_app";
  private static final String UPDATE_PATH = "android/update.json";
  private static final String APK_PATH = "android/PSBees.apk";
  /** пауза между фоновыми проверками при возврате в приложение, мс */
  private static final long AUTO_RECHECK_MS = 5 * 60 * 1000;

  private static long lastAutoCheckAt;
  private static File pendingInstall; // ждёт разрешения на установку из настроек
  private static boolean dialogShown;

  private UpdateChecker() {}

  /** Проверка при запуске приложения. */
  public static void start(Activity activity) {
    lastAutoCheckAt = System.currentTimeMillis();
    check(activity, false);
  }

  /** Ручная проверка (мост window.psbees.checkUpdate, кнопка «Обновить»). */
  public static void checkNow(Activity activity) {
    check(activity, true);
  }

  /** Возврат в приложение: доустановка после настроек + фоновая перепроверка. */
  public static void onActivityResume(Activity activity) {
    if (pendingInstall != null && canInstall(activity)) {
      File apk = pendingInstall;
      pendingInstall = null;
      install(activity, apk);
      return;
    }
    long now = System.currentTimeMillis();
    if (now - lastAutoCheckAt > AUTO_RECHECK_MS) {
      lastAutoCheckAt = now;
      check(activity, false);
    }
  }

  // ------------------------------------------------------------------ проверка

  /** URL всех зеркал файла в репозитории: raw, jsdelivr, github.com/raw. */
  private static List<String> mirrorUrls(String path) {
    List<String> out = new ArrayList<>();
    out.add("https://raw.githubusercontent.com/" + REPO + "/main/" + path);
    out.add("https://cdn.jsdelivr.net/gh/" + REPO + "@main/" + path);
    out.add("https://github.com/" + REPO + "/raw/main/" + path);
    return out;
  }

  private static void check(Activity activity, boolean manual) {
    final Handler ui = new Handler(Looper.getMainLooper());
    if (manual) toast(ui, activity, "Проверяю обновления…");
    new Thread(() -> {
      try {
        if (!hasNetwork(activity)) {
          if (manual) toast(ui, activity, "Нет сети — проверка обновлений недоступна");
          return;
        }
        JSONObject remote = fetchFirst(mirrorUrls(UPDATE_PATH));
        if (remote == null) throw new IOException("манифест обновления недоступен ни на одном зеркале");
        int remoteCode = remote.getInt("versionCode");
        String remoteName = remote.optString("versionName", "?");
        String remoteBuilt = remote.optString("builtAt", "");
        String localName = localVersionName(activity);
        if (remoteCode <= localVersionCode(activity)) {
          if (manual) toast(ui, activity, "У вас последняя версия (" + localName + ")");
          Log.i(TAG, "update check: " + localName + " is up to date (remote " + remoteCode + ")");
          return;
        }
        // зеркала APK: сначала ссылка из манифеста, потом наши
        List<String> apkUrls = new ArrayList<>();
        String primary = remote.optString("apkUrl", "");
        if (!primary.isEmpty()) apkUrls.add(primary);
        for (String u : mirrorUrls(APK_PATH)) if (!apkUrls.contains(u)) apkUrls.add(u);
        final List<String> urls = apkUrls;
        ui.post(() -> askUpdate(activity, remoteName, remoteBuilt, localName, urls));
      } catch (Exception e) {
        Log.w(TAG, "update check failed", e);
        if (manual) toast(ui, activity, "Не удалось проверить обновления: " + e.getMessage());
      }
    }, "psbees-update").start();
  }

  private static void askUpdate(Activity activity, String remoteName,
                                String remoteBuilt, String localName,
                                List<String> apkUrls) {
    if (activity.isFinishing() || dialogShown) return;
    dialogShown = true;
    String what = remoteBuilt.isEmpty() ? remoteName : remoteName + " (сборка от " + remoteBuilt.substring(0, Math.min(10, remoteBuilt.length())) + ")";
    new AlertDialog.Builder(activity)
        .setTitle("Доступно обновление")
        .setMessage("PSBees " + what + " — у вас " + localName + ".\n"
            + "Установить поверх текущей версии? Проекты и настройки сохранятся.")
        .setPositiveButton("Обновить", (d, w) -> downloadAndInstall(activity, apkUrls))
        .setNegativeButton("Не сейчас", null)
        .setOnDismissListener(d -> dialogShown = false)
        .show();
  }

  // ------------------------------------------------------------------ скачивание

  private static void downloadAndInstall(Activity activity, List<String> apkUrls) {
    final Handler ui = new Handler(Looper.getMainLooper());
    final AlertDialog progress = new AlertDialog.Builder(activity)
        .setMessage("Скачивание обновления…")
        .setCancelable(false)
        .show();
    new Thread(() -> {
      Exception last = null;
      for (String url : apkUrls) {
        try {
          File apk = download(activity, url);
          ui.post(() -> {
            progress.dismiss();
            install(activity, apk);
          });
          return;
        } catch (Exception e) {
          last = e;
          Log.w(TAG, "download failed: " + url, e);
        }
      }
      final String msg = last != null ? String.valueOf(last.getMessage()) : "нет ссылок на APK";
      ui.post(() -> {
        progress.dismiss();
        new AlertDialog.Builder(activity)
            .setTitle("Обновление не удалось")
            .setMessage(msg + "\nПроверьте интернет и попробуйте ещё раз (кнопка «Обновить» в шапке).")
            .setPositiveButton("Ок", null)
            .show();
      });
    }, "psbees-download").start();
  }

  private static File download(Context context, String apkUrl) throws Exception {
    File dir = new File(context.getFilesDir(), "update");
    if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("нет папки для обновления");
    File out = new File(dir, "PSBees-update.apk");
    HttpURLConnection conn = (HttpURLConnection) new URL(apkUrl).openConnection();
    conn.setConnectTimeout(15_000);
    conn.setReadTimeout(120_000);
    conn.setInstanceFollowRedirects(true);
    try {
      long total = 0;
      try (InputStream in = conn.getInputStream();
           FileOutputStream fo = new FileOutputStream(out)) {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) {
          fo.write(buf, 0, n);
          total += n;
        }
      }
      if (total < 200_000) throw new IOException("файл обновления подозрительно мал (" + total + " байт)");
      // проверка, что это действительно APK
      try (ZipFile zip = new ZipFile(out)) {
        if (zip.getEntry("AndroidManifest.xml") == null) throw new IOException("файл не похож на APK");
      }
    } finally {
      conn.disconnect();
    }
    return out;
  }

  // ------------------------------------------------------------------ установка

  private static void install(Activity activity, File apk) {
    if (Build.VERSION.SDK_INT >= 26 && !canInstall(activity)) {
      pendingInstall = apk;
      new AlertDialog.Builder(activity)
          .setMessage("Для установки обновления разрешите приложению PSBees установку "
              + "из этого источника и вернитесь сюда.")
          .setPositiveButton("Разрешить", (d, w) -> {
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + activity.getPackageName()));
            s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
              activity.startActivity(s);
            } catch (Exception e) {
              toast(new Handler(Looper.getMainLooper()), activity, "Не удалось открыть настройки");
            }
          })
          .setNegativeButton("Отмена", (d, w) -> pendingInstall = null)
          .show();
      return;
    }
    Intent intent = new Intent(Intent.ACTION_VIEW);
    intent.setDataAndType(UpdateFileProvider.uriFor(apk), "application/vnd.android.package-archive");
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
    try {
      activity.startActivity(intent);
    } catch (Exception e) {
      toast(new Handler(Looper.getMainLooper()), activity, "Не удалось запустить установку: " + e.getMessage());
    }
  }

  private static boolean canInstall(Context context) {
    return Build.VERSION.SDK_INT < 26 || context.getPackageManager().canRequestPackageInstalls();
  }

  // ------------------------------------------------------------------ помощники

  /** Первый успешный ответ из списка зеркал; null — если ни одно не ответило. */
  private static JSONObject fetchFirst(List<String> urls) throws Exception {
    Exception last = null;
    for (String url : urls) {
      try {
        return fetchJson(url);
      } catch (Exception e) {
        last = e;
        Log.w(TAG, "fetch failed: " + url + " — " + e.getMessage());
      }
    }
    if (last != null) throw last;
    return null;
  }

  private static JSONObject fetchJson(String url) throws Exception {
    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
    conn.setConnectTimeout(15_000);
    conn.setReadTimeout(30_000);
    conn.setInstanceFollowRedirects(true);
    try (InputStream in = conn.getInputStream()) {
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      byte[] buf = new byte[8192];
      int n;
      while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
      return new JSONObject(bos.toString("UTF-8"));
    } finally {
      conn.disconnect();
    }
  }

  @SuppressWarnings("deprecation")
  private static int localVersionCode(Context context) {
    try {
      PackageInfo pi = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
      return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
    } catch (PackageManager.NameNotFoundException e) {
      return 0;
    }
  }

  private static String localVersionName(Context context) {
    try {
      return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
    } catch (PackageManager.NameNotFoundException e) {
      return "?";
    }
  }

  private static boolean hasNetwork(Context context) {
    // Optimistic: даже если сервис недоступен или разрешения нет — не блокируем
    // проверку, реальную ошибку покажет сам запрос (с текстом, а не молча).
    try {
      ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (cm == null) return true;
      NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
      return caps == null || caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    } catch (Exception e) {
      return true;
    }
  }

  private static void toast(Handler ui, Context context, String message) {
    ui.post(() -> Toast.makeText(context, message, Toast.LENGTH_LONG).show());
  }
}
