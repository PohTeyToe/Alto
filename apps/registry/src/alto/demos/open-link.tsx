import { alto } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";
import { useState } from "react";

export default function OpenLink() {
  const [problem, setProblem] = useState<string>();
  return (
    <div className="demo is-centered">
      <button type="button" className="outline-btn" onClick={() => void alto.openExternal("https://alto-os.com/docs").catch((e: unknown) => setProblem(errorText(e)))}>
        Open the docs site
      </button>
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
