// The user's emulators (AVDs in AVD_HOME, ~/.android/avd, the same as Android Studio): which system images there are
// per kind of device (phone and tablet, Wear OS, TV), which can be downloaded, and making a new AVD the way Android
// Studio does (a name like Pixel_8_API_35, shown as "Pixel 8 API 35").
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { AVD_HOME, run, safeList, sdkRoot, toolEnv, tools } from './sdk.mjs';

/** System image tags per kind of device: phones and tablets share theirs. The first is the one offered for download. */
const TAGS = {
  phone: ['google_apis_playstore', 'google_apis', 'default', 'google_apis_playstore_ps16k', 'google_apis_ps16k'],
  wear: ['android-wear', 'android-wear-cn'],
  tv: ['google-tv', 'android-tv'],
  desktop: ['android-desktop'],
  automotive: ['android-automotive-playstore', 'android-automotive'],
};
/** Tablets and Legacy devices run phone images. */
const kindOf = (category) => (category === 'tablet' || category === 'legacy' ? 'phone' : category);
/** A device avdmanager knows, per kind, to make one it doesn't know from (a Pixel 9 with older cmdline-tools). */
const BASE_DEVICE = { phone: 'medium_phone', wear: 'wearos_small_round', tv: 'tv_1080p', desktop: 'desktop_medium', automotive: 'automotive_1024p_landscape' };
const TAG_NAMES = {
  default: 'AOSP', google_apis: 'Google APIs', google_apis_playstore: 'Google Play', google_apis_ps16k: 'Google APIs 16k',
  google_apis_playstore_ps16k: 'Google Play 16k', 'android-wear': 'Wear OS', 'android-wear-cn': 'Wear OS (China)',
  'android-tv': 'Android TV', 'google-tv': 'Google TV', 'android-desktop': 'Desktop',
  'android-automotive': 'Automotive', 'android-automotive-playstore': 'Automotive (Google Play)',
};
const ANDROID_NAMES = { 37: '17', 36: '16', 35: '15', 34: '14', 33: '13', 32: '12L', 31: '12', 30: '11', 29: '10', 28: '9' };
/** The image to install when there is none: what the panel offers with one click. */
export const RECOMMENDED_IMAGE = `system-images;android-35;google_apis_playstore;${hostAbi()}`;

export function hostAbi() {
  return process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64';
}

