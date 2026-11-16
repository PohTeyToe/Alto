import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./Layout";
import { Dashboard } from "./pages/Dashboard";
import { AppRoute } from "./pages/AppView";
import { DocsLayout } from "./pages/docs/DocsLayout";
import { AppFiles } from "./pages/docs/AppFiles";
import { Codex } from "./pages/docs/Codex";
import { Hosting } from "./pages/docs/Hosting";
import { Signing } from "./pages/docs/Signing";
import { Dev } from "./pages/Dev";
import { Updates } from "./pages/docs/Updates";
import { CloudBackends } from "./pages/docs/CloudBackends";
import { ShareOpen } from "./pages/ShareOpen";
import { startUpdateChecks } from "./lib/updates";
import { pruneTemporaryApps } from "./lib/apps";
import { startPwa } from "./lib/pwa";
import { pinViewport } from "./lib/viewport";
import "./styles.css";

startUpdateChecks();
startPwa();
void pruneTemporaryApps().catch(() => {});
pinViewport();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="apps/:id" element={<AppRoute />} />
          <Route path="a/:did/:room" element={<ShareOpen />} />
          <Route path="a/:did" element={<ShareOpen />} />
          <Route path="dev" element={<Dev />} />
          <Route path="dev/:id" element={<Dev />} />
          <Route path="docs" element={<DocsLayout />}>
            <Route index element={<Navigate to="app-files" replace />} />
            <Route path="app-files" element={<AppFiles />} />
            <Route path="signing" element={<Signing />} />
            <Route path="updates" element={<Updates />} />
            <Route path="cloud" element={<CloudBackends />} />
            <Route path="codex" element={<Codex />} />
            <Route path="hosting" element={<Hosting />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
