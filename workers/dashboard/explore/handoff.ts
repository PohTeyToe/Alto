// The installed app's sign-in hand-off pages' one script (workers/dashboard/handoff.ts HANDOFF_SCRIPT), built with the
// landing page. Safari's page: Copy puts its code on the clipboard. The app's page: Paste (where the browser can read
// the clipboard) puts the code in and signs in.
const field = document.getElementById("code");

document.getElementById("copy")?.addEventListener("click", async (e) => {
  const button = e.currentTarget as HTMLButtonElement;
  try {
    await navigator.clipboard.writeText(field?.textContent?.trim() ?? "");
    button.textContent = "Copied";
  } catch {
    button.textContent = "Select the code to copy it";
  }
});

const paste = document.getElementById("paste") as HTMLButtonElement | null;
if (paste && field instanceof HTMLInputElement && navigator.clipboard?.readText) {
  paste.hidden = false;
  paste.addEventListener("click", async () => {
    try {
      field.value = (await navigator.clipboard.readText()).trim();
      field.form?.requestSubmit();
    } catch {
      field.focus();
    }
  });
}
