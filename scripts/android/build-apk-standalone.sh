#!/usr/bin/env bash
# Сборка PSBees.apk БЕЗ Android Studio и Android SDK — одна команда.
#
# Для тех, кто не может поставить Android Studio: скрипт сам скачивает
# публичные инструменты сборки (aapt2, D8, apksigner, android.jar и Java),
# собирает веб-часть, компилирует обёртку (android/) и подписывает APK.
# Нужны только Node.js, Python 3 и интернет.
#
# Запуск:
#   bash scripts/android/build-apk-standalone.sh
#   (или: npm run build:apk:standalone)
#
# Результат:
#   release/PSBees.apk           — готовое приложение (ставится на планшет)
#   android/psbees.keystore      — ключ подписи, создаётся один раз.
#                                  СОХРАНИТЕ его: с одним и тем же ключом новые
#                                  APK встают поверх старых без удаления
#                                  (настройки и черновики не теряются).
#
# Инструменты кэшируются в .apk-tools/ (не в git) и скачиваются один раз:
#   jdk4py (PyPI)                — Java: keytool, запуск jar-инструментов
#   aaptjs3 (npm)                — aapt2: ресурсы и манифест → APK
#   @drxiaozhi/minapk (npm)      — android.jar, D8 (Java→DEX), apksigner, ECJ
# Компилятор Java — ECJ из пакета minapk (javac не нужен).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

TOOLS="$ROOT/.apk-tools"
BUILD="$TOOLS/build"
PY="$TOOLS/py"
MINAPK="$TOOLS/minapk"
AAPTJS="$TOOLS/aaptjs3"
AAPT2="$AAPTJS/bin/x64/linux/aapt2"
ANDROID_JAR="$MINAPK/tools/android.jar"
ECJ="$MINAPK/tools/ecj-3.45.0.jar"
D8="$MINAPK/tools/d8.jar"
APKSIGNER="$MINAPK/tools/apksigner.jar"
KEYSTORE="${PSBEES_KEYSTORE_FILE:-$ROOT/release/signing/psbees.keystore}"
KS_PASS="${PSBEES_KEYSTORE_PASSWORD:-}"
KEY_ALIAS="${PSBEES_KEY_ALIAS:-psbees}"
KEY_PASS="${PSBEES_KEY_PASSWORD:-$KS_PASS}"

log() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

# ---------------------------------------------------------------- инструменты

mkdir -p "$TOOLS"

log "Java (jdk4py, скачивается один раз)"
if [ ! -x "$PY/jdk4py/java-runtime/bin/java" ]; then
  pip3 install --quiet --target "$PY" jdk4py==21.0.8.2
fi
JAVA="$PY/jdk4py/java-runtime/bin/java"
KEYTOOL="$PY/jdk4py/java-runtime/bin/keytool"
"$JAVA" -version 2>&1 | head -1

log "aapt2 / D8 / apksigner / android.jar (npm, скачиваются один раз)"
fetch_pkg() { # имя пакета npm → папка с package/
  local name="$1" dest="$2" tgz
  [ -f "$dest/package.json" ] && return 0
  tgz=$(cd "$TOOLS" && npm pack "$name" --silent 2>/dev/null | tail -1)
  rm -rf "$dest"
  mkdir -p "$dest"
  tar xzf "$TOOLS/$tgz" -C "$dest" --strip-components=1
}
fetch_pkg aaptjs3 "$AAPTJS"
fetch_pkg "@drxiaozhi/minapk" "$MINAPK"
chmod +x "$AAPT2"
"$AAPT2" version

# ---------------------------------------------------------------- веб-часть

log "Веб-часть (dist/)"
if [ ! -d node_modules ]; then
  npm ci --no-audit --no-fund
fi
npm run build:apk

# ---------------------------------------------------------------- ресурсы и манифест

log "Ресурсы и манифест (aapt2)"
rm -rf "$BUILD"
mkdir -p "$BUILD/assets/bridge" "$BUILD/sym" "$BUILD/gen"

cp -r dist/. "$BUILD/assets/www/"
rm -rf "$BUILD/assets/www/screenshots" # картинки для сайта в APK не нужны
cp android/app/src/main/assets/bridge/android-bridge.js "$BUILD/assets/bridge/"

"$AAPT2" compile --dir android/app/src/main/res -o "$BUILD/res.zip"

VERSION_NAME=$(node -p "require('./package.json').version")
# versionCode должен расти с каждой сборкой (Android не ставит обновление
# с тем же/меньшим кодом): max(базовый код версии, прежний код + 1)
VERSION_CODE=$(python3 - android/update.json "$VERSION_NAME" <<'EOF'
import json, os, sys
name = sys.argv[2]
parts = (name or '0.0.0').split('.')
nums = [int(''.join(c for c in p if c.isdigit()) or 0) for p in parts[:3]] + [0, 0, 0]
base = nums[0] * 10000 + nums[1] * 100 + nums[2]
old = 0
if os.path.exists(sys.argv[1]):
    try:
        old = int(json.load(open(sys.argv[1])).get('versionCode', 0))
    except Exception:
        pass
print(max(base, old + 1))
EOF
)

