import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { installFromFile } from "../lib/apps";

function hasFiles(e: DragEvent) {
  return [...(e.dataTransfer?.types ?? [])].includes("Files");
}

/**
 * Installs a .wbn dropped anywhere on the page. Shows a full-page overlay
 * while a file is dragged over, then returns to the home screen.
 */
export function DropToInstall() {
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const depth = useRef(0);
  const navigate = useNavigate();

  useEffect(() => {
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const onDrop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length === 0) return;
      navigate("/");
      for (const file of files) {
        try {
          const app = await installFromFile(file);
          setMessage({ text: `Installed ${app.name}`, error: false });
        } catch (error) {
          setMessage({
            text: error instanceof Error ? error.message : String(error),
            error: true,
          });
        }
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [navigate]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.error ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [message]);

  return (
    <>
      {dragging && (
        <div className="drop-overlay" aria-hidden>
          <span>Drop to install</span>
        </div>
      )}
      {message && (
        <div className={`toast${message.error ? " error" : ""}`} role="status">
          {message.text}
        </div>
      )}
    </>
  );
}
