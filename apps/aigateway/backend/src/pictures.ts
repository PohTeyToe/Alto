// Models that make pictures, called as the others are: the answer has the picture as a file part. Google's are language
// models that are told to answer with one; OpenAI's have an API of their own, which is put in that shape here.
import type { createOpenAI } from "@ai-sdk/openai";
import type { Provider } from "../../shared/providers";

type ImageModel = ReturnType<ReturnType<typeof createOpenAI>["image"]>;
type LanguageModel = ReturnType<ReturnType<typeof createOpenAI>>;
type Call = Parameters<LanguageModel["doStream"]>[0];
type Answer = Awaited<ReturnType<LanguageModel["doGenerate"]>>;

export const makesPictures = (provider: Provider, model: string): boolean => (provider === "openai" ? /^(gpt-image|chatgpt-image)-/ : provider === "google" ? /-image\b|nano-banana/ : /^$/).test(model);

/** The options of a call to one of Google's, which answers with words alone unless it is told. */
export const googlePicture = (options: unknown) => ({ google: { ...(options as { google?: object } | undefined)?.google, responseModalities: ["TEXT", "IMAGE"] } });

/** One of OpenAI's: makes the picture the last message asks for, out of the pictures that are in it where there are any. What a system message says is for models that read one. */
export function openaiPictures(model: ImageModel): Pick<LanguageModel, "doStream" | "doGenerate"> {
  const doGenerate = async ({ prompt, providerOptions, abortSignal }: Call): Promise<Answer> => {
    const last = prompt.findLast((message) => message.role === "user");
    const parts = last?.role === "user" ? last.content : [];
    const files = parts.flatMap((part) => (part.type === "file" && part.data.type === "data" ? [{ type: "file" as const, mediaType: part.mediaType, data: part.data.data }] : []));
    const { images, usage, warnings, ...rest } = await model.doGenerate({
      prompt: parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n"),
      files: files.length ? files : undefined,
      mask: undefined,
      n: 1,
      size: providerOptions?.openai?.size as `${number}x${number}` | undefined,
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
      abortSignal,
    });
    const types = (rest as { mediaTypes?: (string | undefined)[] }).mediaTypes;
    return {
      content: images.map((data, i) => ({ type: "file" as const, mediaType: types?.[i] ?? "image/png", data: { type: "data" as const, data } })),
      finishReason: { unified: "stop", raw: undefined },
      usage: { inputTokens: { total: usage?.inputTokens, noCache: undefined, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: usage?.outputTokens, text: undefined, reasoning: undefined } },
      warnings,
    };
  };
  return {
    doGenerate,
    // It comes all at once.
    doStream: async (call) => {
      const { content, finishReason, usage, warnings } = await doGenerate(call);
      const parts = [{ type: "stream-start" as const, warnings }, ...(content as Extract<Answer["content"][number], { type: "file" }>[]), { type: "finish" as const, finishReason, usage }];
      return {
        stream: new ReadableStream({
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      };
    },
  };
}
