// The Android extension's tools for agents (Stellar offers them as android_…): the project's Android apps, an action
// as a terminal task (the same tab the sidebar starts), Stellar's emulator, and looking at and using a device:
// screenshot, the UI as a list, tap, swipe, type, keys and logcat. Coordinates are in the screenshot's pixels.
import { storage, tools, z } from 'stellar/extension';
import * as adb from './lib/adb.mjs';
import { findProjects } from './lib/gradle.mjs';
import { listAvds } from './lib/emulator/avds.mjs';
import { AGENT_ACTIONS, rootOf, runAction } from './lib/actions.mjs';
import * as emulator from './lib/emulator/controller.mjs';
import { keepAlive } from './lib/emulator/server.mjs';

/** An emulator's name as people read it (its displayname). */
const shown = (avd) => listAvds().find((a) => a.name === avd)?.modelName || avd;

const device = z.string().optional().describe('Serial van het toestel (zie android_devices); standaard het eerste');

/** The device a tool works on; using one of Stellar's emulators keeps it from stopping after the panel closed. */
async function on(serial) {
  keepAlive();
  return adb.resolveDevice(serial);
}

tools.register('projects', {
  title: 'Android-projecten',
  description: 'De Android-apps in het project van deze chat (Gradle of Expo): app-modules met applicationId en build-varianten, '
    + 'en wat er in de Android-zijbalk gekozen is (project, module, variant, toestel).',
  readOnly: true,
  run: async (_args, context) => {
    const projects = findProjects(rootOf(context));
    if (!projects.length) return 'Geen Android-project gevonden in dit project.';
    return { projects, chosen: (await storage.project.get('choices')) || {} };
  },
});

tools.register('run', {
  title: 'Android-actie',
  description: 'Bouwt (assemble), start (installeren en openen op een toestel), test (unit tests), maakt een AAB (bundle) of '
    + 'schoont op (clean), in een terminaltab van Stellar, zoals de knoppen in de Android-zijbalk. Wat je weglaat komt uit de '
    + 'keuzes van de zijbalk. Met wait: true wacht hij en geeft de laatste regels en de uitslag; anders het terminal-id.',
  input: {
    action: z.enum(AGENT_ACTIONS),
    project: z.string().optional().describe('Id van het project, zoals android_projects het geeft ("." of "android")'),
    module: z.string().optional().describe('Bv. ":app"'),
    variant: z.string().optional().describe('Bv. "debug", "release" of "freeDebug"'),
    device,
    wait: z.boolean().optional().describe('Wachten tot het klaar is (hooguit 4 minuten) en de laatste regels en de exitcode teruggeven'),
  },
  run: (args, context) => runAction(args, context),
});

tools.register('devices', {
  title: 'Android-toestellen',
  description: 'De verbonden toestellen: de emulator van Stellar (als hij draait) en aangesloten telefoons, met hun serial.',
  readOnly: true,
  run: async () => {
    const devices = await adb.listDevices();
    return devices.length ? devices : 'Geen toestellen. Start de emulator met android_emulator of sluit een telefoon aan (USB-foutopsporing aan).';
  },
});

tools.register('emulator', {
  title: 'Android-emulators',
  description: 'De Android-emulators (dezelfde als in de Android-zijbalk, voor elk project): status geeft ze allemaal, '
    + 'met of ze draaien en hun serial; start start er een (avd, standaard die het laatst gebruikt is; zonder emulators een '
    + 'Pixel 8) en wacht tot Android is opgestart; stop stopt er een. Het zijn de emulators van ~/.android/avd (als in '
    + 'Android Studio); er kunnen er meerdere tegelijk draaien.',
  input: {
    action: z.enum(['start', 'stop', 'status']),
    avd: z.string().optional().describe('Naam van de emulator, zoals status hem geeft (bv. "Pixel_8_API_35")'),
  },
  run: async ({ action, avd }) => {
    keepAlive();
    if (action === 'start') {
      const started = await emulator.startForAgent(avd);
      return `${shown(started.name)} draait als ${started.serial}.`;
    }
    if (action === 'stop') {
      const name = avd || await emulator.defaultAvd();
      if (!name) return 'Er draait geen emulator.';
      await emulator.shutdown(name);
      return `${shown(name)} is uit.`;
    }
    const { avds } = await emulator.status();
    return avds.map((a) => ({ avd: a.name, name: `${a.modelName} · ${a.imageName}`, running: Boolean(a.serial), booted: a.booted, serial: a.serial, busy: a.busy }));
  },
});

