import { alto } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";
import { useState } from "react";

export default function ShareFile() {
  const [problem, setProblem] = useState<string>();
  return (
    <div className="demo is-centered">
      <button type="button" className="solid-btn" onClick={() => void alto.share().then(() => setProblem(undefined), (e: unknown) => setProblem(errorText(e)))}>
        Share this file
      </button>
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
