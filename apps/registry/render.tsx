// Every piece rendered as a server does, with no browser there: a Next.js page renders them so before a browser has them.
// serve.ts runs this as the dashboard is built, so a piece that needs the browser to render stops the build by its name.
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";

for (const [file, load] of Object.entries(import.meta.glob<ComponentType>("../kit/src/examples/*.tsx", { import: "default" }))) {
  try {
    const Piece = await load();
    renderToString(<Piece />);
  } catch (e) {
    throw new Error(`registry: ${file.split("/").at(-1)} can't be rendered on a server.`, { cause: e });
  }
}
