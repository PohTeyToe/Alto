import { createRequire } from "node:module";
import { build } from "esbuild-wasm";

export async function importRuntime(entry) {
  const { outputFiles } = await build({ ...entry, bundle: true, write: false, format: "esm", platform: "neutral", external: ["cloudflare:*", "node:*"], logLevel: "error" });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
}

export function importMiniflare(caller) {
  const wrangler = createRequire(caller).resolve("wrangler/package.json");
  return import(createRequire(wrangler).resolve("miniflare"));
}
