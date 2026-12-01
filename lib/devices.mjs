// The hardware a new emulator can be, as Android Studio offers it: the device definitions of Android Studio's own
// sdklib.jar when it is installed (it has the newest Pixels), else the SDK's cmdline-tools, plus the user's own
// hardware profiles (~/.android/devices.xml); with name, screen size, resolution and density, in Studio's categories.
// Read once per version of those files and kept in HOME_DIR. `known`: avdmanager itself knows the device.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOME_DIR, run, safeList, sdkRoot } from './sdk.mjs';

export const CATEGORIES = ['phone', 'tablet', 'wear', 'desktop', 'tv', 'automotive', 'legacy'];
const FILES = ['nexus.xml', 'devices.xml', 'wear.xml', 'tv.xml', 'desktop.xml', 'automotive.xml'];
const STUDIO_JAR = '/Applications/Android Studio.app/Contents/plugins/android/lib/sdklib.jar';
const USER_DEVICES = path.join(os.homedir(), '.android', 'devices.xml');
const CACHE_FILE = path.join(HOME_DIR, 'devices.json');
/** A screen this big (inches, diagonal) is a tablet, as in Android Studio; foldables stay phones. */
const TABLET_INCHES = 7;

/** The sdklib.core.jar of the newest cmdline-tools, or null. */
export function deviceJar(root = sdkRoot()) {
  if (!root) return null;
  for (const version of ['latest', ...safeList(path.join(root, 'cmdline-tools')).sort().reverse()]) {
    const jar = path.join(root, 'cmdline-tools', version, 'lib', 'sdklib', 'sdklib.core.jar');
    try {
      statSync(jar);
      return jar;
    } catch {
      // not this one
    }
  }
  return null;
}

const tag = (block, name) => block.match(new RegExp(`<d:${name}>([^<]*)</d:${name}>`))?.[1]?.trim() ?? null;

/** Which of Studio's categories a device is in: phone, tablet, wear, desktop, tv, automotive or legacy. */
export function categoryOf({ tagId, diagonal, name, deprecated = false }) {
  if (tagId === 'android-wear') return 'wear';
  if (tagId === 'android-tv' || tagId === 'google-tv') return 'tv';
  if (tagId?.startsWith('android-automotive')) return 'automotive';
  if (tagId === 'android-desktop') return 'desktop';
  if (tagId) return null;
  // What the definitions call deprecated (the Nexus line, the old generic screens) is Legacy, as in Studio.
  if (deprecated) return 'legacy';
  return diagonal >= TABLET_INCHES && !/fold|freeform|rollable/i.test(name) ? 'tablet' : 'phone';
}

/** The <d:device> definitions of one XML: [{ id, name, manufacturer, category, diagonal, width, height, density }]. */
export function parseDevices(xml) {
  const devices = [];
  for (const [block] of xml.matchAll(/<d:device\b[^>]*>[\s\S]*?<\/d:device>/g)) {
    // Hidden ones, and the experimental resizable one, aren't offered (Android Studio doesn't list them either).
    if (tag(block, 'hidden') === 'true' || /\(Experimental\)/i.test(tag(block, 'name') || '')) continue;
    const name = tag(block, 'name');
    const id = tag(block, 'id');
    if (!name || !id) continue;
    const diagonal = Number(tag(block, 'diagonal-length')) || 0;
    const tagId = tag(block, 'tag-id');
    const deprecated = /^<d:device\b[^>]*deprecated="true"/.test(block);
    const category = categoryOf({ tagId, diagonal, name, deprecated });
    if (!category) continue;
    devices.push({
      id, name, manufacturer: tag(block, 'manufacturer') || '', category, diagonal,
      width: Number(tag(block, 'x-dimension')) || 0, height: Number(tag(block, 'y-dimension')) || 0,
      density: tag(block, 'pixel-density') || '', dpi: densityDpi(tag(block, 'pixel-density')), playstore: tag(block, 'playstore-enabled') === 'true',
    });
  }
  return devices;
}

/**
 * As Android Studio lists them: Small and Medium Phone first, then the Pixels newest first (9 Pro XL, 9 Pro Fold,
 * 9 Pro, 9, 8a, 8 Pro, 8 …), the other Pixels, the rest by name.
 */
export function sortDevices(devices) {
  const number = (d) => Number(d.name.match(/^Pixel (\d+)/)?.[1] || 0);
  const rank = (d) => (d.manufacturer === 'Generic' && !/^\d/.test(d.name) ? 0 : number(d) ? 1 : /^Pixel/.test(d.name) ? 2 : 3);
  return [...devices].sort((a, b) => rank(a) - rank(b) || number(b) - number(a)
    || (rank(a) === 0 ? a.diagonal - b.diagonal : 0)
    || (number(a) ? (a.name < b.name ? 1 : -1) : a.name.localeCompare(b.name, undefined, { numeric: true })));
}

/** "420dpi" → 420, "xxhdpi" → 480, … (what config.ini's hw.lcd.density wants). */
export function densityDpi(density) {
  const named = { ldpi: 120, mdpi: 160, tvdpi: 213, hdpi: 240, xhdpi: 320, xxhdpi: 480, xxxhdpi: 640 };
  return Number(String(density).match(/^(\d+)dpi$/)?.[1]) || named[density] || 420;
}

const readJar = (jar, file) => run('/usr/bin/unzip', ['-p', jar, `com/android/sdklib/devices/${file}`]).catch(() => '');
const stampOf = (file) => {
  try {
    return `${file}:${statSync(file).mtimeMs}`;
  } catch {
    return '';
  }
};

/** All device definitions (Studio's, else the cmdline-tools', and the user's own), from the cache when none changed. */
export async function listDevices() {
  const jar = deviceJar();
  const studio = stampOf(STUDIO_JAR) ? STUDIO_JAR : null;
  if (!jar && !studio) return [];
  const stamp = [jar, studio, USER_DEVICES].map((f) => (f ? stampOf(f) : '')).join('|');
  try {
    const cached = JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
    if (cached.stamp === stamp && cached.version === 5) return sortDevices(cached.devices);
  } catch {
    // no cache yet
  }
  // Which ids avdmanager (cmdline-tools) knows: the others are made from a base device and their own screen.
  const known = new Set();
  if (jar) for (const file of FILES) for (const d of parseDevices(await readJar(jar, file))) known.add(d.id);
  const all = [];
  for (const file of FILES) all.push(...parseDevices(await readJar(studio || jar, file)));
  try {
    all.push(...parseDevices(readFileSync(USER_DEVICES, 'utf8')));
  } catch {
    // no profiles of the user's own
  }
  const devices = sortDevices([...new Map(all.map((d) => [d.id, { ...d, known: known.has(d.id) }])).values()]);
  mkdirSync(HOME_DIR, { recursive: true });
  writeFileSync(CACHE_FILE, JSON.stringify({ version: 5, stamp, devices }));
  return devices;
}
