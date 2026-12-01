// Over the emulator's black screen: the round play button, or while it starts the turning ring with its phase; and an
// error at the bottom until it is clicked away.
import { useT } from 'stellar';
import { Icon } from 'stellar/ui';

export function PlayOverlay({ busy, boot, onPlay }) {
  const t = useT();
  if (!busy) {
    return (
      <div className="absolute inset-0 flex items-center justify-center">
        <button type="button" onClick={onPlay} aria-label={t('emu.boot')}
          className="pointer-events-auto flex size-16 cursor-pointer items-center justify-center rounded-full border-0 bg-white/15 text-white hover:bg-white/25">
          <Icon name="Play" size={26} />
        </button>
      </div>
    );
  }
  const label = busy === 'stopping' ? t('emu.stopping') : t(`emu.phase.${boot?.phase || 'starting'}`);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3.5">
      <div className="size-7 animate-spin rounded-full border-[2.5px] border-white/15 border-t-white/85" />
      <span className="text-sm text-white/75">{label}…</span>
    </div>
  );
}

export function ErrorBar({ message, onClose }) {
  if (!message) return null;
  return (
    <div role="alert" onClick={onClose}
      className="pointer-events-auto absolute inset-x-3 bottom-7 cursor-pointer rounded-lg bg-destructive px-2.5 py-2 text-xs wrap-anywhere text-white">
      {message}
    </div>
  );
}
