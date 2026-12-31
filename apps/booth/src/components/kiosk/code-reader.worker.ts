/**
 * Reads QR codes off the kiosk's main thread, where the props are
 * following faces twenty times a second. ZXing, compiled to WebAssembly,
 * because Safari has no BarcodeDetector; the runtime is bundled with the
 * app and served by the booth, so nothing is fetched from the internet.
 */
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

export interface ReadRequest {
  pixels: ArrayBuffer;
  width: number;
  height: number;
}

export type ReadReply = { texts: string[] } | { error: string };

prepareZXingModule({
  overrides: { locateFile: () => new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href },
});

self.addEventListener("message", (event: MessageEvent<ReadRequest>) => {
  const { pixels, width, height } = event.data;
  const reply = (message: ReadReply) => self.postMessage(message);
  readBarcodes(new ImageData(new Uint8ClampedArray(pixels), width, height), {
    formats: ["QRCode"],
    tryHarder: true,
    // A couple holding up a card each: whichever is a guest's code counts.
    maxNumberOfSymbols: 4,
  }).then(
    (codes) => reply({ texts: codes.filter((c) => c.isValid).map((c) => c.text) }),
    (err: unknown) => reply({ error: err instanceof Error ? err.message : String(err) }),
  );
});
