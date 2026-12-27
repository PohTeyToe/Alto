import { useState } from "react";

/** One row per moment. Without JavaScript all the moments remain visible in the original table. */
export function UpdateExample({ example }: { example: Element }) {
  const [index, select] = useState(1);
  const [[title, ...subjects], ...steps] = Array.from(example.querySelectorAll("tr"), (tr) =>
    Array.from(tr.cells, (cell) => cell.textContent.trim())
  );
  // Fall back to the author's table if it no longer describes three successive copies.
  if (subjects.length !== 3 || steps.length !== 3 || steps.some((row) => row.length !== 4)) {
    return <div className="doc-table" dangerouslySetInnerHTML={{ __html: example.innerHTML }} />;
  }
  const [step, ...outcomes] = steps[index];
  return (
    <figure className="doc-tour doc-compare">
      <figcaption>{title}<span>Try each step in this example.</span></figcaption>
      <div className="compare-controls" role="group" aria-label="Choose a step in this example">
        {steps.map(([label], i) => (
          <button key={i} type="button" aria-pressed={i === index} onClick={() => select(i)}>{label}</button>
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <dl className="compare-results" aria-label={step}>
          {subjects.map((subject, i) => (
            <div key={subject}>
              <dt>
                <Scorekeeper undo={i <= index} />
                {subject}
              </dt>
              <dd>{outcomes[i]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </figure>
  );
}

function Scorekeeper({ undo }: { undo: boolean }) {
  return (
    <svg className="compare-app" viewBox="0 0 86 64" fill="none" aria-hidden>
      <rect x="1" y="1" width="84" height="62" rx="8" fill="var(--bg)" stroke="var(--border)" />
      <rect x="7" y="7" width="34" height="32" rx="5" fill="#ffe894" />
      <rect x="45" y="7" width="34" height="32" rx="5" fill="#a7dcf9" />
      <g textAnchor="middle" fontWeight="500">
        <text x="24" y="29" fill="#38280d" fontSize="16">2</text>
        <text x="62" y="29" fill="#19374c" fontSize="16">1</text>
        {undo && <text x="43" y="55" fontSize="11" fill="var(--fg)">Undo</text>}
      </g>
    </svg>
  );
}