tools.register('screenshot', {
  title: 'Android-screenshot',
  description: 'Een screenshot van het toestel. Coördinaten voor android_tap en android_swipe zijn in pixels van dit beeld.',
  input: { device },
  readOnly: true,
  run: async ({ device: serial }) => {
    const d = await on(serial);
    const shot = await adb.screenshot(d.serial);
    return {
      content: [
        { type: 'image', data: shot.png.toString('base64'), mimeType: 'image/png' },
        { type: 'text', text: `${d.name} (${d.serial}), ${shot.width}×${shot.height}.` },
      ],
    };
  },
});

tools.register('ui', {
  title: 'Android-UI',
  description: 'De zichtbare knoppen, velden en teksten op het scherm met hun middelpunt (in pixels van android_screenshot), '
    + 'uit uiautomator. Sneller en preciezer dan een screenshot om iets te vinden om op te tikken.',
  input: { device },
  readOnly: true,
  run: async ({ device: serial }) => adb.uiTree((await on(serial)).serial),
});

tools.register('tap', {
  title: 'Tikken op Android',
  description: 'Tikt op (x, y), in pixels van android_screenshot.',
  input: { x: z.number(), y: z.number(), device },
  run: async ({ x, y, device: serial }) => {
    const d = await on(serial);
    await adb.tap(d.serial, x, y);
    return `Getikt op (${x}, ${y}).`;
  },
});

tools.register('swipe', {
  title: 'Vegen op Android',
  description: 'Veegt van (x1, y1) naar (x2, y2), in pixels van android_screenshot (omhoog vegen scrolt naar beneden).',
  input: { x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), duration: z.number().optional().describe('Milliseconden, standaard 300'), device },
  run: async ({ x1, y1, x2, y2, duration, device: serial }) => {
    const d = await on(serial);
    await adb.swipe(d.serial, { x: x1, y: y1 }, { x: x2, y: y2 }, duration ?? 300);
    return 'Geveegd.';
  },
});

tools.register('type', {
  title: 'Typen op Android',
  description: 'Typt tekst in het veld dat focus heeft (tik er eerst op). Alleen gewone tekens; Enter met android_key.',
  input: { text: z.string().min(1).max(1000), device },
  run: async ({ text, device: serial }) => {
    const d = await on(serial);
    await adb.typeText(d.serial, text);
    return 'Getypt.';
  },
});

tools.register('key', {
  title: 'Toets op Android',
  description: `Drukt een toets: ${Object.keys(adb.KEYS).join(', ')}.`,
  input: { key: z.enum(Object.keys(adb.KEYS)), device },
  run: async ({ key, device: serial }) => {
    const d = await on(serial);
    await adb.pressKey(d.serial, key);
    return `${key} gedrukt.`;
  },
});

tools.register('logcat', {
  title: 'Logcat',
  description: 'De laatste regels van logcat: van de app als hij draait (applicationId uit de zijbalk of appId), anders '
    + 'waarschuwingen en fouten van het hele toestel.',
  input: {
    appId: z.string().optional().describe('Bv. "com.example.app"; standaard die van de gekozen module'),
    lines: z.number().int().min(10).max(2000).optional().describe('Standaard 200'),
    device,
  },
  readOnly: true,
  run: async ({ appId, lines, device: serial }, context) => {
    const d = await on(serial);
    let id = appId;
    if (!id && context?.project?.root) {
      const chosen = (await storage.project.get('choices')) || {};
      const projects = findProjects(context.project.root);
      const project = projects.find((p) => p.id === chosen.project) || projects[0];
      id = (project?.modules.find((m) => m.name === chosen.module) || project?.modules[0])?.appId || undefined;
    }
    return adb.logcat(d.serial, { appId: id, lines: lines ?? 200 });
  },
});
