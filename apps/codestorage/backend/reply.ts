// Uncached JSON responses for Forge's LiveWorker API.

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export const error = (status: number, code: string, message: string) => json({ error: code, message }, status);
