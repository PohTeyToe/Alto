/**
 * The apps whose new files start as drafts: on the Alto cloud, but in none of the person's folders until they save them.
 * Only apps that offer Save themselves (alto.files.save()); any other app's new file is an ordinary one, since its
 * draft could hardly be saved. Both the shell (New) and the cloud (Drive) go by this list.
 */
const DRAFT_APPS: ReadonlySet<string> = new Set(["did:web:appos.assistant-ui.workers.dev:apps:canvas", "did:web:alto-os.com:apps:canvas"]);

export const startsAsDraft = (did: string) => DRAFT_APPS.has(did);
