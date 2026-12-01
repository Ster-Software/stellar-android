// Talks to the emulator's local server (lib/emulator/server.mjs, in the extension's own process). The extension says
// where it runs and with which key (useExtension().call('bridge')).
import { useEffect, useState } from 'react';

const POLL_MS = 1500;

let bridge = null; // { url, key }
let found = null;
const waiting = new Promise((resolve) => { found = resolve; });

export function setBridge(next) {
  bridge = next;
  found(next);
}

const address = ({ url, key }, path) => `${url}${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`;

export async function call(path, body) {
  const b = bridge ?? await waiting;
  let response;
  try {
    response = await fetch(address(b, path), body === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (error) {
    throw new Error(`De emulator antwoordt niet (${error.message}).`);
  }
  const json = await response.json().catch(() => ({ ok: false, error: `Antwoord ${response.status}` }));
  if (!json.ok) throw new Error(json.error || 'Onbekende fout.');
  return json.data;
}

/** Tells the server emulator `avd`'s panel is going away (it stops unless a panel or agent comes back soon). */
export function sayGoodbye(avd) {
  if (bridge && avd) navigator.sendBeacon(address(bridge, `/bye?avd=${encodeURIComponent(avd)}`), '');
}

/** Emulator `avd`'s picture; only used once /status answered, so the address is known. */
export const streamUrl = (avd, generation) => address(bridge, `/stream?avd=${encodeURIComponent(avd)}&g=${generation}`);

/** Polls /status (with `avd`: that emulator's too): { online: undefined | boolean, status, refresh }. */
export function useEmulator(avd = null) {
  const [online, setOnline] = useState(undefined);
  const [status, setStatus] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    let timer = null;
    const poll = async () => {
      try {
        const next = await call(avd ? `/status?avd=${encodeURIComponent(avd)}` : '/status');
        if (!alive) return;
        setStatus(next);
        setOnline(true);
      } catch {
        if (!alive) return;
        setOnline(false);
        setStatus(null);
      }
      if (alive) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [tick, avd]);
  return { online, status, refresh: () => setTick((t) => t + 1) };
}

export function isLive(online, status) {
  return Boolean(online && status?.ready && status.device?.booted && !status.busy);
}
