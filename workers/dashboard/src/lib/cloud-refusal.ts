// What an answer of /api/cloud/* that isn't ok says, read here for everyone who asks there. Pure.

/**
 * Whether the cloud said no on purpose, or gave no answer: accounts or the cloud out of reach, cut off by a deploy, too
 * busy (429). The status says it, never a list of codes. 501 (this Alto doesn't have that) and 507 (full) are a no, and
 * whatever else means one in the cloud answers with a 4xx.
 */
const saidNo = (status: number): boolean => (status < 500 ? status !== 429 : status === 501 || status === 507);

export interface Refusal {
  code: string;
  message: string;
  /** False: nobody decided anything, so asking again may well work. */
  answered: boolean;
}

/** The refusal in a body already read. `noAnswer`: the code its caller's callers know for no answer. */
export function readRefusal(status: number, body: unknown, noAnswer = "unavailable"): Refusal {
  const said = body as { error?: string | { code?: string; type?: string; message?: string }; message?: string } | null | undefined;
  const wrong = `Something went wrong (${status}). Try again.`;
  const error = said?.error;
  // A page of a proxy's on the way says no code: nobody's no.
  const answered = !!error && saidNo(status);
  // The AI gateway's errors name a code where Alto refuses the call, else only the gateway's type (workers/cloud/ai.ts).
  if (error && typeof error === "object") return { code: error.code ?? error.type ?? "provider", message: error.message ?? wrong, answered };
  // A 429 names the limit, which its caller may tell the person of.
  return { code: error && (answered || status === 429) ? error : noAnswer, message: said?.message ?? wrong, answered };
}

export const refusalOf = async (res: Response): Promise<Refusal> => readRefusal(res.status, await res.json().catch(() => null));
