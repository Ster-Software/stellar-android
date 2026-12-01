// The shape of an emulator's screen in its panel, per kind of device (DeviceScreen's radius and bezel).

/** dp → pixels at a density (dpi). */
const dp = (value, density) => Math.round((value * (density || 160)) / 160);

/**
 * The screen's corners and bezel for the kind of device: a phone keeps DeviceScreen's own (in proportion to its short
 * side), a tablet has small corners, a TV none and a thin bezel, a round watch is a circle.
 */
export function screenShape(kind, screen) {
  const short = Math.min(screen.width, screen.height);
  if (screen.circular) return { radius: Math.round(short / 2), bezel: Math.round(short * 0.06) };
  if (kind === 'tv') return { radius: 0, bezel: Math.round(short * 0.015) };
  if (kind === 'tablet') return { radius: dp(18, screen.density), bezel: dp(14, screen.density) };
  if (kind === 'wear') return { radius: Math.round(short * 0.18), bezel: Math.round(short * 0.06) };
  return {};
}
