# Make an app with Chat

Turn a small task into a tool you can use again. Try a counter for a board game. It’s easy to test and needs no personal data.

## Describe the first screen

Choose **New → Make it with the assistant**. Sign in and [set up AI](03-ai-and-voice.md) if needed. In Chat, open **+**, choose **Build** and send a request like this.

> Make a two-player scorekeeper. Start Ada and Jo at zero. Give each a big +1 button. Show the higher score in bold. Add Undo for the last point. Keep scores just for this game.

Chat makes an app draft. On a wide screen, it runs next to the conversation. On a phone, tap the app card in the conversation to open it.

## Try it before keeping it

Give Ada two points, then Jo one. Press Undo. Ada should have two points and Jo zero. Try Undo again at the start of a game.

If something is wrong, tell Chat what you did, what happened and what you expected. Keep the change in the same conversation.

> After I undo the first point, Undo still subtracts one. Disable it when there’s nothing left to undo. Leave the scores and layout alone.

Choose **Plan** to think through the next change first. Use **Edit** to apply it. Review any unexpected request for permissions. A scorekeeper like this shouldn’t need your microphone or a GitHub connection.

## Keep a version on Home

Open the draft’s **More** menu and choose **Add to home screen**. Later, choose **Update home screen app** to replace that copy with the edited version. Go to **Home** and open the app there to compare it with the draft.

The editable draft lives in this browser. Return to it through **Library → App drafts** on the same device. A conversation can be in your account even when the draft it refers to is only here.

For a copy of the source, open the draft’s code panel and choose **Download zip** above the file list. For a version others can use, [publish the app](../05-building-apps/02-publish-an-app.md). Check the source for private information first.
