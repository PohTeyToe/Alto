import { alto } from "@alto-os/sdk";
import { putMeta } from "./store";
import { openWeb, readOpenWeb } from "./clone-view";
import { render } from "./render";
import { server } from "./repository";
import { meta, redraw, setMeta } from "./state";

export const NEW_NAME = "New repository";
/** The name a file was given in New, if it was: not the shell's own default (the app's name, now or before Dec 22, 2026, maybe numbered). */
export const typedName = (title?: string) => {
  const name = title?.replace(/\s+/g, " ").trim().slice(0, 80);
  return name && !/^(Forge|CodeStorage)( \d+)?$/.test(name) ? name : undefined;
};

// --- The name

export function nameFile(): Promise<void> {
  document.title = meta.name;
  redraw();
  return alto.setTitle(meta.name).catch(() => {});
}

export async function rename(name: string) {
  const next = name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!next || next === meta.name) return;
  // On the server the name is the repository's (its file's title everywhere).
  if (server) await server.setName(next);
  setMeta({ ...meta, name: next });
  await putMeta(meta);
  // The file's name is in its address: the clone URL follows it.
  await nameFile();
  if (openWeb) await readOpenWeb();
  await render();
}