# aapt2 требует package-атрибут (в Gradle его даёт namespace из build.gradle) —
# подставляем во временную копию манифеста
python3 - android/app/src/main/AndroidManifest.xml "$BUILD/AndroidManifest.xml" <<'EOF'
import sys
text = open(sys.argv[1], encoding='utf-8').read()
text = text.replace('<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
                    '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n    package="app.psbees.pcb">', 1)
open(sys.argv[2], 'w', encoding='utf-8').write(text)
EOF

"$AAPT2" link -o "$BUILD/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$BUILD/AndroidManifest.xml" \
  -R "$BUILD/res.zip" \
  -A "$BUILD/assets" \
  --auto-add-overlay \
  --output-text-symbols "$BUILD/sym/R.txt" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME"

# R.java из символов aapt2 (как делает Android Gradle Plugin)
python3 - "$BUILD/sym/R.txt" "$BUILD/gen/app/psbees/pcb/R.java" <<'EOF'
import os, sys
os.makedirs(os.path.dirname(sys.argv[2]), exist_ok=True)
groups = {}
for line in open(sys.argv[1]):
    p = line.split()
    if len(p) >= 4 and p[0] == 'int' and p[1] != 'styleable':
        groups.setdefault(p[1], []).append((p[2].replace('.', '_'), p[3]))
with open(sys.argv[2], 'w') as out:
    out.write('// Генерируется из R.txt (aapt2 link) — не править вручную.\n')
    out.write('package app.psbees.pcb;\n\npublic final class R {\n')
    for kind in sorted(groups):
        out.write('  public static final class %s {\n' % kind)
        for name, value in sorted(groups[kind]):
            out.write('    public static final int %s = %s;\n' % (name, value))
        out.write('  }\n')
    out.write('}\n')
EOF

# ---------------------------------------------------------------- компиляция Java и DEX

log "Компиляция Android-обёртки (ECJ)"
mkdir -p "$BUILD/classes" "$BUILD/dex"
find android/app/src/main/java "$BUILD/gen" -name '*.java' > "$BUILD/sources.txt"
"$JAVA" -jar "$ECJ" -source 1.8 -target 1.8 -nowarn \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD/classes" \
  @"$BUILD/sources.txt"

log "DEX (D8)"
"$JAVA" -cp "$D8" com.android.tools.r8.D8 \
  --min-api 24 --output "$BUILD/dex" \
  $(find "$BUILD/classes" -name '*.class')

# classes.dex — добавляем в APK (aapt2 его не собирает)
python3 - "$BUILD/unsigned.apk" "$BUILD/dex/classes.dex" <<'EOF'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(sys.argv[2], 'classes.dex')
EOF

# ---------------------------------------------------------------- подпись

log "Подпись APK"
mkdir -p "$(dirname "$KEYSTORE")" release
PASS_FILE="$(dirname "$KEYSTORE")/password"
if [ -z "$KS_PASS" ] && [ -f "$PASS_FILE" ]; then KS_PASS=$(cat "$PASS_FILE"); fi
if [ ! -f "$KEYSTORE" ]; then
  if [ -z "$KS_PASS" ]; then
    KS_PASS=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')
    KEY_PASS="$KS_PASS"
    (umask 077; printf '%s' "$KS_PASS" > "$PASS_FILE")
    echo "WARNING: created signing key and local password file. Back both up securely for future updates."
  fi
  "$KEYTOOL" -genkeypair -v \
    -keystore "$KEYSTORE" -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KEY_PASS" \
    -dname "CN=PSBees, O=PSBees, C=RU"
fi
if [ -z "$KS_PASS" ] || [ -z "$KEY_PASS" ]; then
  echo "Set PSBEES_KEYSTORE_PASSWORD and PSBEES_KEY_PASSWORD for the signing keystore." >&2
  exit 1
fi

"$JAVA" -jar "$APKSIGNER" sign \
  --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KEY_PASS" \
  --out "$ROOT/release/PSBees.apk" \
  "$BUILD/unsigned.apk"

"$JAVA" -jar "$APKSIGNER" verify --print-certs "$ROOT/release/PSBees.apk" | head -6

# Файлы автообновления (коммитятся в git вместе с APK):
#   android/PSBees.apk    — само приложение (прямая ссылка raw/main/…)
#   android/update.json   — манифест версии, его читает UpdateChecker на планшете
cp "$ROOT/release/PSBees.apk" "$ROOT/android/PSBees.apk"
python3 - "$ROOT/android/update.json" "$VERSION_NAME" "$VERSION_CODE" <<'EOF'
import datetime, json, sys
json.dump({
    "versionName": sys.argv[2],
    "versionCode": int(sys.argv[3]),
    "apkUrl": "https://raw.githubusercontent.com/danilka-revin/linux_pcb_app/main/android/PSBees.apk",
    "builtAt": datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
}, open(sys.argv[1], 'w'), indent=1, ensure_ascii=False)
print('android/update.json: версия', sys.argv[2], ', versionCode', sys.argv[3])
EOF

log "Готово: release/PSBees.apk ($(du -h "$ROOT/release/PSBees.apk" | cut -f1))"
echo "Установка на планшет: скопируйте файл и откройте его на устройстве"
echo "(разрешите установку из неизвестных источников). Подробности — INSTALL_ANDROID.md"
echo "Для автообновлений закоммитьте android/PSBees.apk и android/update.json."
