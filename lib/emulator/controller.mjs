// The user's emulators (~/.android/avd, as in Android Studio), for the panels, the sidebar and the agents: as many as
// you start, each by its AVD name, with its own boot progress; making one, stopping and removing one, and passing
// touches and keys on to one. The same for every project and window: the extension runs once.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { avdNameFor, avdScreen, freeDisplayName, imagesFor, listImages, makeAvd, RECOMMENDED_IMAGE } from '../avd.mjs';
import { listDevices } from '../devices.mjs';
import { HOME_DIR, STATE_FILE, tools } from '../sdk.mjs';
import { connect } from './grpc.mjs';
import { runningEmulators, startEmulator, stopEmulator } from './emulator.mjs';
import { stopStream, streamGeneration } from './stream.mjs';
import { findAvd, listAvds, removeAvd } from './avds.mjs';

const BOOT_TIMEOUT_MS = 4 * 60_000;
const BOOT_POLL_MS = 1000;
/** How long a cold boot takes, roughly: the progress bar fills towards it. */
const EXPECTED_BOOT_MS = 45_000;
/** The boot phases a panel shows, with where the progress bar starts. */
export const BOOT_PHASES = { creating: 0.05, starting: 0.15, booting: 0.3 };

let state = { last: null }; // the emulator used last: what agents get when none runs
let loaded = false;
const work = new Map(); // AVD name → { busy: 'starting' | 'stopping', boot: { phase, progress } | null }
const clients = new Map(); // pid → gRPC client
const listeners = new Set();

/** `fn()` whenever an emulator starts or stops, or a boot phase changes. */
export function onChange(fn) {
  listeners.add(fn);
  return { dispose: () => listeners.delete(fn) };
}

function changed() {
  for (const fn of listeners) {
    try { fn(); } catch { /* a listener's problem */ }
  }
}

function setWork(name, next) {
  if (next) work.set(name, next);
  else work.delete(name);
  changed();
}

async function loadState() {
  if (loaded) return;
  loaded = true;
  try {
    state = { ...state, ...JSON.parse(await readFile(STATE_FILE, 'utf8')) };
  } catch {
    // first run
  }
}

async function saveState(next) {
  state = { ...state, ...next };
  await mkdir(HOME_DIR, { recursive: true });
  await writeFile(STATE_FILE, JSON.stringify(state, null, 2));
}

function clientFor(emulator) {
  let client = clients.get(emulator.pid);
  if (!client) {
    client = connect(emulator.grpc);
    clients.set(emulator.pid, client);
  }
  return client;
}

function forget(emulator) {
  clients.get(emulator.pid)?.close();
  clients.delete(emulator.pid);
}

async function isBooted(emulator) {
  try {
    return Boolean((await clientFor(emulator).status()).booted);
  } catch {
    return false;
  }
}

const runningByName = (name) => runningEmulators().find((e) => e.name === name) || null;

/** What a panel shows of one emulator: { serial, name, booted, screen } while it runs, else null. */
async function deviceOf(name) {
  const emulator = name ? runningByName(name) : null;
  return emulator ? { serial: emulator.serial, name, booted: await isBooted(emulator), screen: avdScreen(name) } : null;
}

/**
 * Everything the panels and the sidebar show: whether emulators can run at all, the emulators with how each is doing,
 * and with `avd` that one's device, work and stream (for its panel).
 */