export function readProperties(file) {
  try {
    return Object.fromEntries(readFileSync(file, 'utf8').split('\n')
      .map((line) => line.match(/^\s*([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  } catch {
    return {};
  }
}

/** "Android 15 · Google Play" for an API level and tag. */
export function imageName(api, tag) {
  const android = ANDROID_NAMES[api] ? `Android ${ANDROID_NAMES[api]}` : `API ${api}`;
  return `${android} · ${TAG_NAMES[tag] || tag}`;
}

/** Which kind of device (phone, wear, tv) a system image tag is for; null for others (automotive, desktop). */
export const imageKind = (tag) => Object.keys(TAGS).find((kind) => TAGS[kind].includes(tag)) || null;

/** Installed system images for this processor, newest first: [{ id, api, tag, abi, kind, name }]. */
export function listImages(root = sdkRoot()) {
  if (!root) return [];
  const base = path.join(root, 'system-images');
  const abi = hostAbi();
  const images = [];
  for (const platform of safeList(base)) {
    for (const tag of safeList(path.join(base, platform))) {
      const kind = imageKind(tag);
      if (!kind || !existsSync(path.join(base, platform, tag, abi))) continue;
      const props = readProperties(path.join(base, platform, tag, abi, 'source.properties'));
      const api = Number(props['AndroidVersion.ApiLevel'] || platform.replace(/^android-(\d+).*$/, '$1'));
      if (!api) continue;
      images.push({ id: `system-images;${platform};${tag};${abi}`, api, tag, abi, kind, name: imageName(api, tag) });
    }
  }
  return images.sort((a, b) => b.api - a.api || TAGS[a.kind].indexOf(a.tag) - TAGS[b.kind].indexOf(b.tag));
}

/** The installed images for a device of `category` (phone, tablet, wear, tv). */
/**
 * The tags an image may have for a device of `category`, best first, as Android Studio recommends them: Google Play
 * images only for a device that supports the Play Store (playstore false: Google APIs first, no Play images); with
 * playstore undefined (not known) all of them, Google Play first.
 */
export function tagsFor(category, playstore) {
  const tags = TAGS[kindOf(category)] || [];
  return playstore === false ? tags.filter((tag) => !tag.includes('playstore')) : tags;
}

/** The installed images for a device of `category` (phone, tablet, …), best first for its Play Store support. */
export function imagesFor(category, { playstore, images = listImages() } = {}) {
  const tags = tagsFor(category, playstore);
  return images.filter((i) => i.kind === kindOf(category) && tags.includes(i.tag))
    .sort((a, b) => b.api - a.api || tags.indexOf(a.tag) - tags.indexOf(b.tag));
}

/** The oldest Android offered for download, and the cache of what sdkmanager offers. */
const MIN_DOWNLOAD_API = 29;
const AVAILABLE_CACHE_MS = 60 * 60_000;
let listing = null; // { at, text }

/**
 * What `sdkmanager --list` offers to download for a device of `category`, for this processor: per Android version the
 * newest release (no betas, ext or Canary), with the best tag that has one (tagsFor: Google Play for a Play Store
 * device, else Google APIs), Android 10 and newer, newest first: [{ id, api, tag, name }].
 */
export function parseAvailable(text, category = 'phone', abi = hostAbi(), { playstore } = {}) {
  const tags = tagsFor(category, playstore);
  const best = new Map(); // api → { id, tag, minor, rank }
  const escaped = abi.replace(/[-]/g, '\\-');
  for (const m of text.matchAll(new RegExp(`system-images;android-(\\d+)(?:\\.(\\d+))?;([\\w-]+);${escaped}(?=\\s|\\|)`, 'g'))) {
    const api = Number(m[1]);
    const minor = Number(m[2] || 0);
    const rank = tags.indexOf(m[3]);
    if (api < MIN_DOWNLOAD_API || rank < 0 || /ps16k/.test(m[3])) continue;
    const seen = best.get(api);
    if (!seen || rank < seen.rank || (rank === seen.rank && minor > seen.minor)) best.set(api, { id: m[0], tag: m[3], minor, rank });
  }
  return [...best.entries()].sort((a, b) => b[0] - a[0]).map(([api, { id, tag }]) => ({ id, api, tag, name: imageName(api, tag) }));
}

/** What can be downloaded for a device of `category` and isn't installed (asks sdkmanager at most once an hour). */
export async function downloadableImages(category = 'phone', { playstore } = {}) {
  const { sdkmanager } = tools();
  if (!sdkmanager) return [];
  if (!listing || Date.now() - listing.at > AVAILABLE_CACHE_MS) {
    listing = { at: Date.now(), text: await run(sdkmanager, ['--list'], { timeout: 60_000, env: toolEnv() }) };
  }
  const installed = imagesFor(category, { playstore });
  return parseAvailable(listing.text, category, hostAbi(), { playstore }).filter((i) => !installed.some((x) => x.id === i.id || (x.api === i.api && x.tag === i.tag)));
}

export const avdDir = (name) => path.join(AVD_HOME, `${name}.avd`);
export const avdExists = (name) => existsSync(path.join(AVD_HOME, `${name}.ini`)) || existsSync(avdDir(name));

/** Screen size in pixels from an AVD's config.ini, its density and whether it is round (a watch); or null. */
export function avdScreen(name) {
  const props = readProperties(path.join(avdDir(name), 'config.ini'));
  const width = Number(props['hw.lcd.width']);
  const height = Number(props['hw.lcd.height']);
  const circular = props['hw.lcd.circular'] === 'true' || /round/i.test(props['hw.device.name'] || '');
  return width && height ? { width, height, density: Number(props['hw.lcd.density']) || null, circular } : null;
}

/** The AVD name for a shown name, as Android Studio makes it: "Pixel 8 API 35" → Pixel_8_API_35. */
export const avdNameFor = (displayName) => String(displayName).trim().replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');

/** A shown name that is free: "Pixel 8 API 35", else "Pixel 8 API 35 (2)", … */
export function freeDisplayName(base) {
  let name = base;
  for (let n = 2; avdExists(avdNameFor(name)); n += 1) name = `${base} (${n})`;
  return name;
}

/** What Stellar sets on each AVD it makes: a keyboard for typing in the panel, the GPU, no frame. */
const CONFIG = {
  'hw.keyboard': 'yes',
  'hw.gpu.enabled': 'yes',
  'hw.gpu.mode': 'auto',
  'showDeviceFrame': 'no',
  'fastboot.forceColdBoot': 'no',
};

export function patchConfig(text, values = CONFIG) {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const seen = new Set();
  const patched = lines.map((line) => {
    const key = line.split('=')[0].trim();
    if (!(key in values)) return line;
    seen.add(key);
    return `${key}=${values[key]}`;
  });
  const added = Object.entries(values).filter(([key]) => !seen.has(key)).map(([key, value]) => `${key}=${value}`);
  return `${[...patched, ...added].join('\n')}\n`;
}

/**
 * Makes a new AVD of hardware `device` (a definition from lib/devices.mjs) with `image`, shown as `displayName`, starting
 * in `orientation` (portrait or landscape); resolves with its name. A device avdmanager doesn't know is made from a base
 * device of its kind and gets its own screen, as Android Studio writes it.
 */
export async function makeAvd({ displayName, device, image, orientation = 'portrait' }) {
  const shown = String(displayName || '').trim();
  const name = avdNameFor(shown);
  if (!name) throw new Error('Geef de emulator een naam.');
  if (avdExists(name)) throw new Error(`Er is al een emulator met de naam ${shown}.`);
  if (!listImages().some((i) => i.id === image)) throw new Error(`Dit system image is niet geïnstalleerd: ${image}`);
  const { avdmanager } = tools();
  if (!avdmanager) throw new Error('avdmanager ontbreekt: installeer de Android SDK Command-line Tools.');
  await mkdir(AVD_HOME, { recursive: true });
  const kind = imageKind(image.split(';')[2]) || 'phone';
  const base = device.known ? device.id : BASE_DEVICE[kind];
  await run(avdmanager, ['create', 'avd', '-n', name, '-k', image, '-d', base], { timeout: 120_000, input: 'no\n', env: toolEnv() });
  const own = device.known ? {} : {
    'hw.device.name': device.id, 'hw.device.manufacturer': device.manufacturer, 'hw.lcd.width': String(device.width),
    'hw.lcd.height': String(device.height), 'hw.lcd.density': String(device.dpi),
  };
  const config = path.join(avdDir(name), 'config.ini');
  writeFileSync(config, patchConfig(readFileSync(config, 'utf8'), {
    ...CONFIG, ...own, 'avd.ini.displayname': shown, 'hw.initialOrientation': orientation === 'landscape' ? 'landscape' : 'portrait',
  }));
  return name;
}
