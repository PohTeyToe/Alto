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

const visible = new Set<HTMLElement>();
let observer: IntersectionObserver | undefined;

/** The same file may have a row in both Pinned and the main list. */
export function listRow(row: HTMLElement | null) {
  if (!row || typeof IntersectionObserver === "undefined") return;
  observer ??= new IntersectionObserver((changes) => {
    for (const { target, isIntersecting } of changes) {
      if (!(target instanceof HTMLElement)) continue;
      if (isIntersecting && target.isConnected) visible.add(target);
      else visible.delete(target);
    }
  });
  observer.observe(row);
  return () => {
    observer?.unobserve(row);
    visible.delete(row);
  };
}

/** Request order only. All reads start in the same turn, including on a hidden page. */
export function visibleFirst<T extends { file: { address: string } }>(rows: T[], order = rows): number[] {
  const positions = order === rows ? undefined : new Map(rows.map(({ file }, i) => [file, i]));
  const addresses = new Set([...visible].map((row) => row.dataset.listAddress));
  const first: number[] = [];
  const rest: number[] = [];
  for (const [i, { file }] of order.entries()) (addresses.has(file.address) ? first : rest).push(positions?.get(file) ?? i);
  return first.concat(rest);
}
