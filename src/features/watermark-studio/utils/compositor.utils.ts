import type {
  BrandAsset,
  BrandOverlayRect,
  DrawCompositeParams,
  IconSettings,
  LogoSettings,
  MediaItem,
  OutputFormatConfig,
  PhotoExportFormat,
  StampMetrics,
  SubtitleCue,
  SubtitleFontFamily,
  SubtitleLayoutBlock,
  SubtitleLayoutResult,
  SubtitleStyle,
  SubtitleWarning,
  WatermarkPosition,
} from '../types/watermark-studio.types';
import { selectActiveCues } from './srt.utils';

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontFamily: 'sans',
  fontSizePercent: 4.5,
  color: '#ffffff',
  bold: true,
  backgroundOpacity: 75,
  outline: true,
  position: 'bottom',
  marginPercent: 6,
};

export function resolveSubtitleFontStack(fontFamily: SubtitleFontFamily): string {
  switch (fontFamily) {
    case 'serif':
      return 'Georgia, "Times New Roman", Times, serif';
    case 'mono':
      return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    case 'arabic':
      return '"Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
    case 'sans':
    default:
      return 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  }
}

export const WATERMARK_POSITIONS: readonly WatermarkPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
] as const;

export function formatPositionLabel(position: WatermarkPosition): string {
  if (position === 'center') return 'Center';
  return position
    .replace('middle', 'Middle')
    .replace(/-/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase());
}

export function stampMetrics(
  assetWidth: number,
  assetHeight: number,
  sizePercent: number,
  canvasWidth: number,
  canvasHeight: number,
): StampMetrics {
  if (assetWidth <= 0 || assetHeight <= 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { width: 0, height: 0 };
  }
  let width = (canvasWidth * sizePercent) / 100;
  let height = (width * assetHeight) / assetWidth;
  const maxHeight = canvasHeight * 0.65;
  if (height > maxHeight) {
    width *= maxHeight / height;
    height = maxHeight;
  }
  return { width, height };
}

function drawStamp(
  ctx: CanvasRenderingContext2D,
  element: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
  opacity: number,
  rotationDeg = 0,
): void {
  if (width <= 0 || height <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity / 100));
  ctx.translate(x + width / 2, y + height / 2);
  if (rotationDeg !== 0) {
    ctx.rotate((rotationDeg * Math.PI) / 180);
  }
  ctx.drawImage(element, -width / 2, -height / 2, width, height);
  ctx.restore();
}

function computeSingleOverlayRect(
  source: 'logo' | 'icon',
  asset: BrandAsset,
  opts: { size: number; position: WatermarkPosition },
  canvasWidth: number,
  canvasHeight: number,
): BrandOverlayRect {
  const { width, height } = stampMetrics(
    asset.width,
    asset.height,
    opts.size,
    canvasWidth,
    canvasHeight,
  );
  const margin = Math.min(canvasWidth, canvasHeight) * 0.035;
  const pos = opts.position;
  const x = pos.endsWith('left')
    ? margin
    : pos.endsWith('right')
      ? canvasWidth - width - margin
      : (canvasWidth - width) / 2;
  const y = pos.startsWith('top')
    ? margin
    : pos.startsWith('bottom')
      ? canvasHeight - height - margin
      : (canvasHeight - height) / 2;

  return { source, x, y, width, height };
}

export function computeBrandOverlayRects(params: {
  width: number;
  height: number;
  icon: BrandAsset | null;
  iconSettings: IconSettings;
  logo: BrandAsset | null;
  logoSettings: LogoSettings;
}): BrandOverlayRect[] {
  const { width, height, icon, iconSettings, logo, logoSettings } = params;
  const rects: BrandOverlayRect[] = [];

  if (icon && iconSettings.enabled && iconSettings.mode === 'single') {
    const rect = computeSingleOverlayRect('icon', icon, iconSettings, width, height);
    if (rect.width > 0 && rect.height > 0) {
      rects.push(rect);
    }
  }

  if (logo && logoSettings.enabled) {
    const rect = computeSingleOverlayRect('logo', logo, logoSettings, width, height);
    if (rect.width > 0 && rect.height > 0) {
      rects.push(rect);
    }
  }

  return rects;
}

export function overlaySingle(
  ctx: CanvasRenderingContext2D,
  asset: BrandAsset,
  opts: { size: number; opacity: number; position: WatermarkPosition },
  canvasWidth: number,
  canvasHeight: number,
): void {
  const { x, y, width, height } = computeSingleOverlayRect(
    'logo',
    asset,
    opts,
    canvasWidth,
    canvasHeight,
  );
  drawStamp(ctx, asset.element, x, y, width, height, opts.opacity);
}

