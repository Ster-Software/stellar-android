// The dot on the activity bar icon while one of Stellar's emulators is on (pulsing while one starts or stops). It
// follows the controller's changes at once, and polls for what happens outside it (an emulator that stopped by itself).
import { activityBar } from 'stellar/extension';
import * as emulator from './emulator/controller.mjs';

const POLL_MS = 3000;

/** Starts following; returns { dispose }. */
export function followEmulator() {
  let last = null;
  let running = false;
  let again = false;
  const refresh = async () => {
    // One at a time; a change while one runs gets a fresh look right after.
    if (running) { again = true; return; }
    running = true;
    try {
      const status = await emulator.status().catch(() => null);
      const avds = status?.avds || [];
      const busy = avds.find((a) => a.busy)?.busy || (status?.making?.length ? 'starting' : null);
      const state = { booted: avds.some((a) => a.booted), busy };
      const key = JSON.stringify(state);
      if (key === last) return;
      last = key;
      activityBar.update({ state }, { window: 'all' }).catch(() => {});
    } finally {
      running = false;
      if (again) { again = false; refresh(); }
    }
  };
  const sub = emulator.onChange(refresh);
  const timer = setInterval(refresh, POLL_MS);
  refresh();
  return { dispose() { sub.dispose(); clearInterval(timer); } };
}
