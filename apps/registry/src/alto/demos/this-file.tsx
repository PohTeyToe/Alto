import { alto } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";
import { useEffect, useState } from "react";

async function about() {
  const [file, { version, build }] = await Promise.all([alto.liveFile(), alto.ready()]);
  return {
    Name: file?.title ?? "Untitled",
    "Lives on": file?.actor ? "A host" : "This device",
    "App version": build === undefined ? version : `${version}, build ${build}`,
  };
}

export default function ThisFile() {
  const [facts, setFacts] = useState<Record<string, string>>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => void about().then(setFacts, (e: unknown) => setProblem(errorText(e))), []);

  if (problem) return <p role="alert">{problem}</p>;
  return (
    <dl className="demo">
      {Object.entries(facts ?? {}).map(([name, value]) => (
        <div key={name} className="demo-row">
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
