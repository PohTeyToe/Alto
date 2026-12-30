// The app or the file: with the app, Jo counts alone; in the file, you count together. After "Web apps as files" in the docs.
import { Add01Icon } from "@hugeicons/core-free-icons";
import { Icon } from "alto-ui/kit/icons";
import { NumberPop } from "alto-ui/kit/number-pop";
import { Segments } from "alto-ui/kit/selection";
import { useState } from "react";
import "./widget.css";
import "./send-or-share.css";

export default function SendOrShare() {
  const [how, setHow] = useState<"app" | "file">("app");
  const [yours, setYours] = useState(12);
  const [jos, setJos] = useState(0);
  const file = how === "file";
  const screens = [
    { who: "You", count: yours, add: () => setYours(yours + 1) },
    { who: "Jo", count: file ? yours : jos, add: () => (file ? setYours(yours + 1) : setJos(jos + 1)) },
  ];
  return (
    <section className="widget is-card send-or-share">
      <h2>Send the app, or share the file</h2>
      <p>You count guests at one door, Jo at the other. Try both ways, and add a few.</p>
      <div className="send-or-share-doors" data-file={file || undefined}>
        {screens.map(({ who, count, add }) => (
          <div key={who}>
            <small>{who}</small>
            <NumberPop value={count} />
            <button type="button" aria-label={`Add a guest as ${who}`} onClick={add}>
              <Icon name={Add01Icon} size={20} />
            </button>
          </div>
        ))}
        <i aria-hidden />
      </div>
      <Segments label="What Jo gets" value={how} options={[{ value: "app", label: "Send the app" }, { value: "file", label: "Share the file" }]} onChange={setHow} />
      <p className="send-or-share-says" aria-live="polite">{file ? "Jo is in your file. You both see one count." : "Jo has the same app, and a count of their own."}</p>
    </section>
  );
}
