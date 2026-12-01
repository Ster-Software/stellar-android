// Live logcat of a device for its panel: one `adb logcat` per device while a panel follows it, keeping the last lines
// with a sequence number, so a panel asks only for what is new (GET /logcat?avd=…&since=…). It stops a while after the
// last panel stopped asking.
import { spawn } from 'node:child_process';
import { tools, toolEnv } from '../sdk.mjs';

const MAX_LINES = 3000;
const IDLE_MS = 30_000;
/** "12-01 11:40:02.123  1234  1250 E Tag: message" → its level letter. */
const LEVEL = /^\S+\s+\S+\s+\d+\s+\d+\s+([VDIWEF])\s/;

/** One logcat line as { level, text }; level V, D, I, W, E or F, or '' when the line has none. */
export function parseLine(text) {
  return { level: text.match(LEVEL)?.[1] || '', text };
}

class Follower {
  constructor(serial, onEnd) {
    this.lines = [];
    this.next = 0; // the sequence number of the next line
    this.lastAsked = Date.now();
    let rest = '';
    this.process = spawn(tools().adb, ['-s', serial, 'logcat', '-v', 'threadtime', '-T', '300'], { env: toolEnv(), stdio: ['ignore', 'pipe', 'ignore'] });
    this.process.stdout.setEncoding('utf8');
    this.process.stdout.on('data', (chunk) => {
      const parts = (rest + chunk).split('\n');
      rest = parts.pop();
      for (const line of parts) {
        if (!line.trim() || line.startsWith('--------- beginning of')) continue;
        this.lines.push({ seq: this.next, ...parseLine(line.replace(/\r$/, '')) });
        this.next += 1;
      }
      if (this.lines.length > MAX_LINES) this.lines = this.lines.slice(-MAX_LINES);
    });
    this.process.on('exit', () => onEnd(this));
    this.idle = setInterval(() => { if (Date.now() - this.lastAsked > IDLE_MS) this.stop(); }, IDLE_MS / 3);
    this.idle.unref?.();
  }

  since(seq) {
    this.lastAsked = Date.now();
    const from = Number.isFinite(seq) ? seq : 0;
    return { lines: this.lines.filter((l) => l.seq >= from), next: this.next };
  }

  stop() {
    clearInterval(this.idle);
    this.process.kill();
  }
}

const followers = new Map(); // serial → Follower

/** The lines of `serial` from sequence number `since` on: { lines: [{ seq, level, text }], next }. */
export function logcatSince(serial, since) {
  if (!tools().adb) throw new Error('adb ontbreekt.');
  let follower = followers.get(serial);
  if (!follower) {
    follower = new Follower(serial, (ended) => { clearInterval(ended.idle); if (followers.get(serial) === ended) followers.delete(serial); });
    followers.set(serial, follower);
  }
  return follower.since(since);
}

export function stopAllLogcat() {
  for (const follower of followers.values()) follower.stop();
  followers.clear();
}
