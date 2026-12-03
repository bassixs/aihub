import React from 'react';
import { TopNotch } from './components/TopNotch/TopNotch';
import { PromptComposer } from './components/PromptComposer/PromptComposer';
import { ProjectsSection } from './components/ProjectsSection/ProjectsSection';
import { ProjectOverlay } from './components/ProjectOverlay/ProjectOverlay';
import { useAppStore } from './store/useAppStore';

export const App: React.FC = () => {
  const topBarOpen = useAppStore(s => s.topBarOpen);
  const reducedMotion = useAppStore(s => s.reducedMotion);

  return (
    <div className="app-shell" data-reduced-motion={reducedMotion ? 'true' : 'false'}>
      <TopNotch />

      <main className={`app-canvas ${topBarOpen ? 'app-canvas--blurred' : ''}`}>
        <PromptComposer />
        <ProjectsSection />
      </main>

      <ProjectOverlay />
    </div>
  );
};

export default App;
