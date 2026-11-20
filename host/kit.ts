// The appOS host kit: what an actor host (01-spec/08-web-actors.md,
// "Hosts") needs from appOS, as one self-contained ES module for Node.
// `pnpm host:kit` builds it into dist-host/; a host vendors that file (nomOS
// keeps it in apps/web/server/appos-host/kit.js), so the checks run as the
// cloud runs them, from one source:
//
//   - bundles: verify a signed bundle and read its actor module out of it,
//     with the cloud's own deploy checks (cloud/deploy.ts)
//   - the actor wrapper: the platform module that gives a class env.appos
//     (cloud/runtime.ts), the same one the cloud loads
//
// It also carries the shell's side (the host client with its PKCE and
// DPoP, and the actor router) and test helpers (signing bundles), so a host
// can test against the real client.
export { didKeyFor, labelForId, parseDid } from "../src/lib/swbn/identity";
export { DeployError, MAX_BUNDLE_BYTES, releaseLess, releaseOf, verifyDeploy, type Deployed } from "../cloud/deploy";
export { RESERVED_METHODS, RUNTIME_VERSION, backendModules } from "../cloud/runtime";
export { CLOUD, ROLES, actorId, hostActorId, isRole, parseActorId, parseHostActorId, type ActorRef, type Claims, type Role } from "../src/lib/actors/model";
export { createActor, registerActorHost, routeActor, setDefaultActorHost, type ActorEntry, type ActorHost, type CloudSide } from "../src/lib/actors/hosts";
export {
  APP_HEADER,
  AUTHORIZE_PATH,
  HOST_API,
  ActorHostClient,
  HostError,
  authorizeUrl,
  dpopProof,
  hostOrigin,
  isHostToken,
  newAuthorization,
  newDpopKey,
  redeemCode,
  revokeHostToken,
} from "../src/lib/actors/host-client";
export { innerBundle, signBundle, webCryptoSigner, type Signer } from "../src/lib/swbn/integrity";
export { sha512Hex } from "../src/lib/swbn/verify";
export { packFiles } from "../src/lib/pack";

/** Bumped when the kit's API or wire changes; a host may check it. */
export const KIT_VERSION = 3;
