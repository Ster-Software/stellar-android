import './helpers/stellarShim.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const gradle = await import('../lib/gradle.mjs');
const adb = await import('../lib/adb.mjs');
const avd = await import('../lib/avd.mjs');
const tasks = await import('../lib/tasks.mjs');
const emu = await import('../lib/emulator/emulator.mjs');
const stream = await import('../lib/emulator/stream.mjs');
const { keyFor } = await import('../panels/emulator/keys.js');

const APP_GRADLE = `
plugins { id 'com.android.application' }
android {
  namespace 'com.example.ns'
  defaultConfig { applicationId "com.example.app" // the id
  }
  buildTypes {
    release { minifyEnabled true }
    create("staging") { initWith debug }
  }
  // productFlavors { ghost {} }
  productFlavors {
    free { dimension "tier" }
    paid { dimension "tier" }
  }
}`;

test('a module: app plugin, applicationId, build types × flavors (comments ignored)', () => {
  const m = gradle.parseModule(APP_GRADLE);
  assert.equal(m.isApp, true);
  assert.equal(m.appId, 'com.example.app');
  assert.deepEqual(m.variants, ['freeDebug', 'freeRelease', 'freeStaging', 'paidDebug', 'paidRelease', 'paidStaging']);
  assert.equal(gradle.parseModule('plugins { id("com.android.library") }').isApp, false);
  assert.equal(gradle.parseModule('plugins { alias(libs.plugins.android.application) }\nandroid { namespace = "a.b" }').appId, 'a.b');
});

test('settings.gradle includes, in both DSLs', () => {
  assert.deepEqual(gradle.parseIncludes("include ':app', ':lib'\n// include ':old'"), [':app', ':lib']);
  assert.deepEqual(gradle.parseIncludes('include(":app")\ninclude(":feature:login")'), [':app', ':feature:login']);
  assert.equal(gradle.gradleTask(':app', 'assemble', 'freeDebug'), ':app:assembleFreeDebug');
});

test('findProjects: an Expo app with android/, and one without', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-test-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { expo: '54' } }));
  fs.writeFileSync(path.join(root, 'app.json'), JSON.stringify({ expo: { android: { package: 'nl.example.expo' } } }));
  assert.deepEqual(gradle.findProjects(root).map((p) => [p.kind, p.id, p.modules[0].appId]), [['expo', 'expo', 'nl.example.expo']]);
  fs.mkdirSync(path.join(root, 'android', 'app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'android', 'settings.gradle'), "include ':app'");
  fs.writeFileSync(path.join(root, 'android', 'gradlew'), '');
  fs.writeFileSync(path.join(root, 'android', 'app', 'build.gradle'), "apply plugin: 'com.android.application'");
  const [p] = gradle.findProjects(root);
  assert.equal(p.kind, 'gradle');
  assert.equal(p.id, 'android');
  assert.equal(p.expo, true);
  assert.equal(p.modules[0].appId, 'nl.example.expo');
  fs.rmSync(root, { recursive: true, force: true });
});

