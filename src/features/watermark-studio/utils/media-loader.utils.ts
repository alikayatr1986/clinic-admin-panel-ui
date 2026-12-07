import type {
  BrandAsset,
  MediaItem,
  MediaLoadResult,
} from '../types/watermark-studio.types';

const IMAGE_EXTENSION_RE = /\.(svg|png|jpe?g|webp|gif|avif|bmp)$/i;
const VIDEO_EXTENSION_RE = /\.(mp4|mov|webm|m4v|mkv|avi|ogv)$/i;
const VIDEO_LOAD_TIMEOUT_MS = 20000;

export function isImageFile(file: File | null | undefined): boolean {
  if (!file) return false;
  return file.type.startsWith('image/') || IMAGE_EXTENSION_RE.test(file.name);
}

export function isVideoFile(file: File | null | undefined): boolean {
  if (!file) return false;
  return file.type.startsWith('video/') || VIDEO_EXTENSION_RE.test(file.name);
}

function createMediaId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadImageElement(file: File): Promise<BrandAsset> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url);
        reject(new Error('This watermark image has invalid dimensions.'));
        return;
      }
      resolve({
        file,
        url,
        element: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image file could not be opened.'));
    };

    img.src = url;
  });
}

export function loadVideoElement(file: File): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.playsInline = true;

    let settled = false;
    const cleanupHandlers = () => {
      video.onerror = null;
      video.onloadeddata = null;
    };

    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupHandlers();
      video.removeAttribute('src');
      if (typeof video.load === 'function') {
        video.load();
      }
      URL.revokeObjectURL(url);
      reject(new Error('This video file could not be decoded.'));
    };

    const timer = setTimeout(fail, VIDEO_LOAD_TIMEOUT_MS);
    video.onerror = fail;
    video.onloadeddata = () => {
      if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) || video.duration <= 0) {
        fail();
        return;
      }
      settled = true;
      clearTimeout(timer);
      cleanupHandlers();
      resolve({
        id: createMediaId(),
        file,
        url,
        kind: 'video',
        element: video,
        width: video.videoWidth,
        height: video.videoHeight,
        duration: video.duration,
      });
    };

    video.src = url;
  });
}

export async function loadMediaFiles(files: FileList | File[]): Promise<MediaLoadResult> {
  const fileArray = Array.from(files);
  const outcomes = await Promise.all(
    fileArray.map(async (file): Promise<{ item?: MediaItem; rejectedName?: string }> => {
      if (isVideoFile(file)) {
        try {
          return { item: await loadVideoElement(file) };
        } catch {
          return { rejectedName: file.name };
        }
      }

      if (isImageFile(file)) {
        try {
          const loaded = await loadImageElement(file);
          return {
            item: {
              id: createMediaId(),
              file: loaded.file,
              url: loaded.url,
              kind: 'image',
              element: loaded.element,
              width: loaded.width,
              height: loaded.height,
              duration: 0,
            },
          };
        } catch {
          return { rejectedName: file.name };
        }
      }

      return { rejectedName: file.name };
    }),
  );

  const added: MediaItem[] = [];
  const rejectedNames: string[] = [];
  for (const outcome of outcomes) {
    if (outcome.item) added.push(outcome.item);
    else if (outcome.rejectedName) rejectedNames.push(outcome.rejectedName);
  }
  return { added, rejectedNames };
}

export async function loadBrandAsset(file: File): Promise<BrandAsset> {
  if (!isImageFile(file)) {
    throw new Error('Unsupported brand asset. Select a PNG, SVG, JPEG, or WebP image.');
  }
  try {
    return await loadImageElement(file);
  } catch {
    throw new Error('This brand asset could not be opened. Try another PNG, SVG, JPEG, or WebP image.');
  }
}

export function revokeMediaItem(item: MediaItem): void {
  if (item.kind === 'video') {
    const video = item.element as HTMLVideoElement;
    if (typeof video.pause === 'function') {
      video.pause();
    }
    video.removeAttribute('src');
    if (typeof video.load === 'function') {
      video.load();
    }
  }
  URL.revokeObjectURL(item.url);
}

export function revokeBrandAsset(asset: BrandAsset | null): void {
  if (!asset) return;
  URL.revokeObjectURL(asset.url);
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function readableFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
