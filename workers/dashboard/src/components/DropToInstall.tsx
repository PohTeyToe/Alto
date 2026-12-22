import { lazy, useEffect, useMemo, useRef, useState } from "react";
import { LazyPart } from "./ErrorBoundary";
import { useNavigate } from "react-router";
import { installFromFile, openFile } from "../lib/apps";
import { consumeLaunchQueue } from "../lib/pwa";
import { Toasts, type Toast } from "alto-ui/kit/toasts";

const INSTALL_FILES = "alto:install-files";

/** Installs files the same way a drop does (useAppFilePicker). */
function installFiles(files: File[]) {
  window.dispatchEvent(new CustomEvent<File[]>(INSTALL_FILES, { detail: files }));
}

const AppFileDialog = lazy(() => import("./AppFileDialog"));

/**
 * Add's "App file…" (Home's, Dev's): a dialog with a file dropper that installs what is dropped or picked like a drop
 * on the page. Render `input`, open it with `pick`.
 */
export function useAppFilePicker() {
  const [open, setOpen] = useState(false);
  return {
    pick: () => setOpen(true),
    input: open && (
      <LazyPart>
        <AppFileDialog onClose={() => setOpen(false)} onFile={(file) => installFiles([file])} />
      </LazyPart>
    ),
  };
}

function hasFiles(e: DragEvent) {
  return [...(e.dataTransfer?.types ?? [])].includes("Files");
}

/** The pointer left the window: a dragleave into nothing, or onto its edge (WebKit gives no relatedTarget at all). */
function leftWindow(e: DragEvent) {
  return e.relatedTarget === null && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight);
}

/**
 * Installs a .wbn dropped anywhere on the page, or picked with an
 * Upload button (useAppFilePicker), or opened with installed Alto (the
 * manifest's file_handlers, Chromium). Shows a full-page overlay
 * while a file is dragged over, then returns to the home screen. A drag that
 * starts in the page (an image, a link) is never an install, though Chromium
 * and WebKit give a dragged image "Files" too.
 */
export function DropToInstall() {
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState<Toast | null>(null);
  const depth = useRef(0);
  const navigate = useNavigate();

  useEffect(() => {
    let last = 0;
    const say = (text: string, problem = false) => setMessage({ id: ++last, text, problem });
    const failed = (error: unknown) => say(error instanceof Error ? error.message : String(error), true);
    // dragstart fires only for a drag from this page; dragend, wherever it was dropped or if it was cancelled.
    let inside = false;
    const clear = () => {
      depth.current = 0;
      setDragging(false);
    };
    const onStart = () => {
      inside = true;
      clear();
    };
    const onEnd = () => {
      inside = false;
      clear();
    };
    const onEnter = (e: DragEvent) => {
      if (inside || !hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (inside || !hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
    };
    // Each element entered is left again: the count reaches 0 when the drag leaves the page.
    const onLeave = (e: DragEvent) => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0 || leftWindow(e)) clear();
    };
    // A drop or Upload puts the app on Home (organizing, like a desktop).
    const install = async (files: File[]) => {
      if (files.length === 0) return;
      navigate("/");
      for (const file of files) {
        try {
          const app = await installFromFile(file);
          say(`Added ${app.name}`);
        } catch (error) {
          failed(error);
        }
      }
    };
    // A file opened with installed Alto just runs: its live file goes to Recent.
    const open = async (files: File[]) => {
      for (const file of files) {
        try {
          const id = await openFile(file);
          navigate(`/apps/${id}`);
        } catch (error) {
          failed(error);
        }
      }
    };
    const onDrop = (e: DragEvent) => {
      clear();
      if (inside || !hasFiles(e)) return;
      if (e.defaultPrevented) return;
      e.preventDefault();
      void install([...(e.dataTransfer?.files ?? [])]);
    };
    const onInstall = (e: Event) => void install((e as CustomEvent<File[]>).detail);
    // A .wbn opened with installed Alto (manifest file_handlers).
    consumeLaunchQueue((files) => void open(files));
    window.addEventListener(INSTALL_FILES, onInstall);
    window.addEventListener("dragstart", onStart);
    window.addEventListener("dragend", onEnd);
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragstart", onStart);
      window.removeEventListener("dragend", onEnd);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener(INSTALL_FILES, onInstall);
    };
  }, [navigate]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.problem ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [message]);

  // One list for one message: Toasts takes a new list as a change.
  const toasts = useMemo(() => (message ? [message] : []), [message]);

  return (
    <>
      {dragging && (
        <div className="drop-overlay fixed inset-0 z-30 grid place-items-center p-3 bg-[color-mix(in_srgb,var(--bg)_82%,transparent)] [backdrop-filter:blur(6px)] pointer-events-none [&_span]:grid [&_span]:place-items-center [&_span]:w-full [&_span]:h-full [&_span]:[border:1.5px_dashed_var(--muted)] [&_span]:rounded-lg [&_span]:text-foreground [&_span]:text-[length:15px] [&_span]:font-book" aria-hidden>
          <span>Drop to install</span>
        </div>
      )}
      <Toasts toasts={toasts} top="calc(var(--header-h) + 8px)" onClose={() => setMessage(null)} />
    </>
  );
}
