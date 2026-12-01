// The live screen of an emulator: its gRPC stream of PNGs goes out as multipart/x-mixed-replace to every <img> that
// watches. One gRPC stream per emulator, shared by all viewers, stopped a little while after the last one leaves.
const BOUNDARY = 'androidframe';
const IDLE_MS = 15_000;
/** The long edge of the picture in pixels: sharp enough for a panel, light enough for ~15 frames a second. */
export const STREAM_LONG_EDGE = 1280;

export function streamSize(screen) {
  if (!screen?.width || !screen?.height) return { width: 0, height: 0 };
  const scale = Math.min(1, STREAM_LONG_EDGE / Math.max(screen.width, screen.height));
  return { width: Math.round(screen.width * scale), height: Math.round(screen.height * scale) };
}

function writeFrame(res, png) {
  res.write(`--${BOUNDARY}\r\nContent-Type: image/png\r\nContent-Length: ${png.length}\r\n\r\n`);
  res.write(png);
  res.write('\r\n');
}

class Stream {
  constructor(client, screen, onEnd) {
    this.viewers = new Set();
    this.lastFrame = null;
    this.idleTimer = null;
    this.call = client.stream({ format: 'PNG', ...streamSize(screen) }, (image) => {
      this.lastFrame = image.image;
      for (const res of this.viewers) writeFrame(res, this.lastFrame);
    }, (error) => {
      if (error) console.error(`[stream] ${error.message}`);
      for (const res of this.viewers) res.end();
      this.viewers.clear();
      onEnd(this);
    });
  }

  add(res) {
    clearTimeout(this.idleTimer);
    this.viewers.add(res);
    if (this.lastFrame) writeFrame(res, this.lastFrame);
    res.on('close', () => {
      this.viewers.delete(res);
      if (this.viewers.size === 0) this.idleTimer = setTimeout(() => this.stop(), IDLE_MS);
    });
  }

  stop() {
    clearTimeout(this.idleTimer);
    this.call.cancel();
  }
}

const streams = new Map();
let generation = 0;
/** Goes up each time a stream ends, so the panel knows to reconnect its picture. */
export const streamGeneration = () => generation;

/** GET /stream for the emulator `serial`. */
export function serveStream(serial, client, screen, res) {
  let stream = streams.get(serial);
  if (!stream) {
    stream = new Stream(client, screen, (ended) => {
      generation += 1;
      if (streams.get(serial) === ended) streams.delete(serial);
    });
    streams.set(serial, stream);
  }
  res.writeHead(200, { 'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`, 'Cache-Control': 'no-store', Connection: 'close' });
  stream.add(res);
}

export function stopStream(serial) {
  streams.get(serial)?.stop();
}

export function stopAllStreams() {
  for (const stream of streams.values()) stream.stop();
}
