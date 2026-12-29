// An answer an app can't wait for without end: what one of the person's files says of itself, asked of its host for a list
// of them. A call to a file has no deadline of its own, so a list that waits for every file, and is read once at a time,
// would stand still for good on one answer that got lost.
//
//   const about = await inTime(alto.liveWorkers.open(file.actor).then((w) => w.call<About>("about")));

/** How long one of a list's files has to answer. */
const ANSWER_MS = 8_000;

/** `answer`, or a rejection once it has taken longer than `ms`: the caller lists the file as it last knew it. What was asked goes on, and is dropped. */
export function inTime<T>(answer: Promise<T>, ms = ANSWER_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("It didn't answer in time.")), ms)));
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}
