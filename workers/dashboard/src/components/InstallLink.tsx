import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { installFromUrl } from "../lib/apps";
import { openApp } from "../lib/files";
import { openWhenReady } from "../lib/opening";

/** What an install link asks before it installs: the bundle's name and the host it comes from (its publisher). */
function installQuestion(url: string): string {
  let href: URL;
  try {
    href = new URL(url, location.href);
  } catch {
    return `Install the app at ${url}?`;
  }
  const file = href.pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  let name = file;
  try {
    name = decodeURIComponent(file);
  } catch {
    /* left encoded */
  }
  name = name.replace(/\.s?wbn$/i, "") || "this app";
  return `Install ${name} from ${href.host}?\n\nA link asked appOS to install it. Install apps only from publishers you trust.`;
}

/**
 * /?install=<url> gets an app and opens it (install links), once the person says so: any page can link here. In
 * Layout, so it works in the canvas layout too, where Home isn't mounted on "/". Only on "/": an app's page puts its
 * own address, query and all, in the shell's (/apps/<id>?…, src/lib/app-url.ts), so an app could ask for an install
 * from anywhere else, and lose its own query to this.
 */
export function InstallLink() {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const installUrl = pathname === "/" ? params.get("install") : null;
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!installUrl) return;
    setParams({}, { replace: true });
    if (handled.current.has(installUrl)) return;
    handled.current.add(installUrl);
    if (!confirm(installQuestion(installUrl))) return;
    installFromUrl(installUrl)
      .then((app) => openApp(app.id))
      .then(
        (id) => openWhenReady(id, () => navigate(`/apps/${id}`)),
        (e: Error) => alert(`Could not install ${installUrl}: ${e.message}`),
      );
  }, [installUrl, setParams, navigate]);
  return null;
}
