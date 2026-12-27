import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ProtectedDashboardRoute, ProtectedPage } from "./pages/dashboard.jsx";
import { ShortPage } from "./pages/shortPage.jsx";
import {
  ProjectScriptsPage,
  ScriptEditorPage,
  ScriptGenerationPage,
} from "./pages/scriptPages.jsx";

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function App() {
  return import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ? <ClerkStudio /> : <Studio />;
}

function ClerkStudio() {
  const { userId, sessionId } = useAuth();
  // Drop private queries and unsaved editor state when the active account changes.
  return <Studio key={sessionId ?? userId ?? "signed-out"} />;
}

function Studio() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<ProtectedDashboardRoute />} />
          <Route path="/projects" element={<ProtectedDashboardRoute />} />
          <Route path="/create/:jobId" element={<ProtectedPage component={ShortPage} />} />
          <Route
            path="/projects/:projectId/scripts"
            element={<ProtectedPage component={ProjectScriptsPage} />}
          />
          <Route
            path="/projects/:projectId/scripts/new"
            element={<ProtectedPage component={ScriptGenerationPage} />}
          />
          <Route
            path="/scripts/:scriptId"
            element={<ProtectedPage component={ScriptEditorPage} />}
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
