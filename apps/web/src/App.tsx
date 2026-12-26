import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './components/AppShell';
import { LoadingState } from './components/ui';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { NotesPage } from './pages/NotesPage';
import { KnowledgeListPage } from './pages/KnowledgeListPage';
import { KnowledgeDetailPage } from './pages/KnowledgeDetailPage';
import { RecordingsPage } from './pages/RecordingsPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotFoundPage } from './pages/NotFoundPage';

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, sessionError, refreshUser } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center" style={{ backgroundColor: 'var(--wb-canvas)' }}>
        <LoadingState label="正在验证登录状态…" />
      </div>
    );
  }

  if (sessionError) {
    return (
      <main className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p role="alert">{sessionError}</p>
        <button className="wb-btn wb-btn-primary" onClick={() => void refreshUser()}>重新验证</button>
      </main>
    );
  }

  if (!user) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/auth?redirect=${redirect}`} replace />;
  }

  return <AppShell>{children}</AppShell>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/auth" element={<AuthPage />} />

      <Route path="/" element={<ProtectedLayout><HomePage /></ProtectedLayout>} />

      <Route path="/notes" element={<ProtectedLayout><NotesPage /></ProtectedLayout>} />
      <Route path="/notes/new" element={<ProtectedLayout><NotesPage isNew /></ProtectedLayout>} />
      <Route path="/notes/recordings" element={<ProtectedLayout><RecordingsPage /></ProtectedLayout>} />
      <Route path="/notes/:id" element={<ProtectedLayout><NotesPage /></ProtectedLayout>} />

      <Route path="/workspace" element={<Navigate to="/workspace/knowledge" replace />} />
      <Route path="/workspace/knowledge" element={<ProtectedLayout><KnowledgeListPage /></ProtectedLayout>} />
      <Route path="/workspace/knowledge/create" element={<ProtectedLayout><KnowledgeListPage openCreateOnMount /></ProtectedLayout>} />
      <Route path="/workspace/knowledge/:id" element={<ProtectedLayout><KnowledgeDetailPage /></ProtectedLayout>} />

      <Route path="/settings" element={<Navigate to="/settings/models" replace />} />
      <Route path="/settings/:tab" element={<ProtectedLayout><SettingsPage /></ProtectedLayout>} />

      {/* Legacy admin routes mapped cleanly into the 4-tab settings center */}
      <Route path="/admin" element={<Navigate to="/settings/models" replace />} />
      <Route path="/admin/settings" element={<Navigate to="/settings/models" replace />} />
      <Route path="/admin/settings/:tab" element={<Navigate to="/settings/models" replace />} />
      <Route path="/admin/users" element={<Navigate to="/settings/account" replace />} />
      <Route path="/admin/users/:tab" element={<Navigate to="/settings/account" replace />} />

      <Route path="/error" element={<NotFoundPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
