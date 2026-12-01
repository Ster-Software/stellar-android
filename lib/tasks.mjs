// The command of an Android action as a terminal task (terminal.task('android', …)): made each time the tab starts,
// with the project, module, variant and device checked against what is really there.
import path from 'node:path';
import { listDevices } from './adb.mjs';
import { findProjects, gradleTask } from './gradle.mjs';
import { runningEmulators } from './emulator/emulator.mjs';
import { tools, toolEnv } from './sdk.mjs';

export const ACTIONS = ['build', 'run', 'test', 'clean', 'bundle', 'logcat'];
const SHELL = process.env.SHELL || '/bin/zsh';

/** Single-quotes a value for the shell. */
export const q = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

/** The task's project and module, checked; an error with what there is otherwise. */
export function resolveTarget(root, { project, module, variant }) {
  const projects = findProjects(root);
  const p = projects.find((x) => x.id === project) || (project ? null : projects[0]);
  if (!p) throw new Error(project ? `Onbekend Android-project: ${project}` : 'Geen Android-project gevonden in dit project.');
  const m = p.modules.find((x) => x.name === module) || (module ? null : p.modules[0]);
  if (!m) throw new Error(`Onbekende module: ${module}. Kies uit: ${p.modules.map((x) => x.name).join(', ')}`);
  const v = variant || (m.variants.includes('debug') ? 'debug' : m.variants[0]);
  if (!m.variants.includes(v)) throw new Error(`Onbekende variant: ${v}. Kies uit: ${m.variants.join(', ')}`);
  return { project: p, module: m, variant: v };
}

/** A gradlew call in the project's folder (the system's gradle when there is no wrapper). */
function gradle(project, tasks) {
  const runner = project.gradlew ? (process.platform === 'win32' ? 'gradlew.bat' : './gradlew') : 'gradle';
  return `${runner} ${tasks.map(q).join(' ')}`;
}

/** The shell script of an action; exported for tests. */
export function taskScript({ root, action, project, module, variant, device }) {
  const { adb } = tools();
  const cd = `cd ${q(path.join(root, project.dir))}`;
  const appId = module.appId;
  const serial = device?.serial;
  if (action === 'logcat') {
    if (!serial) throw new Error('Kies een toestel voor logcat.');
    if (!appId) return `${q(adb)} -s ${q(serial)} logcat -v color`;
    // Follows the app across restarts: waits until it runs, shows its lines, and picks up the new pid after a restart.
    return [
      `while true; do pid=$(${q(adb)} -s ${q(serial)} shell pidof -s ${q(appId)} | tr -d '\\r');`,
      `if [ -n "$pid" ]; then echo "── ${appId} (pid $pid) ──"; ${q(adb)} -s ${q(serial)} logcat -v color -T 1 --pid="$pid" & lp=$!;`,
      `while ${q(adb)} -s ${q(serial)} shell kill -0 "$pid" 2>/dev/null; do sleep 1; done; kill $lp 2>/dev/null; fi; sleep 1; done`,
    ].join(' ');
  }
  if (project.kind === 'expo' || (project.expo && action === 'run')) {
    if (action !== 'run') throw new Error('Een Expo-app zonder android/-map kan alleen starten (Run); daarna bestaat android/.');
    const deviceArg = device?.kind === 'emulator' && device.avd ? ` --device ${q(device.avd)}` : '';
    const variantArg = variant === 'debug' ? '' : ` --variant ${q(variant)}`;
    return `cd ${q(root)} && npx expo run:android${deviceArg}${variantArg}`;
  }
  switch (action) {
    case 'build': return `${cd} && ${gradle(project, [gradleTask(module.name, 'assemble', variant)])}`;
    case 'bundle': return `${cd} && ${gradle(project, [gradleTask(module.name, 'bundle', variant)])}`;
    case 'test': return `${cd} && ${gradle(project, [gradleTask(module.name, 'test', `${variant}UnitTest`)])}`;
    case 'clean': return `${cd} && ${gradle(project, ['clean'])}`;
    case 'run': {
      if (!serial) throw new Error('Kies een toestel om op te starten.');
      if (!appId) throw new Error('Kon de applicationId van deze module niet vinden.');
      const install = `ANDROID_SERIAL=${q(serial)} ${gradle(project, [gradleTask(module.name, 'install', variant)])}`;
      // A phone app has a LAUNCHER activity, a TV app only a LEANBACK_LAUNCHER one.
      const monkey = (category) => `${q(adb)} -s ${q(serial)} shell monkey -p ${q(appId)} -c android.intent.category.${category} 1 2>&1 | grep -q 'Events injected'`;
      const launch = `{ ${monkey('LAUNCHER')} || ${monkey('LEANBACK_LAUNCHER')}; }`;
      return `${cd} && ${install} && ${launch} && echo ${q(`${appId} gestart op ${device.name}`)}`;
    }
    default: throw new Error(`Onbekende actie: ${action}`);
  }
}

/** The device of a task, checked: one of Stellar's emulators or a connected phone. */
async function resolveTaskDevice(serial) {
  if (!serial) return null;
  const device = (await listDevices()).find((d) => d.serial === serial);
  if (!device) throw new Error(`Toestel ${serial} is niet (meer) verbonden.`);
  const avd = runningEmulators().find((e) => e.serial === serial)?.name;
  return { ...device, avd };
}

/** terminal.task's resolve: { command, args, env }. */
export async function taskCommand(root, task) {
  if (!ACTIONS.includes(task.action)) throw new Error(`Onbekende actie: ${task.action}`);
  const target = resolveTarget(root, task);
  const needsDevice = task.action === 'run' || task.action === 'logcat';
  const device = needsDevice ? await resolveTaskDevice(task.device) : null;
  const script = taskScript({ root, action: task.action, ...target, device });
  return { command: SHELL, args: ['-lc', script], env: toolEnv() };
}
