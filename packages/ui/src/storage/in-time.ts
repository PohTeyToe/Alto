// An answer an app can't wait for without end: what one of the person's files says of itself, asked of its host for a list
// of them. A call to a file has no deadline of its own, so a list that waits for every file, and is read once at a time,
// would stand still for good on one answer that got lost.
//
//   const about = await inTime(alto.liveWorkers.open(file.actor).then((w) => w.call<About>("about")));

/** How long one of a list's files has to answer. */
const ANSWER_MS = 8_000;

/** `answer`, or a rejection once it has taken longer than that: the caller lists the file as it last knew it. What was asked goes on, and is dropped. */
export function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("It didn't answer in time.")), ANSWER_MS)));
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** Publishes a list's replies together at the next paint, or on a timer while the page has no frames. */
export function listFrame(draw: () => void) {
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = undefined;
  };
  const run = () => (stop(), draw());
  const soon = () => {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(run);
    timer = setTimeout(run, 100);
  };
  return { soon, stop };
}
