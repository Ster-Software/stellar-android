// Logcat of the panel's emulator, beside its screen: the device's lines as they come (polled from the extension's
// server, only what is new), coloured by level, with a filter; it keeps to the newest line while you are at the bottom.
import { useEffect, useRef, useState } from 'react';
import { useT } from 'stellar';
import { IconButton, Input, ScrollArea } from 'stellar/ui';
import { call } from '../../shared/api.js';

const POLL_MS = 1000;
const MAX_LINES = 3000;
const LEVEL_CLASS = { E: 'text-destructive', F: 'text-destructive', W: 'text-warning', D: 'text-muted-foreground', V: 'text-muted-foreground' };

export function Logcat({ avd, actions = null }) {
  const t = useT();
  const [lines, setLines] = useState([]);
  const [filter, setFilter] = useState('');
  const next = useRef(0);
  const end = useRef(null);
  const atBottom = useRef(true);

  useEffect(() => {
    let alive = true;
    let timer = null;
    next.current = 0;
    setLines([]);
    const poll = async () => {
      try {
        const got = await call(`/logcat?avd=${encodeURIComponent(avd)}&since=${next.current}`);
        if (!alive) return;
        // A restarted emulator starts counting again.
        if (got.next < next.current) setLines([]);
        next.current = got.next;
        if (got.lines.length) setLines((shown) => [...shown, ...got.lines].slice(-MAX_LINES));
      } catch {
        // the emulator went away: try again on the next tick
      }
      if (alive) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [avd]);

  useEffect(() => { if (atBottom.current) end.current?.scrollIntoView({ block: 'end' }); }, [lines]);

  const needle = filter.trim().toLowerCase();
  const shown = needle ? lines.filter((l) => l.text.toLowerCase().includes(needle)) : lines;
  const onScroll = (event) => {
    const el = event.target;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-none items-center gap-1 border-b border-border p-2">
        <Input size="sm" value={filter} placeholder={t('logcat.filter')} onChange={(e) => setFilter(e.target.value)} className="flex-1" />
        <IconButton size="sm" icon="Trash2" title={t('logcat.clear')} tooltip={false} onClick={() => setLines([])} />
        {actions}
      </div>
      <ScrollArea className="min-h-0 flex-1" onScrollCapture={onScroll}>
        <pre className="m-0 px-3 py-2 font-mono text-xs leading-[1.5] break-words whitespace-pre-wrap">
          {shown.map((l) => <div key={l.seq} className={LEVEL_CLASS[l.level] || 'text-foreground'}>{l.text}</div>)}
          <div ref={end} />
        </pre>
      </ScrollArea>
    </div>
  );
}
