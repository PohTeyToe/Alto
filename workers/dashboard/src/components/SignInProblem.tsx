import { useState } from "react";
import { useAccount } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import { signInProblem } from "../lib/sign-in-problem";
import { ConfirmDialog } from "./HomeSheets";

/** Says that a sign-in didn't finish, to someone who isn't signed in. */
export function SignInProblem() {
  const [problem, setProblem] = useState(signInProblem);
  const account = useAccount();
  const signedOut = account.status === "signed-out" || (account.status === "unavailable" && account.unreachable);
  if (!problem || !signedOut) return null;
  return <ConfirmDialog title="You aren't signed in" text={problem.text} action="Sign in" decline="Not now" harmless onClose={() => setProblem(undefined)} onConfirm={() => signIn(problem.back)} />;
}
