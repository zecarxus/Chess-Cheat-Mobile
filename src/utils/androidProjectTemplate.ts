import type { ZipEntryInput } from './zipBuilder.ts';

export function buildAndroidOverlayProjectFiles(serverOrigin: string): ZipEntryInput[] {
  const cleanOrigin = serverOrigin.replace(/\/+$/, '');

  const readme = `# RookSight Android Screen Overlay (Native Kotlin Project)

This Android Studio project builds a real installable Android app (\`.apk\`) that requests:
1. **Display Over Other Apps** (\`SYSTEM_ALERT_WINDOW\`) — draws a transparent click-through best-move arrow over any chess app.
2. **Screen Capture Consent** (\`MediaProjection\`) — reads the chessboard on your screen cleanly.

## How to Get the APK (2 Ways)

### Option A: Build the APK in the Cloud (No Android Studio or PC Needed)
This ZIP includes \`.github/workflows/build-apk.yml\`.
1. Create a free repository on **github.com** and upload all unzipped files from this folder (including \`.github/workflows/build-apk.yml\`).
2. Open the **Actions** tab in your GitHub repo — the **Build RookSight Overlay APK** workflow runs automatically (or click **Run workflow**).
3. After ~2 minutes, open the finished workflow run and download **rooksight-overlay-debug-apk** (\`app-debug.apk\`) directly to your Android phone and tap it to install.

### Option B: Build on PC with Android Studio
1. Download **Android Studio** free from \`https://developer.android.com/studio\`.
2. Unzip \`rooksight-android-overlay.zip\` and click **Open** in Android Studio, selecting the unzipped folder.
3. Wait for Gradle Sync, then click **Build > Build Bundle(s) / APK(s) > Build APK(s)** (or plug in your phone via USB and click **Run ▶**).

### Using the App on Your Phone
1. Open **RookSight Overlay**.
2. Tap **1. Grant Draw Over Other Apps** and toggle permission ON.
3. Tap **2. Start Screen Watch & Overlay** and allow screen recording.
4. Switch to your chess app and use the floating **Scan** / **Auto** bar (plus **▲ / ▼** to align the green box with your board).

## Pre-Configured Backend URL
- Default Backend URL: \`${cleanOrigin}\`
- Uses \`POST /api/scan-board\` and \`POST /api/best-move\`.
`;

  const buildApkWorkflow = `name: Build RookSight Overlay APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Set up Android SDK
        uses: android-actions/setup-android@v3

      - name: Set up Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'

      - name: Build Debug APK
        run: gradle assembleDebug

      - name: Upload APK
        uses: actions/upload-artifact@v4
        with:
          name: rooksight-overlay-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
`;

  const gradleWrapperProps = `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "RookSightOverlay"
include(":app")
`;

  const rootBuildGradle = `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`;

  const gradleProperties = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
`;

  const appBuildGradle = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.rooksight.overlay"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.rooksight.overlay"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
}
`;

  const manifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application
        android:allowBackup="true"
        android:label="RookSight Overlay"
        android:supportsRtl="true"
        android:usesCleartextTraffic="true"
        android:theme="@style/Theme.Material3.DayNight.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".OverlayService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="mediaProjection" />
    </application>
</manifest>
`;

  const mainActivity = `package com.rooksight.overlay

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var serverInput: EditText
    private lateinit var statusText: TextView
    private var perspectiveHint: String = "auto"

    private val projectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val serviceIntent = Intent(this, OverlayService::class.java).apply {
                putExtra("RESULT_CODE", result.resultCode)
                putExtra("RESULT_DATA", result.data)
                putExtra("SERVER_URL", serverInput.text.toString().trim().trimEnd('/'))
                putExtra("PERSPECTIVE", perspectiveHint)
            }
            ContextCompat.startForegroundService(this, serviceIntent)
            statusText.text = "Overlay active. Switch to your chessboard app."
        } else {
            Toast.makeText(this, "Screen capture permission cancelled.", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 84, 48, 48)
            setBackgroundColor(0xFF0B1120.toInt())
        }

        val title = TextView(this).apply {
            text = "RookSight Screen Overlay"
            textSize = 24f
            setTextColor(0xFFF8FAFC.toInt())
        }

        val subtitle = TextView(this).apply {
            text = "Grant Display Over Other Apps and Screen Capture to project best-move arrows over any board."
            textSize = 14f
            setTextColor(0xFF94A3B8.toInt())
            setPadding(0, 16, 0, 32)
        }

        serverInput = EditText(this).apply {
            setText("${cleanOrigin}")
            setTextColor(0xFFF8FAFC.toInt())
            setHintTextColor(0xFF64748B.toInt())
            hint = "RookSight Server URL"
        }

        val perspectiveGroup = RadioGroup(this).apply {
            orientation = RadioGroup.HORIZONTAL
            setPadding(0, 24, 0, 24)
        }
        listOf("auto" to "Auto", "white" to "White Bottom", "black" to "Black Bottom").forEach { (key, label) ->
            val rb = RadioButton(this).apply {
                text = label
                setTextColor(0xFFE2E8F0.toInt())
                isChecked = key == "auto"
                setOnClickListener { perspectiveHint = key }
            }
            perspectiveGroup.addView(rb)
        }

        val overlayPermBtn = Button(this).apply {
            text = "1. Grant Draw Over Other Apps"
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    val intent = Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:$packageName")
                    )
                    startActivity(intent)
                } else {
                    Toast.makeText(this@MainActivity, "Overlay permission already granted!", Toast.LENGTH_SHORT).show()
                }
            }
        }

        val startBtn = Button(this).apply {
            text = "2. Start Screen Watch & Overlay"
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    Toast.makeText(this@MainActivity, "Grant Overlay permission in Step 1 first.", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                ) {
                    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
                }
                val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                projectionLauncher.launch(mgr.createScreenCaptureIntent())
            }
        }

        val stopBtn = Button(this).apply {
            text = "Stop Overlay"
            setOnClickListener {
                stopService(Intent(this@MainActivity, OverlayService::class.java))
                statusText.text = "Overlay stopped."
            }
        }

        statusText = TextView(this).apply {
            text = "Ready"
            textSize = 13f
            setTextColor(0xFF10B981.toInt())
            setPadding(0, 28, 0, 0)
        }

        root.addView(title)
        root.addView(subtitle)
        root.addView(serverInput)
        root.addView(perspectiveGroup)
        root.addView(overlayPermBtn)
        root.addView(startBtn)
        root.addView(stopBtn)
        root.addView(statusText)
        setContentView(root)
    }
}
`;

  const overlayView = `package com.rooksight.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import kotlin.math.hypot

