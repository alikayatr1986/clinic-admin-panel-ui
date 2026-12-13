import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = join(root, "public", "studio-asr");
const whisperRevision = "2d67713f236afa48a18992566e7647f6ca848e13";
const transformerVersion = "3.8.1";
const ffmpegVersion = "0.12.10";

const assets = [
  [
    "ffmpeg/ffmpeg-core.js",
    `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${ffmpegVersion}/dist/esm/ffmpeg-core.js`,
    "67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3",
  ],
  [
    "ffmpeg/ffmpeg-core.wasm",
    `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${ffmpegVersion}/dist/esm/ffmpeg-core.wasm`,
    "9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7",
  ],
  [
    "runtime/transformers.min.js",
    `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${transformerVersion}/dist/transformers.min.js`,
    "aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa",
  ],
  [
    "runtime/transformers.web.min.js",
    `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${transformerVersion}/dist/transformers.web.min.js`,
    "a8413eff44e055305b2028885b94caf591ce961b421e83b6d9f39fe8f29bda67",
  ],
  [
    "runtime/ort-wasm-simd-threaded.jsep.mjs",
    `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${transformerVersion}/dist/ort-wasm-simd-threaded.jsep.mjs`,
    "08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9",
  ],
  [
    "runtime/ort-wasm-simd-threaded.jsep.wasm",
    `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${transformerVersion}/dist/ort-wasm-simd-threaded.jsep.wasm`,
    "c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39",
  ],
  [
    "models/Xenova/whisper-small/config.json",
    `https://huggingface.co/Xenova/whisper-small/resolve/${whisperRevision}/config.json`,
    "5a6429d21d7a3379dd0861b74510f9f7076f32b563bffc9fcb072482d55ab3be",
  ],
  [
    "models/Xenova/whisper-small/generation_config.json",
    `https://huggingface.co/Xenova/whisper-small/resolve/${whisperRevision}/generation_config.json`,
    "0b7407a4e53a677f826e03c75d409e6f830663932bf43dda3b08c5efa2223279",
  ],
  [
    "models/Xenova/whisper-small/preprocessor_config.json",
    `https://huggingface.co/Xenova/whisper-small/resolve/${whisperRevision}/preprocessor_config.json`,
    "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
  ],
  [
    "models/Xenova/whisper-small/tokenizer.json",
    `https://huggingface.co/Xenova/whisper-small/resolve/${whisperRevision}/tokenizer.json`,
    "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
  ],
  [
    "models/Xenova/whisper-small/tokenizer_config.json",
    `https://huggingface.co/Xenova/whisper-small/resolve/${whisperRevision}/tokenizer_config.json`,
    "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce",
  ],
  [
    "models/Xenova/whisper-small/onnx/decoder_model_merged_quantized.onnx",
    `https://huggingface.co/Xenova/whisper-small/resolve/${whisperRevision}/onnx/decoder_model_merged_quantized.onnx`,
    "fcfc6100dc7339e7507e10f8b274350be7c4f8d8b575f0293f94cc0e156d6d24",
  ],
  [
    "models/Xenova/whisper-small/onnx/encoder_model_quantized.onnx",
    `https://huggingface.co/Xenova/whisper-small/resolve/${whisperRevision}/onnx/encoder_model_quantized.onnx`,
    "969f5ac12974340386bf7a02ea6626003e5e2dee396ffc6ab0eec282bf55ba06",
  ],
];

async function hashFile(path) {
  const hash = createHash("sha256");
  await pipeline(
    createReadStream(path),
    new Transform({
      transform(chunk, _encoding, callback) {
        hash.update(chunk);
        callback();
      },
    }),
  );
  return hash.digest("hex");
}

async function prepare([relativePath, url, expectedHash]) {
  const destination = join(outputRoot, relativePath);
  try {
    const info = await stat(destination);
    if (info.isFile() && (await hashFile(destination)) === expectedHash) return;
    throw new Error(`Existing ASR asset checksum mismatch: ${relativePath}`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  await mkdir(dirname(destination), { recursive: true });
  const temporary = `${destination}.partial`;
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(10 * 60_000),
    });
    if (!response.ok || !response.body)
      throw new Error(
        `Asset download failed (${response.status}): ${relativePath}`,
      );
    const hash = createHash("sha256");
    const verifiedStream = new Transform({
      transform(chunk, _encoding, callback) {
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(
      response.body,
      verifiedStream,
      createWriteStream(temporary, { flags: "wx" }),
    );
    const actualHash = hash.digest("hex");
    if (actualHash !== expectedHash)
      throw new Error(`Downloaded asset checksum mismatch: ${relativePath}`);
    await rename(temporary, destination);
    process.stdout.write(`Verified ${relativePath}\n`);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

for (const asset of assets) await prepare(asset);
process.stdout.write(
  `All ${assets.length} pinned Studio ASR assets are present.\n`,
);
