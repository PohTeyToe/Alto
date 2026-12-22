/** The privacy policy and the terms (explore/legal.ts), each in a tab of its own: in the account's menu (`menu`: its arrow keys reach them) and Settings' Accounts. */
export function LegalLinks({ menu }: { menu?: boolean }) {
  const link = { target: "_blank", rel: "noopener", ...(menu && { role: "menuitem", tabIndex: -1 }) };
  return (
    <>
      <a href="/privacy" {...link}>
        Privacy policy
      </a>
      <a href="/terms" {...link}>
        Terms
      </a>
    </>
  );
}
