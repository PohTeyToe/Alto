// Every piece rendered as a server does, with no browser there: a Next.js page renders them so before a browser has them.
// serve.ts runs this, before a landing (check.ts) and as the dashboard is built.
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";

/** The pieces that need the browser to render, and why. */
export const failed: string[] = [];
for (const [file, load] of Object.entries(import.meta.glob<ComponentType>("../kit/src/examples/*.tsx", { import: "default" }))) {
  try {
    const Piece = await load();
    renderToString(<Piece />);
  } catch (e) {
    failed.push(`${file.split("/").at(-1)!.replace(".tsx", "")}: ${e instanceof Error ? e.message : e}`);
  }
}
