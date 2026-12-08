// One of Stellar's Android emulators, headless, in a panel of its own (panels.open with instance and props { avd }):
// its live screen (DeviceScreen from Stellar, in its case with side buttons), touches and typing passed on, Back, Home, Overview and Power under it,
// and its logcat beside it. The emulators run in the extension's own process, the same for every window.
import { useEffect, useState } from 'react';
import { useExtension, usePanelEvent, usePanelState, useStellar, useSubtitle, useT } from 'stellar';
import { Button, DeviceScreen, Empty, Icon, IconButton, ListRow, Resizer } from 'stellar/ui';
import { call, isLive, sayGoodbye, setBridge, streamUrl, useEmulator } from '../../shared/api.js';
import { keyFor } from './keys.js';
import { kindIcon } from '../../shared/kinds.js';
import { Logcat } from './Logcat.jsx';
import { ErrorBar, PlayOverlay } from './Overlay.jsx';
import { NewEmulator } from '../../sidebar/NewEmulator.jsx';

// The wizard is opened with stellar.openDialog, which asks this file for it by name.
export { NewEmulator };

/** Logcat's width beside the screen, at first and at least. */
const LOGCAT_WIDTH = 420;
const LOGCAT_MIN = 240;
/** A Pixel 8 in pixels, until the emulator's own size is known. */
const DEFAULT_SCREEN = { width: 1080, height: 2400, density: 420 };
/** DeviceScreen's device per kind of emulator (Android Studio's categories); a car or desktop a plain bezel. */
const DEVICE_OF = { phone: 'android', legacy: 'android', tablet: 'tablet', wear: 'watch', tv: 'tv' };
/** The emulator's key for a side button of DeviceScreen's case. */
const SIDE_KEY = { power: 'Power', volumeUp: 'AudioVolumeUp', volumeDown: 'AudioVolumeDown' };

const BUTTONS = [
  { key: 'GoBack', icon: 'ArrowLeft', label: 'emu.back' },
  { key: 'GoHome', icon: 'Circle', label: 'emu.home' },
  { key: 'AppSwitch', icon: 'Square', label: 'emu.overview' },
  { key: 'Power', icon: 'Lock', label: 'emu.power' },
];

