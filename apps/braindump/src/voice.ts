// Speech-to-text via Alto's voice recognizer, with browser SpeechRecognition fallback in local dev.
import { alto } from "@alto-os/sdk";
import { useCallback, useEffect, useRef, useState } from "react";

/** The browser's own speech recognition, for local development outside Alto (Chrome has it). */
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
};
const BrowserRecognition: (new () => Recognition) | undefined = import.meta.env
  .DEV
  ? ((window as any).SpeechRecognition ??
    (window as any).webkitSpeechRecognition)
  : undefined;

/** Speech-to-text via Alto's voice recognizer, falling back to browser SpeechRecognition in local dev. */
export function useVoice({
  onPhrase,
  onProblem,
}: {
  onPhrase: (phrase: string) => void;
  onProblem: (problem: string | undefined) => void;
}) {
  const stopVoice = useRef<(() => void) | null>(null);
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState("");
  const [level, setLevel] = useState(0);
  const phraseRef = useRef(onPhrase);
  phraseRef.current = onPhrase;
  const problemRef = useRef(onProblem);
  problemRef.current = onProblem;

  function listenInBrowser() {
    const rec = new BrowserRecognition!();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) phraseRef.current(e.results[i][0].transcript);
        else interim += e.results[i][0].transcript;
      }
      setPartial(interim);
    };
    rec.onerror = (e) => problemRef.current(`The microphone stopped (${e.error}).`);
    rec.onend = () => {
      stopVoice.current = null;
      setListening(false);
      setPartial("");
    };
    stopVoice.current = () => rec.stop();
    setListening(true);
    rec.start();
  }

  function listen() {
    // A session is still starting (the shell asks for the mic and picks a recognizer first): a second one would hear
    // the same words and add each phrase twice.
    if (stopVoice.current) return;
    problemRef.current(undefined);
    let failed: string | undefined;
    const session = alto.voice.transcribe(
      { language: navigator.language || "en-US" },
      (e) => {
        if (e.event === "listening") setListening(true);
        else if (e.event === "level") setLevel(e.level);
        else if (e.event === "partial") setPartial(e.text);
        else if (e.event === "final") {
          setPartial("");
          phraseRef.current(e.text);
        } else if (e.event === "error") failed = e.message;
        else if (e.event === "end") {
          stopVoice.current = null;
          setListening(false);
          setPartial("");
          setLevel(0);
          // Outside Alto (local development) the browser's own recognition stands in.
          if (failed && BrowserRecognition) listenInBrowser();
          else if (failed) problemRef.current(failed);
        }
      },
    );
    stopVoice.current = () => session.stop();
  }

  useEffect(() => () => stopVoice.current?.(), []);

  const stop = useCallback(() => {
    stopVoice.current?.();
  }, []);

  const clearPartial = useCallback(() => {
    setPartial("");
  }, []);

  return { listening, partial, level, listen, stop, clearPartial };
}
