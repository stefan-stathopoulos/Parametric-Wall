import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import {
  AttractorMode,
  WallModelData,
  WallParams,
  WAVE_STYLE_DEFINITIONS,
  WaveStyleDefinition,
} from '../cad/types';
import { evaluateWaveFieldAt } from '../cad/parametricEngine';

interface WaveStyleViewProps {
  params: WallParams;
  model: WallModelData;
  onSelectStyle: (style: WaveStyleDefinition) => void;
  onChangeParams: (patch: Partial<WallParams>) => void;
  onOpenWaveField: () => void;
}

/**
 * Same architectural elevation color ramp used in WaveFieldView:
 * valley (slate-blue) -> neutral warm sand -> crest (cream/amber).
 */
function sampleElevationColor(t: number): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.35) {
    const k = c / 0.35;
    return [
      Math.round(38 + (82 - 38) * k),
      Math.round(52 + (98 - 52) * k),
      Math.round(70 + (116 - 70) * k),
    ];
  }
  if (c < 0.68) {
    const k = (c - 0.35) / 0.33;
    return [
      Math.round(82 + (208 - 82) * k),
      Math.round(98 + (192 - 98) * k),
      Math.round(116 + (166 - 116) * k),
    ];
  }
  const k = (c - 0.68) / 0.32;
  return [
    Math.round(208 + (248 - 208) * k),
    Math.round(192 + (222 - 192) * k),
    Math.round(166 + (168 - 166) * k),
  ];
}

interface StylePreviewCanvasProps {
  styleDef: WaveStyleDefinition;
  params: WallParams;
  model: WallModelData;
  includeCenters: boolean;
  isSelected: boolean;
}

const StylePreviewCanvas: React.FC<StylePreviewCanvasProps> = ({
  styleDef,
  params,
  model,
  includeCenters,
  isSelected,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 360;
    const h = 172;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const halfW = params.wallW * 0.5;
    const halfH = params.wallH * 0.5;
    const activePoints = includeCenters ? params.wavePoints : [];
    const attractorMode: AttractorMode =
      isSelected ? params.attractorMode : styleDef.defaultAttractorMode;
    const baseStrength = includeCenters
      ? isSelected
        ? params.baseWaveStrength
        : 1.0
      : 1.0;

    // First pass: evaluate raw surface values across the panel bounds
    const values = new Float32Array(w * h);
    let minVal = Infinity;
    let maxVal = -Infinity;

    const offsetX = includeCenters ? params.panelOffsetX : 0;
    const offsetY = includeCenters ? params.panelOffsetY : 0;
    const rotRad = includeCenters ? (params.panelRotationDeg * Math.PI) / 180.0 : 0;
    const cosA = Math.cos(rotRad);
    const sinA = Math.sin(rotRad);

    for (let py = 0; py < h; py++) {
      const ly = halfH - ((py + 0.5) / h) * params.wallH;
      const rowOffset = py * w;
      for (let px = 0; px < w; px++) {
        const lx = -halfW + ((px + 0.5) / w) * params.wallW;
        const xMm = offsetX + lx * cosA - ly * sinA;
        const yMm = offsetY + lx * sinA + ly * cosA;
        const val = evaluateWaveFieldAt(xMm, yMm, activePoints, {
          waveStyle: styleDef.id,
          baseWaveStrength: baseStrength,
          waveDensity: params.waveDensity,
          attractorMode,
          wallW: params.wallW,
          wallH: params.wallH,
          ridgeSharpness: params.ridgeSharpness,
        });
        values[rowOffset + px] = val;
        if (val < minVal) minVal = val;
        if (val > maxVal) maxVal = val;
      }
    }

    const range = maxVal - minVal;
    const hasSignal = Number.isFinite(range) && range >= 1e-6;
    const imgData = ctx.createImageData(w, h);
    const data = imgData.data;
    const contourLevels = 10;

    for (let i = 0; i < w * h; i++) {
      const t = hasSignal ? (values[i] - minVal) / range : 0.5;
      let [r, g, b] = sampleElevationColor(t);

      if (hasSignal) {
        const band = (t * contourLevels) % 1;
        if (band < 0.055 || band > 0.945) {
          r = Math.round(r * 0.8);
          g = Math.round(g * 0.8);
          b = Math.round(b * 0.8);
        }
      }

      const idx = i * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }

    ctx.putImageData(imgData, 0, 0);

    // Subtle vertical slat grid lines
    const slatStep = Math.max(1, Math.round(model.nSlats / 42));
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.14)';
    ctx.lineWidth = 1;
    for (let s = 0; s < model.nSlats; s += slatStep) {
      const xCentered =
        model.xOffset + s * model.pitch + params.slatThick * 0.5 - halfW;
      const sx = ((xCentered + halfW) / params.wallW) * w;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }

    // Subtle hint on blank Style 00 pure preview
    if (styleDef.id === 'blank' && !includeCenters) {
      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(24, 24, 27, 0.58)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FLAT DATUM · POINTS ONLY', w * 0.5, h * 0.5);
    }

    // Subtle center point markers when previewing with active centers
    if (includeCenters && activePoints.length > 0) {
      activePoints.forEach((wp, idx) => {
        const dx = wp.x - offsetX;
        const dy = wp.y - offsetY;
        const lx = dx * cosA + dy * sinA;
        const ly = -dx * sinA + dy * cosA;
        const sx = ((lx + halfW) / params.wallW) * w;
        const sy = ((halfH - ly) / params.wallH) * h;
        if (sx < -10 || sx > w + 10 || sy < -10 || sy > h + 10) return;

        ctx.beginPath();
        ctx.arc(sx, sy, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? '#B45309' : '#18181B';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), sx, sy + 0.5);
      });
    }
  }, [
    styleDef.id,
    styleDef.defaultAttractorMode,
    params.wallW,
    params.wallH,
    params.panelOffsetX,
    params.panelOffsetY,
    params.panelRotationDeg,
    params.slatThick,
    params.ridgeSharpness,
    params.wavePoints,
    params.attractorMode,
    params.baseWaveStrength,
    params.waveDensity,
    model.nSlats,
    model.xOffset,
    model.pitch,
    includeCenters,
    isSelected,
  ]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block object-cover"
      aria-label={`${styleDef.name} elevation preview`}
    />
  );
};

