import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  MousePointer2,
  Move,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_WAVE_POINTS,
  resolveWavePointStyle,
  SavedPresetRecord,
  WallModelData,
  WallParams,
  WAVE_POINT_STYLE_DEFINITIONS,
  WAVE_STYLE_DEFINITIONS,
  WavePointStyle,
  WaveSource,
} from '../cad/types';
import { evaluateWaveFieldAt } from '../cad/parametricEngine';
import { PresetControls } from './PresetControls';

function getPointAccent(wp: WaveSource, style: WavePointStyle): string {
  if (style === 'gauss' && wp.intensity < 0) return '#1E40AF';
  return (
    WAVE_POINT_STYLE_DEFINITIONS.find((def) => def.id === style)?.accent ??
    '#B45309'
  );
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface WaveFieldViewProps {
  model: WallModelData;
  params: WallParams;
  savedPresets: SavedPresetRecord[];
  onChangeParams: (patch: Partial<WallParams>) => void;
  onSavePreset: (name: string) => void;
  onLoadPreset: (preset: SavedPresetRecord) => void;
  onDeletePreset: (id: string) => void;
  onImportParams: (params: WallParams, label?: string) => void;
  onSaveSculptedPreset: () => void;
  onOpenWaveStyle: () => void;
  onOpen3D: () => void;
}

interface FieldSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  decimals?: number;
  onChange: (value: number) => void;
}

const FieldSlider: React.FC<FieldSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  decimals = 0,
  onChange,
}) => (
  <div className="flex flex-col gap-1">
    <div className="flex items-baseline justify-between gap-2">
      <label className="text-[11px] font-medium text-zinc-600 truncate">
        {label}
      </label>
      <div className="flex items-baseline gap-0.5 shrink-0">
        <input
          type="number"
          value={Number(value.toFixed(decimals))}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const parsed = parseFloat(e.target.value);
            if (!Number.isNaN(parsed)) {
              onChange(Math.max(min, Math.min(max, parsed)));
            }
          }}
          aria-label={label}
          className="w-16 text-right text-xs font-mono font-semibold tabular-nums text-zinc-900 bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-amber-600 focus:outline-none"
        />
        {unit && (
          <span className="text-[10px] font-mono text-zinc-400">{unit}</span>
        )}
      </div>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      aria-label={label}
      className="cad-slider w-full"
    />
  </div>
);

/**
 * Architectural elevation color ramp:
 * t = 0 (valley) deep slate-blue -> neutral warm sand -> t = 1 (peak) bright cream/amber.
 */
function sampleElevationColor(t: number, insidePanel: boolean): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  let r: number;
  let g: number;
  let b: number;

  if (c < 0.35) {
    const k = c / 0.35;
    r = 38 + (82 - 38) * k;
    g = 52 + (98 - 52) * k;
    b = 70 + (116 - 70) * k;
  } else if (c < 0.68) {
    const k = (c - 0.35) / 0.33;
    r = 82 + (208 - 82) * k;
    g = 98 + (192 - 98) * k;
    b = 116 + (166 - 116) * k;
  } else {
    const k = (c - 0.68) / 0.32;
    r = 208 + (248 - 208) * k;
    g = 192 + (222 - 192) * k;
    b = 166 + (168 - 166) * k;
  }

  if (!insidePanel) {
    // Mute outer lake region so the panel crop rectangle reads unmistakably
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    const mutedR = lum * 0.65 + r * 0.35;
    const mutedG = lum * 0.65 + g * 0.35;
    const mutedB = lum * 0.65 + b * 0.35;
    return [
      Math.round(mutedR * 0.58 + 236 * 0.42),
      Math.round(mutedG * 0.58 + 235 * 0.42),
      Math.round(mutedB * 0.58 + 230 * 0.42),
    ];
  }

  return [Math.round(r), Math.round(g), Math.round(b)];
}

