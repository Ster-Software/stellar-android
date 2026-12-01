// The Android extension's icon in the activity bar: its logo (icon.png, as in the extension list), with a dot while
// Stellar's emulator is on (pulsing while it starts or stops); the state comes from main.mjs.
const LOGO = new URL('./icon.png', import.meta.url).href;

export default function AndroidIcon({ state }) {
  return (
    <span className="relative inline-flex">
      <img src={LOGO} alt="" draggable={false} className="size-5 rounded-[5px] object-cover" />
      {(state?.booted || state?.busy) && (
        <span className={`absolute -right-0.5 -bottom-px size-[7px] rounded-full ring-2 ring-sidebar ${state.busy ? 'animate-pulse bg-warning' : 'bg-success'}`} />
      )}
    </span>
  );
}
