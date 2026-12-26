import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ProtectedDashboardRoute, ProtectedPage } from "./pages/dashboard.jsx";
import { ShortPage } from "./pages/shortPage.jsx";
import {
  ProjectScriptsPage,
  ScriptEditorPage,
  ScriptGenerationPage,
} from "./pages/scriptPages.jsx";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function App() {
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