export function overlayPattern(
  ctx: CanvasRenderingContext2D,
  asset: BrandAsset,
  opts: { size: number; opacity: number },
  canvasWidth: number,
  canvasHeight: number,
): void {
  const { width, height } = stampMetrics(
    asset.width,
    asset.height,
    opts.size,
    canvasWidth,
    canvasHeight,
  );
  if (width <= 0 || height <= 0) return;

  const dx = width * 2.25;
  const dy = Math.max(height * 2.8, Math.min(canvasWidth, canvasHeight) * 0.16);
  let count = 0;

  for (let y = -dy; y < canvasHeight + dy; y += dy) {
    const row = Math.round((y + dy) / dy);
    for (let x = -dx + ((row % 2) * dx) / 2; x < canvasWidth + dx; x += dx) {
      drawStamp(ctx, asset.element, x, y, width, height, opts.opacity, -22);
      if (++count > 650) return;
    }
  }
}

export function computeSubtitleLayout(params: {
  cues: SubtitleCue[];
  style: SubtitleStyle;
  width: number;
  height: number;
  measureText?: (text: string, font: string) => number;
}): SubtitleLayoutResult {
  const { cues, style, width, height, measureText } = params;
  const baseDim = Math.max(1, Math.min(width, height));
  const fontSize = Math.max(10, (baseDim * style.fontSizePercent) / 100);
  const font = `${style.bold ? 'bold ' : ''}${fontSize}px ${resolveSubtitleFontStack(style.fontFamily)}`;
  const lineHeight = fontSize * 1.3;
  const margin = (baseDim * Math.max(0, style.marginPercent)) / 100;
  const maxTextWidth = Math.max(24, width - margin * 2);
  const padX = fontSize * 0.55;
  const padY = fontSize * 0.28;
  const cueGap = fontSize * 0.35;

  const measure =
    measureText ?? ((line: string) => line.length * fontSize * 0.55);

  const preliminary = cues.map((cue) => {
    const lines = cue.text.split('\n');
    const lineWidths = lines.map((line) => measure(line, font));
    const maxLineWidth = lineWidths.reduce((max, w) => Math.max(max, w), 0);
    const boxWidth = Math.min(width, maxLineWidth + padX * 2);
    const boxHeight = lines.length * lineHeight + padY * 2;
    return {
      cue,
      lines,
      boxWidth,
      boxHeight,
      overflowsWidth: maxLineWidth + padX * 2 > maxTextWidth,
    };
  });

  const totalHeight = preliminary.reduce(
    (sum, item, idx) => sum + item.boxHeight + (idx > 0 ? cueGap : 0),
    0,
  );

  let cursorY = 0;
  if (style.position === 'top') {
    cursorY = margin;
  } else if (style.position === 'center') {
    cursorY = (height - totalHeight) / 2;
  } else {
    cursorY = height - margin - totalHeight;
  }

  const blocks: SubtitleLayoutBlock[] = preliminary.map((item) => {
    const x = (width - item.boxWidth) / 2;
    const y = cursorY;
    cursorY += item.boxHeight + cueGap;
    const overflowsHeight = y < margin - 0.5 || y + item.boxHeight > height - margin + 0.5;
    return {
      cue: item.cue,
      lines: item.lines,
      x,
      y,
      width: item.boxWidth,
      height: item.boxHeight,
      overflowsWidth: item.overflowsWidth,
      overflowsHeight,
    };
  });

  return {
    font,
    fontSize,
    lineHeight,
    margin,
    maxTextWidth,
    blocks,
  };
}

