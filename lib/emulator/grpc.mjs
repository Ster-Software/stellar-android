// The emulator's own gRPC control (emulator_controller.proto from the SDK): its screen as a stream of PNGs, touches,
// keys and its status. Each emulator Stellar starts listens on 127.0.0.1 only and wants the token it advertises.
import path from 'node:path';
import grpc from '@grpc/grpc-js';
import loader from '@grpc/proto-loader';
import { sdkRoot } from '../sdk.mjs';

const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const CALL_TIMEOUT_MS = 5000;

let Controller = null;
function controllerClass() {
  if (Controller) return Controller;
  const root = sdkRoot();
  if (!root) throw new Error('Geen Android SDK gevonden.');
  const definition = loader.loadSync('emulator_controller.proto', {
    includeDirs: [path.join(root, 'emulator', 'lib')], keepCase: true, longs: Number, enums: String, defaults: true,
  });
  Controller = grpc.loadPackageDefinition(definition).android.emulation.control.EmulatorController;
  return Controller;
}

/** A client for one emulator: { port, token } from its discovery file. */
export function connect({ port, token }) {
  const client = new (controllerClass())(`127.0.0.1:${port}`, grpc.credentials.createInsecure(), {
    'grpc.max_receive_message_length': MAX_MESSAGE_BYTES,
  });
  const metadata = () => {
    const m = new grpc.Metadata();
    if (token) m.add('authorization', `Bearer ${token}`);
    return m;
  };
  const unary = (method, request = {}) => new Promise((resolve, reject) => {
    client[method](request, metadata(), { deadline: Date.now() + CALL_TIMEOUT_MS }, (error, response) => (error ? reject(error) : resolve(response)));
  });
  return {
    status: () => unary('getStatus'),
    screenshot: (format) => unary('getScreenshot', format),
    touch: (touches) => unary('sendTouch', { touches }),
    key: (event) => unary('sendKey', event),
    setClipboard: (text) => unary('setClipboard', { text }),
    /** A stream of screen images; `onImage(image)` for each, `onEnd(error)` once. Returns { cancel }. */
    stream(format, onImage, onEnd) {
      const call = client.streamScreenshot(format, metadata());
      let ended = false;
      const end = (error) => { if (!ended) { ended = true; onEnd(error); } };
      call.on('data', onImage);
      call.on('error', (error) => end(error.code === grpc.status.CANCELLED ? null : error));
      call.on('end', () => end(null));
      return { cancel: () => call.cancel() };
    },
    close: () => client.close(),
  };
}
