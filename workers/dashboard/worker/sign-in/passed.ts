import { cookiePairs } from "../../../cloud/identity/auth/cookies";

/**
 * The mark of a browser whose sign-in may have the shell: its next page doesn't wait for accounts, the Discord and the
 * broker, up to 3 s (shellFile). It opens nothing. Gone with a sign-in and a sign-out (authRoute), and after PASSED_SECONDS.
 */
const PASSED_COOKIE = "__Host-alto.passed";
const PASSED_SECONDS = 12 * 3600;
export const passed = (request: Request): boolean => cookiePairs(request.headers.get("cookie")).some(([name]) => name === PASSED_COOKIE);
export const passedCookie = (yes: boolean): string => `${PASSED_COOKIE}=${yes ? 1 : ""}; Path=/; SameSite=Lax; HttpOnly; Secure; Max-Age=${yes ? PASSED_SECONDS : 0}`;