export async function status({ avd = null } = {}) {
  await loadState();
  const sdk = tools();
  const images = listImages(sdk.root);
  const missing = [
    !sdk.root && 'sdk', sdk.root && !sdk.emulator && 'emulator', sdk.root && !sdk.avdmanager && 'cmdline-tools',
    sdk.root && !images.length && 'image',
  ].filter(Boolean);
  const running = runningEmulators();
  const avds = await Promise.all(listAvds().map(async (a) => {
    const emulator = running.find((e) => e.name === a.name);
    const doing = work.get(a.name);
    return {
      ...a,
      serial: emulator?.serial || null,
      screen: avdScreen(a.name),
      booted: emulator ? await isBooted(emulator) : false,
      busy: doing?.busy || null,
      boot: doing?.boot || null,
    };
  }));
  // One being made doesn't have its folder yet: it shows as busy on its own.
  const making = [...work.entries()].filter(([name]) => !avds.some((a) => a.name === name)).map(([name, doing]) => ({ name, ...doing }));
  const doing = avd ? work.get(avd) : null;
  return {
    app: 'stellar-android',
    ready: missing.length === 0,
    missing,
    recommendedImage: RECOMMENDED_IMAGE,
    images,
    avds,
    making,
    ...(avd ? { avd, device: await deviceOf(avd), busy: doing?.busy || null, boot: doing?.boot || null, stream: streamGeneration() } : {}),
  };
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Starts AVD `name` (made from `create` = { displayName, device, image } first) and waits until Android booted. */
async function boot(name, create = null) {
  await loadState();
  const doing = work.get(name);
  if (doing) throw new Error(doing.busy === 'starting' ? 'Deze emulator start al.' : 'Deze emulator stopt nog.');
  setWork(name, { busy: 'starting', boot: { phase: create ? 'creating' : 'starting', progress: create ? BOOT_PHASES.creating : BOOT_PHASES.starting } });
  try {
    if (create) await makeAvd(create);
    setWork(name, { busy: 'starting', boot: { phase: 'starting', progress: BOOT_PHASES.starting } });
    const emulator = await startEmulator(name);
    await saveState({ last: name });
    const started = Date.now();
    while (Date.now() - started < BOOT_TIMEOUT_MS) {
      if (await isBooted(emulator)) return emulator;
      const share = Math.min(0.95, (Date.now() - started) / EXPECTED_BOOT_MS);
      setWork(name, { busy: 'starting', boot: { phase: 'booting', progress: BOOT_PHASES.booting + (0.95 - BOOT_PHASES.booting) * share } });
      await sleep(BOOT_POLL_MS);
    }
    throw new Error('Android was na 4 minuten nog niet opgestart.');
  } finally {
    setWork(name, null);
  }
}

/** Starts emulator `name`; others keep running. Resolves with the running emulator once Android booted. */
export async function startAvd(name) {
  const avd = findAvd(name);
  if (!avd.installed) throw new Error(`De Android-versie van deze emulator is niet meer geïnstalleerd (${avd.image}).`);
  const running = runningByName(name);
  if (running && await isBooted(running)) return running;
  return boot(name);
}

/** The AVD name a new emulator shown as `displayName` gets (to open its panel before it exists). */
export const newAvdName = ({ displayName }) => avdNameFor(displayName);

/**
 * Makes a new emulator ({ displayName, device, image, orientation }, as the wizard gives it; `device` an id) and starts
 * it; resolves with its name.
 */
export async function createAvd({ displayName, device, image, orientation }) {
  if (!listImages().some((i) => i.id === image)) throw new Error('Dit system image is niet geïnstalleerd.');
  const hardware = (await listDevices()).find((d) => d.id === device);
  if (!hardware) throw new Error(`Onbekend toestel: ${device}`);
  const name = avdNameFor(displayName);
  await boot(name, { displayName, device: hardware, image, orientation });
  return name;
}

/** Stops emulator `name`. */
export async function shutdown(name) {
  const emulator = runningByName(name);
  if (!emulator) return;
  setWork(name, { busy: 'stopping', boot: null });
  try {
    stopStream(emulator.serial);
    forget(emulator);
    await stopEmulator(emulator);
  } finally {
    setWork(name, null);
  }
}

export async function shutdownAll() {
  await Promise.all(runningEmulators().map((e) => shutdown(e.name)));
}

/** Removes emulator `name` (stopping it first when it runs). */
export async function deleteAvd(name) {
  findAvd(name);
  await shutdown(name);
  await removeAvd(name);
  changed();
}

/**
 * The emulator an agent means without naming one: the one that runs (the last used of those), else the last used, else
 * the first there is; null when there are none.
 */
export async function defaultAvd() {
  await loadState();
  const running = runningEmulators();
  const avds = listAvds();
  return running.find((e) => e.name === state.last)?.name || running[0]?.name
    || avds.find((a) => a.name === state.last)?.name || avds[0]?.name || null;
}

/** For an agent: starts `name` (or the default one; a Pixel 8 with the newest Android when there is none). */
export async function startForAgent(name) {
  const chosen = name || await defaultAvd();
  if (chosen) return startAvd(chosen);
  const image = imagesFor('phone')[0];
  if (!image) throw new Error('Er is geen Android-versie geïnstalleerd.');
  const made = await createAvd({ displayName: freeDisplayName(`Medium Phone API ${image.api}`), device: 'medium_phone', image: image.id });
  return runningByName(made);
}

async function booted(name) {
  const emulator = name ? runningByName(name) : null;
  if (!emulator) throw new Error('Deze emulator draait niet.');
  return { emulator, client: clientFor(emulator) };
}

/** A touch at (x, y) in emulator `avd`'s pixels; phase down, move or up. */
export async function touch({ avd, phase, x, y }) {
  const { client } = await booted(avd);
  await client.touch([{ x: Math.round(x), y: Math.round(y), identifier: 0, pressure: phase === 'up' ? 0 : 1, expiration: 'NEVER_EXPIRE' }]);
}

/** A key by its W3C name ("a", "Enter", "GoHome", "GoBack", "AppSwitch", "Power"), or `text` typed, on `avd`. */
export async function key({ avd, key: name, text }) {
  const { client } = await booted(avd);
  if (text) await client.key({ text });
  else await client.key({ key: name, eventType: 'keypress' });
}

export async function paste({ avd, text }) {
  const { client } = await booted(avd);
  await client.setClipboard(String(text || ''));
}

/** For the stream of `avd`: its gRPC client and screen size. */
export async function streamSource(avd) {
  const { emulator, client } = await booted(avd);
  return { serial: emulator.serial, client, screen: avdScreen(avd) };
}
