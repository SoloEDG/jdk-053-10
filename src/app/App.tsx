import { useState } from 'react';
import { PhaseWorkspace } from '../features/phase/ui/PhaseWorkspace';
import { Workspace } from './Workspace';

export function App() {
  const [mode, setMode] = useState<'phase' | 'stack'>('phase');
  return mode === 'phase'
    ? <PhaseWorkspace onOpenStack={() => setMode('stack')} />
    : <Workspace onSwitchPhase={() => setMode('phase')} />;
}