function drawSubtitles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cues: SubtitleCue[],
  style: SubtitleStyle,
  timeMs: number,
): void {
  const activeCues = selectActiveCues(cues, timeMs);
  if (activeCues.length === 0) return;

  const layout = computeSubtitleLayout({
    cues: activeCues,
    style,
    width,
    height,
    measureText: (text, font) => {
      ctx.font = font;
      return typeof ctx.measureText === 'function'
        ? ctx.measureText(text).width
        : text.length * 10;
    },
  });

  const bgAlpha = Math.max(0, Math.min(1, style.backgroundOpacity / 100));
  const padY = layout.fontSize * 0.28;

  ctx.save();
  ctx.font = layout.font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const block of layout.blocks) {
    if (bgAlpha > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${bgAlpha})`;
      ctx.fillRect(block.x, block.y, block.width, block.height);
    }

    const centerX = width / 2;
    for (let i = 0; i < block.lines.length; i += 1) {
      const lineY = block.y + padY + (i + 0.5) * layout.lineHeight;
      const lineText = block.lines[i];
      if (style.outline) {
        ctx.lineWidth = Math.max(2, layout.fontSize * 0.09);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.lineJoin = 'round';
        ctx.strokeText(lineText, centerX, lineY);
      }
      ctx.fillStyle = style.color;
      ctx.fillText(lineText, centerX, lineY);
    }
  }

  ctx.restore();
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function measureSubtitleCollisions(params: {
  item: MediaItem;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  icon: BrandAsset | null;
  iconSettings: IconSettings;
  logo: BrandAsset | null;
  logoSettings: LogoSettings;
}): SubtitleWarning[] {
  const { item, cues, style, icon, iconSettings, logo, logoSettings } = params;
  if (item.width <= 0 || item.height <= 0 || cues.length === 0) {
    return [];
  }

  const brandRects = computeBrandOverlayRects({
    width: item.width,
    height: item.height,
    icon,
    iconSettings,
    logo,
    logoSettings,
  });

  const warnings: SubtitleWarning[] = [];

  cues.forEach((cue, index) => {
    const cueNumber = index + 1;
    const activeGroup = selectActiveCues(cues, cue.startMs);
    const layout = computeSubtitleLayout({
      cues: activeGroup.length > 0 ? activeGroup : [cue],
      style,
      width: item.width,
      height: item.height,
    });
    const block = layout.blocks.find((b) => b.cue.id === cue.id) ?? layout.blocks[0];
    if (!block) return;

    if (block.overflowsWidth || block.overflowsHeight) {
      warnings.push({
        id: `overflow-${cue.id}`,
        kind: 'overflow',
        cueNumber,
        cueId: cue.id,
        message: `Cue ${cueNumber} may overflow the safe subtitle area at current size or margin.`,
      });
    }

    const collidingSources = brandRects
      .filter((rect) => rectsOverlap(block, rect))
      .map((rect) => rect.source);

    if (collidingSources.length > 0) {
      const uniqueSources = Array.from(new Set(collidingSources)).join(' & ');
      warnings.push({
        id: `collision-${cue.id}`,
        kind: 'watermark-collision',
        cueNumber,
        cueId: cue.id,
        message: `Cue ${cueNumber} overlaps your ${uniqueSources} watermark at the ${style.position} position.`,
      });
    }
  });

  return warnings;
}

export function drawComposite(
  ctx: CanvasRenderingContext2D,
  params: DrawCompositeParams,
): void {
  const {
    item,
    width,
    height,
    icon,
    iconSettings,
    logo,
    logoSettings,
    jpegBackground = false,
    subtitles,
  } = params;

  ctx.clearRect(0, 0, width, height);
  if (jpegBackground) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(item.element, 0, 0, width, height);

  if (icon && iconSettings.enabled) {
    if (iconSettings.mode === 'pattern') {
      overlayPattern(ctx, icon, iconSettings, width, height);
    } else {
      overlaySingle(ctx, icon, iconSettings, width, height);
    }
  }

  if (logo && logoSettings.enabled) {
    overlaySingle(ctx, logo, logoSettings, width, height);
  }

  if (subtitles?.enabled && subtitles.cues.length > 0) {
    drawSubtitles(
      ctx,
      width,
      height,
      subtitles.cues,
      subtitles.style,
      subtitles.timeMs,
    );
  }
}

export function getOutputFormatConfig(format: PhotoExportFormat): OutputFormatConfig {
  switch (format) {
    case 'jpeg':
      return { ext: 'jpg', mime: 'image/jpeg', quality: 0.92 };
    case 'webp':
      return { ext: 'webp', mime: 'image/webp', quality: 0.92 };
    case 'png':
    default:
      return { ext: 'png', mime: 'image/png', quality: 0.92 };
  }
}

export function sanitizeBaseFilename(name: string): string {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9\-_.() ]/g, '_')
      .replace(/[. ]+$/, '')
      .slice(0, 100) || 'image'
  );
}

export function buildWatermarkedFilename(originalName: string, ext: string): string {
  return `${sanitizeBaseFilename(originalName)}-watermarked.${ext}`;
}

export async function exportBrandedPhoto(params: {
  item: MediaItem;
  format: PhotoExportFormat;
  icon: BrandAsset | null;
  iconSettings: IconSettings;
  logo: BrandAsset | null;
  logoSettings: LogoSettings;
}): Promise<{ blob: Blob; filename: string; mime: string }> {
  const { item, format, icon, iconSettings, logo, logoSettings } = params;
  if (item.kind !== 'image') {
    throw new Error('Only photos can be exported in this step.');
  }
  if (!item.width || !item.height) {
    throw new Error('Invalid image dimensions.');
  }

  const { ext, mime, quality } = getOutputFormatConfig(format);
  const canvas = document.createElement('canvas');
  canvas.width = item.width;
  canvas.height = item.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('Image is too large for this browser to export.');
  }

  try {
    drawComposite(ctx, {
      item,
      width: canvas.width,
      height: canvas.height,
      icon,
      iconSettings,
      logo,
      logoSettings,
      jpegBackground: mime === 'image/jpeg',
    });

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Unable to encode this image.'));
        },
        mime,
        quality,
      );
    });

    if (blob.type && blob.type !== mime) {
      throw new Error(`This browser cannot export ${mime} images.`);
    }

    return {
      blob,
      filename: buildWatermarkedFilename(item.file.name, ext),
      mime,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
