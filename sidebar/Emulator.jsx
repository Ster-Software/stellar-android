// The emulators in the Devices section of the Android sidebar, a device manager for the user's emulators (the same in
// every project): each with its model, Android version and the space it takes. As many run as you start, each in a panel of
// its own: a click starts one there (the panel shows it booting) or brings its panel forward; ▶/■ at the end starts
// or stops it, right-click for the rest (remove). Nieuwe emulator under the section's +
// opens the wizard for a new one (NewEmulator.jsx: hardware, Android version, name), downloading the version
// first when needed (in a terminal tab). These are the user's own emulators (~/.android/avd, as in Android Studio).
import { useState } from 'react';
import { useExtension, useStellar, useT } from 'stellar';
import { Button, ContextMenu, Icon, IconButton, ListRow } from 'stellar/ui';
import { NewEmulator } from './NewEmulator.jsx';
import { call } from '../shared/api.js';
import { kindIcon } from '../shared/kinds.js';

const bytes = (n) => `${(n / 1e9).toLocaleString(undefined, { maximumFractionDigits: 1 })} GB`;

/** What is missing before an emulator can start, with the button that fixes it. */
function Missing({ status }) {
  const t = useT();
  const extension = useExtension();
  const what = status.missing[0];
  return (
    <div className="flex flex-col items-start gap-2 pt-1">
      <p className="text-muted-foreground">{t(`emu.missing.${what}.text`)}</p>
      {what === 'image' && <Button size="sm" variant="default" icon="Download" onClick={() => extension.call('installImage', status.recommendedImage)}>{t('emu.installImage')}</Button>}
    </div>
  );
}

/** One emulator: a click starts it or opens its panel, ▶/■ starts or stops it. */
function AvdRow({ avd, state, onOpen, onToggle, onMenu }) {
  const t = useT();
  const busy = state === 'starting' || state === 'stopping';
  return (
    <div className="flex items-center gap-1" onContextMenu={onMenu}>
      <ListRow onClick={onOpen} className="flex-1">
        <Icon name={kindIcon(avd.kind)} size={14} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-foreground">{avd.modelName}</span>
          <span className="truncate text-xs">{avd.imageName}</span>
        </span>
        <span className="shrink-0 text-xs tabular-nums">{bytes(avd.bytes)}</span>
      </ListRow>
      {busy ? <IconButton size="sm" icon="LoaderRing" iconSize={14} className="[&_svg]:animate-spin" title={t(`emu.${state}`)} tooltip={false} disabled />
        : <IconButton size="sm" icon={state === 'on' ? 'Stop' : 'Play'} iconSize={14} title={t(state === 'on' ? 'emu.shutdown' : 'emu.boot')} tooltip={false} onClick={onToggle} />}
    </div>
  );
}

/** The emulators' part of the Devices section: { count, newItem (for +), empty, children }. `emulator`: useEmulator(). */
export function useEmulatorSection({ online, status, refresh }, bridgeError) {
  const t = useT();
  const extension = useExtension();
  const stellar = useStellar();
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null); // { name, action } until the server answers
  const [menu, setMenu] = useState(null); // { at, avd }

  const act = async (path, body, mark) => {
    setError(null);
    setPending(mark);
    try {
      await call(path, body);
      refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setPending(null);
    }
  };
  const openPanel = (avd) => extension.call('openPanel', { avd: avd.name }).catch(() => {});
  // Starting and making go through the extension: it opens the emulator's own panel and starts it there.
  const start = (avd) => extension.call('start', { avd: avd.name }).then(refresh, (e) => setError(e.message));
  const stop = (avd) => act('/shutdown', { avd: avd.name }, { name: avd.name, action: 'stopping' });
  // + : the wizard, then made (after the download, when the version isn't installed) and started in its own panel.
  const create = async () => {
    try {
      const made = await stellar.openDialog(NewEmulator, { title: t('wizard.title'), layout: 'steps' });
      if (!made) return;
      const { download, ...spec } = made;
      await extension.call(download ? 'downloadAndCreate' : 'create', spec);
      refresh();
    } catch (e) {
      // A problem opening the wizard or making the emulator: as a toast, never silently.
      extension.call('failed', { title: t('emu.new'), message: e.message }).catch(() => setError(e.message));
    }
  };
  const remove = async (avd) => {
    const ok = await stellar.dialogs.confirm({
      title: t('emu.removeTitle', { name: `${avd.modelName} · ${avd.imageName}` }), subtitle: t('emu.removeText', { size: bytes(avd.bytes) }),
      confirm: t('emu.remove'), destructive: true,
    });
    if (ok) act('/delete', { avd: avd.name }, { name: avd.name, action: 'stopping' });
  };

  /** 'starting' | 'stopping' | 'on' | 'off' for one emulator. */
  const stateOf = (avd) => {
    if (pending?.name === avd.name) return pending.action;
    if (avd.busy) return avd.busy;
    if (!avd.serial) return 'off';
    return avd.booted ? 'on' : 'starting';
  };

  const ready = online && status?.ready;
  const avds = status?.avds || [];
  const menuItems = (avd) => {
    const state = stateOf(avd);
    return [
      state === 'on' ? { label: t('openPanel'), icon: 'Smartphone', onClick: () => openPanel(avd) } : { label: t('emu.boot'), icon: 'Play', onClick: () => start(avd) },
      ...(state === 'on' ? [{ label: t('emu.shutdown'), icon: 'Stop', onClick: () => stop(avd) }] : []),
      { separator: true },
      { label: t('emu.remove'), icon: 'Trash2', destructive: true, onClick: () => remove(avd) },
    ];
  };

  return {
    count: ready ? avds.length + (status.making?.length || 0) : 0,
    newItem: ready ? { label: t('emu.new'), icon: 'Plus', onClick: create } : null,
    empty: ready && avds.length === 0 && !status.making?.length,
    children: (
      <div className="pt-1">
        {bridgeError && <p className="text-destructive">{bridgeError}</p>}
        {online && status && !status.ready && <Missing status={status} />}
        {ready && avds.map((avd) => (
          <AvdRow key={avd.name} avd={avd} state={stateOf(avd)}
            onOpen={() => (stateOf(avd) === 'off' ? start(avd) : openPanel(avd))}
            onToggle={() => (stateOf(avd) === 'on' ? stop(avd) : start(avd))}
            onMenu={(e) => { e.preventDefault(); setMenu({ at: { x: e.clientX, y: e.clientY }, avd }); }} />
        ))}
        {ready && (status.making || []).map((m) => (
          <div key={m.name} className="flex items-center gap-2.5 px-2 py-2 text-muted-foreground">
            <Icon name="LoaderRing" size={14} className="animate-spin" />
            <span className="min-w-0 flex-1 truncate text-foreground">{m.name.replace(/_/g, ' ')}</span>
          </div>
        ))}
        {error && <p className="pt-2 text-destructive">{error}</p>}
        {menu && <ContextMenu at={menu.at} items={menuItems(menu.avd)} onClose={() => setMenu(null)} />}
      </div>
    ),
  };
}
