import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  CameraPreset,
  DEFAULT_WALL_PARAMS,
  DEFAULT_WAVE_POINTS,
  MaterialFinishId,
  SavedPresetRecord,
  SCULPTED_RIBBON_4PT_PARAMS,
  SCULPTED_RIBBON_4PT_PRESET_NAME,
  SCULPTED_RIBBON_4PT_WAVE_POINTS,
  SheetPreset,
  WallParams,
  WaveStyleDefinition,
  WorkspaceTab,
} from './cad/types';
import { computeWallModel } from './cad/parametricEngine';
import {
  createPresetRecord,
  loadActiveParams,
  loadCustomSheetPresets,
  loadSavedPresets,
  normalizeWallParams,
  persistSavedPresets,
  saveActiveParams,
  saveCustomSheetPresets,
} from './cad/presetStorage';
import { buildFullZipPackage, triggerDownload } from './cad/exporters';
import { WaveStyleView } from './components/WaveStyleView';
import { WaveFieldView } from './components/WaveFieldView';
import { Viewport3D } from './components/Viewport3D';
import { ControlDock } from './components/ControlDock';
import { SheetNestingView } from './components/SheetNestingView';
import { SlatProfilesView } from './components/SlatProfilesView';
import { FabricationSpecsView } from './components/FabricationSpecsView';
import { AssemblyGuideModal } from './components/AssemblyGuideModal';

const NAV_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'wavestyle', label: 'Wave Style' },
  { id: 'wavefield', label: 'Wave Field' },
  { id: '3d', label: '3D Assembly' },
  { id: 'nesting', label: 'Sheet Nesting' },
  { id: 'profiles', label: 'Slat Profiles' },
  { id: 'specs', label: 'Fabrication Specs' },
];

