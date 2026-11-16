import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import {
  fetchBundle,
  installBundle,
  listApps,
  removeApp,
  sourceLabel,
  type AppSource,
  type AppSummary,
} from "../lib/apps";
import { markOpenStart } from "../lib/sandbox";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function Dashboard() {
  const [apps, setApps] = useState<AppSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [url, setUrl] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const refresh = () => listApps().then(setApps, (e: Error) => setError(e.message));
  useEffect(() => {
    void refresh();
  }, []);

  async function install(load: () => Promise<{ bytes: ArrayBuffer; source: AppSource }>) {
    setBusy(true);
    setError(null);
    try {
      const { bytes, source } = await load();
      const app = await installBundle(bytes, source);
      await refresh();
      markOpenStart();
      navigate(`/apps/${app.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function installFile(file: File) {
    if (!file.name.toLowerCase().endsWith(".wbn")) {
      setError("Only Web Bundles (.wbn) are supported for now.");
      return;
    }
    void install(async () => ({ bytes: await file.arrayBuffer(), source: { kind: "file", value: file.name } }));
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) installFile(file);
  }

  function onSubmitUrl(e: FormEvent) {
    e.preventDefault();
    const target = url.trim();
    if (!target) return;
    void install(async () => {
      const href = new URL(target, location.href).href;
      return { bytes: await fetchBundle(href), source: { kind: "url", value: href } };
    });
    setUrl("");
  }

  return (
    <div className="page">
      <div
        className={`dropzone${dragging ? " dragging" : ""}`}
        role="button"
        tabIndex={0}
        onClick={() => fileInput.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") fileInput.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {busy ? "Installing…" : "Drop an app or paste a URL"}
        <span className="hint">Web Bundle (.wbn)</span>
        <input
          ref={fileInput}
          type="file"
          accept=".wbn"
          hidden
          data-testid="file-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) installFile(file);
            e.target.value = "";
          }}
        />
      </div>

      <form className="url-form" onSubmit={onSubmitUrl}>
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/app.wbn"
          aria-label="Bundle URL"
        />
        <button type="submit" disabled={busy || !url.trim()}>
          Load
        </button>
      </form>

      {error && <p className="error">{error}</p>}

      <section className="apps">
        <h2>Apps</h2>
        {apps && apps.length === 0 && <p className="muted">No apps yet.</p>}
        {apps && apps.length > 0 && (
          <ul className="app-list">
            {apps.map((app) => (
              <li key={app.id}>
                <Link to={`/apps/${app.id}`} className="app-name" onClick={markOpenStart}>
                  {app.name}
                </Link>
                <span className="muted">
                  {formatSize(app.size)} · <code>{sourceLabel(app)}</code>
                </span>
                <button
                  className="ghost"
                  onClick={async () => {
                    await removeApp(app.id);
                    await refresh();
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
