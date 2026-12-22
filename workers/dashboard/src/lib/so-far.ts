/** How long an answer that is still missing parts waits for them before it is shown without. */
export const SO_FAR_MS = 700;

/**
 * Waits for every part. `got` hears that there is something to show: once SO_FAR_MS is over, and again with each part
 * that comes after, but the last (the caller has them all then).
 */
export async function asTheyCome(parts: readonly Promise<unknown>[], got?: () => void): Promise<void> {
  let left = parts.length;
  let late = false;
  const timer = got && setTimeout(() => ((late = true), got()), SO_FAR_MS);
  try {
    await Promise.all(parts.map((p) => p.then(() => --left > 0 && late && got?.())));
  } finally {
    clearTimeout(timer);
  }
}
