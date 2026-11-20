import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';

const TacticsPage = lazy(() => import('./pages/TacticsPage'));
const DatabasePage = lazy(() => import('./pages/DatabasePage'));
const PlayerLabPage = lazy(() => import('./pages/PlayerLabPage'));
const MatchIntelPage = lazy(() => import('./pages/MatchIntelPage'));
const DevelopmentPage = lazy(() => import('./pages/DevelopmentPage'));
const EditorPage = lazy(() => import('./pages/EditorPage'));

export function App() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#090d16] flex items-center justify-center text-slate-400 text-sm">
          Loading FM24 Tactical Workbench...
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<TacticsPage />} />
        <Route path="/database" element={<DatabasePage />} />
        <Route path="/player-matrix" element={<PlayerLabPage />} />
        <Route path="/match-intel" element={<MatchIntelPage />} />
        <Route path="/development" element={<DevelopmentPage />} />
        <Route path="/editor" element={<EditorPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default App;
