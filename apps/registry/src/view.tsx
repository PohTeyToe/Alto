// A component somebody added, running from its files as they are given. It is code this app doesn't trust, so it runs in
// Pages' sandboxed frame (apps/pages/src/sandbox.tsx), and only once a person asked for it.
import { useCallback, useEffect, useState } from "react";
import { componentsOf, examplePage } from "../../pages/src/react";
import { Frame } from "../../pages/src/sandbox";
import { EXAMPLE, type SandboxFile } from "../backend/src/item";

/** The component as a page: its example.tsx, or with none its first component by itself. */
export async function pageOf(files: SandboxFile[]): Promise<string> {
  const own = files.filter((f) => f.path !== EXAMPLE);
  const example = files.find((f) => f.path === EXAMPLE)?.text.trim();
  const first = componentsOf(own)[0]?.name;
  if (!example && !first) throw new Error("Export a component from a .tsx file to see it here.");
  return examplePage(own, example || `<${first} />`);
}

export function View({ files, dark, title, runs }: { files: SandboxFile[]; dark: boolean; title: string; runs?: number }) {
  const [html, setHtml] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let gone = false;
    setProblem(undefined);
    pageOf(files).then(
      (made) => !gone && setHtml(made),
      (e: unknown) => !gone && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => void (gone = true);
  }, [files]);
  const [height, setHeight] = useState(144);
  const tall = useCallback((said: number) => setHeight(Math.min(480, Math.max(88, Math.ceil(said)))), []);
  if (problem) return <p className="view-problem" role="alert">{problem}</p>;
  return html ? <div className="view" style={{ height }}><Frame className="view-frame" title={title} html={html} running runs={runs} dark={dark} onHeight={tall} /></div> : null;
}
