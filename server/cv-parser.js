import { parentPort, workerData } from "node:worker_threads";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";

const {format, bytes} = workerData;
let text;
if (format === "pdf") {
  const parser = new PDFParse({data: bytes, isEvalSupported: false, stopAtErrors: true});
  try {
    const result = await parser.getText({first: 25});
    text = result.text;
  } finally {
    await parser.destroy();
  }
} else {
  const result = await mammoth.extractRawText({buffer: Buffer.from(bytes)}, {externalFileAccess: false});
  text = result.value;
}
parentPort.postMessage((text || "").slice(0, 30000));
