const sampleRate = 16_000;
const frameSamples = sampleRate / 100; // 10 ms
const maxPauseSamples = sampleRate * 0.6;
const minActivitySamples = sampleRate * 0.2;

export function findSpeechWindows(pcm) {
  const windows = [];
  let current;
  for (let start = 0; start < pcm.length; start += frameSamples) {
    const end = Math.min(start + frameSamples, pcm.length);
    let energy = 0;
    for (let i = start; i < end; i++) energy += pcm[i] * pcm[i];
    // This energy threshold estimates activity in clean clips. Time edges
    // still need playback review, especially around quiet speech and noise.
    if (energy < (end - start) * 0.01 ** 2) continue;

    if (current && start - current.end <= maxPauseSamples) {
      current.end = end;
    } else {
      current = { start, end };
      windows.push(current);
    }
  }
  return windows.filter(({ start, end }) => end - start >= minActivitySamples);
}
