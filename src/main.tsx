import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./Layout";
import { Dashboard } from "./pages/Dashboard";
import { AppView } from "./pages/AppView";
import { DocsLayout } from "./pages/docs/DocsLayout";
import { AppFiles } from "./pages/docs/AppFiles";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="apps/:id" element={<AppView />} />
          <Route path="docs" element={<DocsLayout />}>
            <Route index element={<Navigate to="app-files" replace />} />
            <Route path="app-files" element={<AppFiles />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