/** What is missing before an emulator can start, as an empty state with the button that fixes it. */
function Missing({ status }) {
  const t = useT();
  const extension = useExtension();
  const [error, setError] = useState(null);
  const what = status.missing[0];
  const install = () => extension.call('installImage', status.recommendedImage).catch((e) => setError(e.message));
  return (
    <Empty>
      <div className="flex max-w-72 flex-col items-center gap-2 text-center">
        <strong>{t(`emu.missing.${what}.title`)}</strong>
        <p className="text-sm text-muted-foreground">{t(`emu.missing.${what}.text`)}</p>
        {what === 'image' && <Button variant="default" icon="Download" onClick={install}>{t('emu.installImage')}</Button>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Empty>
  );
}

/** Opened without an emulator (from Stellar's + menu): the emulators to choose from, or a new one; this panel becomes it. */
function NoneChosen() {
  const t = useT();
  const extension = useExtension();
  const stellar = useStellar();
  const [error, setError] = useState(null);
  useEffect(() => { extension.call('bridge').then(setBridge, (e) => setError(e.message)); }, [extension]);
  const { status } = useEmulator();
  if (!status) return error ? <Empty>{error}</Empty> : null;
  if (!status.ready) return <div className="p-3"><Missing status={status} /></div>;
  const fail = (e) => setError(e.message);
  // The chosen (or new) emulator in this panel, the same tab; then it starts here.
  const showHere = (avd, title) => stellar.setInstance?.({ instance: avd, props: { avd }, title });
  const start = (avd) => Promise.resolve(showHere(avd.name, avd.modelName)).then(() => extension.call('start', { avd: avd.name })).catch(fail);
  const create = async () => {
    try {
      const made = await stellar.openDialog(NewEmulator, { title: t('wizard.title'), layout: 'steps' });
      if (!made) return;
      const { download, ...spec } = made;
      if (!download) await showHere(await extension.call('avdName', spec), spec.displayName);
      await extension.call(download ? 'downloadAndCreate' : 'create', spec);
    } catch (e) {
      fail(e);
    }
  };
  const avds = status.avds || [];
  return (
    <Empty>
      <div className="flex w-full max-w-80 flex-col items-center gap-3 text-center">
        <div className="flex flex-col gap-1">
          <strong>{t(avds.length ? 'emu.noneChosen.title' : 'emu.noneYet.title')}</strong>
          <p className="text-sm text-muted-foreground">{t(avds.length ? 'emu.noneChosen.text' : 'emu.noneYet.text')}</p>
        </div>
        {avds.length > 0 && (
          <div className="flex w-full flex-col gap-1 text-left">
            {avds.map((avd) => (
              <ListRow key={avd.name} variant="tile" onClick={() => start(avd)}>
                <Icon name={kindIcon(avd.kind)} size={14} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-foreground">{avd.modelName}</span>
                  <span className="truncate text-xs">{avd.imageName}</span>
                </span>
                <Icon name={avd.serial ? 'CircleCheck' : 'Play'} size={14} className={avd.serial ? 'text-success' : undefined} />
              </ListRow>
            ))}
          </div>
        )}
        <Button variant={avds.length ? 'outline' : 'default'} icon="Plus" onClick={create}>{t('emu.new')}</Button>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Empty>
  );
}

export default function Emulator({ avd = null }) {
  if (!avd) return <NoneChosen />;
  return <EmulatorScreen avd={avd} />;
}

function EmulatorScreen({ avd }) {
  const t = useT();
  const extension = useExtension();
  const [bridgeError, setBridgeError] = useState(null);
  useEffect(() => { extension.call('bridge').then(setBridge, (e) => setBridgeError(e.message)); }, [extension]);
  const { online, status, refresh } = useEmulator(avd);
  // The tab says which hardware and Android it is (its title is the emulator's name).
  const known = status?.avds?.find((a) => a.name === avd);
  // undefined until the status is there: the tab keeps what it showed, instead of jumping for a frame.
  useSubtitle(known ? [known.deviceName, known.imageName?.split(' · ')[0]].filter(Boolean).join(' · ') : undefined);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);
  // Logcat beside the screen, its width kept per panel.
  const [showLog, setShowLog] = usePanelState('logcat', false);
  const [logWidth, setLogWidth] = usePanelState('logcatWidth', LOGCAT_WIDTH);
  // A hidden panel can lose its picture: reconnect as soon as it is shown again.
  const [connection, setConnection] = useState(0);
  usePanelEvent('show', () => setConnection((n) => n + 1));
  useEffect(() => {
    const bye = () => sayGoodbye(avd);
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, [avd]);

  if (bridgeError) return <Empty>{bridgeError}</Empty>;
  if (!online || !status) return null;
  if (!status.ready) return <div className="p-3"><Missing status={status} /></div>;

  const live = isLive(online, status);
  const busy = status.busy ?? (starting ? 'starting' : null);
  const screen = status.device?.screen || known?.screen || DEFAULT_SCREEN;
  const fail = (e) => setError(e?.message || String(e));
  const play = async () => {
    setError(null);
    setStarting(true);
    try {
      await call('/start', { avd });
      refresh();
    } catch (e) {
      fail(e);
    } finally {
      setStarting(false);
    }
  };
  const onKey = (event) => {
    const key = keyFor(event);
    if (!key) return false;
    if (key.paste) {
      // Typed as keys (the emulator translates ASCII); on Android's clipboard as well, for anything else.
      navigator.clipboard.readText().then(async (text) => {
        await call('/paste', { avd, text });
        if (/^[\x20-\x7e\n]{1,1000}$/.test(text)) await call('/key', { avd, text });
      }).catch(fail);
    } else {
      call('/key', { avd, ...key }).catch(fail);
    }
    return true;
  };

  // The log's button in the top right corner: on the screen while the log is shut, at the end of the log's bar when open.
  const logToggle = <IconButton icon="Terminal" size="sm" title={t('emu.log')} tooltip={false} active={showLog} onClick={() => setShowLog(!showLog)} />;

  return (
    <div data-panel-edge className="flex min-h-0 flex-1">
    <div className="relative flex min-w-0 flex-1 flex-col">
        {!showLog && <div className="absolute top-2 right-2 z-10">{logToggle}</div>}
      <DeviceScreen
        device={DEVICE_OF[known?.kind]}
        onButton={live ? (name) => call('/key', { avd, key: SIDE_KEY[name] }).catch(fail) : undefined}
        src={live ? `${streamUrl(avd, status.stream)}&c=${connection}` : null}
        screen={screen}
        onTouch={live ? (phase, point) => call('/touch', { avd, phase, ...point }) : undefined}
        onKey={live ? onKey : undefined}
        onError={fail}
        overlay={(
          <>
            {!live && <PlayOverlay busy={busy} boot={status.boot} onPlay={play} />}
            <ErrorBar message={error} onClose={() => setError(null)} />
          </>
        )}
      />
      <div className="flex flex-none items-center justify-center gap-1 pb-2">
        {BUTTONS.map((b) => (
          <IconButton key={b.key} icon={b.icon} size="sm" title={t(b.label)} tooltip={false} disabled={!live}
            onClick={() => call('/key', { avd, key: b.key }).catch(fail)} />
        ))}
      </div>
    </div>
      {showLog && (
        <div className="relative flex-none border-l border-border" style={{ width: logWidth }}>
          <Resizer axis="x" size={logWidth} className="-left-1 right-auto"
            onResize={(start, delta) => setLogWidth(Math.max(LOGCAT_MIN, start - delta))} onReset={() => setLogWidth(LOGCAT_WIDTH)} />
          <Logcat avd={avd} actions={logToggle} />
        </div>
      )}
    </div>
  );
}
