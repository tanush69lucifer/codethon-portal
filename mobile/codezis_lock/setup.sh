#!/usr/bin/env bash
# One-time setup: generates the Android/iOS projects with Flutter, then drops in the
# native lock code and the permissions the app needs. Run from this folder:
#   ./setup.sh && flutter run
set -euo pipefail
cd "$(dirname "$0")"

flutter create --org com.genzis --project-name codezis_lock --platforms android,ios . >/dev/null
flutter pub get

# Native lock code
cp native/android/MainActivity.kt android/app/src/main/kotlin/com/genzis/codezis_lock/MainActivity.kt
cp native/ios/AppDelegate.swift ios/Runner/AppDelegate.swift

python3 - <<'PY'
import re, pathlib

# ---- Android manifest: camera + codezislock:// deep link, nice label ----
m = pathlib.Path('android/app/src/main/AndroidManifest.xml')
s = m.read_text()
if 'android.permission.CAMERA' not in s:
    s = s.replace('<application', '<uses-permission android:name="android.permission.CAMERA"/>\n    <uses-permission android:name="android.permission.INTERNET"/>\n    <application', 1)
s = re.sub(r'android:label="[^"]*"', 'android:label="Codezis Lock"', s, count=1)
if 'codezislock' not in s:
    s = s.replace('</activity>', '''    <intent-filter>
                <action android:name="android.intent.action.VIEW"/>
                <category android:name="android.intent.category.DEFAULT"/>
                <category android:name="android.intent.category.BROWSABLE"/>
                <data android:scheme="codezislock" android:host="pair"/>
            </intent-filter>
        </activity>''', 1)
m.write_text(s)

# ---- Debug builds only: allow http:// so the app can reach a laptop on Wi-Fi ----
# (Release builds keep Android's default: https only.)
d = pathlib.Path('android/app/src/debug/AndroidManifest.xml')
if d.exists():
    t = d.read_text()
    if 'usesCleartextTraffic' not in t:
        if '<application' in t:
            t = t.replace('<application', '<application android:usesCleartextTraffic="true"', 1)
        else:
            t = t.replace('</manifest>', '    <application android:usesCleartextTraffic="true" />\n</manifest>', 1)
        d.write_text(t)

# ---- Android minSdk 21 (mobile_scanner) ----
for g in ['android/app/build.gradle.kts', 'android/app/build.gradle']:
    p = pathlib.Path(g)
    if p.exists():
        t = p.read_text()
        t = re.sub(r'minSdk\s*=\s*flutter\.minSdkVersion', 'minSdk = 23', t)
        t = re.sub(r'minSdkVersion\s+flutter\.minSdkVersion', 'minSdkVersion 23', t)
        p.write_text(t)

# ---- iOS Info.plist: camera text + URL scheme + name ----
pl = pathlib.Path('ios/Runner/Info.plist')
s = pl.read_text()
add = ''
if 'NSCameraUsageDescription' not in s:
    add += '\t<key>NSCameraUsageDescription</key>\n\t<string>Scan the QR code in your Codezis contest lobby.</string>\n'
if 'codezislock' not in s:
    add += ('\t<key>CFBundleURLTypes</key>\n\t<array>\n\t\t<dict>\n\t\t\t<key>CFBundleURLSchemes</key>\n'
            '\t\t\t<array>\n\t\t\t\t<string>codezislock</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>\n')
s = s.replace('<dict>', '<dict>\n' + add, 1)
s = re.sub(r'(<key>CFBundleDisplayName</key>\s*<string>)[^<]*', r'\1Codezis Lock', s)
pl.write_text(s)
PY

echo "Done. Plug in a phone and run: flutter run"
