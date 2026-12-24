// What an answer of /api/cloud/* that isn't ok says, read here for everyone who asks there. Pure.

/** The Worker's own answer (503) while who is signed in can't be read (worker.ts unread): nobody refused anything. */
export const UNREAD_ERROR = "temporarily_unavailable";
/** And while the cloud didn't answer it (worker.ts cloud). */
export const CLOUD_ERROR = "cloud-error";

/**
 * Its code and message. "unavailable" is no answer from the account, to ask again: the Worker couldn't read the
 * sign-in or reach the cloud, or what came says no code. Any other code is a refusal.
 */
export async function refusalOf(res: Response): Promise<{ code: string; message: string }> {
  const body = (await res.json().catch(() => null)) as { error?: string | { code?: string; type?: string; message?: string }; message?: string } | null;
  const wrong = `Something went wrong (${res.status}). Try again.`;
  // The AI gateway's errors name a code where Alto refuses the call, else only the gateway's type (workers/cloud/ai.ts).
  if (body?.error && typeof body.error === "object") return { code: body.error.code ?? body.error.type ?? "provider", message: body.error.message ?? wrong };
  const code = typeof body?.error === "string" ? body.error : "";
  return { code: code && code !== UNREAD_ERROR && code !== CLOUD_ERROR ? code : "unavailable", message: body?.message ?? wrong };
}
