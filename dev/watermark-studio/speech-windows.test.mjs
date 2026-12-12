import { expect, it } from 'vitest';
import { findSpeechWindows } from '../../public/studio-asr/speech-windows.mjs';

it('preserves leading silence and separates distant speech while bridging short pauses', () => {
  const pcm = new Float32Array(64_000);
  pcm.fill(0.02, 16_000, 20_800);
  pcm.fill(0.02, 22_400, 27_200);
  pcm.fill(0.02, 48_000, 54_400);
  expect(findSpeechWindows(pcm)).toEqual([
    { start: 16_000, end: 27_200 },
    { start: 48_000, end: 54_400 },
  ]);
});

it('returns no windows for silence, faint constant noise and short transients', () => {
  const pcm = new Float32Array(16_000).fill(0.004);
  pcm.fill(0.5, 8_000, 8_160);
  expect(findSpeechWindows(pcm)).toEqual([]);
  expect(findSpeechWindows(new Float32Array(16_000))).toEqual([]);
});
