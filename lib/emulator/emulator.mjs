// Starting and stopping Stellar's own emulators: headless (-no-window), gRPC on 127.0.0.1 with a token, on console
// ports of their own (EMULATOR_PORTS) so they never take the place of an emulator the user starts. Each emulator
// advertises itself in a discovery file (pid_<pid>.ini) with its gRPC port and token; only the ones from AVD_HOME are
// Stellar's.
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { avdDir } from '../avd.mjs';
import { adb, AVD_HOME, HOME_DIR, safeList, toolEnv, tools } from '../sdk.mjs';

/** Even console ports; the adb port is the next odd one. Android Studio starts at 5554. */
export const EMULATOR_PORTS = Array.from({ length: 10 }, (_, i) => 5580 + i * 2);
const DISCOVERY_WAIT_MS = 60_000;
const POLL_MS = 500;

/** Where the emulator writes its discovery files (android/emulation/ConfigDirs.cpp). */
export function discoveryDir() {
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'TemporaryItems', 'avd', 'running');
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'Temp', 'avd', 'running');
  const runtime = process.env.XDG_RUNTIME_DIR;
  return runtime ? path.join(runtime, 'avd', 'running') : path.join(os.tmpdir(), `android-${os.userInfo().username}`, 'avd', 'running');
}

export function parseDiscovery(text) {
  return Object.fromEntries(text.split('\n').map((line) => line.match(/^([^=]+)=(.*)$/)).filter(Boolean).map((m) => [m[1].trim(), m[2].trim()]));
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const isOurs = (avdPath) => Boolean(avdPath) && path.resolve(avdPath).startsWith(path.resolve(AVD_HOME) + path.sep);

/** Stellar's emulators that run now: [{ pid, name, serial, grpc: { port, token } }]. */
export function runningEmulators() {
  const dir = discoveryDir();
  return safeList(dir).filter((file) => /^pid_\d+\.ini$/.test(file)).map((file) => {
    const pid = Number(file.match(/\d+/)[0]);
    let info;
    try {
      info = parseDiscovery(readFileSync(path.join(dir, file), 'utf8'));
    } catch {
      return null;
    }
    if (!isAlive(pid) || !isOurs(info['avd.dir'])) return null;
    return { pid, name: info['avd.name'], serial: `emulator-${info['port.serial']}`, grpc: { port: Number(info['grpc.port']), token: info['grpc.token'] || null } };
  }).filter((e) => e && e.grpc.port);
}

function portFree(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
}

async function freeConsolePort() {
  for (const port of EMULATOR_PORTS) {
    if (await portFree(port) && await portFree(port + 1)) return port;
  }
  throw new Error(`Geen vrije emulatorpoort tussen ${EMULATOR_PORTS[0]} en ${EMULATOR_PORTS.at(-1) + 1}.`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Starts AVD `name` headless and resolves once it advertised itself (not yet booted): { pid, name, serial, grpc }.
 * It runs detached, so it survives a restart of the extension; runningEmulators() finds it again.
 */
export async function startEmulator(name) {
  const { emulator } = tools();
  if (!emulator) throw new Error('De Android Emulator ontbreekt: installeer hem met de SDK Manager.');
  const already = runningEmulators().find((e) => e.name === name);
  if (already) return already;
  const consolePort = await freeConsolePort();
  const grpcPort = await freePort();
  const logs = path.join(HOME_DIR, 'logs');
  mkdirSync(logs, { recursive: true });
  const out = openSync(path.join(logs, `${name}.log`), 'w');
  const child = spawn(emulator, [
    '-avd', name, '-port', String(consolePort), '-no-window', '-no-audio', '-no-boot-anim',
    '-grpc', String(grpcPort), '-grpc-use-token',
  ], { detached: true, stdio: ['ignore', out, out], env: toolEnv(), cwd: avdDir(name) });
  child.unref();
  let exited = null;
  child.once('exit', (code) => { exited = code ?? 'signaal'; });
  const deadline = Date.now() + DISCOVERY_WAIT_MS;
  while (Date.now() < deadline) {
    if (exited !== null) throw new Error(`De emulator stopte meteen (${exited}). Zie ${path.join(logs, `${name}.log`)}.`);
    const found = runningEmulators().find((e) => e.name === name);
    if (found) return found;
    await sleep(POLL_MS);
  }
  throw new Error('De emulator meldde zich niet binnen een minuut.');
}

/** Stops one of Stellar's emulators: politely (it saves its quick-boot state), else by its pid. */
export async function stopEmulator(emulator) {
  await adb(['-s', emulator.serial, 'emu', 'kill'], { timeout: 10_000 }).catch(() => {});
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && isAlive(emulator.pid)) await sleep(POLL_MS);
  if (isAlive(emulator.pid)) process.kill(emulator.pid, 'SIGTERM');
}
