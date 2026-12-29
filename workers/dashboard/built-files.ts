/**
 * A built file's path: named by its contents' hash, under the shell's /assets/ or the landing page's /explore/assets/.
 * Those and nothing else are kept in the bucket alto-built-files (by the deploy) and read from it (the Worker's keptFile).
 */
export const HASHED_FILE = /^\/(?:explore\/)?assets\/[\w.-]+-[\w-]{8,64}\.(?:js|css|jpg|png|svg|webp|woff2|wasm|json)$/;