class OverlayArrowView(context: Context) : View(context) {

    private var fromAlg: String? = null
    private var toAlg: String? = null
    private var orientation: String = "white"
    private var boardTopFraction: Float = 0.24f
    private var showGuideFrame: Boolean = true

    private val guidePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0x5510B981
        strokeWidth = 3f
        style = Paint.Style.STROKE
    }

    private val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xE610B981.toInt()
        strokeWidth = 18f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }

    private val headPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xE610B981.toInt()
        style = Paint.Style.FILL
    }

    fun nudgeBoardOffset(delta: Float) {
        boardTopFraction = (boardTopFraction + delta).coerceIn(0.05f, 0.55f)
        postInvalidate()
    }

    fun updateArrow(from: String?, to: String?, boardOrientation: String) {
        fromAlg = from
        toAlg = to
        orientation = boardOrientation
        postInvalidate()
    }

    private fun squareCenter(alg: String, boardLeft: Float, boardTop: Float, boardSize: Float): Pair<Float, Float> {
        val file = (alg[0] - 'a').coerceIn(0, 7)
        val rank = (alg[1] - '1').coerceIn(0, 7)
        val sq = boardSize / 8f
        val col = if (orientation == "white") file else 7 - file
        val row = if (orientation == "white") 7 - rank else rank
        return Pair(boardLeft + (col + 0.5f) * sq, boardTop + (row + 0.5f) * sq)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val boardSize = width.toFloat()
        val boardLeft = 0f
        val boardTop = height * boardTopFraction

        if (showGuideFrame) {
            canvas.drawRect(boardLeft + 2f, boardTop, boardLeft + boardSize - 2f, boardTop + boardSize, guidePaint)
        }

        val from = fromAlg ?: return
        val to = toAlg ?: return
        if (from.length < 2 || to.length < 2) return

        val (sx, sy) = squareCenter(from, boardLeft, boardTop, boardSize)
        val (ex, ey) = squareCenter(to, boardLeft, boardTop, boardSize)

        val dx = ex - sx
        val dy = ey - sy
        val len = hypot(dx, dy)
        if (len < 4f) return

        val ux = dx / len
        val uy = dy / len
        val headLen = 42f
        val headW = 26f

        canvas.drawLine(sx + ux * 16f, sy + uy * 16f, ex - ux * (headLen * 0.85f), ey - uy * (headLen * 0.85f), linePaint)

        val bx = ex - ux * headLen
        val by = ey - uy * headLen
        val px = -uy
        val py = ux

        val path = Path().apply {
            moveTo(ex, ey)
            lineTo(bx + px * headW, by + py * headW)
            lineTo(bx - px * headW, by - py * headW)
            close()
        }
        canvas.drawPath(path, headPaint)
    }
}
`;

  const overlayService = `package com.rooksight.overlay

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Base64
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.ServiceCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class OverlayService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var arrowView: OverlayArrowView
    private lateinit var hudView: LinearLayout
    private lateinit var statusLabel: TextView
    private lateinit var autoBtn: Button

    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null

    private var serverUrl: String = "${cleanOrigin}"
    private var perspective: String = "auto"
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile private var isScanning = false
    @Volatile private var autoEnabled = false
    private var lastFrameSig: IntArray? = null

    private val autoRunnable = object : Runnable {
        override fun run() {
            if (autoEnabled) {
                captureAndAnalyze(skipIfUnchanged = true)
                mainHandler.postDelayed(this, 650L)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val resultCode = intent?.getIntExtra("RESULT_CODE", Activity.RESULT_CANCELED) ?: Activity.RESULT_CANCELED
        val resultData = if (Build.VERSION.SDK_INT >= 33) {
            intent?.getParcelableExtra("RESULT_DATA", Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra("RESULT_DATA")
        }

        if (resultCode != Activity.RESULT_OK || resultData == null) {
            stopSelf()
            return START_NOT_STICKY
        }

        startForegroundNotification()
        serverUrl = intent?.getStringExtra("SERVER_URL") ?: serverUrl
        perspective = intent?.getStringExtra("PERSPECTIVE") ?: "auto"

        if (!::arrowView.isInitialized) {
            setupOverlayWindows()
        }

        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        projection = mgr.getMediaProjection(resultCode, resultData)
        projection?.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                mainHandler.post { stopSelf() }
            }
        }, mainHandler)
        startVirtualDisplay()
        return START_NOT_STICKY
    }

    private fun startForegroundNotification() {
        val channelId = "rooksight_overlay"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val chan = NotificationChannel(channelId, "RookSight Screen Watch", NotificationManager.IMPORTANCE_LOW)
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(chan)
        }
        val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channelId)
                .setContentTitle("RookSight Overlay Active")
                .setContentText("Tap Scan or Auto on the floating bar")
                .setSmallIcon(android.R.drawable.ic_menu_view)
                .build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
                .setContentTitle("RookSight Overlay Active")
                .setSmallIcon(android.R.drawable.ic_menu_view)
                .build()
        }
        val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
        } else {
            0
        }
        ServiceCompat.startForeground(this, 1, notif, fgType)
    }

    private fun setupOverlayWindows() {
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager

        arrowView = OverlayArrowView(this)
        val arrowParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )
        windowManager.addView(arrowView, arrowParams)

        hudView = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(0xCC0F172A.toInt())
            setPadding(18, 10, 18, 10)
        }
        statusLabel = TextView(this).apply {
            text = "Ready"
            setTextColor(0xFF10B981.toInt())
            textSize = 13f
            setPadding(0, 0, 14, 0)
        }
        val scanBtn = Button(this).apply {
            text = "Scan"
            setOnClickListener { captureAndAnalyze() }
        }
        autoBtn = Button(this).apply {
            text = "Auto"
            setOnClickListener {
                autoEnabled = !autoEnabled
                text = if (autoEnabled) "Auto:On" else "Auto"
                mainHandler.removeCallbacks(autoRunnable)
                if (autoEnabled) mainHandler.post(autoRunnable)
            }
        }
        val upBtn = Button(this).apply {
            text = "▲"
            setOnClickListener { arrowView.nudgeBoardOffset(-0.03f) }
        }
        val downBtn = Button(this).apply {
            text = "▼"
            setOnClickListener { arrowView.nudgeBoardOffset(0.03f) }
        }
        hudView.addView(statusLabel)
        hudView.addView(scanBtn)
        hudView.addView(autoBtn)
        hudView.addView(upBtn)
        hudView.addView(downBtn)

        val hudParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = 84
        }
        windowManager.addView(hudView, hudParams)
    }

    private fun startVirtualDisplay() {
        val metrics = resources.displayMetrics
        // Keep shortest side crisp (~720px) and cap longest side to speed up upload & Vision latency.
        val minDim = minOf(metrics.widthPixels, metrics.heightPixels).coerceAtLeast(1)
        val maxDim = maxOf(metrics.widthPixels, metrics.heightPixels).coerceAtLeast(1)
        val scale = minOf(1f, 720f / minDim.toFloat(), 1600f / maxDim.toFloat())
        val width = (metrics.widthPixels * scale).toInt().coerceAtLeast(2)
        val height = (metrics.heightPixels * scale).toInt().coerceAtLeast(2)
        imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3)
        virtualDisplay = projection?.createVirtualDisplay(
            "RookSightCapture",
            width,
            height,
            metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader?.surface,
            null,
            null
        )
    }

    private fun computeFrameSignature(bitmap: Bitmap): IntArray {
        val grid = 16
        val sig = IntArray(grid * grid)
        val startX = (bitmap.width * 0.125f).toInt()
        val endX = (bitmap.width * 0.875f).toInt().coerceAtLeast(startX + 1)
        val startY = (bitmap.height * 0.125f).toInt()
        val endY = (bitmap.height * 0.875f).toInt().coerceAtLeast(startY + 1)
        val stepX = maxOf(1, (endX - startX) / grid)
        val stepY = maxOf(1, (endY - startY) / grid)
        var idx = 0
        for (gy in 0 until grid) {
            val py = (startY + gy * stepY).coerceIn(0, bitmap.height - 1)
            for (gx in 0 until grid) {
                val px = (startX + gx * stepX).coerceIn(0, bitmap.width - 1)
                val c = bitmap.getPixel(px, py)
                val luma = (((c shr 16) and 0xFF) * 77 + ((c shr 8) and 0xFF) * 150 + (c and 0xFF) * 29) shr 8
                sig[idx++] = luma
            }
        }
        return sig
    }

    private fun signatureDiff(a: IntArray, b: IntArray): Float {
        if (a.size != b.size || a.isEmpty()) return 999f
        var total = 0
        for (i in a.indices) {
            total += kotlin.math.abs(a[i] - b[i])
        }
        return total.toFloat() / a.size.toFloat()
    }

    private fun captureAndAnalyze(skipIfUnchanged: Boolean = false) {
        if (isScanning) return
        val reader = imageReader ?: return
        val image = reader.acquireLatestImage() ?: run {
            if (!skipIfUnchanged) statusLabel.text = "Waiting for frame..."
            return
        }

        val imgWidth = image.width
        val imgHeight = image.height
        val plane = image.planes[0]
        val buffer = plane.buffer
        val pixelStride = plane.pixelStride
        val rowStride = plane.rowStride
        val rowPadding = rowStride - pixelStride * imgWidth
        val rawBitmap = Bitmap.createBitmap(
            imgWidth + rowPadding / pixelStride,
            imgHeight,
            Bitmap.Config.ARGB_8888
        )
        rawBitmap.copyPixelsFromBuffer(buffer)
        image.close()

        val bitmap = if (rowPadding > 0) {
            val cropped = Bitmap.createBitmap(rawBitmap, 0, 0, imgWidth, imgHeight)
            rawBitmap.recycle()
            cropped
        } else {
            rawBitmap
        }

        val frameSig = computeFrameSignature(bitmap)
        val prevSig = lastFrameSig
        if (skipIfUnchanged && prevSig != null && signatureDiff(frameSig, prevSig) < 4.5f) {
            bitmap.recycle()
            return
        }

        isScanning = true
        statusLabel.text = "Scanning..."

        thread {
            try {
                val out = ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.JPEG, 75, out)
                bitmap.recycle()
                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)

                val scanReq = JSONObject().apply {
                    put("imageBase64", b64)
                    put("mimeType", "image/jpeg")
                    put("perspectiveHint", perspective)
                    put("includeBestMove", true)
                    put("timeBudgetMs", 280)
                    put("multiPv", 1)
                }
                val scanRes = postJson("$serverUrl/api/scan-board", scanReq)
                val fen = scanRes.getString("fen")
                val orientation = scanRes.optString("orientation", "white")

                var best = scanRes.optJSONObject("bestMove")
                if (best == null) {
                    val moveReq = JSONObject().apply {
                        put("fen", fen)
                        put("timeBudgetMs", 300)
                        put("multiPv", 1)
                    }
                    val moveRes = postJson("$serverUrl/api/best-move", moveReq)
                    best = moveRes.getJSONObject("bestMove")
                }

                val san = best.getString("san")
                val evalLabel = best.getString("evalLabel")
                val from = best.getString("from")
                val to = best.getString("to")
                lastFrameSig = frameSig

                mainHandler.post {
                    statusLabel.text = "$san ($evalLabel)"
                    arrowView.updateArrow(from, to, orientation)
                }
            } catch (e: Exception) {
                mainHandler.post {
                    statusLabel.text = e.message?.take(38) ?: "Retry"
                }
            } finally {
                isScanning = false
            }
        }
    }

    private fun postJson(endpoint: String, payload: JSONObject): JSONObject {
        val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            connectTimeout = 12000
            readTimeout = 60000
        }
        try {
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val status = conn.responseCode
            val responseStream = if (status in 200..299) conn.inputStream else conn.errorStream
            val responseText = responseStream?.bufferedReader()?.use { it.readText() } ?: ""
            val trimmed = responseText.trim()
            if (!trimmed.startsWith("{")) {
                val preview = trimmed
                    .replace(Regex("\\\\s+"), " ")
                    .take(110)
                val hint = if (trimmed.startsWith("<")) {
                    "The server returned an HTML page instead of JSON. Check that the saved URL points to the RookSight backend (not a static website or app page)."
                } else {
                    "The server returned an unexpected response instead of JSON."
                }
                throw IllegalStateException("$hint HTTP $status: $preview")
            }
            val response = try {
                JSONObject(trimmed)
            } catch (error: Exception) {
                throw IllegalStateException("The RookSight server returned invalid JSON (HTTP $status).")
            }
            if (status !in 200..299) {
                val reason = response.optString("error", "HTTP $status")
                throw IllegalStateException(reason)
            }
            return response
        } finally {
            conn.disconnect()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        autoEnabled = false
        mainHandler.removeCallbacks(autoRunnable)
        virtualDisplay?.release()
        imageReader?.close()
        projection?.stop()
        if (::arrowView.isInitialized) windowManager.removeView(arrowView)
        if (::hudView.isInitialized) windowManager.removeView(hudView)
    }
}
`;

  return [
    { path: 'README.md', content: readme },
    { path: '.github/workflows/build-apk.yml', content: buildApkWorkflow },
    { path: 'gradle/wrapper/gradle-wrapper.properties', content: gradleWrapperProps },
    { path: 'settings.gradle.kts', content: settingsGradle },
    { path: 'build.gradle.kts', content: rootBuildGradle },
    { path: 'gradle.properties', content: gradleProperties },
    { path: 'app/build.gradle.kts', content: appBuildGradle },
    { path: 'app/src/main/AndroidManifest.xml', content: manifest },
    { path: 'app/src/main/java/com/rooksight/overlay/MainActivity.kt', content: mainActivity },
    { path: 'app/src/main/java/com/rooksight/overlay/OverlayView.kt', content: overlayView },
    { path: 'app/src/main/java/com/rooksight/overlay/OverlayService.kt', content: overlayService },
  ];
}
