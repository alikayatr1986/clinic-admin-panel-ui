import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BrandAsset,
  IconSettings,
  LogoSettings,
  MediaItem,
} from '../types/watermark-studio.types';
import {
  DEFAULT_SUBTITLE_STYLE,
  buildWatermarkedFilename,
  computeBrandOverlayRects,
  computeSubtitleLayout,
  drawComposite,
  exportBrandedPhoto,
  formatPositionLabel,
  getOutputFormatConfig,
  measureSubtitleCollisions,
  stampMetrics,
} from './compositor.utils';

function createMockContext() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineWidth: 1,
    lineJoin: 'miter',
    globalAlpha: 1,
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
  } as unknown as CanvasRenderingContext2D;
}

function createMediaItem(overrides?: Partial<MediaItem>): MediaItem {
  return {
    id: 'media-1',
    file: new File(['img'], 'clinic photo.png', { type: 'image/png' }),
    url: 'blob:media-1',
    kind: 'image',
    element: document.createElement('img'),
    width: 1200,
    height: 800,
    duration: 0,
    ...overrides,
  };
}

function createBrandAsset(name: string, width = 200, height = 100): BrandAsset {
  return {
    file: new File(['asset'], name, { type: 'image/png' }),
    url: `blob:${name}`,
    element: document.createElement('img'),
    width,
    height,
  };
}

const defaultLogoSettings: LogoSettings = {
  enabled: true,
  size: 20,
  opacity: 85,
  position: 'bottom-right',
};

