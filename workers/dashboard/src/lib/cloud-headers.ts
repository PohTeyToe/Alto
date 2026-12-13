// Headers the dashboard Worker, the shell and the cloud agree on (workers/dashboard/worker.ts, workers/cloud).

/** The client's IP, set by the dashboard Worker from CF-Connecting-IP (anything the client sent is dropped): for the cloud's per-IP limits. */
export const CLIENT_IP_HEADER = "x-appos-client-ip";
/** On an app backend's answer: the role the request ran with, set by the cloud and never by the app. */
export const ROLE_HEADER = "x-appos-role";
/** On an AI call's answer, for the shell and not the app: why the cloud refused it, and when the call started. */
export const AI_REFUSED_HEADER = "x-appos-ai-refused";
export const AI_SINCE_HEADER = "x-appos-ai-since";