export function App() {
  const [params, setParams] = useState<WallParams>(loadActiveParams);
  const [savedPresets, setSavedPresets] =
    useState<SavedPresetRecord[]>(loadSavedPresets);
  const [customSheetPresets, setCustomSheetPresets] =
    useState<SheetPreset[]>(loadCustomSheetPresets);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('wavestyle');
  const [materialId, setMaterialId] = useState<MaterialFinishId>('walnut');
  const [explodedFactor, setExplodedFactor] = useState<number>(0);
  const [showBackingWall, setShowBackingWall] = useState<boolean>(true);
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [cameraPresetTrigger, setCameraPresetTrigger] = useState<number>(0);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [selectedSegmentIndex, setSelectedSegmentIndex] = useState<number>(0);
  const [highlightedSegmentIndex, setHighlightedSegmentIndex] = useState<number | null>(null);
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);
  const [assemblyGuideOpen, setAssemblyGuideOpen] = useState<boolean>(false);

  // Persist active parameters locally
  useEffect(() => {
    saveActiveParams(params);
  }, [params]);

  // Persist named presets locally
  useEffect(() => {
    persistSavedPresets(savedPresets);
  }, [savedPresets]);

  // Persist custom CNC sheet stock sizes locally
  useEffect(() => {
    saveCustomSheetPresets(customSheetPresets);
  }, [customSheetPresets]);

  // Keyboard shortcut 'H' to toggle bottom control dock in 3D view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.key === 'h' || e.key === 'H') && activeTab === '3d') {
        setDockCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab]);

  // Compute exact parametric wall model & interlocking sheet nesting
  const model = useMemo(() => computeWallModel(params), [params]);

  const handleUpdateParams = useCallback((patch: Partial<WallParams>) => {
    setParams((prev) => {
      const next = { ...prev, ...patch };
      // Maintain minDepth < maxDepth invariant
      if (next.minDepth >= next.maxDepth - 10) {
        if (patch.minDepth !== undefined) {
          next.maxDepth = Math.min(500, next.minDepth + 20);
        } else {
          next.minDepth = Math.max(20, next.maxDepth - 20);
        }
      }
      // Keep cleatDepth safely within minDepth
      next.cleatDepth = Math.min(next.cleatDepth, Math.max(12, next.minDepth - 10));
      // Keep lake area >= panel bounds
      if (next.areaW < next.wallW) next.areaW = next.wallW;
      if (next.areaH < next.wallH) next.areaH = next.wallH;
      // Clamp panel crop offset strictly inside lake bounds
      const maxOffX = Math.max(0, (next.areaW - next.wallW) * 0.5);
      const maxOffY = Math.max(0, (next.areaH - next.wallH) * 0.5);
      next.panelOffsetX = Math.max(-maxOffX, Math.min(maxOffX, next.panelOffsetX));
      next.panelOffsetY = Math.max(-maxOffY, Math.min(maxOffY, next.panelOffsetY));
      // Keep ripple intensities non-negative when switching from Gaussian to Ripple mode
      if (patch.attractorMode === 'ripple' && prev.attractorMode !== 'ripple') {
        next.wavePoints = next.wavePoints.map((wp) =>
          wp.intensity < 0 ? { ...wp, intensity: Math.abs(wp.intensity) } : wp
        );
      }
      return next;
    });
  }, []);

  const handleSelectWaveStyle = useCallback((style: WaveStyleDefinition) => {
    setParams((prev) => ({
      ...prev,
      waveStyle: style.id,
      attractorMode: style.defaultAttractorMode,
      baseWaveStrength:
        style.id === 'blank'
          ? 0
          : prev.baseWaveStrength < 0.05
            ? 1.0
            : prev.baseWaveStrength,
      // When switching from Gaussian (which can have negative strength) to Ripple, clamp negatives positive
      wavePoints:
        style.defaultAttractorMode === 'ripple'
          ? prev.wavePoints.map((wp) => ({
              ...wp,
              intensity: wp.intensity < 0 ? Math.abs(wp.intensity) : wp.intensity,
            }))
          : prev.wavePoints,
    }));
  }, []);

  const handleResetParams = useCallback(() => {
    setParams({
      ...DEFAULT_WALL_PARAMS,
      wavePoints: DEFAULT_WAVE_POINTS.map((pt) => ({ ...pt })),
    });
  }, []);

  const handleSavePreset = useCallback(
    (name: string) => {
      setSavedPresets((prev) => [createPresetRecord(name, params), ...prev]);
    },
    [params]
  );

  const handleLoadPreset = useCallback((preset: SavedPresetRecord) => {
    setParams(normalizeWallParams(preset.params));
  }, []);

  const handleDeletePreset = useCallback((id: string) => {
    setSavedPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleImportParams = useCallback((imported: WallParams) => {
    setParams(normalizeWallParams(imported));
  }, []);

  const handleSaveSculptedPreset = useCallback(() => {
    const presetParams = normalizeWallParams({
      ...SCULPTED_RIBBON_4PT_PARAMS,
      wavePoints: SCULPTED_RIBBON_4PT_WAVE_POINTS.map((wp) => ({ ...wp })),
    });
    setParams(presetParams);
    setMaterialId('oak');
    setSavedPresets((prev) => {
      const existingIdx = prev.findIndex(
        (p) => p.name === SCULPTED_RIBBON_4PT_PRESET_NAME
      );
      const record = createPresetRecord(
        SCULPTED_RIBBON_4PT_PRESET_NAME,
        presetParams
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = record;
        return next;
      }
      return [record, ...prev];
    });
  }, []);

  const handleSelectCameraPreset = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraPresetTrigger((n) => n + 1);
  }, []);

  const handleInspectSegment = useCallback((segIndex: number) => {
    setSelectedSegmentIndex(segIndex);
    setHighlightedSegmentIndex(segIndex);
    setActiveTab('profiles');
  }, []);

  const handleExportZip = useCallback(async () => {
    if (isExportingZip) return;
    setIsExportingZip(true);
    // Yield a frame so button label updates immediately before heavy STL serialization
    await new Promise((r) => window.setTimeout(r, 25));
    try {
      const { blob, filename } = await buildFullZipPackage(model, materialId);
      triggerDownload(blob, filename);
    } finally {
      setIsExportingZip(false);
    }
  }, [isExportingZip, model, materialId]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#F4F4F1] text-zinc-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 bg-white border-b border-zinc-200 px-6 flex items-center justify-between gap-8 z-30">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('wavestyle');
          }}
          className="text-base font-bold tracking-tight text-zinc-900 whitespace-nowrap shrink-0"
        >
          WaveWall Studio
        </a>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="Workspace views"
          className="flex items-center gap-6 overflow-x-auto h-full"
        >
          {NAV_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative h-full flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-zinc-900 ${
                  isActive
                    ? 'text-zinc-900'
                    : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-amber-700"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={isExportingZip}
            onClick={handleExportZip}
            className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-1"
          >
            <Download className="w-3.5 h-3.5" />
            {isExportingZip ? 'Exporting...' : 'Export CNC Package'}
          </button>
        </div>
      </header>

      {/* Main Workspace Container */}
      <main className="relative flex-1 min-h-0 overflow-hidden">
        {activeTab === 'wavestyle' && (
          <WaveStyleView
            params={params}
            model={model}
            onSelectStyle={handleSelectWaveStyle}
            onChangeParams={handleUpdateParams}
            onOpenWaveField={() => setActiveTab('wavefield')}
          />
        )}

        {activeTab === 'wavefield' && (
          <WaveFieldView
            params={params}
            model={model}
            savedPresets={savedPresets}
            onChangeParams={handleUpdateParams}
            onSavePreset={handleSavePreset}
            onLoadPreset={handleLoadPreset}
            onDeletePreset={handleDeletePreset}
            onImportParams={handleImportParams}
            onSaveSculptedPreset={handleSaveSculptedPreset}
            onOpenWaveStyle={() => setActiveTab('wavestyle')}
            onOpen3D={() => setActiveTab('3d')}
          />
        )}

        {activeTab === '3d' && (
          <>
            <Viewport3D
              model={model}
              materialId={materialId}
              explodedFactor={explodedFactor}
              showBackingWall={showBackingWall}
              wireframe={wireframe}
              cameraPreset={cameraPreset}
              cameraPresetTrigger={cameraPresetTrigger}
              highlightedSegmentIndex={highlightedSegmentIndex}
              onHighlightSlat={setHighlightedSegmentIndex}
              onOpenSlatProfile={handleInspectSegment}
            />
            <ControlDock
              params={params}
              onChangeParams={handleUpdateParams}
              onResetParams={handleResetParams}
              materialId={materialId}
              onChangeMaterial={setMaterialId}
              explodedFactor={explodedFactor}
              onChangeExploded={setExplodedFactor}
              showBackingWall={showBackingWall}
              onToggleBackingWall={() => setShowBackingWall((v) => !v)}
              wireframe={wireframe}
              onToggleWireframe={() => setWireframe((v) => !v)}
              cameraPreset={cameraPreset}
              onSelectCameraPreset={handleSelectCameraPreset}
              collapsed={dockCollapsed}
              onToggleCollapsed={() => setDockCollapsed((c) => !c)}
              savedPresets={savedPresets}
              onSavePreset={handleSavePreset}
              onLoadPreset={handleLoadPreset}
              onDeletePreset={handleDeletePreset}
              onImportParams={handleImportParams}
              onSaveSculptedPreset={handleSaveSculptedPreset}
              customSheetPresets={customSheetPresets}
              onChangeCustomSheetPresets={setCustomSheetPresets}
              onOpenAssemblyGuide={() => setAssemblyGuideOpen(true)}
            />
          </>
        )}

        {activeTab === 'nesting' && (
          <SheetNestingView
            model={model}
            onChangeParams={handleUpdateParams}
            onInspectSegment={handleInspectSegment}
            customSheetPresets={customSheetPresets}
            onChangeCustomSheetPresets={setCustomSheetPresets}
          />
        )}

        {activeTab === 'profiles' && (
          <SlatProfilesView
            model={model}
            selectedSegmentIndex={selectedSegmentIndex}
            onSelectSegmentIndex={setSelectedSegmentIndex}
            onChangeParams={handleUpdateParams}
            onOpenAssemblyGuide={() => setAssemblyGuideOpen(true)}
          />
        )}

        {activeTab === 'specs' && (
          <FabricationSpecsView
            model={model}
            materialId={materialId}
            onExportZip={handleExportZip}
            isExportingZip={isExportingZip}
            onInspectSegment={handleInspectSegment}
          />
        )}
      </main>

      <AssemblyGuideModal
        open={assemblyGuideOpen}
        model={model}
        onClose={() => setAssemblyGuideOpen(false)}
      />
    </div>
  );
}

export default App;
