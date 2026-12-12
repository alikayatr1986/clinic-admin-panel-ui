import { afterEach, describe, expect, it, vi } from 'vitest';
import { localRecognitionEligibility, parseLocalRecognitionCues, recognizeTurkishLocally } from './local-recognition.utils';

const fixture = new File(['synthetic fixture'], 'turkish.mp4', { type: 'video/mp4' });

function stubWorker() {
  const worker = {
    terminate: vi.fn(),
    postMessage: vi.fn(),
    onmessage: null as ((event: MessageEvent) => void) | null,
  };
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('Worker', class { constructor() { return worker; } });
  return worker;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('local Turkish recognition', () => {
  it('keeps the original timed cue and rejects malformed, overlapping and out-of-clip results', () => {
    const first = { timestamp: [2.5, 3.2], text: ' Merhaba. ' };
    expect(parseLocalRecognitionCues([first], 4)).toEqual([
      { id: 'source-1', startMs: 2500, endMs: 3200, text: 'Merhaba.' },
    ]);
    expect(parseLocalRecognitionCues([], 4)).toEqual([]);
    expect(() => parseLocalRecognitionCues([first, { ...first, timestamp: [3, 4] }], 4)).toThrow();
    expect(() => parseLocalRecognitionCues([{ ...first, timestamp: [2.5, null] }], 4)).toThrow();
    expect(() => parseLocalRecognitionCues([first], 3)).toThrow();
  });

  it('checks browser support and clip limits before reading the file', async () => {
    const worker = stubWorker();
    expect(localRecognitionEligibility(fixture, 30)).toBeNull();
    await expect(recognizeTurkishLocally(fixture, 30.1, new AbortController().signal)).rejects.toThrow('30 seconds');
    expect(worker.postMessage).not.toHaveBeenCalled();
    vi.stubGlobal('isSecureContext', false);
    expect(localRecognitionEligibility(fixture, 4)).toMatch(/browser/);
  });

  it('returns source cues and always terminates the worker', async () => {
    const worker = stubWorker();
    const result = recognizeTurkishLocally(fixture, 4, new AbortController().signal);
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce());
    expect(worker.postMessage).toHaveBeenCalledWith({ file: fixture, duration: 4 });
    worker.onmessage?.(new MessageEvent('message', { data: { chunks: [{ timestamp: [1, 2], text: 'Merhaba.' }] } }));
    await expect(result).resolves.toEqual([
      { id: 'source-1', startMs: 1000, endMs: 2000, text: 'Merhaba.' },
    ]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('terminates a stalled recognition job at the deadline', async () => {
    vi.useFakeTimers();
    const worker = stubWorker();
    const result = recognizeTurkishLocally(fixture, 4, new AbortController().signal);
    const timedOut = expect(result).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(180_000);
    await timedOut;
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('terminates in-flight work on cancel and rejects late results', async () => {
    const worker = stubWorker();
    const controller = new AbortController();
    const result = recognizeTurkishLocally(fixture, 4, controller.signal);
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce());
    const aborted = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await aborted;
    expect(worker.terminate).toHaveBeenCalledOnce();
    worker.onmessage?.(new MessageEvent('message', { data: { chunks: [] } }));
  });
});