export const WaveStyleView: React.FC<WaveStyleViewProps> = ({
  params,
  model,
  onSelectStyle,
  onChangeParams,
  onOpenWaveField,
}) => {
  const [previewWithCenters, setPreviewWithCenters] = useState<boolean>(false);

  const activeStyle =
    WAVE_STYLE_DEFINITIONS.find((s) => s.id === params.waveStyle) ??
    WAVE_STYLE_DEFINITIONS[0];

  const handleCardClick = (style: WaveStyleDefinition) => {
    onSelectStyle(style);
  };

  const handleCardDoubleClick = (style: WaveStyleDefinition) => {
    onSelectStyle(style);
    onOpenWaveField();
  };

  const showControls = activeStyle.id !== 'blank';

  const controlsSection = (
    <section className="bg-white border border-zinc-200 rounded-lg px-6 py-4 flex flex-wrap items-center justify-between gap-6">
      <div className="flex flex-col gap-0.5 min-w-[200px]">
        <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
          Active Surface
        </span>
        <span className="text-sm font-semibold text-zinc-900">
          0{activeStyle.index} · {activeStyle.name}
        </span>
        <span className="text-xs text-zinc-500 font-mono tabular-nums">
          {Math.round(params.wallW)} × {Math.round(params.wallH)} mm · {model.nSlats} slats · {params.minDepth}–{params.maxDepth} mm
        </span>
      </div>

      {/* Base Wave Strength */}
      <div className="flex flex-col gap-1.5 min-w-[160px] flex-1 max-w-[220px]">
        <div className="flex items-baseline justify-between gap-2">
          <label
            htmlFor="base-wave-weight"
            className="text-[11px] font-medium text-zinc-600"
          >
            Base Pattern Weight
          </label>
          <span className="text-xs font-mono font-semibold tabular-nums text-zinc-900">
            {Math.round(params.baseWaveStrength * 100)}%
          </span>
        </div>
        <input
          id="base-wave-weight"
          type="range"
          min={0}
          max={150}
          step={5}
          value={Math.round(params.baseWaveStrength * 100)}
          onChange={(e) =>
            onChangeParams({
              baseWaveStrength: parseFloat(e.target.value) / 100,
            })
          }
          className="cad-slider w-full"
        />
        <div className="flex justify-between text-[10px] text-zinc-400">
          <span>Centers only</span>
          <span>Full style wave</span>
        </div>
      </div>

      {/* Wave Density (Frequency / Wavelength) */}
      <div className="flex flex-col gap-1.5 min-w-[160px] flex-1 max-w-[220px]">
        <div className="flex items-baseline justify-between gap-2">
          <label
            htmlFor="wave-density-slider"
            className="text-[11px] font-medium text-zinc-600"
          >
            Wave Density
          </label>
          <span className="text-xs font-mono font-semibold tabular-nums text-zinc-900">
            {params.waveDensity.toFixed(2)}×
          </span>
        </div>
        <input
          id="wave-density-slider"
          type="range"
          min={0.3}
          max={3.0}
          step={0.05}
          value={params.waveDensity}
          onChange={(e) =>
            onChangeParams({
              waveDensity: parseFloat(e.target.value),
            })
          }
          className="cad-slider w-full"
        />
        <div className="flex justify-between text-[10px] text-zinc-400">
          <span>Wide / sparse</span>
          <span>Tight / dense</span>
        </div>
      </div>

      {/* Center Point Sculpting Mode */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium text-zinc-600">
          Center Point Behavior
        </span>
        <div className="flex items-center gap-1 p-0.5 bg-zinc-100 rounded-md">
          {(
            [
              ['gauss', 'Gaussian Peaks / Valleys'],
              ['ripple', 'Concentric Ripples'],
            ] as [AttractorMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeParams({ attractorMode: mode })}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                params.attractorMode === mode
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Continue Action */}
      <div className="flex flex-col items-end gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenWaveField}
          className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md transition-colors whitespace-nowrap"
        >
          Sculpt Center Points
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
        <span className="text-[10px] text-zinc-400 font-mono">
          {params.wavePoints.length} center{params.wavePoints.length === 1 ? '' : 's'} active · double-click card to jump
        </span>
      </div>
    </section>
  );

  return (
    <div className="h-full w-full overflow-y-auto bg-[#F4F4F1] text-zinc-900">
      <div className="max-w-6xl mx-auto px-6 py-7 flex flex-col gap-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Choose Wave Style
            </h1>
            <p className="text-sm text-zinc-600 mt-1 max-w-2xl">
              Select the base parametric surface from the AlphaCAM wave library. In the next tab,{' '}
              <span className="font-medium text-zinc-900">Wave Field</span>, place and drag center points to sculpt peaks, valleys, or concentric ripples.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1 p-0.5 bg-zinc-200/70 rounded-md">
              <button
                type="button"
                onClick={() => setPreviewWithCenters(false)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  !previewWithCenters
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Pure Formula
              </button>
              <button
                type="button"
                onClick={() => setPreviewWithCenters(true)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  previewWithCenters
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                With Centers ({params.wavePoints.length})
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenWaveField}
              className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap"
            >
              Open Wave Field
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* STYLE 00 Clean Canvas Card (full width above 2×2 grid) + 2×2 AlphaCAM Wave Style Grid */}
        {(() => {
          const blankStyle = WAVE_STYLE_DEFINITIONS.find((s) => s.id === 'blank');
          const patternedStyles = WAVE_STYLE_DEFINITIONS.filter((s) => s.id !== 'blank');
          return (
            <div className="flex flex-col gap-5">
              {blankStyle && (() => {
                const isSelected = params.waveStyle === blankStyle.id;
                return (
                  <button
                    key={blankStyle.id}
                    type="button"
                    onClick={() => handleCardClick(blankStyle)}
                    onDoubleClick={() => handleCardDoubleClick(blankStyle)}
                    aria-pressed={isSelected}
                    className={`group text-left bg-white border rounded-lg overflow-hidden transition-all flex flex-col sm:flex-row focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                      isSelected
                        ? 'border-amber-700 ring-1 ring-amber-700/30 shadow-sm'
                        : 'border-zinc-200 hover:border-zinc-400'
                    }`}
                  >
                    <div className="relative w-full sm:w-72 shrink-0 aspect-[360/172] sm:aspect-auto sm:h-auto bg-[#EEEDE9] border-b sm:border-b-0 sm:border-r border-zinc-200 overflow-hidden">
                      <StylePreviewCanvas
                        styleDef={blankStyle}
                        params={params}
                        model={model}
                        includeCenters={previewWithCenters}
                        isSelected={isSelected}
                      />
                      <span
                        className={`absolute top-3 left-3 px-2 py-0.5 text-[11px] font-mono font-semibold rounded-xs border ${
                          isSelected
                            ? 'bg-amber-700 text-white border-amber-800'
                            : 'bg-white/95 text-zinc-800 border-zinc-200'
                        }`}
                      >
                        STYLE 0{blankStyle.index}
                      </span>
                    </div>

                    <div className="flex-1 px-5 py-4 flex flex-col justify-center gap-1.5 relative">
                      {isSelected && (
                        <span className="absolute top-3.5 right-4 w-6 h-6 rounded-full bg-amber-700 text-white flex items-center justify-center shadow-xs">
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </span>
                      )}
                      <div className="flex items-baseline justify-between gap-3 pr-8">
                        <h2 className="text-base font-semibold text-zinc-900">
                          {blankStyle.name}
                        </h2>
                        <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                          Zero base wave
                        </span>
                      </div>
                      <p className="text-xs text-zinc-600 leading-relaxed max-w-2xl">
                        {blankStyle.description}
                      </p>
                      <div className="pt-1 flex items-center justify-between text-[11px] font-mono text-zinc-400">
                        <span>{blankStyle.formulaNote}</span>
                        {isSelected && (
                          <span className="text-amber-800 font-semibold">
                            Selected
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })()}

              {/* Patterned styles grouped in 2-column rows; controls always sit right above the selected row */}
              {Array.from(
                { length: Math.ceil(patternedStyles.length / 2) },
                (_, rowIndex) => patternedStyles.slice(rowIndex * 2, rowIndex * 2 + 2)
              ).map((rowStyles, rowIndex) => {
                const rowHasSelected = rowStyles.some(
                  (s) => s.id === params.waveStyle
                );
                return (
                  <React.Fragment key={`style-row-${rowIndex}`}>
                    {showControls && rowHasSelected && controlsSection}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {rowStyles.map((style) => {
                        const isSelected = params.waveStyle === style.id;
                        return (
                          <button
                            key={style.id}
                            type="button"
                            onClick={() => handleCardClick(style)}
                            onDoubleClick={() => handleCardDoubleClick(style)}
                            aria-pressed={isSelected}
                            className={`group text-left bg-white border rounded-lg overflow-hidden transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                              isSelected
                                ? 'border-amber-700 ring-1 ring-amber-700/30 shadow-sm'
                                : 'border-zinc-200 hover:border-zinc-400'
                            }`}
                          >
                            {/* Topographic Preview Canvas */}
                            <div className="relative w-full aspect-[360/172] bg-[#EEEDE9] border-b border-zinc-200 overflow-hidden">
                              <StylePreviewCanvas
                                styleDef={style}
                                params={params}
                                model={model}
                                includeCenters={previewWithCenters}
                                isSelected={isSelected}
                              />

                              <span
                                className={`absolute top-3 left-3 px-2 py-0.5 text-[11px] font-mono font-semibold rounded-xs border ${
                                  isSelected
                                    ? 'bg-amber-700 text-white border-amber-800'
                                    : 'bg-white/95 text-zinc-800 border-zinc-200'
                                }`}
                              >
                                STYLE 0{style.index}
                              </span>

                              {isSelected && (
                                <span className="absolute top-3 right-3 w-6 h-6 rounded-full bg-amber-700 text-white flex items-center justify-center shadow-xs">
                                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                </span>
                              )}
                            </div>

                            {/* Card Copy */}
                            <div className="px-5 py-4 flex flex-col gap-1.5">
                              <div className="flex items-baseline justify-between gap-3">
                                <h2 className="text-base font-semibold text-zinc-900">
                                  {style.name}
                                </h2>
                                <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                                  {style.defaultAttractorMode === 'gauss'
                                    ? 'Gaussian attractors'
                                    : 'Concentric ripples'}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-600 leading-relaxed">
                                {style.description}
                              </p>
                              <div className="pt-1 flex items-center justify-between text-[11px] font-mono text-zinc-400">
                                <span>{style.formulaNote}</span>
                                {isSelected && (
                                  <span className="text-amber-800 font-semibold">
                                    Selected
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          );
        })()}

        {/* Elevation Color Ramp Legend */}
        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
          <div className="flex items-center gap-2">
            <span>{Math.round(params.minDepth)} mm valley</span>
            <div
              className="w-28 h-2 rounded-xs border border-black/15"
              style={{
                background:
                  'linear-gradient(90deg, rgb(38,52,70) 0%, rgb(82,98,116) 35%, rgb(208,192,166) 68%, rgb(248,222,168) 100%)',
              }}
            />
            <span>{Math.round(params.maxDepth)} mm crest</span>
          </div>
          <span>
            Style changes update 3D assembly, sheet nesting, profiles & CNC exports live
          </span>
        </div>
      </div>
    </div>
  );
};
