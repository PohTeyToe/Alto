import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./Layout";
import { Dashboard } from "./pages/Dashboard";
import { AppRoute } from "./pages/AppView";
import { Dev } from "./pages/Dev";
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
          {/* The docs are the Docs app now (apps/docs); old links go home. */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
