import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./Layout";
import { Dashboard } from "./pages/Dashboard";
import { AppRoute } from "./pages/AppView";
import { FileOpen } from "./pages/FileOpen";
import { Dev } from "./pages/Dev";
import { Settings } from "./pages/Settings";
import { ShareOpen } from "./pages/ShareOpen";
import { ShareViewer } from "./share/Viewer";
import { startUpdateChecks } from "./lib/updates";
import { startPwa } from "./lib/pwa";
import { pinViewport } from "./lib/viewport";
import { startLocalHost } from "./lib/actors/local-pairing";
import "./styles.css";

startUpdateChecks();
startPwa();
pinViewport();
void startLocalHost();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        {/* A shared canvas frame, in any browser: no shell around it. */}
        <Route path="share/:id" element={<ShareViewer />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="apps/:id" element={<AppRoute />} />
          <Route path="a/:did/:room" element={<ShareOpen />} />
          <Route path="a/:did" element={<ShareOpen />} />
          <Route path="f/:id" element={<FileOpen />} />
          <Route path="dev" element={<Dev />} />
          <Route path="dev/:id" element={<Dev />} />
          <Route path="settings" element={<Settings />} />
          {/* The docs are the Docs app now (apps/docs); old links go home. */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