export const WaveFieldView: React.FC<WaveFieldViewProps> = ({
  model,
  params,
  savedPresets,
  onChangeParams,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  onImportParams,
  onSaveSculptedPreset,
  onOpenWaveStyle,
  onOpen3D,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    params.wavePoints[0]?.id ?? null
  );
  const [interactionMode, setInteractionMode] = useState<'drag' | 'panel' | 'add'>('drag');
  const [showContours, setShowContours] = useState(true);
  const [showSlatGrid, setShowSlatGrid] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [isHoveringPanel, setIsHoveringPanel] = useState(false);
  const [isDraggingPanel, setIsDraggingPanel] = useState(false);
  const [isHoveringRotate, setIsHoveringRotate] = useState(false);
  const [isRotatingPanel, setIsRotatingPanel] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 900, height: 600 });
  const dragStateRef = useRef<
    | { type: 'point'; id: string }
    | {
        type: 'panel';
        startMouseX: number;
        startMouseY: number;
        startOffsetX: number;
        startOffsetY: number;
      }
    | { type: 'rotate' }
    | null
  >(null);

  // Keep selectedId valid if points change (e.g. preset load or delete)
  useEffect(() => {
    if (selectedId && params.wavePoints.some((wp) => wp.id === selectedId)) {
      return;
    }
    setSelectedId(params.wavePoints[0]?.id ?? null);
  }, [params.wavePoints, selectedId]);

  const selectedPoint = useMemo(
    () => params.wavePoints.find((wp) => wp.id === selectedId) ?? null,
    [params.wavePoints, selectedId]
  );

  // Track available canvas viewport dimensions
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      setStageSize({
        width: Math.max(240, el.clientWidth),
        height: Math.max(200, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute fitted lake rectangle inside stage canvas (preserving true mm aspect ratio)
  const layout = useMemo(() => {
    const padX = 76;
    const padY = 66;
    const availW = Math.max(120, stageSize.width - padX * 2);
    const availH = Math.max(120, stageSize.height - padY * 2);
    const scale = Math.min(availW / params.areaW, availH / params.areaH);
    const lakePxW = params.areaW * scale;
    const lakePxH = params.areaH * scale;
    const lakeLeft = (stageSize.width - lakePxW) * 0.5;
    const lakeTop = (stageSize.height - lakePxH) * 0.5;
    const panelPxW = params.wallW * scale;
    const panelPxH = params.wallH * scale;
    const centerX = stageSize.width * 0.5;
    const centerY = stageSize.height * 0.5;
    const panelCenterSx = centerX + params.panelOffsetX * scale;
    const panelCenterSy = centerY - params.panelOffsetY * scale;
    const panelLeft = panelCenterSx - panelPxW * 0.5;
    const panelTop = panelCenterSy - panelPxH * 0.5;
    const rotRad = (params.panelRotationDeg * Math.PI) / 180.0;
    const cosA = Math.cos(rotRad);
    const sinA = Math.sin(rotRad);
    const rotStemPx = 28;
    const rotDistPx = panelPxH * 0.5 + rotStemPx;
    const rotHandleSx = panelCenterSx - sinA * rotDistPx;
    const rotHandleSy = panelCenterSy - cosA * rotDistPx;

    return {
      scale,
      lakePxW,
      lakePxH,
      lakeLeft,
      lakeTop,
      panelPxW,
      panelPxH,
      panelLeft,
      panelTop,
      panelCenterSx,
      panelCenterSy,
      rotRad,
      cosA,
      sinA,
      rotStemPx,
      rotHandleSx,
      rotHandleSy,
      centerX,
      centerY,
    };
  }, [
    stageSize,
    params.areaW,
    params.areaH,
    params.wallW,
    params.wallH,
    params.panelOffsetX,
    params.panelOffsetY,
    params.panelRotationDeg,
  ]);

  const screenToMm = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const xMm = (sx - layout.centerX) / layout.scale;
      const yMm = (layout.centerY - sy) / layout.scale; // +Y up
      return { x: xMm, y: yMm };
    },
    [layout]
  );

  const mmToScreen = useCallback(
    (xMm: number, yMm: number) => ({
      sx: layout.centerX + xMm * layout.scale,
      sy: layout.centerY - yMm * layout.scale,
    }),
    [layout]
  );

  // Render high-contrast ripple elevation heatmap + contours + panel crop + wave markers
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(stageSize.width));
    const ch = Math.max(1, Math.round(stageSize.height));
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // Subtle studio canvas backdrop
    ctx.fillStyle = '#EEEDE9';
    ctx.fillRect(0, 0, cw, ch);

    // Compute lake heatmap into offscreen pixel buffer for crisp fast rendering
    const sampleW = Math.max(140, Math.min(340, Math.round(layout.lakePxW * 0.45)));
    const sampleH = Math.max(90, Math.min(240, Math.round(layout.lakePxH * 0.45)));
    const offscreen = document.createElement('canvas');
    offscreen.width = sampleW;
    offscreen.height = sampleH;
    const offCtx = offscreen.getContext('2d')!;
    const imgData = offCtx.createImageData(sampleW, sampleH);
    const data = imgData.data;

    const halfAreaW = params.areaW * 0.5;
    const halfAreaH = params.areaH * 0.5;
    const halfWallW = params.wallW * 0.5;
    const halfWallH = params.wallH * 0.5;

    const rawMin = model.rawMinInPanel;
    const rawMax = model.rawMaxInPanel;
    const rawRange = rawMax - rawMin;
    const hasWave =
      (params.wavePoints.length > 0 || params.baseWaveStrength > 1e-6) &&
      rawRange >= 1e-6;
    const contourLevels = 12;
    const evalOptions = {
      waveStyle: params.waveStyle,
      baseWaveStrength: params.baseWaveStrength,
      waveDensity: params.waveDensity,
      attractorMode: params.attractorMode,
      wallW: params.wallW,
      wallH: params.wallH,
      ridgeSharpness: params.ridgeSharpness,
    };

    for (let py = 0; py < sampleH; py++) {
      const yMm = halfAreaH - ((py + 0.5) / sampleH) * params.areaH;
      const dy = yMm - params.panelOffsetY;
      for (let px = 0; px < sampleW; px++) {
        const xMm = -halfAreaW + ((px + 0.5) / sampleW) * params.areaW;
        const dx = xMm - params.panelOffsetX;
        const lx = dx * layout.cosA + dy * layout.sinA;
        const ly = -dx * layout.sinA + dy * layout.cosA;
        const insidePanel =
          Math.abs(lx) <= halfWallW && Math.abs(ly) <= halfWallH;

        let t = 0.5;
        if (hasWave) {
          const val = evaluateWaveFieldAt(
            xMm,
            yMm,
            params.wavePoints,
            evalOptions
          );
          // Normalize using panel min/max so the panel occupies the full [0, 1] relief range
          t = Math.max(0, Math.min(1, (val - rawMin) / rawRange));
        }

        let [r, g, b] = sampleElevationColor(t, insidePanel);

        if (showContours && hasWave) {
          const band = (t * contourLevels) % 1;
          if (band < 0.055 || band > 0.945) {
            const darken = insidePanel ? 0.8 : 0.92;
            r = Math.round(r * darken);
            g = Math.round(g * darken);
            b = Math.round(b * darken);
          }
        }

        const idx = (py * sampleW + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }

    offCtx.putImageData(imgData, 0, 0);

    // Draw scaled lake bitmap
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      offscreen,
      layout.lakeLeft,
      layout.lakeTop,
      layout.lakePxW,
      layout.lakePxH
    );

    // Lake perimeter border
    ctx.strokeStyle = '#71717A';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(layout.lakeLeft, layout.lakeTop, layout.lakePxW, layout.lakePxH);

    // Draw rotated panel slats, crop border, center crosshair, corner ticks & rotation handle
    const halfPxW = layout.panelPxW * 0.5;
    const halfPxH = layout.panelPxH * 0.5;
    const isTransformActive = isDraggingPanel || isRotatingPanel;
    const panelHighlighted =
      isTransformActive ||
      isHoveringRotate ||
      interactionMode === 'panel' ||
      (isHoveringPanel && !hoveredId && interactionMode === 'drag' && (params.areaW > params.wallW || params.areaH > params.wallH));
    const hasPanelRotation = Math.abs(params.panelRotationDeg) >= 0.5;

    ctx.save();
    ctx.translate(layout.panelCenterSx, layout.panelCenterSy);
    ctx.rotate(-layout.rotRad);

    // Subtle slat column lines inside the rotated panel
    if (showSlatGrid && model.nSlats <= 320) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-halfPxW, -halfPxH, layout.panelPxW, layout.panelPxH);
      ctx.clip();
      ctx.strokeStyle = 'rgba(24, 24, 27, 0.14)';
      ctx.lineWidth = 0.75;
      const stepEvery = model.nSlats > 160 ? 2 : 1;
      for (let i = 0; i < model.nSlats; i += stepEvery) {
        const xLocal =
          model.xOffset + i * model.pitch + params.slatThick * 0.5 - halfWallW;
        const lx = xLocal * layout.scale;
        ctx.beginPath();
        ctx.moveTo(lx, -halfPxH);
        ctx.lineTo(lx, halfPxH);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Crisp panel crop rectangle border
    ctx.strokeStyle = panelHighlighted ? '#B45309' : '#18181B';
    ctx.lineWidth = isTransformActive ? 3 : panelHighlighted ? 2.6 : 2.25;
    ctx.strokeRect(-halfPxW, -halfPxH, layout.panelPxW, layout.panelPxH);

    // Subtle crosshair at panel center while panning, rotating, or in Move Panel mode
    if (isTransformActive || interactionMode === 'panel') {
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.75)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(10, 0);
      ctx.moveTo(0, -10);
      ctx.lineTo(0, 10);
      ctx.stroke();
    }

    // Inner amber corner ticks on panel crop boundary
    const tick = Math.min(18, layout.panelPxW * 0.08, layout.panelPxH * 0.1);
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 2.5;
    const corners: [number, number, number, number][] = [
      [-halfPxW, -halfPxH, 1, 1],
      [halfPxW, -halfPxH, -1, 1],
      [-halfPxW, halfPxH, 1, -1],
      [halfPxW, halfPxH, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * tick, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * tick);
      ctx.stroke();
    }

    // Interactive rotation handle stem + knob on top-center edge (hidden in Add Point mode)
    if (interactionMode !== 'add') {
      const knobY = -halfPxH - layout.rotStemPx;
      const knobR = isRotatingPanel ? 8.5 : isHoveringRotate ? 7.5 : 6.5;

      ctx.strokeStyle =
        isRotatingPanel || isHoveringRotate || hasPanelRotation
          ? '#B45309'
          : '#52525B';
      ctx.lineWidth = isRotatingPanel || isHoveringRotate ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -halfPxH);
      ctx.lineTo(0, knobY + knobR - 0.5);
      ctx.stroke();

      if (isRotatingPanel || isHoveringRotate) {
        ctx.beginPath();
        ctx.arc(0, knobY, knobR + 4.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(180, 83, 9, 0.18)';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(0, knobY, knobR, 0, Math.PI * 2);
      ctx.fillStyle =
        isRotatingPanel || isHoveringRotate ? '#B45309' : '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle =
        isRotatingPanel || isHoveringRotate || hasPanelRotation
          ? '#B45309'
          : '#18181B';
      ctx.stroke();

      // Tiny inner rotation dot / pip for clarity
      ctx.beginPath();
      ctx.arc(0, knobY, 2, 0, Math.PI * 2);
      ctx.fillStyle =
        isRotatingPanel || isHoveringRotate
          ? '#FFFFFF'
          : hasPanelRotation
            ? '#B45309'
            : '#18181B';
      ctx.fill();
    }

    ctx.restore();

    // Live angle badge next to rotation handle while actively rotating
    if (isRotatingPanel) {
      const badgeText = `${Math.round(params.panelRotationDeg)}°`;
      ctx.font = '600 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(badgeText).width;
      const bw = tw + 12;
      const bh = 20;
      const bx = Math.max(8, Math.min(cw - bw - 8, layout.rotHandleSx - bw * 0.5));
      const by = Math.max(8, Math.min(ch - bh - 8, layout.rotHandleSy - 32));
      ctx.fillStyle = '#18181B';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 4);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + bw * 0.5, by + bh * 0.5 + 0.5);
    }

    // Lake & Panel dimension annotations
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#52525B';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      `Lake Area: ${Math.round(params.areaW)} × ${Math.round(params.areaH)} mm`,
      layout.centerX,
      layout.lakeTop - 10
    );

    const hasPanelOffset =
      Math.abs(params.panelOffsetX) >= 1 || Math.abs(params.panelOffsetY) >= 1;
    const offsetLabel = hasPanelOffset
      ? ` · Offset (${params.panelOffsetX >= 0 ? '+' : ''}${Math.round(params.panelOffsetX)}, ${params.panelOffsetY >= 0 ? '+' : ''}${Math.round(params.panelOffsetY)})`
      : '';
    const rotLabel = hasPanelRotation
      ? ` · Rot ${Math.round(params.panelRotationDeg)}°`
      : '';
    const bbHalfH =
      (Math.abs(layout.cosA) * layout.panelPxH +
        Math.abs(layout.sinA) * layout.panelPxW) *
      0.5;
    const labelBottom = layout.panelCenterSy + bbHalfH;
    const placeLabelInside =
      labelBottom + 22 > layout.lakeTop + layout.lakePxH;
    ctx.fillStyle = '#18181B';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textBaseline = placeLabelInside ? 'bottom' : 'top';
    ctx.fillText(
      `Panel Crop: ${Math.round(params.wallW)} × ${Math.round(params.wallH)} mm (${model.nSlats} slats)${offsetLabel}${rotLabel}`,
      Math.max(140, Math.min(cw - 140, layout.panelCenterSx)),
      placeLabelInside
        ? Math.min(layout.lakeTop + layout.lakePxH - 8, labelBottom - 8)
        : labelBottom + 8
    );

    // Vertical left lake height label
    ctx.save();
    ctx.translate(layout.lakeLeft - 14, layout.centerY);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#52525B';
    ctx.fillText(`${Math.round(params.areaH)} mm`, 0, 0);
    ctx.restore();

    // Style-specific guide geometry around selected wave center
    if (selectedPoint) {
      const { sx, sy } = mmToScreen(selectedPoint.x, selectedPoint.y);
      const selStyle = resolveWavePointStyle(selectedPoint, params.attractorMode);
      const accent = getPointAccent(selectedPoint, selStyle);
      const falloffPx = selectedPoint.falloff * layout.scale;
      const wlPx = selectedPoint.wavelength * layout.scale;
      const angRad = ((selectedPoint.angleDeg ?? 0) * Math.PI) / 180.0;

      ctx.save();
      ctx.beginPath();
      ctx.rect(layout.lakeLeft, layout.lakeTop, layout.lakePxW, layout.lakePxH);
      ctx.clip();

      // Common outer falloff boundary
      ctx.strokeStyle = 'rgba(24, 24, 27, 0.34)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.arc(sx, sy, falloffPx, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(accent, 0.78);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);

      if (selStyle === 'ripple') {
        // Wavelength ring
        ctx.beginPath();
        ctx.arc(sx, sy, wlPx, 0, Math.PI * 2);
        ctx.stroke();
      } else if (selStyle === 'vortex') {
        // Two-arm dashed spiral preview
        const maxR = Math.min(falloffPx, Math.max(wlPx * 1.4, 18));
        for (let arm = 0; arm < 2; arm++) {
          ctx.beginPath();
          const steps = 64;
          for (let k = 0; k <= steps; k++) {
            const frac = k / steps;
            const r = frac * maxR;
            const theta =
              (2 * Math.PI * r) / Math.max(20, wlPx) +
              arm * Math.PI +
              selectedPoint.phase * Math.PI;
            const px = sx + Math.cos(theta) * r;
            const py = sy - Math.sin(theta) * r;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      } else if (selStyle === 'linear') {
        // Directional wave axis + perpendicular crest lines
        const bandR = selectedPoint.falloff * 0.55 * layout.scale;
        const ux = Math.cos(angRad);
        const uy = -Math.sin(angRad); // canvas +Y is down
        const vx = -uy;
        const vy = ux;
        ctx.beginPath();
        ctx.arc(sx, sy, bandR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(sx - ux * bandR, sy - uy * bandR);
        ctx.lineTo(sx + ux * bandR, sy + uy * bandR);
        ctx.stroke();
        ctx.setLineDash([4, 3]);
        const crestSpan = Math.min(bandR * 0.65, 90);
        for (let m = -1; m <= 1; m++) {
          const offset = m * Math.min(wlPx * 0.5, bandR * 0.6);
          const cx = sx + ux * offset;
          const cy = sy + uy * offset;
          ctx.beginPath();
          ctx.moveTo(cx - vx * crestSpan, cy - vy * crestSpan);
          ctx.lineTo(cx + vx * crestSpan, cy + vy * crestSpan);
          ctx.stroke();
        }
      } else if (selStyle === 'crater') {
        // Rim crest radius r0 & inner basin radius
        const r0Px = Math.max(120, selectedPoint.wavelength * 0.7) * layout.scale;
        ctx.beginPath();
        ctx.arc(sx, sy, r0Px, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = hexToRgba(accent, 0.45);
        ctx.beginPath();
        ctx.arc(sx, sy, r0Px * 0.58, 0, Math.PI * 2);
        ctx.stroke();
      } else if (selStyle === 'flutes') {
        // Six radial flute spokes rotated by angleDeg + phase
        const spokeLen = Math.min(falloffPx * 0.88, 220);
        for (let k = 0; k < 6; k++) {
          const a = angRad - (selectedPoint.phase * 2 * Math.PI) / 6 + (k * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(sx + Math.cos(a) * 16, sy - Math.sin(a) * 16);
          ctx.lineTo(sx + Math.cos(a) * spokeLen, sy - Math.sin(a) * spokeLen);
          ctx.stroke();
        }
      } else if (selStyle === 'dune') {
        // Envelope ring + 3 flowing S-curve dune crest lines oriented by angleDeg
        const envR = selectedPoint.falloff * 0.6 * layout.scale;
        ctx.beginPath();
        ctx.arc(sx, sy, envR, 0, Math.PI * 2);
        ctx.stroke();

        const ux = Math.cos(angRad);
        const uy = -Math.sin(angRad);
        const vx = -uy;
        const vy = ux;
        const crestLen = Math.min(envR * 0.9, 140);
        const driftAmp = Math.min(wlPx * 0.24, 32);
        ctx.setLineDash([6, 4]);
        for (let m = -1; m <= 1; m++) {
          const baseOff = m * Math.min(wlPx * 0.45, envR * 0.48);
          ctx.beginPath();
          const steps = 28;
          for (let k = 0; k <= steps; k++) {
            const t = (k / steps) * 2 - 1;
            const along = t * crestLen;
            const sway = baseOff - Math.sin(t * Math.PI) * driftAmp;
            const px = sx + vx * along + ux * sway;
            const py = sy + vy * along + uy * sway;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      } else {
        // Gaussian attractor sigma (0.55 * radius)
        ctx.beginPath();
        ctx.arc(sx, sy, selectedPoint.falloff * 0.55 * layout.scale, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    // Draw wave center markers
    params.wavePoints.forEach((wp, idx) => {
      const { sx, sy } = mmToScreen(wp.x, wp.y);
      const isSelected = wp.id === selectedId;
      const isHovered = wp.id === hoveredId;
      const ptStyle = resolveWavePointStyle(wp, params.attractorMode);
      const accent = getPointAccent(wp, ptStyle);
      const r = isSelected ? 13 : isHovered ? 12 : 10.5;

      // Subtle outer halo
      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = isSelected
          ? hexToRgba(accent, 0.22)
          : 'rgba(24, 24, 27, 0.14)';
        ctx.fill();
      }

      // Marker circle (selected filled with style accent; unselected dark with subtle style ring)
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = isSelected
        ? accent
        : ptStyle === 'gauss' && wp.intensity < 0
          ? '#334155'
          : '#18181B';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isSelected
        ? '#FFFFFF'
        : ptStyle !== params.attractorMode
          ? accent
          : '#FFFFFF';
      ctx.stroke();

      // Index number
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), sx, sy + 0.5);
    });
  }, [
    stageSize,
    layout,
    params,
    model,
    selectedPoint,
    selectedId,
    hoveredId,
    isHoveringPanel,
    isDraggingPanel,
    isHoveringRotate,
    isRotatingPanel,
    interactionMode,
    showContours,
    showSlatGrid,
    mmToScreen,
  ]);

  const findPointAtScreen = (clientX: number, clientY: number): WaveSource | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    let closest: WaveSource | null = null;
    let bestDist = 20;
    for (const wp of params.wavePoints) {
      const { sx, sy } = mmToScreen(wp.x, wp.y);
      const d = Math.hypot(px - sx, py - sy);
      if (d <= bestDist) {
        bestDist = d;
        closest = wp;
      }
    }
    return closest;
  };

  const clampToLake = (x: number, y: number) => ({
    x: Math.round(Math.max(-params.areaW * 0.5, Math.min(params.areaW * 0.5, x))),
    y: Math.round(Math.max(-params.areaH * 0.5, Math.min(params.areaH * 0.5, y))),
  });

  const addWavePointAt = (xMm: number, yMm: number) => {
    const clamped = clampToLake(xMm, yMm);
    const next: WaveSource = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: clamped.x,
      y: clamped.y,
      intensity: 1.6,
      wavelength: 950,
      falloff: 2600,
      phase: 0.0,
      style: params.attractorMode,
      angleDeg: 0,
    };
    onChangeParams({ wavePoints: [...params.wavePoints, next] });
    setSelectedId(next.id);
    setInteractionMode('drag');
  };

  const updateWavePoint = (id: string, patch: Partial<WaveSource>) => {
    onChangeParams({
      wavePoints: params.wavePoints.map((wp) =>
        wp.id === id ? { ...wp, ...patch } : wp
      ),
    });
  };

  const removeWavePoint = (id: string) => {
    const remaining = params.wavePoints.filter((wp) => wp.id !== id);
    onChangeParams({ wavePoints: remaining });
    if (selectedId === id) {
      setSelectedId(remaining[0]?.id ?? null);
    }
  };

  const duplicateWavePoint = (wp: WaveSource) => {
    const offset = clampToLake(wp.x + 450, wp.y - 300);
    const copy: WaveSource = {
      ...wp,
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: offset.x,
      y: offset.y,
    };
    onChangeParams({ wavePoints: [...params.wavePoints, copy] });
    setSelectedId(copy.id);
  };

  const findRotateHandleAtScreen = (clientX: number, clientY: number): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    return Math.hypot(px - layout.rotHandleSx, py - layout.rotHandleSy) <= 15;
  };

  const isPointInPanel = (xMm: number, yMm: number) => {
    const dx = xMm - params.panelOffsetX;
    const dy = yMm - params.panelOffsetY;
    const lx = dx * layout.cosA + dy * layout.sinA;
    const ly = -dx * layout.sinA + dy * layout.cosA;
    return Math.abs(lx) <= params.wallW * 0.5 && Math.abs(ly) <= params.wallH * 0.5;
  };

  const canPanPanel = params.areaW > params.wallW || params.areaH > params.wallH;

  const clampPanelOffset = (ox: number, oy: number) => {
    const maxOffX = Math.max(0, (params.areaW - params.wallW) * 0.5);
    const maxOffY = Math.max(0, (params.areaH - params.wallH) * 0.5);
    return {
      panelOffsetX: Math.round(Math.max(-maxOffX, Math.min(maxOffX, ox))),
      panelOffsetY: Math.round(Math.max(-maxOffY, Math.min(maxOffY, oy))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const mm = screenToMm(e.clientX, e.clientY);
    const insideLake =
      Math.abs(mm.x) <= params.areaW * 0.5 &&
      Math.abs(mm.y) <= params.areaH * 0.5;

    if (interactionMode === 'add') {
      if (insideLake) {
        addWavePointAt(mm.x, mm.y);
      }
      return;
    }

    if (interactionMode === 'panel') {
      if (findRotateHandleAtScreen(e.clientX, e.clientY)) {
        dragStateRef.current = { type: 'rotate' };
        setIsRotatingPanel(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (insideLake && canPanPanel) {
        dragStateRef.current = {
          type: 'panel',
          startMouseX: mm.x,
          startMouseY: mm.y,
          startOffsetX: params.panelOffsetX,
          startOffsetY: params.panelOffsetY,
        };
        setIsDraggingPanel(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }

    // Select / Move mode: prioritize wave point markers, then rotation handle, then panel pan
    const hit = findPointAtScreen(e.clientX, e.clientY);
    if (hit) {
      setSelectedId(hit.id);
      dragStateRef.current = { type: 'point', id: hit.id };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (findRotateHandleAtScreen(e.clientX, e.clientY)) {
      dragStateRef.current = { type: 'rotate' };
      setIsRotatingPanel(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (canPanPanel && isPointInPanel(mm.x, mm.y)) {
      dragStateRef.current = {
        type: 'panel',
        startMouseX: mm.x,
        startMouseY: mm.y,
        startOffsetX: params.panelOffsetX,
        startOffsetY: params.panelOffsetY,
      };
      setIsDraggingPanel(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mm = screenToMm(e.clientX, e.clientY);
    const insideLake =
      Math.abs(mm.x) <= params.areaW * 0.5 &&
      Math.abs(mm.y) <= params.areaH * 0.5;
    setCursorCoords(insideLake ? { x: Math.round(mm.x), y: Math.round(mm.y) } : null);

    const drag = dragStateRef.current;
    if (drag) {
      if (drag.type === 'point') {
        const clamped = clampToLake(mm.x, mm.y);
        updateWavePoint(drag.id, clamped);
      } else if (drag.type === 'rotate') {
        const dx = mm.x - params.panelOffsetX;
        const dy = mm.y - params.panelOffsetY;
        if (Math.hypot(dx, dy) > 10) {
          let deg = (Math.atan2(dy, dx) * 180) / Math.PI - 90;
          while (deg > 180) deg -= 360;
          while (deg < -180) deg += 360;
          deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
          deg = Math.max(-180, Math.min(180, deg));
          if (Object.is(deg, -0)) deg = 0;
          onChangeParams({ panelRotationDeg: deg });
        }
      } else {
        const dx = mm.x - drag.startMouseX;
        const dy = mm.y - drag.startMouseY;
        onChangeParams(clampPanelOffset(drag.startOffsetX + dx, drag.startOffsetY + dy));
      }
      return;
    }

    const hit = interactionMode === 'panel' ? null : findPointAtScreen(e.clientX, e.clientY);
    setHoveredId(hit?.id ?? null);
    const onRotate =
      !hit && interactionMode !== 'add' && findRotateHandleAtScreen(e.clientX, e.clientY);
    setIsHoveringRotate(onRotate);
    setIsHoveringPanel(!onRotate && canPanPanel && isPointInPanel(mm.x, mm.y));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      setIsDraggingPanel(false);
      setIsRotatingPanel(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (interactionMode === 'panel') return;
    if (findRotateHandleAtScreen(e.clientX, e.clientY)) return;
    const hit = findPointAtScreen(e.clientX, e.clientY);
    if (hit) return;
    const mm = screenToMm(e.clientX, e.clientY);
    if (
      Math.abs(mm.x) <= params.areaW * 0.5 &&
      Math.abs(mm.y) <= params.areaH * 0.5
    ) {
      addWavePointAt(mm.x, mm.y);
    }
  };

  const canvasCursorClass = dragStateRef.current
    ? 'cursor-grabbing'
    : hoveredId || isHoveringRotate
      ? 'cursor-grab'
      : interactionMode === 'add'
        ? 'cursor-crosshair'
        : interactionMode === 'panel'
          ? canPanPanel
            ? 'cursor-grab'
            : 'cursor-default'
          : isHoveringPanel && canPanPanel
            ? 'cursor-move'
            : 'cursor-default';

  const hasWaveSignal =
    (params.wavePoints.length > 0 || params.baseWaveStrength > 1e-6) &&
    model.rawMaxInPanel - model.rawMinInPanel >= 1e-6;

  const activeWaveStyle =
    WAVE_STYLE_DEFINITIONS.find((s) => s.id === params.waveStyle) ??
    WAVE_STYLE_DEFINITIONS[0];

  const maxOffX = Math.max(0, Math.round((params.areaW - params.wallW) * 0.5));
  const maxOffY = Math.max(0, Math.round((params.areaH - params.wallH) * 0.5));
  const hasPanelOffset =
    Math.abs(params.panelOffsetX) >= 1 || Math.abs(params.panelOffsetY) >= 1;
  const hasPanelRotation = Math.abs(params.panelRotationDeg) >= 0.5;

  return (
    <div className="h-full w-full flex bg-[#F4F4F1] text-zinc-900 overflow-hidden">
      {/* Main Lake Ripple Canvas Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-5 py-2.5 bg-white border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-0.5 bg-zinc-100 rounded-md">
              <button
                type="button"
                onClick={() => setInteractionMode('drag')}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  interactionMode === 'drag'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" />
                Select / Move
              </button>
              <button
                type="button"
                onClick={() => setInteractionMode('panel')}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  interactionMode === 'panel'
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                Move Panel
              </button>
              <button
                type="button"
                onClick={() => setInteractionMode('add')}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  interactionMode === 'add'
                    ? 'bg-amber-700 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Wave Point
              </button>
            </div>

            <div className="hidden lg:flex items-center gap-1 p-0.5 bg-zinc-100 rounded-md">
              <button
                type="button"
                onClick={() => setShowContours((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showContours
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Contours
              </button>
              <button
                type="button"
                onClick={() => setShowSlatGrid((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showSlatGrid
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Slat Lines
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-zinc-600">
            {cursorCoords && (
              <span className="hidden sm:inline text-zinc-500">
                X {cursorCoords.x} · Y {cursorCoords.y} mm
              </span>
            )}
            <span className="text-zinc-900 font-semibold">
              {hasWaveSignal
                ? `Panel ${params.minDepth.toFixed(0)}–${params.maxDepth.toFixed(0)} mm`
                : `Flat ${((params.minDepth + params.maxDepth) * 0.5).toFixed(0)} mm`}
            </span>
          </div>
        </div>

        {/* Interactive Canvas Stage */}
        <div
          ref={stageRef}
          className="relative flex-1 min-h-0 overflow-hidden bg-[#EEEDE9]"
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              setHoveredId(null);
              setIsHoveringPanel(false);
              setIsHoveringRotate(false);
              setCursorCoords(null);
            }}
            onDoubleClick={handleDoubleClick}
            className={`w-full h-full block touch-none ${canvasCursorClass}`}
          />

          {params.wavePoints.length === 0 && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2">
              <div className="bg-white/95 border border-zinc-200 rounded-md px-4 py-1.5 text-center shadow-xs">
                <p className="text-[11px] text-zinc-700 whitespace-nowrap">
                  {params.baseWaveStrength > 1e-6
                    ? `Pure ${activeWaveStyle.shortName} · Double-click lake to add an attractor point`
                    : 'No wave centers placed · Double-click inside the lake to add a point'}
                </p>
              </div>
            </div>
          )}

          {/* Elevation Legend Strip */}
          <div className="pointer-events-none absolute bottom-3 left-4 flex items-center gap-2 text-[10px] font-mono tabular-nums text-zinc-600">
            <span>{Math.round(params.minDepth)} mm</span>
            <div
              className="w-28 h-2.5 rounded-xs border border-black/15"
              style={{
                background:
                  'linear-gradient(90deg, rgb(38,52,70) 0%, rgb(82,98,116) 35%, rgb(208,192,166) 68%, rgb(248,222,168) 100%)',
              }}
            />
            <span>{Math.round(params.maxDepth)} mm</span>
          </div>
          <div className="pointer-events-none absolute bottom-3 right-4 text-[11px] text-zinc-500">
            Drag top handle to rotate (Shift snaps 15°) · Drag panel to pan · Drag markers to move
          </div>
        </div>
      </div>

      {/* Right Parameter & Wave Source Inspector */}
      <aside className="w-80 shrink-0 border-l border-zinc-200 bg-white flex flex-col overflow-hidden">
        {/* Header + Save / Load Controls */}
        <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2 shrink-0">
          <h2 className="text-sm font-semibold text-zinc-900">Wave Field</h2>
          <PresetControls
            params={params}
            savedPresets={savedPresets}
            onSavePreset={onSavePreset}
            onLoadPreset={onLoadPreset}
            onDeletePreset={onDeletePreset}
            onImportParams={onImportParams}
            onSaveSculptedPreset={onSaveSculptedPreset}
            placement="down"
            align="right"
          />
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
          {/* Active Wave Style & Mode */}
          <section className="px-4 py-3 flex flex-col gap-2.5 bg-zinc-50/70">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Style 0{activeWaveStyle.index}
                </div>
                <div className="text-xs font-semibold text-zinc-900 truncate">
                  {activeWaveStyle.name}
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenWaveStyle}
                className="px-2 py-1 text-[11px] font-medium text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition-colors whitespace-nowrap shrink-0"
              >
                Change
              </button>
            </div>

            <FieldSlider
              label="Base Pattern Weight"
              value={Math.round(params.baseWaveStrength * 100)}
              min={0}
              max={150}
              step={5}
              unit="%"
              onChange={(pct) => onChangeParams({ baseWaveStrength: pct / 100 })}
            />

            <FieldSlider
              label="Wave Density"
              value={params.waveDensity}
              min={0.3}
              max={3.0}
              step={0.05}
              decimals={2}
              unit="×"
              onChange={(waveDensity) => onChangeParams({ waveDensity })}
            />

            <div className="flex items-center gap-1 p-0.5 bg-zinc-200/70 rounded-md">
              <button
                type="button"
                onClick={() => onChangeParams({ attractorMode: 'gauss' })}
                className={`flex-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  params.attractorMode === 'gauss'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Gaussian Peaks
              </button>
              <button
                type="button"
                onClick={() => onChangeParams({ attractorMode: 'ripple' })}
                className={`flex-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  params.attractorMode === 'ripple'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Ripple Rings
              </button>
            </div>
          </section>

          {/* Lake Area & Panel Size */}
          <section className="px-4 py-3.5 flex flex-col gap-3">
            <div className="text-xs font-semibold text-zinc-900">
              Lake Area & Panel Bounds
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              <FieldSlider
                label="Area Width"
                value={params.areaW}
                min={params.wallW}
                max={20000}
                step={100}
                unit="mm"
                onChange={(areaW) => onChangeParams({ areaW })}
              />
              <FieldSlider
                label="Area Height"
                value={params.areaH}
                min={params.wallH}
                max={14000}
                step={100}
                unit="mm"
                onChange={(areaH) => onChangeParams({ areaH })}
              />
              <FieldSlider
                label="Panel Width"
                value={params.wallW}
                min={800}
                max={10000}
                step={50}
                unit="mm"
                onChange={(wallW) =>
                  onChangeParams({
                    wallW,
                    areaW: Math.max(params.areaW, wallW),
                  })
                }
              />
              <FieldSlider
                label="Panel Height"
                value={params.wallH}
                min={800}
                max={5000}
                step={50}
                unit="mm"
                onChange={(wallH) =>
                  onChangeParams({
                    wallH,
                    areaH: Math.max(params.areaH, wallH),
                  })
                }
              />
              <div className="col-span-2 flex items-center justify-between pt-1.5 mt-0.5 border-t border-zinc-100">
                <span className="text-[11px] font-medium text-zinc-600">
                  Panel Crop Transform
                </span>
                {(hasPanelOffset || hasPanelRotation) && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeParams({
                        panelOffsetX: 0,
                        panelOffsetY: 0,
                        panelRotationDeg: 0,
                      })
                    }
                    className="text-[11px] font-medium text-amber-800 hover:text-amber-950 hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              {canPanPanel && (
                <>
                  <FieldSlider
                    label="Panel X"
                    value={params.panelOffsetX}
                    min={-maxOffX}
                    max={maxOffX}
                    step={25}
                    unit="mm"
                    onChange={(panelOffsetX) =>
                      onChangeParams({ panelOffsetX })
                    }
                  />
                  <FieldSlider
                    label="Panel Y"
                    value={params.panelOffsetY}
                    min={-maxOffY}
                    max={maxOffY}
                    step={25}
                    unit="mm"
                    onChange={(panelOffsetY) =>
                      onChangeParams({ panelOffsetY })
                    }
                  />
                </>
              )}
              <div className="col-span-2">
                <FieldSlider
                  label="Panel Angle"
                  value={params.panelRotationDeg}
                  min={-180}
                  max={180}
                  step={1}
                  unit="°"
                  onChange={(panelRotationDeg) =>
                    onChangeParams({ panelRotationDeg })
                  }
                />
              </div>
              <FieldSlider
                label="Min Depth"
                value={params.minDepth}
                min={25}
                max={Math.max(30, params.maxDepth - 20)}
                step={5}
                unit="mm"
                onChange={(minDepth) => onChangeParams({ minDepth })}
              />
              <FieldSlider
                label="Max Depth"
                value={params.maxDepth}
                min={Math.min(480, params.minDepth + 20)}
                max={500}
                step={5}
                unit="mm"
                onChange={(maxDepth) => onChangeParams({ maxDepth })}
              />
              {(params.attractorMode === 'ripple' ||
                params.wavePoints.some(
                  (wp) =>
                    resolveWavePointStyle(wp, params.attractorMode) === 'ripple'
                )) && (
                <div className="col-span-2 pt-1">
                  <FieldSlider
                    label="Ridge / Pinch Sharpness"
                    value={Math.round(params.ridgeSharpness * 100)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    onChange={(pct) =>
                      onChangeParams({ ridgeSharpness: pct / 100 })
                    }
                  />
                  <div className="flex justify-between text-[10px] text-zinc-400 mt-0.5">
                    <span>Smooth ripples</span>
                    <span>Pinched crests</span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Wave Center Points List */}
          <section className="px-4 py-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 whitespace-nowrap">
                Centers ({params.wavePoints.length})
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onSaveSculptedPreset}
                  title="Save and load the 4-point sculpted ribbon layout"
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition-colors whitespace-nowrap"
                >
                  <Save className="w-3 h-3" />
                  4-Pt Preset
                </button>
                <button
                  type="button"
                  onClick={() => addWavePointAt(0, 0)}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeParams({
                      wavePoints: DEFAULT_WAVE_POINTS.map((wp) => ({ ...wp })),
                    });
                    setSelectedId(DEFAULT_WAVE_POINTS[0].id);
                  }}
                  title="Restore default wave points"
                  className="p-1 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                {params.wavePoints.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeParams({ wavePoints: [] });
                      setSelectedId(null);
                    }}
                    title="Clear all center points"
                    className="px-1.5 py-1 text-[11px] font-medium text-zinc-500 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {params.wavePoints.length > 0 && (
              <div className="max-h-36 overflow-y-auto flex flex-col gap-1">
                {params.wavePoints.map((wp, idx) => {
                  const isActive = wp.id === selectedId;
                  const ptStyle = resolveWavePointStyle(wp, params.attractorMode);
                  const ptDef = WAVE_POINT_STYLE_DEFINITIONS.find(
                    (d) => d.id === ptStyle
                  );
                  const accent = getPointAccent(wp, ptStyle);
                  return (
                    <div
                      key={wp.id}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border transition-colors ${
                        isActive
                          ? 'bg-zinc-50 shadow-xs'
                          : 'border-zinc-200 bg-white hover:bg-zinc-50'
                      }`}
                      style={isActive ? { borderColor: accent } : undefined}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(wp.id)}
                        className="flex-1 flex items-center gap-2 text-left min-w-0"
                      >
                        <span
                          className="w-5 h-5 rounded-full text-[10px] font-mono font-semibold flex items-center justify-center shrink-0 text-white"
                          style={{
                            backgroundColor: isActive
                              ? accent
                              : ptStyle === 'gauss' && wp.intensity < 0
                                ? '#334155'
                                : '#18181B',
                          }}
                        >
                          {idx + 1}
                        </span>
                        <div className="flex flex-col min-w-0">
                          <span className="text-[11px] font-medium text-zinc-800 leading-tight truncate">
                            {ptDef?.shortLabel ?? 'Point'} ·{' '}
                            <span className="font-mono tabular-nums text-zinc-600">
                              {ptStyle !== 'ripple' && ptStyle !== 'linear' && wp.intensity > 0
                                ? '+'
                                : ''}
                              {wp.intensity.toFixed(1)}×
                            </span>
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-zinc-400 leading-tight truncate">
                            ({Math.round(wp.x)}, {Math.round(wp.y)}) mm
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeWavePoint(wp.id)}
                        aria-label={`Remove wave point ${idx + 1}`}
                        className="p-1 text-zinc-400 hover:text-red-600 rounded transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Selected Wave Source Properties */}
          <section className="px-4 py-3.5 flex flex-col gap-3">
            {selectedPoint ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900">
                    Point {params.wavePoints.findIndex((p) => p.id === selectedPoint.id) + 1} Settings
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => duplicateWavePoint(selectedPoint)}
                      title="Duplicate wave point"
                      className="p-1 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWavePoint(selectedPoint.id)}
                      title="Remove wave point"
                      className="p-1 text-zinc-500 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                  <FieldSlider
                    label="X Position"
                    value={selectedPoint.x}
                    min={-Math.round(params.areaW * 0.5)}
                    max={Math.round(params.areaW * 0.5)}
                    step={25}
                    unit="mm"
                    onChange={(x) => updateWavePoint(selectedPoint.id, { x })}
                  />
                  <FieldSlider
                    label="Y Position"
                    value={selectedPoint.y}
                    min={-Math.round(params.areaH * 0.5)}
                    max={Math.round(params.areaH * 0.5)}
                    step={25}
                    unit="mm"
                    onChange={(y) => updateWavePoint(selectedPoint.id, { y })}
                  />
                </div>

                {(() => {
                  const selStyle = resolveWavePointStyle(
                    selectedPoint,
                    params.attractorMode
                  );
                  const selDef = WAVE_POINT_STYLE_DEFINITIONS.find(
                    (d) => d.id === selStyle
                  );
                  return (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-zinc-600">
                            Point Style
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400 truncate">
                            {selDef?.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {WAVE_POINT_STYLE_DEFINITIONS.map((def) => {
                            const active = selStyle === def.id;
                            return (
                              <button
                                key={def.id}
                                type="button"
                                onClick={() => {
                                  const patch: Partial<WaveSource> = {
                                    style: def.id,
                                  };
                                  if (
                                    (def.id === 'ripple' ||
                                      def.id === 'linear') &&
                                    selectedPoint.intensity < 0
                                  ) {
                                    patch.intensity = Math.abs(
                                      selectedPoint.intensity
                                    );
                                  }
                                  updateWavePoint(selectedPoint.id, patch);
                                }}
                                title={def.description}
                                className={`flex-auto px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap text-center ${
                                  active
                                    ? 'text-white shadow-xs'
                                    : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50 hover:border-zinc-300'
                                }`}
                                style={
                                  active
                                    ? {
                                        backgroundColor: def.accent,
                                        borderColor: def.accent,
                                      }
                                    : undefined
                                }
                              >
                                {def.shortLabel}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[10px] text-zinc-500 leading-snug">
                          {selDef?.description}
                        </p>
                      </div>

                      {selStyle === 'gauss' && (
                        <>
                          <FieldSlider
                            label="Strength (Peak + / Valley −)"
                            value={selectedPoint.intensity}
                            min={-3}
                            max={3}
                            step={0.05}
                            decimals={2}
                            unit="×"
                            onChange={(intensity) =>
                              updateWavePoint(selectedPoint.id, { intensity })
                            }
                          />
                          <FieldSlider
                            label="Attractor Radius"
                            value={selectedPoint.falloff}
                            min={250}
                            max={10000}
                            step={50}
                            unit="mm"
                            onChange={(falloff) =>
                              updateWavePoint(selectedPoint.id, { falloff })
                            }
                          />
                        </>
                      )}

                      {selStyle === 'ripple' && (
                        <>
                          <FieldSlider
                            label="Intensity (Wave Strength)"
                            value={selectedPoint.intensity}
                            min={0}
                            max={5}
                            step={0.05}
                            decimals={2}
                            unit="×"
                            onChange={(intensity) =>
                              updateWavePoint(selectedPoint.id, { intensity })
                            }
                          />
                          <FieldSlider
                            label="Wavelength"
                            value={selectedPoint.wavelength}
                            min={150}
                            max={3500}
                            step={10}
                            unit="mm"
                            onChange={(wavelength) =>
                              updateWavePoint(selectedPoint.id, { wavelength })
                            }
                          />
                          <FieldSlider
                            label="Falloff Radius"
                            value={selectedPoint.falloff}
                            min={250}
                            max={10000}
                            step={50}
                            unit="mm"
                            onChange={(falloff) =>
                              updateWavePoint(selectedPoint.id, { falloff })
                            }
                          />
                          <FieldSlider
                            label="Phase Offset"
                            value={selectedPoint.phase}
                            min={0}
                            max={1}
                            step={0.01}
                            decimals={2}
                            unit="cyc"
                            onChange={(phase) =>
                              updateWavePoint(selectedPoint.id, { phase })
                            }
                          />
                        </>
                      )}

                      {selStyle === 'vortex' && (
                        <>
                          <FieldSlider
                            label="Swirl Intensity (CW + / CCW −)"
                            value={selectedPoint.intensity}
                            min={-4}
                            max={4}
                            step={0.05}
                            decimals={2}
                            unit="×"
                            onChange={(intensity) =>
                              updateWavePoint(selectedPoint.id, { intensity })
                            }
                          />
                          <FieldSlider
                            label="Spiral Spacing"
                            value={selectedPoint.wavelength}
                            min={150}
                            max={3500}
                            step={10}
                            unit="mm"
                            onChange={(wavelength) =>
                              updateWavePoint(selectedPoint.id, { wavelength })
                            }
                          />
                          <FieldSlider
                            label="Falloff Radius"
                            value={selectedPoint.falloff}
                            min={250}
                            max={10000}
                            step={50}
                            unit="mm"
                            onChange={(falloff) =>
                              updateWavePoint(selectedPoint.id, { falloff })
                            }
                          />
                          <FieldSlider
                            label="Spiral Twist / Phase"
                            value={selectedPoint.phase}
                            min={0}
                            max={1}
                            step={0.01}
                            decimals={2}
                            unit="cyc"
                            onChange={(phase) =>
                              updateWavePoint(selectedPoint.id, { phase })
                            }
                          />
                        </>
                      )}

                      {selStyle === 'linear' && (
                        <>
                          <FieldSlider
                            label="Intensity (Wave Strength)"
                            value={selectedPoint.intensity}
                            min={0}
                            max={5}
                            step={0.05}
                            decimals={2}
                            unit="×"
                            onChange={(intensity) =>
                              updateWavePoint(selectedPoint.id, { intensity })
                            }
                          />
                          <FieldSlider
                            label="Wave Angle"
                            value={selectedPoint.angleDeg ?? 0}
                            min={-180}
                            max={180}
                            step={1}
                            unit="°"
                            onChange={(angleDeg) =>
                              updateWavePoint(selectedPoint.id, { angleDeg })
                            }
                          />
                          <FieldSlider
                            label="Wavelength"
                            value={selectedPoint.wavelength}
                            min={150}
                            max={3500}
                            step={10}
                            unit="mm"
                            onChange={(wavelength) =>
                              updateWavePoint(selectedPoint.id, { wavelength })
                            }
                          />
                          <FieldSlider
                            label="Envelope Radius"
                            value={selectedPoint.falloff}
                            min={250}
                            max={10000}
                            step={50}
                            unit="mm"
                            onChange={(falloff) =>
                              updateWavePoint(selectedPoint.id, { falloff })
                            }
                          />
                          <FieldSlider
                            label="Phase Offset"
                            value={selectedPoint.phase}
                            min={0}
                            max={1}
                            step={0.01}
                            decimals={2}
                            unit="cyc"
                            onChange={(phase) =>
                              updateWavePoint(selectedPoint.id, { phase })
                            }
                          />
                        </>
                      )}

                      {selStyle === 'crater' && (
                        <>
                          <FieldSlider
                            label="Strength (Rim + / Invert −)"
                            value={selectedPoint.intensity}
                            min={-3}
                            max={3}
                            step={0.05}
                            decimals={2}
                            unit="×"
                            onChange={(intensity) =>
                              updateWavePoint(selectedPoint.id, { intensity })
                            }
                          />
                          <FieldSlider
                            label="Rim Diameter"
                            value={selectedPoint.wavelength}
                            min={200}
                            max={3500}
                            step={10}
                            unit="mm"
                            onChange={(wavelength) =>
                              updateWavePoint(selectedPoint.id, { wavelength })
                            }
                          />
                          <FieldSlider
                            label="Rim Width / Softness"
                            value={selectedPoint.falloff}
                            min={250}
                            max={10000}
                            step={50}
                            unit="mm"
                            onChange={(falloff) =>
                              updateWavePoint(selectedPoint.id, { falloff })
                            }
                          />
                        </>
                      )}

                      {selStyle === 'flutes' && (
                        <>
                          <FieldSlider
                            label="Strength (Peak + / Invert −)"
                            value={selectedPoint.intensity}
                            min={-3}
                            max={3}
                            step={0.05}
                            decimals={2}
                            unit="×"
                            onChange={(intensity) =>
                              updateWavePoint(selectedPoint.id, { intensity })
                            }
                          />
                          <FieldSlider
                            label="Rotation Angle"
                            value={selectedPoint.angleDeg ?? 0}
                            min={-180}
                            max={180}
                            step={1}
                            unit="°"
                            onChange={(angleDeg) =>
                              updateWavePoint(selectedPoint.id, { angleDeg })
                            }
                          />
                          <FieldSlider
                            label="Rosette Radius"
                            value={selectedPoint.falloff}
                            min={250}
                            max={10000}
                            step={50}
                            unit="mm"
                            onChange={(falloff) =>
                              updateWavePoint(selectedPoint.id, { falloff })
                            }
                          />
                          <FieldSlider
                            label="Phase Offset"
                            value={selectedPoint.phase}
                            min={0}
                            max={1}
                            step={0.01}
                            decimals={2}
                            unit="cyc"
                            onChange={(phase) =>
                              updateWavePoint(selectedPoint.id, { phase })
                            }
                          />
                        </>
                      )}

                      {selStyle === 'dune' && (
                        <>
                          <FieldSlider
                            label="Strength (Dune + / Invert −)"
                            value={selectedPoint.intensity}
                            min={-3}
                            max={3}
                            step={0.05}
                            decimals={2}
                            unit="×"
                            onChange={(intensity) =>
                              updateWavePoint(selectedPoint.id, { intensity })
                            }
                          />
                          <FieldSlider
                            label="Flow Angle"
                            value={selectedPoint.angleDeg ?? 0}
                            min={-180}
                            max={180}
                            step={1}
                            unit="°"
                            onChange={(angleDeg) =>
                              updateWavePoint(selectedPoint.id, { angleDeg })
                            }
                          />
                          <FieldSlider
                            label="Dune Spacing"
                            value={selectedPoint.wavelength}
                            min={200}
                            max={3500}
                            step={10}
                            unit="mm"
                            onChange={(wavelength) =>
                              updateWavePoint(selectedPoint.id, { wavelength })
                            }
                          />
                          <FieldSlider
                            label="Envelope Radius"
                            value={selectedPoint.falloff}
                            min={250}
                            max={10000}
                            step={50}
                            unit="mm"
                            onChange={(falloff) =>
                              updateWavePoint(selectedPoint.id, { falloff })
                            }
                          />
                          <FieldSlider
                            label="Phase Offset"
                            value={selectedPoint.phase}
                            min={0}
                            max={1}
                            step={0.01}
                            decimals={2}
                            unit="cyc"
                            onChange={(phase) =>
                              updateWavePoint(selectedPoint.id, { phase })
                            }
                          />
                        </>
                      )}
                    </>
                  );
                })()}
              </>
            ) : (
              <p className="text-xs text-zinc-500 py-2">
                Select or add a wave center point to choose its style and tune its size, angle, intensity, and phase.
              </p>
            )}
          </section>
        </div>

        {/* Bottom CTA to jump straight to 3D Assembly */}
        <div className="p-4 border-t border-zinc-200 bg-zinc-50/70 shrink-0">
          <button
            type="button"
            onClick={onOpen3D}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap"
          >
            Inspect 3D Assembly
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </aside>
    </div>
  );
};
