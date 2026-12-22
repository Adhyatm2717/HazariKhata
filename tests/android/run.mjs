import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { adb } from '../sqlite-driver.mjs';

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || `${process.env.HOME}/Library/Android/sdk`;
const platform = process.env.HAZRI_ANDROID_PLATFORM || 'android-37.0';
const tools = process.env.HAZRI_ANDROID_BUILD_TOOLS || '36.0.0';
const javaHome = process.env.JAVA_HOME || '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
const env = { ...process.env, JAVA_HOME: javaHome };
const run = (cmd, args) => execFileSync(cmd, args, { env, stdio: 'pipe' });
const dir = mkdtempSync(join(tmpdir(), 'hazri-android-test-'));
const remote = `/data/local/tmp/hazri-bridge-${randomUUID()}.jar`;
let pushed = false;
try {
  if (run(adb, ['get-state']).toString().trim() !== 'device') throw new Error('Android device is not ready');
  const classes = join(dir, 'classes'), dex = join(dir, 'dex'), jar = join(dir, 'bridge.jar');
  mkdirSync(classes); mkdirSync(dex);
  const androidJar = join(sdk, 'platforms', platform, 'android.jar');
  run(join(javaHome, 'bin', 'javac'), ['--release', '8', '-classpath', androidJar, '-d', classes, 'tests/android/AndroidSqliteBridge.java']);
  run(join(sdk, 'build-tools', tools, 'd8'), ['--lib', androidJar, '--output', dex, join(classes, 'AndroidSqliteBridge.class')]);
  run(join(javaHome, 'bin', 'jar'), ['cf', jar, '-C', dex, 'classes.dex']);
  run(adb, ['push', jar, remote]); pushed = true;
  const result = spawnSync(process.execPath, ['--test', 'tests/backup.test.mjs'], {
    env: { ...env, HAZRI_SQLITE_DRIVER: 'android', HAZRI_ANDROID_BRIDGE: remote }, stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (pushed) run(adb, ['shell', 'rm', '-f', remote]);
  rmSync(dir, { recursive: true, force: true });
}
