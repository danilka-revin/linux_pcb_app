package app.psbees.pcb;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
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
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.zip.ZipFile;

/**
 * Автообновление PSBees с GitHub.
 *
 * При запуске (и по запросу из приложения — window.psbees.checkUpdate) читает
 * android/update.json в репозитории, сравнивает versionCode с установленным и
 * предлагает скачать новый android/PSBees.apk и установить его ПОВЕРХ старого —
 * ключ подписи у всех сборок один (лежит в репозитории), поэтому настройки и
 * черновики сохраняются. Без сети проверка молча пропускается.
 */
public final class UpdateChecker {

  private static final String UPDATE_JSON_URL =
      "https://raw.githubusercontent.com/danilka-revin/linux_pcb_app/main/android/update.json";

  private static boolean startedOnce;
  private static File pendingInstall; // ждёт разрешения на установку из настроек
  private static boolean dialogShown;

  private UpdateChecker() {}

  /** Однократная проверка при запуске приложения. */
  public static void start(Activity activity) {
    if (startedOnce) return;
    startedOnce = true;
    check(activity, false);
  }

  /** Ручная проверка (мост window.psbees.checkUpdate). */
  public static void checkNow(Activity activity) {
    check(activity, true);
  }

  /** Повтор установки после возврата из настроек с выданным разрешением. */
  public static void onActivityResume(Activity activity) {
    if (pendingInstall != null && canInstall(activity)) {
      File apk = pendingInstall;
      pendingInstall = null;
      install(activity, apk);
    }
  }

  // ------------------------------------------------------------------ проверка

  private static void check(Activity activity, boolean manual) {
    final Handler ui = new Handler(Looper.getMainLooper());
    new Thread(() -> {
      try {
        if (!hasNetwork(activity)) {
          if (manual) toast(ui, activity, "Нет сети — проверка обновлений недоступна");
          return;
        }
        JSONObject remote = fetchJson(UPDATE_JSON_URL);
        int remoteCode = remote.getInt("versionCode");
        String remoteName = remote.optString("versionName", "?");
        String remoteBuilt = remote.optString("builtAt", "");
        if (remoteCode <= localVersionCode(activity)) {
          if (manual) {
            toast(ui, activity, "У вас последняя версия (" + localVersionName(activity) + ")");
          }
          return;
        }
        String apkUrl = remote.optString("apkUrl", "");
        ui.post(() -> askUpdate(activity, remoteName, remoteBuilt, apkUrl, manual));
      } catch (Exception e) {
        if (manual) toast(ui, activity, "Не удалось проверить обновления: " + e.getMessage());
      }
    }, "psbees-update").start();
  }

  private static void askUpdate(Activity activity, String remoteName,
                                String remoteBuilt, String apkUrl, boolean manual) {
    if (activity.isFinishing() || dialogShown) return;
    dialogShown = true;
    String what = remoteBuilt.isEmpty() ? remoteName : remoteName + " (сборка от " + remoteBuilt.substring(0, Math.min(10, remoteBuilt.length())) + ")";
    new AlertDialog.Builder(activity)
        .setTitle("Доступно обновление")
        .setMessage("PSBees " + what + ".\nУстановить поверх текущей версии? "
            + "Проекты и настройки сохранятся.")
        .setPositiveButton("Обновить", (d, w) -> downloadAndInstall(activity, apkUrl))
        .setNegativeButton("Не сейчас", null)
        .setOnDismissListener(d -> dialogShown = false)
        .show();
    if (!manual) { /* запуск приложения: без дополнительных сообщений */ }
  }

  // ------------------------------------------------------------------ скачивание

  private static void downloadAndInstall(Activity activity, String apkUrl) {
    if (apkUrl.isEmpty()) {
      toast(new Handler(Looper.getMainLooper()), activity, "В манифесте обновления нет ссылки на APK");
      return;
    }
    final Handler ui = new Handler(Looper.getMainLooper());
    final AlertDialog progress = new AlertDialog.Builder(activity)
        .setMessage("Скачивание обновления…")
        .setCancelable(false)
        .show();
    new Thread(() -> {
      try {
        File apk = download(activity, apkUrl);
        ui.post(() -> {
          progress.dismiss();
          install(activity, apk);
        });
      } catch (Exception e) {
        ui.post(() -> {
          progress.dismiss();
          new AlertDialog.Builder(activity)
              .setTitle("Обновление не удалось")
              .setMessage(String.valueOf(e.getMessage()))
              .setPositiveButton("Ок", null)
              .show();
        });
      }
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

  private static JSONObject fetchJson(String url) throws Exception {
    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
    conn.setConnectTimeout(15_000);
    conn.setReadTimeout(30_000);
    conn.setInstanceFollowRedirects(true);
    try (InputStream in = conn.getInputStream()) {
      byte[] buf = new byte[8192];
      StringBuilder sb = new StringBuilder();
      int n;
      while ((n = in.read(buf)) > 0) sb.append(new String(buf, 0, n, "UTF-8"));
      return new JSONObject(sb.toString());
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
    ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
    if (cm == null) return false;
    NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
    return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
  }

  private static void toast(Handler ui, Context context, String message) {
    ui.post(() -> Toast.makeText(context, message, Toast.LENGTH_LONG).show());
  }
}
