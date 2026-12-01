// Where the Android SDK and its tools are, and running them. The emulators are the user's own, in ~/.android/avd (or
// ANDROID_AVD_HOME): the same list as Android Studio and `emulator -list-avds`.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HOME_DIR = path.join(os.homedir(), '.stellar', 'android');
export const AVD_HOME = process.env.ANDROID_AVD_HOME || path.join(os.homedir(), '.android', 'avd');
export const STATE_FILE = path.join(HOME_DIR, 'state.json');

const CANDIDATES = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  path.join(os.homedir(), 'Library', 'Android', 'sdk'),
  path.join(os.homedir(), 'Android', 'Sdk'),
  path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk'),
].filter(Boolean);

/** The SDK folder, or null when there is none. */
export function sdkRoot() {
  return CANDIDATES.find((dir) => existsSync(path.join(dir, 'platform-tools'))) || null;
}

const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);
const bat = (name) => (process.platform === 'win32' ? `${name}.bat` : name);

/** Absolute paths of the SDK's tools; null for one that isn't installed. */
export function tools(root = sdkRoot()) {
  if (!root) return { root: null, adb: null, emulator: null, avdmanager: null, sdkmanager: null };
  const found = (file) => (existsSync(file) ? file : null);
  const cmdline = ['latest', ...safeList(path.join(root, 'cmdline-tools')).sort().reverse()]
    .map((v) => path.join(root, 'cmdline-tools', v, 'bin'))
    .find((dir) => existsSync(path.join(dir, bat('avdmanager'))));
  return {
    root,
    adb: found(path.join(root, 'platform-tools', exe('adb'))),
    emulator: found(path.join(root, 'emulator', exe('emulator'))),
    avdmanager: cmdline ? path.join(cmdline, bat('avdmanager')) : null,
    sdkmanager: cmdline ? path.join(cmdline, bat('sdkmanager')) : null,
  };
}

export function safeList(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** Environment for every tool: the SDK, a Java when JAVA_HOME isn't set (Android Studio's), the AVD folder. */
export function toolEnv(extra = {}) {
  const root = sdkRoot();
  const env = { ...process.env, ...(root ? { ANDROID_HOME: root, ANDROID_SDK_ROOT: root } : {}), ANDROID_AVD_HOME: AVD_HOME, ...extra };
  if (!env.JAVA_HOME) {
    const studioJbr = '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
    if (existsSync(studioJbr)) env.JAVA_HOME = studioJbr;
  }
  return env;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_BUFFER = 64 * 1024 * 1024;

/** Runs a tool; resolves with stdout (a Buffer with `binary`), rejects with its stderr. */
export function run(file, args, { timeout = DEFAULT_TIMEOUT_MS, input, binary = false, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout, maxBuffer: MAX_BUFFER, env: env || toolEnv(), encoding: binary ? 'buffer' : 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        const message = String(stderr || '').trim() || error.message;
        reject(new Error(message.split('\n').slice(-6).join('\n')));
        return;
      }
      resolve(stdout);
    });
    if (input !== undefined) child.stdin.end(input);
  });
}

/** Runs adb; an error when the SDK has no adb. */
export function adb(args, options) {
  const { adb: file } = tools();
  if (!file) throw new Error('adb ontbreekt: installeer de Android SDK (platform-tools).');
  return run(file, args, options);
}
