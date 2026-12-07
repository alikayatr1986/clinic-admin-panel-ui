import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type {
  SubtitleFontFamily,
  SubtitlePosition,
  SubtitleSelectOption,
  SubtitleStyleControlsProps,
} from '../../types/watermark-studio.types';

const FONT_OPTIONS: readonly SubtitleSelectOption<SubtitleFontFamily>[] = [
  { value: 'sans', label: 'Sans-serif (System)' },
  { value: 'serif', label: 'Serif (Georgia)' },
  { value: 'mono', label: 'Monospace' },
  { value: 'arabic', label: 'Arabic (Noto Sans Arabic)' },
];

const POSITION_OPTIONS: readonly SubtitleSelectOption<SubtitlePosition>[] = [
  { value: 'top', label: 'Top' },
  { value: 'center', label: 'Center' },
  { value: 'bottom', label: 'Bottom' },
];

export function SubtitleStyleControls({
  style,
  onUpdateStyle,
  onResetStyle,
}: SubtitleStyleControlsProps) {
  const fontId = useId();
  const sizeId = useId();
  const colorId = useId();
  const bgOpacityId = useId();
  const marginId = useId();
  const boldId = useId();
  const outlineId = useId();

  return (
    <section aria-label="Subtitle styling" className="space-y-3 rounded-lg border bg-slate-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Subtitle style
        </h3>
        <Button type="button" variant="outline" size="sm" onClick={onResetStyle}>
          Reset style
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor={fontId} className="text-xs">
            Font family
          </Label>
          <select
            id={fontId}
            value={style.fontFamily}
            onChange={(event) =>
              onUpdateStyle({
                fontFamily: event.target.value as SubtitleFontFamily,
              })
            }
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            {FONT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <Label htmlFor={sizeId} className="text-xs">
            Size (% frame)
          </Label>
          <Input
            id={sizeId}
            type="number"
            min={2}
            max={12}
            step={0.5}
            value={style.fontSizePercent}
            onChange={(event) => {
              if (event.target.value === '') return;
              const next = Number(event.target.value);
              if (Number.isFinite(next)) {
                onUpdateStyle({
                  fontSizePercent: Math.max(2, Math.min(12, next)),
                });
              }
            }}
            className="h-8 text-xs"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={bgOpacityId} className="text-xs">
            Background opacity (%)
          </Label>
          <Input
            id={bgOpacityId}
            type="number"
            min={0}
            max={100}
            step={5}
            value={style.backgroundOpacity}
            onChange={(event) => {
              if (event.target.value === '') return;
              const next = Number(event.target.value);
              if (Number.isFinite(next)) {
                onUpdateStyle({
                  backgroundOpacity: Math.max(0, Math.min(100, next)),
                });
              }
            }}
            className="h-8 text-xs"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={marginId} className="text-xs">
            Safe margin (% frame)
          </Label>
          <Input
            id={marginId}
            type="number"
            min={0}
            max={20}
            step={1}
            value={style.marginPercent}
            onChange={(event) => {
              if (event.target.value === '') return;
              const next = Number(event.target.value);
              if (Number.isFinite(next)) {
                onUpdateStyle({
                  marginPercent: Math.max(0, Math.min(20, next)),
                });
              }
            }}
            className="h-8 text-xs"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Label htmlFor={colorId} className="text-xs">
              Text color
            </Label>
            <Input
              id={colorId}
              type="color"
              value={style.color}
              onChange={(event) => onUpdateStyle({ color: event.target.value })}
              className="h-8 w-12 p-1"
            />
          </div>

          <Checkbox
            id={boldId}
            label="Bold"
            checked={style.bold}
            onChange={(event) => onUpdateStyle({ bold: event.target.checked })}
          />

          <Checkbox
            id={outlineId}
            label="Outline"
            checked={style.outline}
            onChange={(event) =>
              onUpdateStyle({ outline: event.target.checked })
            }
          />
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Subtitle position">
          <span className="mr-1 text-xs font-medium text-muted-foreground">
            Position:
          </span>
          {POSITION_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              type="button"
              size="sm"
              variant={style.position === opt.value ? 'default' : 'outline'}
              aria-pressed={style.position === opt.value}
              onClick={() => onUpdateStyle({ position: opt.value })}
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}
