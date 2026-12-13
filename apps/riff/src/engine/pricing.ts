import type { LanguageModelUsage, ProviderMetadata } from "ai";
import type { ModelCall } from "@shared/protocol.ts";
import { costMicros } from "../../../../workers/dashboard/src/lib/ai-spend.ts";

/**
 * Turns one request's usage into a priced call record. The price is the shell's (its finish part's
 * providerMetadata.appos.costUsd, from appOS's one price table, ai-spend.ts, with the model that answered), else that
 * table's price for this usage.
 */
export function modelCall(model: string, usage: LanguageModelUsage, metadata?: ProviderMetadata): ModelCall {
  const cacheReadTokens = usage.inputTokenDetails.cacheReadTokens ?? 0;
  const cacheWriteTokens = usage.inputTokenDetails.cacheWriteTokens ?? 0;
  const inputTokens = usage.inputTokens ?? 0;
  const outputTokens = usage.outputTokens ?? 0;
  const appos = metadata?.appos as { model?: unknown; costUsd?: unknown } | undefined;
  const answered = typeof appos?.model === "string" ? appos.model : model;
  const call: ModelCall = { model: answered, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens };
  call.costUsd =
    typeof appos?.costUsd === "number"
      ? appos.costUsd
      : costMicros(answered, {
          inputTokens: { total: inputTokens, noCache: usage.inputTokenDetails.noCacheTokens, cacheRead: cacheReadTokens, cacheWrite: cacheWriteTokens },
          outputTokens,
        }) / 1e6;
  return call;
}
