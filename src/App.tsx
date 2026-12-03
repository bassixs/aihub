import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { TopNotch } from './components/TopNotch/TopNotch';
import { PromptComposer } from './components/PromptComposer/PromptComposer';
import { ProjectsSection } from './components/ProjectsSection/ProjectsSection';
import { ProjectOverlay } from './components/ProjectOverlay/ProjectOverlay';
import { useAppStore } from './store/useAppStore';

export const App: React.FC = () => {
  const topBarOpen = useAppStore(s => s.topBarOpen);
  const reducedMotion = useAppStore(s => s.reducedMotion);
  const glowVariant = useAppStore(s => s.glowVariant);
  const storageWarning = useAppStore(s => s.storageWarning);
  const dismissStorageWarning = useAppStore(s => s.dismissStorageWarning);
  const storageStatus = useAppStore(s => s.storageStatus);
  const loadProjects = useAppStore(s => s.loadProjects);
  useEffect(() => { void loadProjects(); }, [loadProjects]);

  return (
    <div
      className="app-shell"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-glow-variant={glowVariant}
      data-perf-tier="high"
    >
      {storageStatus === 'ready' && <TopNotch />}

      {storageWarning && (
        <div className="storage-warning-toast" role="alert" data-testid="storage-warning-banner">
          <AlertTriangle size={15} />
          <span>{storageWarning}</span>
          <button
            type="button"
            aria-label="Скрыть предупреждение"
            onClick={dismissStorageWarning}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <main className={`app-canvas ${topBarOpen ? 'app-canvas--blurred' : ''}`}>
        {storageStatus === 'ready' && <>
          <PromptComposer />
          <ProjectsSection />
        </>}
        {storageStatus === 'error' && <button type="button" className="overlay-action-btn" onClick={loadProjects}>
          Повторить загрузку проектов
        </button>}
      </main>

      <ProjectOverlay />
    </div>
  );
};

export default App;
