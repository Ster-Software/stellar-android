// An Android action for an agent or a chat: what isn't given comes from the sidebar's choices for the project, like
// its buttons; it runs as the same terminal task the sidebar starts, and with `wait` the result and the last lines come
// back. Shared by mcp.mjs (android_run) and main.mjs (/android-build in a chat).
import { storage, terminal } from 'stellar/extension';
import { listDevices } from './adb.mjs';
import { trackAction } from './status.mjs';
import { resolveTarget } from './tasks.mjs';

export const AGENT_ACTIONS = ['build', 'run', 'test', 'clean', 'bundle'];
// Waiting stays under the 5 minutes an agent waits for a tool.
const WAIT_MS = 4 * 60 * 1000;
const TAIL_LINES = 60;

export function rootOf(context) {
  const root = context?.project?.root;
  if (!root) throw new Error('Het venster van deze chat heeft geen project open.');
  return root;
}

function exitOf(id) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { sub.dispose(); resolve(undefined); }, WAIT_MS);
    const sub = terminal.onExit(id, ({ exitCode }) => { clearTimeout(timer); sub.dispose(); resolve(exitCode); });
  });
}

export const taskTitle = (task) => `${task.action} ${task.module}${task.variant && task.variant !== 'debug' ? ` (${task.variant})` : ''}`;

/** Starts a task in a terminal tab, with the status bar following it; resolves with the terminal id. */
export async function startTask(task, { background = false } = {}) {
  const title = taskTitle(task);
  const started = await terminal.runTask('android', task, { title, icon: task.action === 'logcat' ? 'Terminal' : 'Hammer', background });
  if (task.action !== 'logcat') trackAction(started?.terminal, title);
  return started?.terminal;
}

/** Fills in a task from the sidebar's choices: project, module, variant and device. */
export async function completeTask(args, root) {
  const chosen = (await storage.project.get('choices')) || {};
  const { project, module, variant } = resolveTarget(root, {
    project: args.project ?? chosen.project, module: args.module ?? chosen.module, variant: args.variant ?? chosen.variant,
  });
  let device = args.device ?? null;
  if (!device && (args.action === 'run' || args.action === 'logcat')) {
    const devices = (await listDevices()).filter((d) => d.state === 'device');
    device = (devices.find((d) => d.serial === chosen.device) || devices[0])?.serial;
    if (!device) throw new Error('Geen toestel: start de emulator (android_emulator) of sluit een telefoon aan.');
  }
  return { action: args.action, project: project.id, module: module.name, variant, device };
}

/** Runs `args.action` in the chat's project; a sentence, with the result and last lines when it waited. */
export async function runAction(args, context) {
  const task = await completeTask(args, rootOf(context));
  const id = await startTask(task, { background: true });
  const what = taskTitle(task) + (task.device ? ` op ${task.device}` : '');
  if (!args.wait) return `${what} loopt in terminal ${id}.`;
  const exitCode = await exitOf(id);
  const shown = await terminal.read(id);
  const tail = (shown?.text || '').split('\n').slice(-TAIL_LINES).join('\n');
  if (exitCode === undefined) return `${what} loopt nog na ${WAIT_MS / 60000} minuten (terminal ${id}).\n\n${tail}`;
  return `${what} is ${exitCode === 0 ? 'gelukt' : `mislukt (exitcode ${exitCode})`} (terminal ${id}).\n\n${tail}`;
}
