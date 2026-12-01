// The emulators' local HTTP server: each panel's picture (multipart PNG in an <img>) needs an address, and its touches
// and keys go the same way, fast. It runs in the extension's own process on 127.0.0.1; the panel learns its address
// through the extension (useExtension().call('bridge')). Each start gets a secret the panel sends along, so other
// programs on the computer can't drive the emulator through it.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import * as emulator from './controller.mjs';
import { serveStream, stopAllStreams } from './stream.mjs';
import { logcatSince, stopAllLogcat } from './logcat.mjs';
import { runningEmulators } from './emulator.mjs';

/**
 * After an emulator's panel says goodbye: that emulator stops unless a panel (in any window) or an agent uses it again
 * within this time. Stellar also unloads a panel behind another tab, so this is long enough for a tab switch.
 */
const GOODBYE_GRACE_MS = 10 * 60_000;
const MAX_BODY_BYTES = 64 * 1024;

let server = null;
let secret = null;
const goodbyes = new Map(); // AVD name → timer

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { reject(new Error('Te groot verzoek.')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('Ongeldige JSON.')); }
    });
    req.on('error', reject);
  });
}

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(body));
}

/** Emulator `avd` (or, without a name, every one: an agent at work) is used: a pending goodbye no longer counts. */
export function keepAlive(avd = null) {
  for (const [name, timer] of goodbyes) {
    if (avd && name !== avd) continue;
    clearTimeout(timer);
    goodbyes.delete(name);
  }
}

function goodbye(avd) {
  if (!avd) return;
  clearTimeout(goodbyes.get(avd));
  const timer = setTimeout(() => { goodbyes.delete(avd); emulator.shutdown(avd).catch(() => {}); }, GOODBYE_GRACE_MS);
  timer.unref?.();
  goodbyes.set(avd, timer);
}

const str = (value) => (value === undefined || value === null ? '' : String(value));

const ROUTES = {
  'GET /status': (_body, url) => emulator.status({ avd: url.searchParams.get('avd') || null }),
  'POST /start': async (body) => { await emulator.startAvd(str(body.avd)); return emulator.status({ avd: str(body.avd) }); },
  'POST /create': (body) => emulator.createAvd({ image: str(body.image), model: str(body.model) }),
  'POST /delete': (body) => emulator.deleteAvd(str(body.avd)),
  'POST /shutdown': async (body) => { await emulator.shutdown(str(body.avd)); return emulator.status({ avd: str(body.avd) }); },
  'POST /touch': (body) => emulator.touch(body),
  'POST /key': (body) => emulator.key(body),
  'POST /paste': (body) => emulator.paste(body),
  // The panel's logcat: the lines of emulator `avd` from `since` on.
  'GET /logcat': (_body, url) => {
    const serial = runningEmulators().find((e) => e.name === url.searchParams.get('avd'))?.serial;
    if (!serial) return { lines: [], next: 0 };
    return logcatSince(serial, Number(url.searchParams.get('since')));
  },
};

async function handle(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST' });
    res.end();
    return;
  }
  if (url.searchParams.get('key') !== secret) { send(res, 403, { ok: false, error: 'Geen toegang.' }); return; }
  const avd = url.searchParams.get('avd');
  if (url.pathname === '/bye') { goodbye(avd); res.writeHead(204); res.end(); return; }
  if (avd) keepAlive(avd);
  if (req.method === 'GET' && url.pathname === '/stream') {
    const source = await emulator.streamSource(avd);
    serveStream(source.serial, source.client, source.screen, res);
    return;
  }
  const route = ROUTES[`${req.method} ${url.pathname}`];
  if (!route) { send(res, 404, { ok: false, error: 'Onbekend adres.' }); return; }
  const body = req.method === 'POST' ? await readBody(req) : {};
  if (body.avd) keepAlive(String(body.avd));
  send(res, 200, { ok: true, data: (await route(body, url)) ?? null });
}

/** Starts the server (once); resolves with its base URL, secret included as ?key=. */
export function startBridge() {
  if (server) return server;
  secret = randomBytes(18).toString('base64url');
  server = new Promise((resolve, reject) => {
    const http = createServer((req, res) => {
      handle(req, res).catch((error) => {
        if (res.headersSent) res.end();
        else send(res, 500, { ok: false, error: error.message });
      });
    });
    http.once('error', reject);
    http.listen(0, '127.0.0.1', () => {
      const { port } = http.address();
      resolve({ url: `http://127.0.0.1:${port}`, key: secret, close: () => new Promise((done) => { http.closeAllConnections?.(); http.close(() => done()); }) });
    });
  });
  return server;
}

/** Stops the server; the emulator keeps running (it survives a restart of the extension). */
export async function stopBridge() {
  for (const timer of goodbyes.values()) clearTimeout(timer);
  goodbyes.clear();
  stopAllStreams();
  stopAllLogcat();
  if (!server) return;
  const running = await server.catch(() => null);
  server = null;
  await running?.close();
}
