// Alto's AI as the workbench's language model: from this page, or for the runner's
// Extension Development Host from the page around it.
import { bridgeCall } from "../alto-bridge";
import { languageModelProvider, shellCall } from "../language-model";
import type { OptionModule } from "../options";

type LanguageModelOptions = {
  /** Added by patches/embedder-language-model.patch. */
  languageModelProvider: ReturnType<typeof languageModelProvider>;
};

export default (({ devHost }): LanguageModelOptions => ({
  languageModelProvider: languageModelProvider(devHost ? bridgeCall(devHost.bridge) : shellCall),
})) satisfies OptionModule;
