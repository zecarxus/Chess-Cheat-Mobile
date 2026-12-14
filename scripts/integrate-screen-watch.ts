import fs from 'node:fs';
import path from 'node:path';
import { buildAndroidOverlayProjectFiles } from '../src/utils/androidProjectTemplate.ts';

const androidRoot = path.resolve('android');
const packageDir = path.join(androidRoot, 'app/src/main/java/com/rooksight/mobile');
if (!fs.existsSync(path.join(androidRoot, 'app/src/main/AndroidManifest.xml'))) {
  throw new Error('Capacitor Android project was not generated.');
}
fs.mkdirSync(packageDir, { recursive: true });

const nativeFiles = buildAndroidOverlayProjectFiles('');
const getNative = (suffix: string) => {
  const entry = nativeFiles.find((file) => file.path.endsWith(suffix));
  if (!entry) throw new Error(`Missing native overlay source: ${suffix}`);
  const text =
    typeof entry.content === 'string'
      ? entry.content
      : Buffer.from(entry.content).toString('utf8');
  return text.replaceAll('com.rooksight.overlay', 'com.rooksight.mobile');
};

fs.writeFileSync(path.join(packageDir, 'OverlayService.kt'), getNative('/OverlayService.kt'));
fs.writeFileSync(path.join(packageDir, 'OverlayArrowView.kt'), getNative('/OverlayView.kt'));

const plugin = `package com.rooksight.mobile

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "ScreenWatch")
class ScreenWatchPlugin : Plugin() {
    private var serverUrl: String = ""
    private var perspective: String = "auto"

    @PluginMethod
    fun start(call: PluginCall) {
        serverUrl = call.getString("serverUrl")?.trim()?.trimEnd('/') ?: ""
        perspective = call.getString("perspectiveHint")?.takeIf {
            it == "white" || it == "black"
        } ?: "auto"

        if (!serverUrl.startsWith("https://")) {
            call.reject("Enter the HTTPS URL of your hosted RookSight server first.")
            return
        }

        if (!Settings.canDrawOverlays(context)) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:\${context.packageName}")
            )
            startActivityForResult(call, intent, "overlayPermissionResult")
            return
        }
        requestScreenCapture(call)
    }

    @ActivityCallback
    private fun overlayPermissionResult(call: PluginCall, result: ActivityResult) {
        if (!Settings.canDrawOverlays(context)) {
            call.reject("Display-over-other-apps permission was not granted.")
            return
        }
        requestScreenCapture(call)
    }

    private fun requestScreenCapture(call: PluginCall) {
        val manager = activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        startActivityForResult(call, manager.createScreenCaptureIntent(), "screenCaptureResult")
    }

    @ActivityCallback
    private fun screenCaptureResult(call: PluginCall, result: ActivityResult) {
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            call.reject("Screen capture permission was cancelled.")
            return
        }

        val serviceIntent = Intent(context, OverlayService::class.java).apply {
            putExtra("RESULT_CODE", result.resultCode)
            putExtra("RESULT_DATA", data)
            putExtra("SERVER_URL", serverUrl)
            putExtra("PERSPECTIVE", perspective)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(context, serviceIntent)
            } else {
                context.startService(serviceIntent)
            }
            val resultPayload = JSObject()
            resultPayload.put("started", true)
            call.resolve(resultPayload)
        } catch (error: Exception) {
            call.reject("Could not start screen watch: " + (error.message ?: "unknown error"))
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        context.stopService(Intent(context, OverlayService::class.java))
        val resultPayload = JSObject()
        resultPayload.put("stopped", true)
        call.resolve(resultPayload)
    }
}
`;

fs.writeFileSync(path.join(packageDir, 'ScreenWatchPlugin.kt'), plugin);

const mainActivity = `package com.rooksight.mobile

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ScreenWatchPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
`;
fs.rmSync(path.join(packageDir, 'MainActivity.java'), { force: true });
fs.writeFileSync(path.join(packageDir, 'MainActivity.kt'), mainActivity);

const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
const permissions = [
  '    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />',
  '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
  '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />',
];
for (const permission of permissions) {
  const name = permission.match(/android:name="([^"]+)"/)?.[1];
  if (name && !manifest.includes(name)) {
    manifest = manifest.replace('<application', permission + '\n    <application');
  }
}
if (!manifest.includes('android:name=".OverlayService"')) {
  manifest = manifest.replace(
    '</application>',
    '        <service android:name=".OverlayService" android:enabled="true" android:exported="false" android:foregroundServiceType="mediaProjection" />\n    </application>'
  );
}
fs.writeFileSync(manifestPath, manifest);

// Capacitor's stock Android shell is Java-only; enable Kotlin for the native
// MediaProjection service and bridge classes added above.
const rootGradlePath = path.join(androidRoot, 'build.gradle');
let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
if (!rootGradle.includes('kotlin-gradle-plugin')) {
  rootGradle = rootGradle.replace(
    "classpath 'com.android.tools.build:gradle:8.7.2'",
    "classpath 'com.android.tools.build:gradle:8.7.2'\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.24'"
  );
}
fs.writeFileSync(rootGradlePath, rootGradle);

const appGradlePath = path.join(androidRoot, 'app/build.gradle');
let appGradle = fs.readFileSync(appGradlePath, 'utf8');
if (!appGradle.includes("apply plugin: 'kotlin-android'")) {
  appGradle = appGradle.replace(
    "apply plugin: 'com.android.application'",
    "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'"
  );
}
if (!appGradle.includes('kotlinOptions')) {
  const androidBlockEnd = appGradle.indexOf('\n}\n\nrepositories');
  if (androidBlockEnd < 0) throw new Error('Could not locate the Android Gradle block.');
  appGradle = appGradle.slice(0, androidBlockEnd) +
    "\n    kotlinOptions { jvmTarget = '21' }" +
    appGradle.slice(androidBlockEnd);
}
fs.writeFileSync(appGradlePath, appGradle);

console.log('Integrated native Android MediaProjection screen watch into Capacitor app.');
