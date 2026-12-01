package app.psbees.pcb;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/**
 * Отдаёт системному установщику APK-файлы из приватной папки приложения
 * (files/update/) по ссылке content:// — FileUriExposedException на Android 7+
 * не даёт использовать file://. Аналог androidx FileProvider, но без зависимостей.
 */
public class UpdateFileProvider extends ContentProvider {

  private static final String AUTHORITY = "app.psbees.pcb.files";

  /** content://app.psbees.pcb.files/update/имя.apk */
  public static Uri uriFor(File file) {
    return new Uri.Builder().scheme("content").authority(AUTHORITY)
        .appendPath("update").appendPath(file.getName()).build();
  }

  @Override
  public boolean onCreate() {
    return true;
  }

  @Override
  public String getType(Uri uri) {
    String name = uri.getLastPathSegment();
    String ext = name != null && name.contains(".") ? name.substring(name.lastIndexOf('.') + 1) : "";
    String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase());
    return mime != null ? mime : "application/octet-stream";
  }

  @Override
  public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    if (!"r".equals(mode)) throw new FileNotFoundException("только чтение");
    File file = resolve(uri);
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
  }

  @Override
  public Cursor query(Uri uri, String[] projection, String selection,
                      String[] selectionArgs, String sortOrder) {
    File file;
    try {
      file = resolve(uri);
    } catch (FileNotFoundException e) {
      return null;
    }
    String[] cols = {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
    MatrixCursor cursor = new MatrixCursor(cols);
    cursor.addRow(new Object[]{file.getName(), file.length()});
    return cursor;
  }

  /** Путь должен лежать строго в files/update — защита от выхода наружу. */
  private File resolve(Uri uri) throws FileNotFoundException {
    Context ctx = getContext();
    if (ctx == null) throw new FileNotFoundException("нет контекста");
    java.util.List<String> segs = uri.getPathSegments();
    if (segs == null || segs.size() != 2 || !"update".equals(segs.get(0))) {
      throw new FileNotFoundException("недопустимый путь");
    }
    File dir = new File(ctx.getFilesDir(), "update");
    File file = new File(dir, segs.get(1));
    try {
      if (!file.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)
          || !file.isFile()) {
        throw new FileNotFoundException("файл не найден");
      }
    } catch (IOException e) {
      throw new FileNotFoundException("ошибка пути");
    }
    return file;
  }

  @Override
  public Uri insert(Uri uri, ContentValues values) {
    throw new UnsupportedOperationException("только чтение");
  }

  @Override
  public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
    throw new UnsupportedOperationException("только чтение");
  }

  @Override
  public int delete(Uri uri, String selection, String[] selectionArgs) {
    throw new UnsupportedOperationException("только чтение");
  }
}
