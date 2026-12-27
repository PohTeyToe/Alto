# Set up AI and voice

Alto’s built-in AI uses an Anthropic API key you supply. Your provider bills you for API calls. You can use Alto without setting up AI.

## Add your first key

1. Sign in to Alto and open your account menu. Choose **Settings → AI & voice**.
2. Under **Anthropic API key**, enter a key from your Anthropic account and choose **Save**. If the key is already on this device and you see **Save to account**, choose it to use the key while signed in.
3. Return to **Chat** and send a short question. When it asks to use AI, choose a spending limit for Chat and **Allow**.

The built-in service uses the key in your account across devices. A key entered while signed out is local to that device. You can remove a saved key in **AI & voice**. If a key was exposed, revoke it with its provider too.

## Control spending

The built-in limit is **per app, per UTC day**. Two apps with a $1 daily limit can each use $1. Calls already running can reserve part of what’s left.

Open **Settings → App permissions**, find the app, then check **Today** and **Change limit**. If the app reaches its limit, wait until midnight UTC or change the limit deliberately. If you want to stop calls, choose **Turn off** for AI.

Alto estimates costs. The provider’s bill can differ. Set a budget or limit with your provider as well and check its usage page. [How AI use is billed](https://alto-os.com/terms).

## Use another provider

**AI Gateway** is an optional app for Anthropic, OpenAI and Google keys.

1. Add **AI Gateway** from [Explore](https://alto-os.com/explore). Open it and save a key under the provider’s name.
2. Choose **Settings → Roles → AI gateway** and select **AI Gateway**.
3. Try a short call and check **Calls, last 30 days** in the gateway.

**This changes AI for all your apps.** The gateway receives those requests. Its keys and controls apply in place of Alto’s built-in spending limits while signed in. If a provider has no key, the gateway can send the request to another configured provider. Keys in AI Gateway don’t yet get the [extra encryption used for the key in Settings](https://alto-os.com/privacy).

To switch back, choose the built-in Alto option under **Roles**. Remove unused keys in the app that holds them.

## Dictate a message

In **Settings → AI & voice → Transcription**, start with **This browser**. Availability depends on your browser and language. **ElevenLabs** sends audio for transcription using the separate ElevenLabs key you enter here.

Start dictation in an app that supports it. You may need to allow the microphone in Alto, in the browser and in your device settings. If it doesn’t start, check all three or type the message instead.
