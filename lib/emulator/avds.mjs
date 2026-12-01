// The user's emulators (AVD_HOME, ~/.android/avd, the same list as Android Studio), for the device manager in the
// sidebar: which there are, with their name, kind, Android version and the space they take, and removing one.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { avdDir, imageKind, imageName } from '../avd.mjs';
import { AVD_HOME, HOME_DIR, safeList, sdkRoot } from '../sdk.mjs';

const SIZE_CACHE_MS = 10_000;
const NAME = /^[\w.-]+$/;

function readConfig(name) {
  try {
    return Object.fromEntries(readFileSync(path.join(avdDir(name), 'config.ini'), 'utf8').split('\n')
      .map((line) => line.match(/^\s*([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  } catch {
    return null;
  }
}

/** system-images/android-35/google_apis_playstore/arm64-v8a/ → system-images;android-35;google_apis_playstore;arm64-v8a */
export function imageId(sysdir) {
  const parts = String(sysdir || '').split(/[\\/]/).filter(Boolean);
  return parts.length === 4 ? parts.join(';') : null;
}

/** The space a folder really takes on disk (allocated blocks: the disk images are sparse). */
export function diskUsage(dir) {
  let total = 0;
  for (const entry of safeList(dir)) {
    const file = path.join(dir, entry);
    try {
      const stat = statSync(file);
      if (stat.isDirectory()) total += diskUsage(file);
      else total += (stat.blocks ?? Math.ceil(stat.size / 512)) * 512;
    } catch {
      // gone while counting
    }
  }
  return total;
}

const sizes = new Map(); // name → { bytes, at }
function sizeOf(name) {
  const cached = sizes.get(name);
  if (cached && Date.now() - cached.at < SIZE_CACHE_MS) return cached.bytes;
  const bytes = diskUsage(avdDir(name));
  sizes.set(name, { bytes, at: Date.now() });
  return bytes;
}

/** The hardware's name for its id (pixel_tablet → Pixel Tablet), from the device definitions lib/devices.mjs kept. */
function deviceNames() {
  try {
    return new Map(JSON.parse(readFileSync(path.join(HOME_DIR, 'devices.json'), 'utf8')).devices.map((d) => [d.id, d.name]));
  } catch {
    return new Map();
  }
}
const humanize = (id) => String(id || '').split(/[_\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** What kind of device an AVD is (phone, tablet, wear, tv), from its system image and hardware. */
function kindOf(config) {
  const kind = imageKind(config['tag.id']) || 'phone';
  return kind === 'phone' && /tablet/i.test(config['hw.device.name'] || '') ? 'tablet' : kind;
}

/** The emulators: [{ name, modelName, kind, deviceName, image, imageName, installed, bytes }], by name. */
export function listAvds() {
  const root = sdkRoot();
  const names = deviceNames();
  return safeList(AVD_HOME).filter((file) => file.endsWith('.ini')).map((file) => file.slice(0, -4))
    .filter((name) => NAME.test(name)).map((name) => {
      const config = readConfig(name);
      if (!config) return null;
      const sysdir = config['image.sysdir.1'];
      const image = imageId(sysdir);
      const api = Number((image || '').match(/android-(\d+)/)?.[1] || 0);
      return {
        name,
        modelName: config['avd.ini.displayname'] || name.replace(/_/g, ' '),
        kind: kindOf(config),
        deviceName: names.get(config['hw.device.name']) || humanize(config['hw.device.name']),
        image,
        imageName: api ? imageName(api, config['tag.id']) : '',
        installed: Boolean(root && sysdir && existsSync(path.join(root, sysdir))),
        bytes: sizeOf(name),
      };
    }).filter(Boolean).sort((a, b) => a.modelName.localeCompare(b.modelName, undefined, { numeric: true }));
}

/** An emulator by name; an error for anything else. */
export function findAvd(name) {
  const avd = NAME.test(String(name)) ? listAvds().find((a) => a.name === name) : null;
  if (!avd) throw new Error(`Onbekende emulator: ${name}`);
  return avd;
}

/** Removes an emulator (its folder and .ini); it must not run. */
export async function removeAvd(name) {
  findAvd(name);
  await rm(avdDir(name), { recursive: true, force: true });
  await rm(path.join(AVD_HOME, `${name}.ini`), { force: true });
  sizes.delete(name);
}
