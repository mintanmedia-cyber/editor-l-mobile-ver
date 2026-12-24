@echo off
call npm install
if not exist android call npx cap add android
node scripts\inject_android_native.mjs
call npx cap sync android
cd android
call gradlew.bat assembleDebug
echo [XONG] APK nam tai: android\app\build\outputs\apk\debug\app-debug.apk
pause
