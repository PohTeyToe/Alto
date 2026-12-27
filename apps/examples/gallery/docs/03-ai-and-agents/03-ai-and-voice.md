# Set up AI and voice

You can use Alto without AI. To ask [Chat](01-ask-alto.md) a question or have it make an app, you need a key from an AI provider. **Your provider bills you for API calls.**

- **Anthropic** works with the service built into Alto. Start below.
- For **OpenAI, Google** or several keys, first check [what changes with AI Gateway](#use-another-provider).
- To [dictate a message](#dictate-a-message), you can try your browser’s speech service without adding a key.

## Add your first key

If you use Claude, [API billing is separate from your subscription](https://support.claude.com/en/articles/9876003-why-is-claude-api-usage-billed-separately-from-my-paid-claude-plan). [Create a Developer API key](https://platform.claude.com/docs/en/get-api-key) for one workspace. Paste it in Settings, never in a message.

1. Sign in to Alto. Open the account menu and choose **Settings → AI & voice**.
2. Under **Anthropic API key**, enter your key and choose **Save**. If **Key on this device** shows your key, check the last characters and account email. **Save to account** moves that key into your account. If it belongs to someone else, leave it alone and enter yours in the field above.
3. Open [Ask Alto](01-ask-alto.md#start-a-conversation), choose **+ → Ask** and send a short question. When Chat asks to use AI, check any daily limit before you choose **Allow**.

## Remove a key

In **Settings → AI & voice**, check where the key is saved.

- **Encrypted in your Alto account** means the key works wherever you sign in. Sign out to stop using it on this computer. **Remove** affects all your devices.
- **Key on this device** works while you’re signed out. On a borrowed computer, use **Remove from this device** only for a key you added. Then [sign out](../04-help/02-your-data.md#leave-a-shared-computer).

If someone else could have seen your key, revoke it with the provider too.

## Control spending

**A $1 limit in Alto can’t guarantee a $1 daily bill.** With **Alto (built in)**, the amount is an [estimate](https://alto-os.com/terms) **per app, per UTC day**. Chat and a second app with a $1 limit each can use $2 between them. A request can reserve some of the remaining amount before it starts.

Open **Settings → App permissions** and find the app.

- Check **Today** and use **Change limit** to edit the amount. The day starts at midnight UTC.
- To block future calls from this app, choose **Turn off** beside AI. Use **Ask again** if you want to review the next request.

Check your provider’s usage page and the limits it offers. AI Gateway, an [external assistant](06-connect-an-agent.md) and a [coding agent](05-agents.md) can all incur costs outside Alto’s built-in limit.

## Use another provider

**AI Gateway changes where every app’s AI requests go while you’re signed in.** Review the trade-offs before switching.

- The gateway counts calls and tokens. **Alto’s daily spending limits don’t apply.** You can still turn off AI access for individual apps.
- If an app asks for a provider you have no key for, Alto asks before another one answers instead. That provider gets what the app sends and charges you for it. Alto remembers your answer for each app. Change it in **Settings → App permissions**. An app that used the gateway before Alto asked keeps working as it did until you answer.
- An app that names no provider uses the first one in the gateway’s list with a key.
- Keys saved in AI Gateway don’t yet have the [extra encryption used for the key in Settings](https://alto-os.com/privacy).

1. Open **Settings → Roles → AI gateway**. Choose **Get AI Gateway** if offered, or add **AI Gateway** from [Explore](https://alto-os.com/explore).
2. Open the app. Save a key under the provider’s name.
3. Return to **Settings → Roles → AI gateway** and select **AI Gateway**.
4. In Chat, choose the model name beside **Send**. GPT choices need a gateway and an OpenAI key to reach OpenAI. Try a short request with sample text. In AI Gateway check **Calls, last 30 days**. Check the provider’s own usage page for charges.

To switch back, select **Alto (built in)** under **AI gateway**. That changes the service. To remove a saved gateway key, open AI Gateway and choose **Remove** beside it.

## Dictate a message

In **Settings → AI & voice → Transcription**, start with **This browser**. Availability depends on your browser and language. In Chat, choose **Dictate** beside the message box. Allow the microphone when asked, choose **Stop dictating** when done and check the words before sending.

With **ElevenLabs**, audio goes to ElevenLabs using the separate key you enter here. Anyone using Alto on that device can keep using the key after you sign out. On a shared device, choose **Remove from this device** beside your key before leaving.

If dictation won’t start, check [the app’s microphone permission](02-app-permissions.md#change-your-answer), the browser’s site permissions and the device’s microphone settings.
