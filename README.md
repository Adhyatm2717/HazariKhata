# HazriKhata

An offline Android attendance and salary ledger built with React, Capacitor and SQLite.

## Build

Install Node.js, a JDK supported by Gradle, Android SDK platform 37 and Android build tools 36.0.0. Set `ANDROID_HOME` to the SDK location and make Java available on `PATH` or through `JAVA_HOME`.

```sh
npm ci
npm test
npm run build
npm run android:sync
cd android
./gradlew :app:assembleRelease
cd ..
```

The unsigned APK is in `android/app/build/outputs/apk/release/app-release-unsigned.apk`.

## Sign the release

Run this command in your own interactive terminal.

```sh
./scripts/sign-release.sh
```

The first run creates `.signing/hazrikhata-release.p12` and asks for a password. The signing tool prompts for it again. Enter it only in the terminal. The signed, verified APK is saved as `release/HazriKhata-release.apk`.

Keep a secure backup of the keystore and its password separately. Neither belongs in Git. You need the same key to publish updates to this app. The signing script reuses an existing keystore and refuses to overwrite an existing signed APK.

## Update

Change the app and run the tests. Increase `versionCode` and update `versionName` in `android/app/build.gradle`. Repeat the build and signing steps using the original keystore. Move the previous APK out of `release/` before signing.

## Android SQLite tests

With an Android emulator or device connected through adb, run `npm run test:android`. The integration tests use Android framework SQLite in a temporary test bridge.
