# RookSight for Android

This repository can produce an installable Android debug APK through GitHub Actions.

## Build

1. Open the repository's **Actions** tab.
2. Select **Build RookSight Android APK**.
3. Tap **Run workflow** on the `main` branch.
4. Wait for the workflow to finish successfully.
5. Open the completed run and download the **RookSight-Android-debug** artifact.
6. Extract the ZIP and install `app-debug.apk` on the Android device.

Pushes affecting the app or Android build configuration also trigger a build.

## Notes

- The APK packages the existing Vite/React app in a native Capacitor Android shell.
- The local chessboard and JavaScript analysis engine are bundled with the app.
- Board-image recognition calls the Express `/api/scan-board` endpoint and therefore needs the RookSight backend hosted and configured; it cannot run from the offline APK by itself.
- This is a debug APK for direct testing, not a Play Store-signed release.
- The separate generated Kotlin screen-overlay project is not part of this build.
