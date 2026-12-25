// What one of us does by hand with a private move (own-moves.ts), over a remote service binding with our Cloudflare login
// (scripts/key-moves.mjs), as a restore is (restore.ts). No request, app or person has a path here.
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Env } from "./worker";

export class KeyMovesEntry extends WorkerEntrypoint<Env> {
  /** Lets the app `did`, whose move its maker stopped, move again. Whether it was stopped. */
  lift(did: string): Promise<boolean> {
    return this.ctx.exports.DidMoves.getByName("all").liftOwn(did);
  }

  /** Takes a deleted account (its user id) out of the private moves: how many it was in. */
  forget(user: string): Promise<number> {
    return this.ctx.exports.DidMoves.getByName("all").forgetPerson(user);
  }
}
