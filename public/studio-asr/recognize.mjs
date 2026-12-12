import { findSpeechWindows } from './speech-windows.mjs';

self.onmessage = async ({ data: { file, duration } }) => {
  try {
    const { default: createFFmpegCore } = await import('./ffmpeg/ffmpeg-core.js');
    const wasmURL = new URL('./ffmpeg/ffmpeg-core.wasm', import.meta.url).href;
    const core = await createFFmpegCore({
      mainScriptUrlOrBlob: import.meta.url + '#' + btoa(JSON.stringify({ wasmURL })),
    });

    core.FS.writeFile('input', new Uint8Array(await file.arrayBuffer()));
    core.exec('-copyts', '-i', 'input', '-map', '0:a:0', '-vn',
      '-af', 'aresample=16000:async=1:first_pts=0', '-t', String(duration),
      '-ac', '1', '-f', 'f32le', 'speech.pcm');
    if (core.ret !== 0) throw new Error('Audio decode failed');
    const bytes = core.FS.readFile('speech.pcm');
    const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / Float32Array.BYTES_PER_ELEMENT);
    core.FS.unlink('input');
    core.FS.unlink('speech.pcm');

    const windows = findSpeechWindows(pcm.subarray(0, Math.floor(duration * 16_000)));
    if (!windows.length) {
      self.postMessage({ chunks: [] });
      return;
    }

    if (windows.length > 10) throw new Error('Too many speech windows');

    const { env, pipeline } = await import('./runtime/transformers.min.js');
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = new URL('./models/', import.meta.url).pathname;
    env.useBrowserCache = false;
    env.backends.onnx.wasm.wasmPaths = new URL('./runtime/', import.meta.url).href;
    env.backends.onnx.wasm.numThreads = 1;

    const recognize = await pipeline('automatic-speech-recognition', 'Xenova/whisper-small', {
      dtype: 'q8', device: 'wasm', local_files_only: true, revision: '2d67713f236afa48a18992566e7647f6ca848e13',
    });
    const chunks = [];
    const padding = 2_400; // 150 ms of decoding context on each side
    for (const { start, end } of windows) {
      const output = await recognize(pcm.subarray(Math.max(0, start - padding), end + padding), {
        language: 'tr', task: 'transcribe', return_timestamps: false, max_new_tokens: 256,
      });
      const text = output.text?.trim();
      if (!text) throw new Error('An audio activity window was not recognized');
      chunks.push({ timestamp: [start / 16_000, end / 16_000], text });
    }
    self.postMessage({ chunks });
  } catch {
    self.postMessage({ failed: true });
  }
};
