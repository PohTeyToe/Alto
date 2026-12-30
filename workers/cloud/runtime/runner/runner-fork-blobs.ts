import { sha256Hex } from "../../../../packages/app-bundle/src/swbn/digest";
import { r2Objects, type BlobInfo, type Blobs } from "../../files/storage/blobs";
import type { appRunner, StorageDid } from "../../identity/did/did-alias";
import type { Env } from "../../platform/config";
import { instanceName } from "../../routing";
import type { Meta } from "./app-runner";

type Fork = NonNullable<Meta["forking"]>;

interface ForkDestination {
  forking(from: Fork["from"]): Meta | undefined;
  storageDid(did: string): Promise<StorageDid>;
  source(file: Fork["from"] & { app: StorageDid }): Pick<ReturnType<typeof appRunner>, "platformForkBlobIndex">;
  bucket(): Env["BLOBS"];
  blobs(): Promise<Pick<Blobs, "adoptPart" | "dropParts" | "adopt">>;
  keep(meta: Meta, after: { at: number; key: string } | undefined, part: number): void;
  purging(): boolean | undefined;
}

export class RunnerForkBlobs {
  readonly #file: ForkDestination;

  constructor(file: ForkDestination) {
    this.#file = file;
  }

  /**
   * Copies up to `budget` parts of the blobs of the file this fork is of, from where the last call stopped: each
   * blob's parts, then its row. A blob that went from that file meanwhile is left out. `done` once none is left.
   */
  async copy(from: Fork["from"], budget: number): Promise<{ done: boolean } | null> {
    const meta = this.#file.forking(from);
    if (!meta) return null;
    // The file this is a fork of, as the forking runner named it: mapped, as any DID this runner is handed.
    const file = { ...from, app: await this.#file.storageDid(from.app) };
    const source = this.#file.source(file);
    const theirs = r2Objects(this.#file.bucket(), await sha256Hex(new TextEncoder().encode(instanceName(file.app, file))));
    const mine = await this.#file.blobs();
    let { after, part = 0 } = meta.forking!.blobs ?? {};
    const keep = () => this.#file.keep(meta, after, part);
    for (;;) {
      const page: (BlobInfo & { first?: string })[] = await source.platformForkBlobIndex(after, 50);
      if (!page.length) return { done: true };
      for (const info of page) {
        let gone = false;
        for (; part < info.parts; part++) {
          if (budget-- <= 0) {
            keep();
            return { done: false };
          }
          const bytes = await theirs.get(part === 0 && info.first ? info.first : `${info.key}/${part}`);
          if (!bytes) {
            gone = true;
            break;
          }
          // Given up meanwhile (#purge).
          if (!this.#file.forking(from) || this.#file.purging()) return null;
          await mine.adoptPart(info.key, part, bytes);
        }
        if (gone) await mine.dropParts(info.key, part);
        else mine.adopt(info);
        after = { at: info.at, key: info.key };
        part = 0;
        keep();
      }
    }
  }
}