test('task scripts: gradle actions quote paths, Expo runs through expo, run needs a device', () => {
  const project = { kind: 'gradle', dir: 'android', gradlew: true, expo: false };
  const module = { name: ':app', appId: 'com.example.app' };
  const root = "/tmp/it's";
  assert.match(tasks.taskScript({ root, action: 'build', project, module, variant: 'release' }), /^cd '\/tmp\/it'\\''s\/android' && \.\/gradlew ':app:assembleRelease'$/);
  assert.match(tasks.taskScript({ root, action: 'test', project, module, variant: 'debug' }), /':app:testDebugUnitTest'/);
  const run = tasks.taskScript({ root, action: 'run', project, module, variant: 'debug', device: { serial: 'emulator-5580', name: 'Pixel 8' } });
  assert.match(run, /ANDROID_SERIAL='emulator-5580' \.\/gradlew ':app:installDebug'/);
  assert.match(run, /monkey -p 'com\.example\.app' -c android\.intent\.category\.LAUNCHER 1.*\|\|.*LEANBACK_LAUNCHER/);
  assert.throws(() => tasks.taskScript({ root, action: 'run', project, module, variant: 'debug' }), /toestel/);
  const expo = tasks.taskScript({ root, action: 'run', project: { ...project, expo: true }, module, variant: 'debug', device: { serial: 'emulator-5580', kind: 'emulator', avd: 'stellar_pixel_8_android-35_x' } });
  assert.match(expo, /npx expo run:android --device 'stellar_pixel_8_android-35_x'$/);
  assert.throws(() => tasks.taskScript({ root, action: 'build', project: { kind: 'expo', dir: '' }, module, variant: 'debug' }), /Expo/);
});

test('adb: devices, only Stellar\'s emulators listed by name, UI summary, text escaping', () => {
  const parsed = adb.parseDevices('List of devices attached\nemulator-5580\tdevice product:sdk model:sdk_gphone64 transport_id:3\nR5CT\tdevice usb:1 product:x model:SM_S911B device:dm1q\n\n');
  assert.deepEqual(parsed.map((d) => [d.serial, d.model, d.emulator]), [['emulator-5580', 'sdk gphone64', true], ['R5CT', 'SM S911B', false]]);
  const xml = '<hierarchy><node text="Inloggen" resource-id="com.x:id/login" class="android.widget.Button" clickable="true" bounds="[100,200][300,400]" />'
    + '<node text="" class="android.widget.FrameLayout" clickable="false" bounds="[0,0][10,10]" />'
    + '<node text="" content-desc="" class="android.widget.EditText" clickable="true" bounds="[0,500][1080,600]" /></hierarchy>';
  assert.equal(adb.summarizeUi(xml, 0.5), 'knop: "Inloggen" #login @ (100, 150)\nveld: (zonder tekst) @ (270, 275)');
  assert.equal(adb.escapeInputText("it's a $test"), "it\\'s%sa%s\\$test");
  assert.equal(adb.agentScale({ width: 1080, height: 2400 }), 0.5);
});

test('AVDs: names as Android Studio makes them, config patched without duplicates', () => {
  assert.equal(avd.avdNameFor('Pixel 8 API 35'), 'Pixel_8_API_35');
  assert.equal(avd.avdNameFor(' Wear OS (2) '), 'Wear_OS_2');
  assert.equal(avd.imageName(36, 'google-tv'), 'Android 16 · Google TV');
  assert.equal(avd.imageKind('android-wear'), 'wear');
  const patched = avd.patchConfig('hw.keyboard=no\nhw.lcd.width=1080\n', { 'hw.keyboard': 'yes', 'hw.gpu.enabled': 'yes' });
  assert.equal(patched, 'hw.keyboard=yes\nhw.lcd.width=1080\nhw.gpu.enabled=yes\n');
});

test('device definitions: hardware sorted into phone, tablet, Wear OS and TV, newest Pixels first', async () => {
  const { parseDevices, sortDevices } = await import('../lib/devices.mjs');
  const xml = (id, name, inches, tagId = '') => `<d:device><d:name>${name}</d:name><d:id>${id}</d:id><d:manufacturer>Google</d:manufacturer>`
    + `<d:diagonal-length>${inches}</d:diagonal-length><d:x-dimension>1080</d:x-dimension><d:y-dimension>2400</d:y-dimension>`
    + `<d:pixel-density>420dpi</d:pixel-density>${tagId ? `<d:tag-id>${tagId}</d:tag-id>` : ''}</d:device>`;
  const list = parseDevices([xml('pixel_7', 'Pixel 7', 6.3), xml('pixel_8', 'Pixel 8', 6.2), xml('pixel_fold', 'Pixel Fold', 7.6),
    xml('pixel_tablet', 'Pixel Tablet', 10.9), xml('wear', 'Wear OS Small Round', 1.2, 'android-wear'), xml('tv', 'Television (1080p)', 55, 'android-tv'),
    xml('car', 'Automotive', 10, 'android-automotive')].join(''));
  assert.deepEqual(sortDevices(list).map((d) => [d.id, d.category]), [
    ['pixel_8', 'phone'], ['pixel_7', 'phone'], ['pixel_fold', 'phone'], ['pixel_tablet', 'tablet'], ['car', 'automotive'],
    ['tv', 'tv'], ['wear', 'wear'],
  ]);
  // Deprecated definitions (the Nexus line) are Legacy, as in Android Studio.
  const old = parseDevices('<d:device deprecated="true"><d:name>Nexus 5</d:name><d:id>Nexus 5</d:id><d:diagonal-length>4.95</d:diagonal-length><d:pixel-density>xxhdpi</d:pixel-density></d:device>');
  assert.deepEqual(old.map((d) => [d.category, d.dpi]), [['legacy', 480]]);
});

test('emulators: discovery files, own ports above Android Studio\'s, stream size', () => {
  assert.deepEqual(emu.parseDiscovery('grpc.port=8601\ngrpc.token=ab==\navd.name=x\n'), { 'grpc.port': '8601', 'grpc.token': 'ab==', 'avd.name': 'x' });
  assert.ok(emu.EMULATOR_PORTS.every((p) => p >= 5580 && p % 2 === 0));
  assert.deepEqual(stream.streamSize({ width: 1080, height: 2400 }), { width: 576, height: 1280 });
});

test('keys typed on the screen', () => {
  const ev = (key, mods = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, ...mods });
  assert.deepEqual(keyFor(ev('a')), { key: 'a' });
  assert.deepEqual(keyFor(ev('Enter')), { key: 'Enter' });
  assert.deepEqual(keyFor(ev('v', { metaKey: true })), { paste: true });
  assert.equal(keyFor(ev('k', { metaKey: true })), null);
  assert.equal(keyFor(ev('é')), null);
});

