import { useState } from "react";
import { useAccount } from "../../lib/cloud";
import { signIn } from "../../lib/sign-in";
import { signInProblem } from "./sign-in-problem";
import { ConfirmDialog } from "../../components/HomeSheets";
import { useCloudSignIn } from "../../lib/accounts";
import { CLOUD_NAME } from "../../lib/live-workers/model";

/** Says that a sign-in didn't finish, to someone who isn't signed in. */
export function SignInProblem() {
  const [problem, setProblem] = useState(signInProblem);
  const account = useAccount();
  const { named, signInLabel } = useCloudSignIn();
  const signedOut = account.status === "signed-out" || (account.status === "unavailable" && account.unreachable);
  if (!problem || !signedOut) return null;
  return <ConfirmDialog title={named ? `You aren't signed in to ${CLOUD_NAME}` : "You aren't signed in"} text={problem.text} action={signInLabel} decline="Not now" harmless onClose={() => setProblem(undefined)} onConfirm={() => signIn(problem.back)} />;
}
