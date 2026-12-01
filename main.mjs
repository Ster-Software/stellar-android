// The Android extension: build, run, test and bundle an Android (Gradle or Expo) app in a terminal tab, logcat of the
// app, and Android emulators of Stellar's own, headless, each in a panel of its own. They live in
// ~/.stellar/android/avd and are the same for every project and window (one process); the user's emulators are never
// started or changed. Its icon shows a dot while one runs.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { chats, commands, dialogs, i18n, notify, panels, sidebar, storage, terminal } from 'stellar/extension';
import { connect, disconnect, listDevices, pair } from './lib/adb.mjs';
import { findProjects } from './lib/gradle.mjs';
import { taskCommand } from './lib/tasks.mjs';
import { runAction, startTask } from './lib/actions.mjs';
import * as emulator from './lib/emulator/controller.mjs';
import { startBridge, stopBridge } from './lib/emulator/server.mjs';
import { tools } from './lib/sdk.mjs';
import { followEmulator } from './lib/emulatorStatus.mjs';
import { downloadableImages, freeDisplayName, imagesFor } from './lib/avd.mjs';
import { listDevices as listDeviceDefinitions } from './lib/devices.mjs';
import { listAvds } from './lib/emulator/avds.mjs';

function rootOf(context) {
  const root = context?.project?.root;
  if (!root) throw new Error(i18n.t('openProject'));
  return root;
}

/** Where the panel's picture comes from: the local server, started the first time it is asked. */
async function bridge() {
  const { url, key } = await startBridge();
  return { url, key };
}

/** Mirrors a real phone in scrcpy's own window (the panel shows Stellar's emulator only). */
function mirror(serial) {
  return terminal.run(`scrcpy -s '${String(serial).replace(/'/g, '')}'`, { title: `scrcpy ${serial}`, background: true });
}

/** Installs a system image with the SDK Manager in a terminal tab (the licences accepted with yes). */
function installImage(image, title = i18n.t('installingImage')) {
  const { sdkmanager } = tools();
  if (!sdkmanager) throw new Error(i18n.t('noCmdline'));
  if (!/^system-images;[\w.-]+;[\w.-]+;[\w.-]+$/.test(String(image))) throw new Error('Ongeldig system image.');
  return terminal.run(`yes | '${sdkmanager}' '${image}'`, { title });
}

/** Emulator `avd`'s own panel (one per emulator, titled with its model); the one already open comes forward. */
function openEmulatorPanel(avd) {
  const known = listAvds().find((a) => a.name === avd);
  return panels.open('emulator', { instance: avd, props: { avd }, title: known?.modelName || avd.replace(/_/g, ' ') });
}

/** Opens emulator `avd`'s panel and starts it there (the panel shows it booting); a problem as a toast. */
async function startInPanel(avd, start) {
  await openEmulatorPanel(avd);
  start().catch((error) => notify.error({ title: i18n.t('emu.startFailed'), body: error.message }));
  return true;
}

/**
 * A new emulator with an Android version that isn't installed yet: the download in a terminal tab (where its progress
 * shows), then the emulator made and started in the Emulator panel.
 */
async function downloadAndCreate({ category, ...spec }) {
  const { displayName, image } = spec;
  const offered = (await downloadableImages(category)).find((i) => i.id === image);
  if (!offered) throw new Error(i18n.t('notDownloadable'));
  const started = await installImage(image, i18n.t('downloading', { name: offered.name }));
  if (!started?.terminal) return false;
  const ended = terminal.onExit(started.terminal, async ({ exitCode }) => {
    ended.dispose();
    if (exitCode !== 0) {
      await notify.error({ title: i18n.t('downloadFailed', { name: offered.name }), body: i18n.t('downloadFailedText') });
      return;
    }
    await startInPanel(emulator.newAvdName({ displayName }), () => emulator.createAvd(spec));
  });
  return true;
}

/** Pairs a phone over Wi-Fi: its address and code (Draadloze foutopsporing → Koppelen met code), in Stellar's prompt. */
async function pairWifi() {
  const address = await dialogs.prompt({ title: i18n.t('dev.pair'), subtitle: i18n.t('dev.pairAddressHint'), label: i18n.t('dev.address'), confirm: i18n.t('dev.next') });
  if (!address) return false;
  const code = await dialogs.prompt({ title: i18n.t('dev.pair'), subtitle: i18n.t('dev.pairCodeHint'), label: i18n.t('dev.code'), confirm: i18n.t('dev.pairConfirm') });
  if (!code) return false;
  await pair(address.trim(), code.trim());
  await notify.success({ title: i18n.t('dev.paired') });
  return true;
}

