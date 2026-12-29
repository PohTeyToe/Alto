// Riff as an Alto app: the store apps' static bundle (apps/static-app.vite.ts), published with
// scripts/app-publish.mjs. Everything runs in the app's frame; AI and transcription come from the shell
// (alto.LanguageModel, alto.voice).
import { staticApp } from "../static-app.vite.ts";

export default staticApp(import.meta.dirname, 10065, { startup: ["src/app.tsx"], backend: "backend/index.ts" });
