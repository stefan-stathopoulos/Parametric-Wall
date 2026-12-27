import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, RotateCcw, X } from 'lucide-react';
import {
  CameraPreset,
  DEFAULT_WALL_PARAMS,
  MATERIAL_FINISHES,
  MaterialFinishId,
  SavedPresetRecord,
  SHEET_PRESETS,
  SheetPreset,
  WallParams,
} from '../cad/types';
import { PresetControls } from './PresetControls';

type DockTab = 'dimensions' | 'cnc' | 'view';

interface ControlDockProps {
  params: WallParams;
  onChangeParams: (next: Partial<WallParams>) => void;
  onResetParams: () => void;
  materialId: MaterialFinishId;
  onChangeMaterial: (id: MaterialFinishId) => void;
  explodedFactor: number;
  onChangeExploded: (v: number) => void;
  showBackingWall: boolean;
  onToggleBackingWall: () => void;
  wireframe: boolean;
  onToggleWireframe: () => void;
  cameraPreset: CameraPreset;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  savedPresets: SavedPresetRecord[];
  onSavePreset: (name: string) => void;
  onLoadPreset: (preset: SavedPresetRecord) => void;
  onDeletePreset: (id: string) => void;
  onImportParams: (params: WallParams, label?: string) => void;
  onSaveSculptedPreset?: () => void;
  customSheetPresets: SheetPreset[];
  onChangeCustomSheetPresets: (next: SheetPreset[]) => void;
  onOpenAssemblyGuide: () => void;
}

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (value: number) => void;
}

const SliderControl: React.FC<SliderControlProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}) => {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <label className="text-[11px] font-medium text-zinc-600 truncate">
          {label}
        </label>
        <div className="flex items-baseline gap-0.5 shrink-0">
          <input
            type="number"
            value={Number(value.toFixed(2))}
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
};