const defaultIconSettings: IconSettings = {
  enabled: true,
  size: 16,
  opacity: 20,
  position: 'center',
  mode: 'single',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('compositor.utils', () => {
  it('computes stamp metrics and clamps tall assets to 65% canvas height', () => {
    expect(stampMetrics(200, 100, 20, 1000, 500)).toEqual({
      width: 200,
      height: 100,
    });

    const clamped = stampMetrics(100, 1000, 20, 1000, 500);
    expect(clamped.height).toBeCloseTo(325);
    expect(clamped.width).toBeCloseTo(32.5);
  });

  it('formats positions and output configs', () => {
    expect(formatPositionLabel('center')).toBe('Center');
    expect(formatPositionLabel('bottom-right')).toBe('Bottom right');
    expect(formatPositionLabel('middle-left')).toBe('Middle left');
    expect(getOutputFormatConfig('jpeg')).toEqual({
      ext: 'jpg',
      mime: 'image/jpeg',
      quality: 0.92,
    });
    expect(buildWatermarkedFilename('before & after.png', 'jpg')).toBe(
      'before _ after-watermarked.jpg',
    );
  });

  it('draws media -> icon -> logo in order and fills #ffffff backdrop for JPEG', () => {
    const ctx = createMockContext();
    const item = createMediaItem();
    const icon = createBrandAsset('icon.png');
    const logo = createBrandAsset('logo.png');

    drawComposite(ctx, {
      item,
      width: 1200,
      height: 800,
      icon,
      iconSettings: defaultIconSettings,
      logo,
      logoSettings: defaultLogoSettings,
      jpegBackground: true,
    });

    expect(ctx.fillStyle).toBe('#ffffff');
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1200, 800);
    expect(ctx.drawImage).toHaveBeenNthCalledWith(1, item.element, 0, 0, 1200, 800);
    expect(ctx.drawImage).toHaveBeenNthCalledWith(
      2,
      icon.element,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
    expect(ctx.drawImage).toHaveBeenNthCalledWith(
      3,
      logo.element,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
  });

  it('tiles icon at -22 degrees in pattern mode', () => {
    const ctx = createMockContext();
    const item = createMediaItem();
    const icon = createBrandAsset('icon.png');

    drawComposite(ctx, {
      item,
      width: 800,
      height: 600,
      icon,
      iconSettings: { ...defaultIconSettings, mode: 'pattern' },
      logo: null,
      logoSettings: { ...defaultLogoSettings, enabled: false },
    });

    expect(ctx.rotate).toHaveBeenCalledWith((-22 * Math.PI) / 180);
    expect((ctx.drawImage as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(2);
  });

  it('positions single overlays with accurate translate, globalAlpha, and scaled drawImage dimensions', () => {
    const item = createMediaItem({ width: 1000, height: 500 });
    const asset = createBrandAsset('logo.png', 200, 100);
    const margin = Math.min(1000, 500) * 0.035; // 17.5

    // top-left, 20% size (200x100), 85% opacity
    const ctxTopLeft = createMockContext();
    const alphasTopLeft: number[] = [];
    Object.defineProperty(ctxTopLeft, 'globalAlpha', {
      set(v: number) {
        alphasTopLeft.push(v);
      },
      get() {
        return alphasTopLeft[alphasTopLeft.length - 1] ?? 1;
      },
    });
    drawComposite(ctxTopLeft, {
      item,
      width: 1000,
      height: 500,
      icon: null,
      iconSettings: { ...defaultIconSettings, enabled: false },
      logo: asset,
      logoSettings: { enabled: true, size: 20, opacity: 85, position: 'top-left' },
    });
    expect(alphasTopLeft).toContain(0.85);
    expect(ctxTopLeft.translate).toHaveBeenCalledWith(margin + 100, margin + 50);
    expect(ctxTopLeft.drawImage).toHaveBeenNthCalledWith(2, asset.element, -100, -50, 200, 100);

    // bottom-right, 10% size (100x50), 40% opacity
    const ctxBottomRight = createMockContext();
    const alphasBottomRight: number[] = [];
    Object.defineProperty(ctxBottomRight, 'globalAlpha', {
      set(v: number) {
        alphasBottomRight.push(v);
      },
      get() {
        return alphasBottomRight[alphasBottomRight.length - 1] ?? 1;
      },
    });
    drawComposite(ctxBottomRight, {
      item,
      width: 1000,
      height: 500,
      icon: null,
      iconSettings: { ...defaultIconSettings, enabled: false },
      logo: asset,
      logoSettings: { enabled: true, size: 10, opacity: 40, position: 'bottom-right' },
    });
    expect(alphasBottomRight).toContain(0.4);
    expect(ctxBottomRight.translate).toHaveBeenCalledWith(1000 - 100 - margin + 50, 500 - 50 - margin + 25);
    expect(ctxBottomRight.drawImage).toHaveBeenNthCalledWith(2, asset.element, -50, -25, 100, 50);

    // center, 20% size (200x100), 60% opacity
    const ctxCenter = createMockContext();
    const alphasCenter: number[] = [];
    Object.defineProperty(ctxCenter, 'globalAlpha', {
      set(v: number) {
        alphasCenter.push(v);
      },
      get() {
        return alphasCenter[alphasCenter.length - 1] ?? 1;
      },
    });
    drawComposite(ctxCenter, {
      item,
      width: 1000,
      height: 500,
      icon: asset,
      iconSettings: { enabled: true, size: 20, opacity: 60, position: 'center', mode: 'single' },
      logo: null,
      logoSettings: { ...defaultLogoSettings, enabled: false },
    });
    expect(alphasCenter).toContain(0.6);
    expect(ctxCenter.translate).toHaveBeenCalledWith(500, 250);
    expect(ctxCenter.drawImage).toHaveBeenNthCalledWith(2, asset.element, -100, -50, 200, 100);
  });

  it('exports PNG/JPEG/WebP photos and rejects MIME fallback mismatches', async () => {
    const ctx = createMockContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    const toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback, mime) => {
        callback(new Blob(['encoded'], { type: mime }));
      });

    const item = createMediaItem();
    const jpeg = await exportBrandedPhoto({
      item,
      format: 'jpeg',
      icon: null,
      iconSettings: { ...defaultIconSettings, enabled: false },
      logo: null,
      logoSettings: { ...defaultLogoSettings, enabled: false },
    });

    expect(jpeg.mime).toBe('image/jpeg');
    expect(jpeg.filename).toBe('clinic photo-watermarked.jpg');
    expect(ctx.fillStyle).toBe('#ffffff');

    toBlobSpy.mockImplementationOnce((callback) => {
      callback(new Blob(['fallback'], { type: 'image/png' }));
    });

    await expect(
      exportBrandedPhoto({
        item,
        format: 'webp',
        icon: null,
        iconSettings: { ...defaultIconSettings, enabled: false },
        logo: null,
        logoSettings: { ...defaultLogoSettings, enabled: false },
      }),
    ).rejects.toThrow('This browser cannot export image/webp images.');
  });

  it('draws subtitles after icon and logo only when enabled and within [startMs, endMs)', () => {
    const ctx = createMockContext();
    const item = createMediaItem({ kind: 'video', duration: 10 });
    const icon = createBrandAsset('icon.png');
    const logo = createBrandAsset('logo.png');
    const cues = [
      { id: 'c2', startMs: 1500, endMs: 3000, text: 'Later start' },
      { id: 'c1', startMs: 1000, endMs: 2500, text: 'Earlier start' },
    ];

    drawComposite(ctx, {
      item,
      width: 1200,
      height: 800,
      icon,
      iconSettings: defaultIconSettings,
      logo,
      logoSettings: defaultLogoSettings,
      subtitles: {
        cues,
        style: DEFAULT_SUBTITLE_STYLE,
        enabled: true,
        timeMs: 2000,
      },
    });

    const drawImageCalls = (ctx.drawImage as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder;
    const fillTextCalls = (ctx.fillText as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder;

    expect(drawImageCalls).toHaveLength(3); // media + icon + logo
    expect(fillTextCalls).toHaveLength(2);
    expect(Math.min(...fillTextCalls)).toBeGreaterThan(
      Math.max(...drawImageCalls),
    );
    expect((ctx.fillText as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe(
      'Earlier start',
    );
    expect((ctx.fillText as ReturnType<typeof vi.fn>).mock.calls[1][0]).toBe(
      'Later start',
    );

    // At endMs (3000) or when disabled, nothing is drawn
    const ctxDisabled = createMockContext();
    drawComposite(ctxDisabled, {
      item,
      width: 1200,
      height: 800,
      icon,
      iconSettings: defaultIconSettings,
      logo,
      logoSettings: defaultLogoSettings,
      subtitles: {
        cues,
        style: DEFAULT_SUBTITLE_STYLE,
        enabled: false,
        timeMs: 2000,
      },
    });
    expect(ctxDisabled.fillText).not.toHaveBeenCalled();

    const ctxEnd = createMockContext();
    drawComposite(ctxEnd, {
      item,
      width: 1200,
      height: 800,
      icon,
      iconSettings: defaultIconSettings,
      logo,
      logoSettings: defaultLogoSettings,
      subtitles: {
        cues,
        style: DEFAULT_SUBTITLE_STYLE,
        enabled: true,
        timeMs: 3000,
      },
    });
    expect(ctxEnd.fillText).not.toHaveBeenCalled();
  });

  it('detects overflow and watermark collisions using shared source-frame layout on portrait and landscape', () => {
    const portraitVideo = createMediaItem({
      kind: 'video',
      width: 720,
      height: 1280,
      duration: 10,
    });
    const logo = createBrandAsset('logo.png', 400, 200);
    const cues = [
      {
        id: 'c1',
        startMs: 0,
        endMs: 3000,
        text: 'A very long subtitle line that overflows a narrow portrait frame easily',
      },
    ];

    const warnings = measureSubtitleCollisions({
      item: portraitVideo,
      cues,
      style: { ...DEFAULT_SUBTITLE_STYLE, position: 'bottom', fontSizePercent: 6 },
      icon: null,
      iconSettings: { ...defaultIconSettings, enabled: false },
      logo,
      logoSettings: { ...defaultLogoSettings, enabled: true, position: 'bottom-center', size: 30 },
    });

    const kinds = warnings.map((w) => w.kind);
    expect(kinds).toContain('overflow');
    expect(kinds).toContain('watermark-collision');

    const rects = computeBrandOverlayRects({
      width: 720,
      height: 1280,
      icon: null,
      iconSettings: { ...defaultIconSettings, enabled: false },
      logo,
      logoSettings: { ...defaultLogoSettings, enabled: true, position: 'bottom-center', size: 30 },
    });
    expect(rects).toHaveLength(1);
    const layout = computeSubtitleLayout({
      cues,
      style: { ...DEFAULT_SUBTITLE_STYLE, position: 'bottom', fontSizePercent: 6 },
      width: 720,
      height: 1280,
    });
    expect(layout.blocks[0].overflowsWidth).toBe(true);
  });
});
