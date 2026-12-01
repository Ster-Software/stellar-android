// Devices through adb: which ones there are (the emulators of ~/.android/avd that run, and real phones),
// and what agents do with them: a screenshot, the UI as a list, taps, swipes, typing, keys and logcat. Coordinates for
// agents are in the screenshot's pixels (the long edge AGENT_LONG_EDGE), converted to the device's here.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { adb, run } from './sdk.mjs';
import { runningEmulators } from './emulator/emulator.mjs';
import { listAvds } from './emulator/avds.mjs';

/** Screenshots for agents: small enough that a model sees it unscaled. */
export const AGENT_LONG_EDGE = 1200;

/** `adb devices -l` → [{ serial, state, model, emulator }]. */
export function parseDevices(text) {
  return text.split('\n').slice(1).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [serial, state, ...rest] = line.split(/\s+/);
    const props = Object.fromEntries(rest.map((part) => part.split(':')).filter((p) => p.length === 2));
    return { serial, state, model: (props.model || '').replace(/_/g, ' '), emulator: serial.startsWith('emulator-') };
  });
}

/** Stellar's running emulators and connected phones: [{ serial, name, kind, state }]. */
/** A device's kind from ro.build.characteristics ("tablet,nosdcard" → tablet); phone when it says nothing of it. */
export function kindFromCharacteristics(text) {
  const parts = String(text || '').trim().split(',');
  return ['tablet', 'tv', 'watch', 'automotive'].find((k) => parts.includes(k))?.replace('watch', 'wear') || 'phone';
}

const kinds = new Map(); // serial → kind, asked once per device
async function kindOfDevice(serial) {
  if (!kinds.has(serial)) {
    const text = await adb(['-s', serial, 'shell', 'getprop', 'ro.build.characteristics'], { timeout: 5000 }).catch(() => null);
    if (text === null) return 'phone';
    kinds.set(serial, kindFromCharacteristics(text));
  }
  return kinds.get(serial);
}

/** The emulators of ~/.android/avd that run and the connected phones: [{ serial, name, kind, form, state }]. */
export async function listDevices() {
  const devices = parseDevices(await adb(['devices', '-l']));
  const running = new Map(runningEmulators().map((e) => [e.serial, e]));
  const avds = new Map(listAvds().map((a) => [a.name, a]));
  return Promise.all(devices.filter((d) => !d.emulator || running.has(d.serial)).map(async (d) => {
    const avd = d.emulator ? avds.get(running.get(d.serial).name) : null;
    return {
      serial: d.serial,
      name: d.emulator ? avd?.modelName || running.get(d.serial).name : d.model || d.serial,
      kind: d.emulator ? 'emulator' : 'device',
      // Phone, tablet, wear, tv, … (the icon it gets).
      form: d.emulator ? avd?.kind || 'phone' : d.state === 'device' ? await kindOfDevice(d.serial) : 'phone',
      state: d.state,
    };
  }));
}

/** The device to use: `serial` when it is there, else the only/first one; an error without any. */
export async function resolveDevice(serial) {
  const devices = (await listDevices()).filter((d) => d.state === 'device');
  if (serial) {
    const found = devices.find((d) => d.serial === serial);
    if (!found) throw new Error(`Toestel ${serial} is niet verbonden. Verbonden: ${devices.map((d) => d.serial).join(', ') || 'geen'}.`);
    return found;
  }
  if (!devices.length) throw new Error('Geen toestel: start de emulator (android_emulator) of sluit een telefoon aan.');
  return devices[0];
}

const shell = (serial, args, options) => adb(['-s', serial, 'shell', ...args], options);

/** The screen size in pixels (what `wm size` says, the override when there is one). */
export async function screenSize(serial) {
  const text = await shell(serial, ['wm', 'size']);
  const sizes = [...text.matchAll(/(\d+)x(\d+)/g)].map((m) => ({ width: Number(m[1]), height: Number(m[2]) }));
  const size = sizes.at(-1);
  if (!size) throw new Error('Kon de schermgrootte niet lezen.');
  return size;
}

/** Factor from device pixels to screenshot pixels. */
export const agentScale = (size) => Math.min(1, AGENT_LONG_EDGE / Math.max(size.width, size.height));