const CAMERA_OPTIONS: { id: CameraPreset; label: string }[] = [
  { id: 'perspective', label: 'Perspective' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side Relief' },
  { id: 'rear', label: 'Rear Cleats' },
  { id: 'top', label: 'Top Wave' },
];

export const ControlDock: React.FC<ControlDockProps> = ({
  params,
  onChangeParams,
  onResetParams,
  materialId,
  onChangeMaterial,
  explodedFactor,
  onChangeExploded,
  showBackingWall,
  onToggleBackingWall,
  wireframe,
  onToggleWireframe,
  cameraPreset,
  onSelectCameraPreset,
  collapsed,
  onToggleCollapsed,
  savedPresets,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  onImportParams,
  onSaveSculptedPreset,
  customSheetPresets,
  onChangeCustomSheetPresets,
  onOpenAssemblyGuide,
}) => {
  const [activeTab, setActiveTab] = useState<DockTab>('dimensions');

  const isDefault =
    params.waveStyle === DEFAULT_WALL_PARAMS.waveStyle &&
    params.baseWaveStrength === DEFAULT_WALL_PARAMS.baseWaveStrength &&
    params.waveDensity === DEFAULT_WALL_PARAMS.waveDensity &&
    params.attractorMode === DEFAULT_WALL_PARAMS.attractorMode &&
    params.wallW === DEFAULT_WALL_PARAMS.wallW &&
    params.wallH === DEFAULT_WALL_PARAMS.wallH &&
    params.areaW === DEFAULT_WALL_PARAMS.areaW &&
    params.areaH === DEFAULT_WALL_PARAMS.areaH &&
    params.panelOffsetX === DEFAULT_WALL_PARAMS.panelOffsetX &&
    params.panelOffsetY === DEFAULT_WALL_PARAMS.panelOffsetY &&
    params.panelRotationDeg === DEFAULT_WALL_PARAMS.panelRotationDeg &&
    params.slatThick === DEFAULT_WALL_PARAMS.slatThick &&
    params.slatGap === DEFAULT_WALL_PARAMS.slatGap &&
    params.minDepth === DEFAULT_WALL_PARAMS.minDepth &&
    params.maxDepth === DEFAULT_WALL_PARAMS.maxDepth &&
    params.ridgeSharpness === DEFAULT_WALL_PARAMS.ridgeSharpness &&
    params.useCleats === DEFAULT_WALL_PARAMS.useCleats &&
    params.cleatX === DEFAULT_WALL_PARAMS.cleatX &&
    params.cleatDepth === DEFAULT_WALL_PARAMS.cleatDepth &&
    params.cleatAngle === DEFAULT_WALL_PARAMS.cleatAngle &&
    params.cleatClearance === DEFAULT_WALL_PARAMS.cleatClearance &&
    params.wallOffset === DEFAULT_WALL_PARAMS.wallOffset &&
    params.omitMiddleCleat === DEFAULT_WALL_PARAMS.omitMiddleCleat &&
    params.cleatEdgeOffset === DEFAULT_WALL_PARAMS.cleatEdgeOffset &&
    params.cleatMidOffset === DEFAULT_WALL_PARAMS.cleatMidOffset &&
    params.freeNesting === DEFAULT_WALL_PARAMS.freeNesting &&
    params.engraveFontHeight === DEFAULT_WALL_PARAMS.engraveFontHeight &&
    JSON.stringify(params.wavePoints) ===
      JSON.stringify(DEFAULT_WALL_PARAMS.wavePoints);

  const usableSegLen = Math.max(
    400,
    params.wallH /
      Math.max(1, Math.ceil(params.wallH / Math.max(200, params.sheetL - 2 * params.sheetMargin)))
  );
  const maxCleatDepth = Math.max(12, Math.min(80, params.minDepth - 10));
  const maxEdgeOffset = Math.max(50, Math.floor((usableSegLen - params.cleatX) * 0.5 - 20));
  const maxMidOffset = Math.max(
    0,
    Math.floor(usableSegLen * 0.5 - params.cleatEdgeOffset - params.cleatX * 1.5 - 20)
  );
  // Compute matching wall beam dimensions (front/long edge, back/short edge, total thickness y + wallOffset)
  const rawBevel = params.cleatDepth / Math.tan((params.cleatAngle * Math.PI) / 180);
  const effBevel = Math.round(Math.max(1, Math.min(rawBevel, Math.max(1, params.cleatX - 5))) * 10) / 10;
  const entryOpening = Math.max(2, params.cleatX - effBevel);
  const maxClearance = Math.max(0, Math.floor(entryOpening - 8));
  const safeClearance = Math.max(0, Math.min(params.cleatClearance, maxClearance));
  const maxBottomGap = Math.max(1, entryOpening - 2);
  const effBottomGap = Math.round(Math.max(1, Math.min(maxBottomGap, effBevel + safeClearance)) * 10) / 10;
  const beamLong = Math.round(Math.max(1, params.cleatX - effBottomGap) * 10) / 10;
  const beamShort = Math.round(Math.max(1, entryOpening - effBottomGap) * 10) / 10;
  const totalBeamThick = Math.round((params.cleatDepth + params.wallOffset) * 10) / 10;

  return (
    <div
      className="fixed bottom-4 left-1/2 z-20 w-[min(1120px,96vw)] transition-transform duration-200 ease-out pointer-events-none"
      style={{
        transform: collapsed
          ? 'translate(-50%, calc(100% - 22px))'
          : 'translate(-50%, 0)',
      }}
    >
      {/* Top Collapse Handle */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Toggle controls (H)"
          className="pointer-events-auto flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-medium text-zinc-700 bg-white border border-b-0 border-zinc-200 rounded-t-md hover:text-zinc-900 hover:bg-zinc-50 transition-colors whitespace-nowrap"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show Controls
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Controls
            </>
          )}
        </button>
      </div>

      {/* Main Solid Architectural Dock Surface (No backdrop-filter over WebGL) */}
      <div className="pointer-events-auto bg-white border border-zinc-200 rounded-lg shadow-lg">
        {/* Dock Tab Row */}
        <div className="px-4 py-2 border-b border-zinc-100 rounded-t-lg flex items-center justify-between gap-4 bg-zinc-50/80">
          <div className="flex items-center gap-1 p-0.5 bg-zinc-200/70 rounded-md">
            {(
              [
                ['dimensions', 'Wall & Wave'],
                ['cnc', 'CNC Sheet & Cleats'],
                ['view', 'Finish & Camera'],
              ] as [DockTab, string][]
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tabId
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <PresetControls
              params={params}
              savedPresets={savedPresets}
              onSavePreset={onSavePreset}
              onLoadPreset={onLoadPreset}
              onDeletePreset={onDeletePreset}
              onImportParams={onImportParams}
              onSaveSculptedPreset={onSaveSculptedPreset}
              placement="up"
              align="right"
            />

            {!isDefault && (
              <button
                type="button"
                onClick={onResetParams}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 rounded hover:bg-zinc-200/60 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Dock Panel Content */}
        <div className="px-5 py-4 rounded-b-lg">
          {activeTab === 'dimensions' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-x-4 gap-y-3">
              <SliderControl
                label="Wall Width"
                value={params.wallW}
                min={800}
                max={10000}
                step={50}
                unit="mm"
                onChange={(wallW) => onChangeParams({ wallW })}
              />
              <SliderControl
                label="Wall Height"
                value={params.wallH}
                min={800}
                max={5000}
                step={50}
                unit="mm"
                onChange={(wallH) => onChangeParams({ wallH })}
              />
              <SliderControl
                label="Slat Thickness"
                value={params.slatThick}
                min={9}
                max={40}
                step={1}
                unit="mm"
                onChange={(slatThick) => onChangeParams({ slatThick })}
              />
              <SliderControl
                label="Slat Gap"
                value={params.slatGap}
                min={4}
                max={50}
                step={1}
                unit="mm"
                onChange={(slatGap) => onChangeParams({ slatGap })}
              />
              <SliderControl
                label="Min Depth"
                value={params.minDepth}
                min={25}
                max={Math.max(30, params.maxDepth - 20)}
                step={5}
                unit="mm"
                onChange={(minDepth) => onChangeParams({ minDepth })}
              />
              <SliderControl
                label="Max Depth"
                value={params.maxDepth}
                min={Math.min(480, params.minDepth + 20)}
                max={500}
                step={5}
                unit="mm"
                onChange={(maxDepth) => onChangeParams({ maxDepth })}
              />
              <SliderControl
                label="Ridge Pinch"
                value={Math.round(params.ridgeSharpness * 100)}
                min={0}
                max={100}
                step={1}
                unit="%"
                onChange={(pct) =>
                  onChangeParams({ ridgeSharpness: pct / 100 })
                }
              />
            </div>
          )}

          {activeTab === 'cnc' && (
            <div className="flex flex-col gap-3">
              {/* Row 1: Sheet Stock Parameters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3 items-end">
                <SliderControl
                  label="Sheet Length"
                  value={params.sheetL}
                  min={1200}
                  max={3660}
                  step={10}
                  unit="mm"
                  onChange={(sheetL) => onChangeParams({ sheetL })}
                />
                <SliderControl
                  label="Sheet Width"
                  value={params.sheetW}
                  min={600}
                  max={2100}
                  step={10}
                  unit="mm"
                  onChange={(sheetW) => onChangeParams({ sheetW })}
                />
                <SliderControl
                  label="Sheet Margin"
                  value={params.sheetMargin}
                  min={5}
                  max={50}
                  step={1}
                  unit="mm"
                  onChange={(sheetMargin) => onChangeParams({ sheetMargin })}
                />
                <SliderControl
                  label="Part Kerf Gap"
                  value={params.partGap}
                  min={6}
                  max={35}
                  step={1}
                  unit="mm"
                  onChange={(partGap) => onChangeParams({ partGap })}
                />
              </div>

              {/* Row 2: Dedicated French Cleats Section */}
              <div className="pt-2.5 border-t border-zinc-100 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={params.useCleats}
                        aria-label="French Cleats"
                        onClick={() =>
                          onChangeParams({ useCleats: !params.useCleats })
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                          params.useCleats ? 'bg-zinc-900' : 'bg-zinc-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            params.useCleats ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                      <span className="text-[11px] font-semibold text-zinc-800 whitespace-nowrap">
                        French Cleats
                      </span>
                    </div>

                    <label
                      className={`inline-flex items-center gap-1.5 text-[11px] font-medium select-none whitespace-nowrap ${
                        params.useCleats
                          ? 'text-zinc-600 cursor-pointer'
                          : 'text-zinc-400 cursor-not-allowed'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={params.omitMiddleCleat}
                        disabled={!params.useCleats}
                        onChange={(e) =>
                          onChangeParams({ omitMiddleCleat: e.target.checked })
                        }
                        className="w-3.5 h-3.5 rounded border-zinc-300 accent-amber-700 cursor-pointer disabled:cursor-not-allowed"
                      />
                      Omit Middle Cut
                    </label>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    {params.useCleats && (
                      <span className="text-[11px] font-mono tabular-nums text-zinc-600 whitespace-nowrap">
                        Beam: <span className="font-semibold text-zinc-900">{beamLong}</span> / {beamShort} × {totalBeamThick} mm
                        {params.wallOffset > 0 && (
                          <span className="text-amber-700"> (+{Math.round(params.wallOffset)})</span>
                        )}{' '}
                        @ {Math.round(params.cleatAngle)}°
                        <span className="text-zinc-400"> · {params.omitMiddleCleat ? '2 cuts / slat' : '3 cuts / slat'}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={onOpenAssemblyGuide}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="w-3 h-3 text-amber-700" />
                      Assembly Guide
                    </button>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-x-3.5 gap-y-2.5 items-end transition-opacity ${
                    params.useCleats ? 'opacity-100' : 'opacity-40 pointer-events-none'
                  }`}
                >
                  <SliderControl
                    label="Width (x)"
                    value={params.cleatX}
                    min={30}
                    max={300}
                    step={1}
                    unit="mm"
                    onChange={(cleatX) => onChangeParams({ cleatX })}
                  />
                  <SliderControl
                    label="Depth (y)"
                    value={params.cleatDepth}
                    min={10}
                    max={maxCleatDepth}
                    step={1}
                    unit="mm"
                    onChange={(cleatDepth) => onChangeParams({ cleatDepth })}
                  />
                  <SliderControl
                    label="Angle (a)"
                    value={params.cleatAngle}
                    min={20}
                    max={85}
                    step={1}
                    unit="°"
                    onChange={(cleatAngle) => onChangeParams({ cleatAngle })}
                  />
                  <SliderControl
                    label="Clearance"
                    value={Math.min(params.cleatClearance, Math.max(0, maxClearance))}
                    min={0}
                    max={Math.max(5, maxClearance)}
                    step={1}
                    unit="mm"
                    onChange={(cleatClearance) =>
                      onChangeParams({ cleatClearance })
                    }
                  />
                  <SliderControl
                    label="Wall Offset"
                    value={params.wallOffset}
                    min={0}
                    max={60}
                    step={1}
                    unit="mm"
                    onChange={(wallOffset) => onChangeParams({ wallOffset })}
                  />
                  <SliderControl
                    label="Edge Distance"
                    value={Math.min(params.cleatEdgeOffset, maxEdgeOffset)}
                    min={15}
                    max={maxEdgeOffset}
                    step={5}
                    unit="mm"
                    onChange={(cleatEdgeOffset) =>
                      onChangeParams({ cleatEdgeOffset })
                    }
                  />
                  <div
                    className={
                      params.omitMiddleCleat
                        ? 'opacity-40 pointer-events-none'
                        : ''
                    }
                  >
                    <SliderControl
                      label="Mid Above ½H"
                      value={Math.min(params.cleatMidOffset, maxMidOffset)}
                      min={0}
                      max={Math.max(10, maxMidOffset)}
                      step={5}
                      unit="mm"
                      onChange={(cleatMidOffset) =>
                        onChangeParams({ cleatMidOffset })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-zinc-400 mr-1">
                    Stock Presets:
                  </span>
                  {SHEET_PRESETS.map((sp) => {
                    const active =
                      params.sheetL === sp.sheetL && params.sheetW === sp.sheetW;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() =>
                          onChangeParams({
                            sheetL: sp.sheetL,
                            sheetW: sp.sheetW,
                          })
                        }
                        className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white'
                            : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                        }`}
                      >
                        {sp.label}
                      </button>
                    );
                  })}
                  {customSheetPresets.map((sp) => {
                    const active =
                      params.sheetL === sp.sheetL && params.sheetW === sp.sheetW;
                    return (
                      <span
                        key={sp.id}
                        className={`inline-flex items-center rounded transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white'
                            : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onChangeParams({
                              sheetL: sp.sheetL,
                              sheetW: sp.sheetW,
                            })
                          }
                          className="pl-2.5 pr-1 py-1 text-[11px] font-mono tabular-nums"
                        >
                          {sp.label}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeCustomSheetPresets(
                              customSheetPresets.filter((p) => p.id !== sp.id)
                            )
                          }
                          title={`Remove saved size ${sp.sheetL} × ${sp.sheetW} mm`}
                          aria-label={`Remove saved size ${sp.sheetL} by ${sp.sheetW} mm`}
                          className={`pr-1.5 pl-0.5 py-1 transition-colors ${
                            active
                              ? 'text-zinc-400 hover:text-white'
                              : 'text-amber-600 hover:text-red-600'
                          }`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>

                <label className="inline-flex items-center gap-2 text-[11px] font-medium text-zinc-600 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={params.freeNesting}
                    onChange={(e) =>
                      onChangeParams({ freeNesting: e.target.checked })
                    }
                    className="w-3.5 h-3.5 rounded border-zinc-300 accent-amber-700 cursor-pointer"
                  />
                  No Grain (Any Angle)
                </label>
              </div>
            </div>
          )}

          {activeTab === 'view' && (
            <div className="flex flex-wrap items-center justify-between gap-5">
              {/* Material Finishes */}
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-medium text-zinc-500">
                  Material
                </span>
                <div className="flex items-center gap-1.5">
                  {(Object.keys(MATERIAL_FINISHES) as MaterialFinishId[]).map(
                    (id) => {
                      const fin = MATERIAL_FINISHES[id];
                      const active = materialId === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onChangeMaterial(id)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                            active
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                            style={{ backgroundColor: fin.baseColor }}
                          />
                          {fin.name}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Camera Presets */}
              <div className="flex items-center gap-1 p-0.5 bg-zinc-100 rounded-md">
                {CAMERA_OPTIONS.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => onSelectCameraPreset(cam.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      cameraPreset === cam.id
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              {/* Exploded Assembly + Display Toggles */}
              <div className="flex items-center gap-4">
                <div className="w-32">
                  <SliderControl
                    label="Exploded View"
                    value={Math.round(explodedFactor * 100)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    onChange={(pct) => onChangeExploded(pct / 100)}
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleBackingWall}
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      showBackingWall
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    Back Wall
                  </button>
                  <button
                    type="button"
                    onClick={onToggleWireframe}
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      wireframe
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    Wireframe
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