test('device manager: an AVD\'s image from its config, and only Stellar\'s own names', async () => {
  const { imageId, findAvd } = await import('../lib/emulator/avds.mjs');
  assert.equal(imageId('system-images/android-35/google_apis_playstore/arm64-v8a/'), 'system-images;android-35;google_apis_playstore;arm64-v8a');
  assert.equal(imageId('somewhere/else'), null);
  assert.throws(() => findAvd('../../.android/avd/phone'), /Onbekende emulator/);
});

test('Android versions to download: Google Play first, newest release per version, Android 10 and up', async () => {
  const { parseAvailable } = await import('../lib/avd.mjs');
  const list = [
    'system-images;android-37.0;google_apis_playstore;arm64-v8a | 1 | x',
    'system-images;android-37.2-beta1;google_apis_playstore_ps16k;arm64-v8a | 1 | x',
    'system-images;android-36;google_apis_playstore;arm64-v8a | 1 | x',
    'system-images;android-36.1;google_apis_playstore;arm64-v8a | 1 | x',
    'system-images;android-36-ext19;google_apis_playstore;arm64-v8a | 1 | x',
    'system-images;android-35;google_apis;arm64-v8a | 1 | x',
    'system-images;android-28;google_apis_playstore;arm64-v8a | 1 | x',
    'system-images;android-34;google_apis_playstore;x86_64 | 1 | x',
  ].join('\n');
  assert.deepEqual(parseAvailable(list, 'phone', 'arm64-v8a').map((i) => [i.id, i.name]), [
    ['system-images;android-37.0;google_apis_playstore;arm64-v8a', 'Android 17 · Google Play'],
    ['system-images;android-36.1;google_apis_playstore;arm64-v8a', 'Android 16 · Google Play'],
    // No Google Play image for that version: Google APIs, as Android Studio offers it.
    ['system-images;android-35;google_apis;arm64-v8a', 'Android 15 · Google APIs'],
  ]);
});

test('the screen\'s shape per kind of device: tablet corners in dp, a TV square, a round watch a circle', async () => {
  const { screenShape } = await import('../panels/emulator/shape.js');
  assert.deepEqual(screenShape('phone', { width: 1080, height: 2400, density: 420 }), {});
  assert.deepEqual(screenShape('tablet', { width: 2560, height: 1600, density: 320 }), { radius: 36, bezel: 28 });
  assert.equal(screenShape('tv', { width: 1920, height: 1080 }).radius, 0);
  assert.equal(screenShape('wear', { width: 454, height: 454, circular: true }).radius, 227);
});

test('logcat lines: their level from the threadtime format', async () => {
  const { parseLine } = await import('../lib/emulator/logcat.mjs');
  assert.equal(parseLine('12-01 11:40:02.123  1234  1250 E AndroidRuntime: FATAL EXCEPTION: main').level, 'E');
  assert.equal(parseLine('12-01 11:40:02.123  1234  1250 W System: warn').level, 'W');
  assert.equal(parseLine('\tat com.example.Main.run(Main.java:12)').level, '');
});

test('a connected device\'s kind from ro.build.characteristics', () => {
  assert.equal(adb.kindFromCharacteristics('tablet,nosdcard\n'), 'tablet');
  assert.equal(adb.kindFromCharacteristics('watch'), 'wear');
  assert.equal(adb.kindFromCharacteristics('tv'), 'tv');
  assert.equal(adb.kindFromCharacteristics('nosdcard'), 'phone');
});

test('Android versions as Android Studio recommends them: Google Play only for hardware with the Play Store', async () => {
  const { parseAvailable, tagsFor } = await import('../lib/avd.mjs');
  const list = ['system-images;android-35;google_apis_playstore;arm64-v8a | 1 | x', 'system-images;android-35;google_apis;arm64-v8a | 1 | x'].join('\n');
  assert.equal(parseAvailable(list, 'phone', 'arm64-v8a', { playstore: true })[0].tag, 'google_apis_playstore');
  assert.equal(parseAvailable(list, 'phone', 'arm64-v8a', { playstore: false })[0].tag, 'google_apis');
  assert.ok(!tagsFor('phone', false).some((tag) => tag.includes('playstore')));
  assert.deepEqual(tagsFor('automotive', false), ['android-automotive']);
});