/** A PNG of the screen, scaled to AGENT_LONG_EDGE: { png, width, height, scale }. */
export async function screenshot(serial) {
  const size = await screenSize(serial);
  const scale = agentScale(size);
  const full = await adb(['-s', serial, 'exec-out', 'screencap', '-p'], { binary: true, timeout: 20_000 });
  if (scale === 1 || process.platform !== 'darwin') return { png: full, ...size, scale: 1 };
  const dir = await mkdtemp(path.join(os.tmpdir(), 'stellar-android-'));
  try {
    const file = path.join(dir, 'screen.png');
    await writeFile(file, full);
    await run('/usr/bin/sips', ['-Z', String(AGENT_LONG_EDGE), file]);
    return { png: await readFile(file), width: Math.round(size.width * scale), height: Math.round(size.height * scale), scale };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Wireless debugging (Android 11+): pairs with the code the phone shows, at the address it shows next to it. */
export async function pair(address, code) {
  if (!/^[\w.:-]+:\d+$/.test(address)) throw new Error('Geef het adres als IP:poort, zoals de telefoon het toont.');
  if (!/^\d{6}$/.test(code)) throw new Error('De koppelcode is 6 cijfers.');
  const out = await adb(['pair', address, code], { timeout: 30_000 });
  if (!/Successfully paired/i.test(out)) throw new Error(out.trim() || 'Koppelen mislukt.');
  return out.trim();
}

/** Connects to a phone on Wi-Fi (IP:poort from Draadloze foutopsporing). */
export async function connect(address) {
  if (!/^[\w.:-]+:\d+$/.test(address)) throw new Error('Geef het adres als IP:poort, zoals de telefoon het toont.');
  const out = await adb(['connect', address], { timeout: 20_000 });
  if (!/connected to/i.test(out) || /failed|cannot/i.test(out)) throw new Error(out.trim() || 'Verbinden mislukt.');
  return out.trim();
}

export async function disconnect(serial) {
  await adb(['disconnect', serial], { timeout: 10_000 });
}

/** Converts screenshot coordinates to the device's pixels. */
async function toDevice(serial, points) {
  const scale = agentScale(await screenSize(serial));
  return points.map((n) => String(Math.round(n / scale)));
}

export async function tap(serial, x, y) {
  await shell(serial, ['input', 'tap', ...(await toDevice(serial, [x, y]))]);
}

export async function swipe(serial, from, to, durationMs = 300) {
  await shell(serial, ['input', 'swipe', ...(await toDevice(serial, [from.x, from.y, to.x, to.y])), String(Math.round(durationMs))]);
}

/** Text as `input text` wants it: spaces as %s, shell characters escaped. */
export function escapeInputText(text) {
  return String(text).replace(/([\\"'`$&|;<>()*?#~!{}[\]])/g, '\\$1').replace(/ /g, '%s');
}

export async function typeText(serial, text) {
  await shell(serial, ['input', 'text', escapeInputText(text)]);
}

/** Keys agents can press, as Android keycodes. */
export const KEYS = {
  home: 'KEYCODE_HOME', back: 'KEYCODE_BACK', recents: 'KEYCODE_APP_SWITCH', enter: 'KEYCODE_ENTER', delete: 'KEYCODE_DEL',
  tab: 'KEYCODE_TAB', escape: 'KEYCODE_ESCAPE', power: 'KEYCODE_POWER', volume_up: 'KEYCODE_VOLUME_UP', volume_down: 'KEYCODE_VOLUME_DOWN',
  menu: 'KEYCODE_MENU', up: 'KEYCODE_DPAD_UP', down: 'KEYCODE_DPAD_DOWN', left: 'KEYCODE_DPAD_LEFT', right: 'KEYCODE_DPAD_RIGHT',
};

export async function pressKey(serial, name) {
  const code = KEYS[name];
  if (!code) throw new Error(`Onbekende toets: ${name}. Kies uit: ${Object.keys(KEYS).join(', ')}.`);
  await shell(serial, ['input', 'keyevent', code]);
}

/** The visible UI from uiautomator, as lines "text · id · (x, y)" in screenshot coordinates. */
export async function uiTree(serial) {
  // exec-out: through `shell` the dump to /dev/tty stays on the device.
  const xml = await adb(['-s', serial, 'exec-out', 'uiautomator', 'dump', '/dev/tty'], { timeout: 20_000 });
  const scale = agentScale(await screenSize(serial));
  return summarizeUi(xml, scale);
}

const attr = (node, name) => node.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? '';
const unescapeXml = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Only the nodes that say or do something, each with its centre. */
export function summarizeUi(xml, scale = 1) {
  const lines = [];
  for (const [node] of xml.matchAll(/<node\b[^>]*>/g)) {
    const text = unescapeXml(attr(node, 'text') || attr(node, 'content-desc'));
    const id = attr(node, 'resource-id').replace(/^.*:id\//, '');
    const clickable = attr(node, 'clickable') === 'true';
    const editable = attr(node, 'class').endsWith('EditText');
    if (!text && !clickable && !editable) continue;
    const b = attr(node, 'bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!b) continue;
    const x = Math.round(((Number(b[1]) + Number(b[3])) / 2) * scale);
    const y = Math.round(((Number(b[2]) + Number(b[4])) / 2) * scale);
    const kind = editable ? 'veld' : clickable ? 'knop' : 'tekst';
    lines.push(`${kind}: ${text ? `"${text}"` : '(zonder tekst)'}${id ? ` #${id}` : ''} @ (${x}, ${y})`);
  }
  return lines.join('\n') || 'Geen elementen gevonden (een spel of een WebView geeft geen UI-boom).';
}

export async function pidOf(serial, appId) {
  const out = await shell(serial, ['pidof', '-s', appId]).catch(() => '');
  return out.trim() || null;
}

/** The last `lines` of logcat: only the app's when it runs, else warnings and errors of everything. */
export async function logcat(serial, { appId, lines = 200 } = {}) {
  const pid = appId ? await pidOf(serial, appId) : null;
  const args = ['-s', serial, 'logcat', '-d', '-v', 'time', '-t', String(lines)];
  if (pid) args.push(`--pid=${pid}`);
  else args.push('*:W');
  const text = await adb(args, { timeout: 20_000 });
  const head = pid ? `Logcat van ${appId} (pid ${pid}):` : `${appId ? `${appId} draait niet; ` : ''}waarschuwingen en fouten van het hele toestel:`;
  return `${head}\n${text.trim()}`;
}

/** Starts the app's launcher activity. */
export async function launchApp(serial, appId) {
  await shell(serial, ['monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1']);
}

export async function installApk(serial, apk) {
  await adb(['-s', serial, 'install', '-r', apk], { timeout: 180_000 });
}
