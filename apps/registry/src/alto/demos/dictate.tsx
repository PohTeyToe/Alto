import { Mic01Icon, StopIcon } from "@hugeicons/core-free-icons";
import { alto } from "@alto-os/sdk";
import { Icon } from "alto-ui/kit";
import { useEffect, useRef, useState } from "react";

export default function Dictate() {
  const [said, setSaid] = useState("");
  const [guess, setGuess] = useState("");
  const [problem, setProblem] = useState<string>();
  const [on, setOn] = useState(false);
  const listening = useRef<{ stop(): void }>(undefined);
  useEffect(() => () => listening.current?.stop(), []);

  function start() {
    setSaid("");
    setProblem(undefined);
    setOn(true);
    listening.current = alto.voice.transcribe({}, (event) => {
      if (event.event === "partial") setGuess(event.text);
      if (event.event === "final") {
        setSaid((now) => `${now} ${event.text}`.trim());
        setGuess("");
      }
      if (event.event === "error") setProblem(event.message);
      if (event.event === "end") {
        setGuess("");
        setOn(false);
      }
    });
  }

  return (
    <div className="demo is-centered">
      <p aria-live="polite">{problem ?? (`${said} ${guess}`.trim() || (on ? "Listening" : "Press, and say something."))}</p>
      <button type="button" className="outline-btn" onClick={() => (on ? listening.current?.stop() : start())}>
        <Icon name={on ? StopIcon : Mic01Icon} />
        {on ? "Stop" : "Dictate"}
      </button>
    </div>
  );
}
