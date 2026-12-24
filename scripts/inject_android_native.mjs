#!/usr/bin/env node
/**
 * inject_android_native.mjs - Wires EditorLoNativePlugin (AndroidX Media3 Hardware 1080p MP4 Exporter)
 * into Capacitor 6's generated `android/` folder cleanly and idempotently.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const androidDir = path.join(root, 'android');
const javaPkgDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'editorlo', 'mobile');

if (!fs.existsSync(androidDir)) {
  console.error('[ERROR] android/ directory not found. Run `npx cap add android` first.');
  process.exit(1);
}

// 1. Copy EditorLoNativePlugin.java
fs.mkdirSync(javaPkgDir, { recursive: true });
const pluginSrc = path.join(root, 'native-android', 'EditorLoNativePlugin.java');
const pluginDst = path.join(javaPkgDir, 'EditorLoNativePlugin.java');
fs.copyFileSync(pluginSrc, pluginDst);
console.log('[OK] Copied EditorLoNativePlugin.java ->', pluginDst);

// 2. Patch MainActivity.java to register EditorLoNativePlugin BEFORE super.onCreate
const mainActPath = path.join(javaPkgDir, 'MainActivity.java');
const mainActCode = `package com.editorlo.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(EditorLoNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`;
fs.writeFileSync(mainActPath, mainActCode, 'utf8');
console.log('[OK] Registered EditorLoNativePlugin in MainActivity.java');

// 3. Inject AndroidX Media3 1.4.1 dependencies into android/app/build.gradle
const appGradlePath = path.join(androidDir, 'app', 'build.gradle');
let gradleTxt = fs.readFileSync(appGradlePath, 'utf8');
if (!gradleTxt.includes('androidx.media3:media3-transformer')) {
  const media3Deps = `
    // Editor Lo v3.1 Hardware 1080p MP4 Video Exporter & HDR->SDR Tone Mapper
    implementation "androidx.media3:media3-transformer:1.4.1"
    implementation "androidx.media3:media3-effect:1.4.1"
    implementation "androidx.media3:media3-common:1.4.1"
`;
  gradleTxt = gradleTxt.replace(/dependencies\s*\{/, (m) => m + media3Deps);
  fs.writeFileSync(appGradlePath, gradleTxt, 'utf8');
  console.log('[OK] Added AndroidX Media3 1.4.1 dependencies to android/app/build.gradle');
}

// 4. Enable android:largeHeap="true" in AndroidManifest.xml for smooth 1080p subtitle bitmaps
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manTxt = fs.readFileSync(manifestPath, 'utf8');
  if (!manTxt.includes('android:largeHeap=')) {
    manTxt = manTxt.replace('<application', '<application\n        android:largeHeap="true"');
    fs.writeFileSync(manifestPath, manTxt, 'utf8');
    console.log('[OK] Enabled android:largeHeap="true" in AndroidManifest.xml');
  }
}

console.log('[DONE] Android Native Media3 Hardware Engine injected cleanly!');
