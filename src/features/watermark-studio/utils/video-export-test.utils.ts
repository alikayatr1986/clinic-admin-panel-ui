import { vi } from 'vitest';

export function stubRecordingAudioContext(resume?: () => Promise<void>) {
  vi.stubGlobal('AudioContext', class {
    state = resume ? 'suspended' : 'running';
    resume = resume;
    createMediaElementSource() {
      return { connect: vi.fn(), disconnect: vi.fn() };
    }
    createMediaStreamDestination() {
      return { stream: { getAudioTracks: () => [{ stop: vi.fn() }] } };
    }
    close() {
      return Promise.resolve();
    }
  });
}
