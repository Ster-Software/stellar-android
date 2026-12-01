// Keys typed on the emulator's screen → what its gRPC sendKey understands (W3C key names). ⌘ shortcuts stay Stellar's,
// except ⌘V, which pastes the Mac's clipboard into Android.
const NAMED = new Set([
  'Enter', 'Backspace', 'Delete', 'Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown',
]);

/** { key } to send, { paste: true } for ⌘V, or null when Stellar should handle it. */
export function keyFor(event) {
  if (event.metaKey) return event.key.toLowerCase() === 'v' ? { paste: true } : null;
  if (event.ctrlKey || event.altKey) return null;
  if (NAMED.has(event.key)) return { key: event.key };
  // One printable character; the emulator translates ASCII only.
  if (event.key.length === 1 && event.key >= ' ' && event.key <= '~') return { key: event.key };
  return null;
}
