import { alto, type AppFile } from "@alto-os/sdk";
import { ago } from "alto-ui/ago";
import { errorText } from "alto-ui/error-text";
import { useEffect, useState } from "react";

export default function RecentFiles() {
  const [files, setFiles] = useState<AppFile[]>();
  const [problem, setProblem] = useState<string>();
  const failed = (e: unknown) => setProblem(errorText(e));
  useEffect(() => void alto.files.recent({ limit: 4 }).then(setFiles, failed), []);

  if (problem) return <p role="alert">{problem}</p>;
  if (files?.length === 0) return <p>No files opened on this device yet.</p>;
  return (
    <ul className="demo">
      {files?.map((file) => (
        <li key={file.address}>
          <button type="button" className="demo-row" onClick={() => void alto.files.open(file.address).catch(failed)}>
            <span>{file.name}</span>
            <small>{file.openedAt ? ago(file.openedAt) : file.host}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}
