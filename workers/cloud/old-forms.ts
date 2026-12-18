// One-off: brings stored data still in a form from before Dec 13-16 to the current one, so the code that reads the old
// forms can go. Runs on its own cron (OLD_FORMS_CRON), once per mode: each object it names answers with what it holds of
// the old forms before and after, and the rows it changes, into BLOBS at ops/old-forms/<count|convert>.json (deleting
// that runs it again). Idempotent: an object already converted changes nothing. Removed, with its cron, once every count is 0.
//   - Inbox: storage notices from before Dec 2026 (no key, "A live file is N% full"); a profile picture on accounts' old host.
//   - AppRunner: profile pictures on the old host; share keys from before links (kv invite:<role>) and live links that
//     never expire, which #links converts and rotates once; Mail's and Calendar's own Google sign-in from before the
//     host's (the facet's `sealed` table), which their status() revokes at Google and deletes.
import { log, type Env } from "./worker";

export const OLD_FORMS_CRON = "*/10 * * * *";

/** false: only count. */
const CONVERT = false;

/** The objects that held an old form when production was swept (their Durable Object ids). */
const INBOXES: string[] = [
  "63b3eaf182fb71ddd35c9e861b74109ad22e16635521b6e1d441b783282665ef",
  "a1901fb4e017a1c45b097acb590af64fca5540f808921386ed18774699e474fd",
  "a7a0cb9c367ac791ff3a851412b40cbde6215350c4e26349b0922f953323e004",
  "cc806734546400ec62d90beadd752136ab72b005b5a045404d831fa9fd4f1f76",
];
const RUNNERS: string[] = [
  "032871a4e2f2e6104224955d211a205469a03520f5df88da340d819ea9e16086",
  "087cc8ebaf9d96157728f7484d2925631f0bb82f3349ebcbd149940ba49a12b0",
  "0a5c651efed1fbd8f24a2a1699d900172325f0a80c32c05348261fb02fefb6b9",
  "11181ed3ba859260c738d40c1ae8a9c78d01b2c20a4d223c51d4b0c8136210b5",
  "17a812ee722ee5fb091bd204c24e28dd2fd87d401ef3d7e90a9006f325a3fa88",
  "1f364d8648a791f59c6d9a009f0b66dcb5aa70d03014779eb4ab04d6cc766675",
  "24a452e3a2fc08f3d643e867e54138f694b699cf92d5926b56eba82378fc8868",
  "2647ecdf3e56d798c9b5f50f9d2867c66bddaf8834598cc759b4340c7a3a8960",
  "277218eef9e1f65ac9716379080b94f43e145d8602cd4698e30384edb91b72dc",
  "2b68a89194b3207f796b9c35bb4c154dc2019d3d233e610ebfde31e8595f1196",
  "2e511c46b0c54224d1b6a61be59378922a8242bc984bba69d7e6497404eb5350",
  "3614b7c1d0a294c04aefe2743c8b23f6bf5ef3f2d44ea8fe05900182c529451a",
  "39985429da4d4ff989dd9f9f192fa18b453321a3b3833fef9ab6ac0bc9b58f4d",
  "3a1c537b39ab41251c278e2c82e8f8454ee8f0e86c77ca2d562ce5e37d5b9074",
  "40a3bf1a3044e05452cb8b142a0310c1185ebe44c3c977d06e0cbdfb61d76d85",
  "523ac7fa99f53edb4c667af892f89c1ed44035092f7c7319d9b9ee1439b7d91f",
  "671bb0c3ee87d34264cdb7979a92fa73a415c062aae1d58498ab67ba2972162f",
  "678b0d6359e31657fc32f3fc7afb5d8dc1646f7c4b5001cd821361516cd8457c",
  "67d82d293783d9c3811761e2fc887512189a4ecd54b6101524cc25fde70a1a09",
  "6a60cc8a0ad93d17e5ea4b5f0ad971fd2c14dd2afb093c8a76cab6fdad6050e1",
  "758323c6c7e51b0a55dced6e94c6155cabdd19689aec200cac7c61d2126e7e82",
  "75d99d86898e41d78b6359e5f8833ce816ac6f67faaaa786c23c858266e030d9",
  "7c4b9463a400ca9038df3e5d0f9c8dc534d777dc275c55db0de0ec2e841961ed",
  "7d01e990fbc2bce3149d9cc04c2bd39b5deba5633095b1476352c0bf3e4b8071",
  "7db46a1449cd9a491732652493c0927534aaf07abf06a06a19d7830c30fc1c0d",
  "81ab00fe533864bcd7994c659e0ca1847387bb4c57255c9415bd44170450ffb2",
  "8568217016b49bf1edabcef98a048c0f0f38c7509355523a39087b1014396af7",
  "864b01827ed6fd305bc880fa4134559c13cfb2c0f21c6b7d076adc040e009250",
  "86b5cf6c0c75096c77600333bd46d633d045565cfce5d2975a24215a85a2574e",
  "87039a9efb57164adfbad3fe2b49b866ac370e336ff89ab611e9dce8969c5688",
  "8ecceb87e0bc6e33c1114a4c9ad8077c54124104fdb67bbfed165052938b15f5",
  "926569e9f87ed747065eeed2896d48eccf6e956e1c6b19fcd6b6cfa84b5fbb1b",
  "a5886accabb40e334d0704b2ae6231bbe4f033b634e118129a6df9285e627dca",
  "a6cf67146e8c053e9c87c85311a2258c13ba81dce1b9932afe0a0a85ce395ae5",
  "ae28068479e71a3f59cd1d183201872bfba81129f5975878d7aeaac2d4669c9d",
  "c307651d1241e75e6f486f659ea1c1ff6258163ba7d57ac5dd5f12beb7585459",
  "e0d3a5875531b81497d00868067b95958e3efa696342474e45ab4249881aa5e4",
  "e9e93198a5930a31dfe4932ce228783b385639b1d3b5e8696ba6dc68d1567dfe",
  "eac84ee1262dafb0cef1af419b07410a2b41b25ffe50646043d43ebc8c9949c5",
  "fd156be386f3e182cb6e32dc4b7567d1503952b2ae9647111010d72a9ac257fe",
];

/** accounts' old picture host (token.ts cleanImage rewrites it). */
export const OLD_PICTURE = /^https:\/\/assets\.assistant-ui\.com\/(avatars|logos)\//;

type Namespace = { idFromString(id: string): unknown; get(id: unknown): { oldForms(convert: boolean): Promise<unknown> } };

export async function sweepOldForms(env: Env, exports: { Inbox: Namespace; AppRunner: Namespace }): Promise<void> {
  const key = `ops/old-forms/${CONVERT ? "convert" : "count"}.json`;
  if (await env.BLOBS.head(key)) return;
  const at = Date.now();
  const report: Record<string, unknown> = { at, convert: CONVERT };
  let failed = 0;
  for (const [name, ids] of [["Inbox", INBOXES], ["AppRunner", RUNNERS]] as const) {
    const ns = exports[name];
    const each: Record<string, unknown> = {};
    for (const id of ids) {
      each[id] = await ns
        .get(ns.idFromString(id))
        .oldForms(CONVERT)
        .catch((e: unknown) => (failed++, { error: e instanceof Error ? e.message : String(e) }));
    }
    report[name] = each;
  }
  await env.BLOBS.put(key, new TextEncoder().encode(JSON.stringify(report)));
  log("old-forms", { convert: CONVERT, objects: INBOXES.length + RUNNERS.length, failed });
}