async function connectWifi() {
  const address = await dialogs.prompt({ title: i18n.t('dev.connect'), subtitle: i18n.t('dev.connectHint'), label: i18n.t('dev.address'), confirm: i18n.t('dev.connectConfirm') });
  if (!address) return false;
  await connect(address.trim());
  return true;
}

/** What the sidebar and the Emulator panel both ask: starting and making emulators, and the wizard's lists. */
const emulatorHandlers = {
  bridge,
  installImage,
  start: ({ avd }) => startInPanel(avd, () => emulator.startAvd(avd)),
  create: (spec) => startInPanel(emulator.newAvdName(spec), () => emulator.createAvd(spec)),
  // The AVD name a new emulator will get (an empty panel becomes its panel before it is made).
  avdName: (spec) => emulator.newAvdName(spec),
  downloadAndCreate,
  hardware: () => listDeviceDefinitions(),
  // The Android versions for a device of `category`; `playstore`: whether the chosen hardware supports the Play Store.
  images: ({ category, playstore }) => imagesFor(category, { playstore }),
  downloadable: ({ category, playstore } = {}) => downloadableImages(category, { playstore }).catch(() => []),
  freeName: ({ base }) => freeDisplayName(String(base || 'Emulator')),
};

export async function activate(context) {
  context.subscriptions.push(followEmulator());
  // ⌘P "Android: emulator openen": the panel of the emulator used last (or that runs).
  const openEmulator = async () => {
    const avd = await emulator.defaultAvd();
    if (!avd) { await sidebar.show(); return false; }
    return openEmulatorPanel(avd);
  };

  context.subscriptions.push(
    terminal.task('android', (args, { project }) => taskCommand(project?.root || '', args)),

    sidebar.handle({
      projects: (_args, ctx) => {
        try {
          return findProjects(rootOf(ctx));
        } catch (error) {
          context.log(`Android-projecten lezen mislukt (${ctx?.project?.root || 'geen project'}): ${error.message}`);
          throw error;
        }
      },
      devices: () => listDevices(),
      choices: async () => (await storage.project.get('choices')) || {},
      choose: async (patch) => {
        const next = { ...((await storage.project.get('choices')) || {}), ...patch };
        await storage.project.set('choices', next);
        return next;
      },
      run: ({ task }) => startTask(task),
      // Opens the Gradle project in Android Studio.
      open: ({ project }, ctx) => new Promise((resolve, reject) => {
        const found = findProjects(rootOf(ctx)).find((p) => p.id === project);
        if (!found) { reject(new Error('Niets om te openen.')); return; }
        execFile('/usr/bin/open', ['-a', 'Android Studio', path.join(rootOf(ctx), found.dir)], (error) => (error ? reject(new Error(i18n.t('noStudio'))) : resolve(true)));
      }),
      mirror: ({ serial }) => mirror(serial),
      pairWifi,
      connectWifi,
      disconnectWifi: ({ serial }) => disconnect(String(serial || '')),
      hasScrcpy: () => new Promise((resolve) => { execFile('/bin/sh', ['-lc', 'command -v scrcpy'], (error) => resolve(!error)); }),
      failed: ({ title, message }) => notify.error({ title, body: String(message || '').slice(-400) }),
      ...emulatorHandlers,
      openPanel: ({ avd } = {}) => (avd ? openEmulatorPanel(avd) : openEmulator()),
    }),
    panels.handle('emulator', {
      ...emulatorHandlers,
    }),
    // The emulator's tab closed: it stops (a tab that only went behind another keeps it running).
    ...(panels.onClose ? [panels.onClose('emulator', ({ instance }) => (instance ? emulator.shutdown(instance) : undefined))] : []),
    // /android-build in a chat: build with the sidebar's choices, and the result with the last lines into that chat.
    commands.register('android.buildInChat', async ({ chat, text = '' } = {}, ctx) => {
      const result = await runAction({ action: 'build', ...(text.trim() ? { module: text.trim() } : {}), wait: true }, ctx);
      if (chat) await chats.send(chat, `${i18n.t('buildResult')}\n\n${result}`);
      return result;
    }),
    commands.register('android.emulator', openEmulator),
    commands.register('android.emulatorShutdown', async () => {
      await emulator.shutdownAll();
      await notify({ title: 'Android', body: i18n.t('emulatorOff') });
    }),
  );
}

export async function deactivate() {
  // The emulators keep running: they survive a restart of the extension, and their panels pick them up again.
  await stopBridge();
}
