# Use the Alto CLI

The `alto` command runs apps in development, signs releases and connects a terminal to Alto files. If you only want to pack a website for embedding, the smaller [`alto-sdk pack` command](../03-embed-an-app.md#3-pack-it) comes with the SDK.

## Install

Use Node.js 22.18 or newer and npm. These examples use a macOS or Linux shell.

```sh
node --version
npm install -g @alto-os/cli
alto --version
alto --help
```

Use the full name, `@alto-os/cli`. The package named `alto-cli` on the npm registry is unrelated. If the shell can’t find `alto`, check that your Node installation’s global bin directory is on `PATH`.

If npm says `EEXIST`, you have an `alto` command already. Run `alto help`. If it starts with “alto: the Alto CLI”, keep it: it’s the same CLI and updates itself. If it doesn’t and you installed the unrelated `alto-cli`, run `npm rm -g alto-cli`, then install again.

You can also install straight from Alto’s release URL instead:

```sh
npm install -g --allow-remote=all 'https://alto-os.com/alto-cli.tgz'
```

The CLI can get a new build under the same version number. Run `alto update` to check your build and install a newer release. [How updates work](#/cli-reference/configuration-and-updates).

For app development, go straight to [Run your app locally](02-local-development.md). The rest of this page is for working with files you keep in Alto.

## Read a file from the terminal

Use a sample Markdown document in your account. In **Library**, choose **Copy file address** from its menu. Use it in the command below, without `/mcp` or a sharing key.

The first successful attach asks whether to install Alto’s Claude Code plugin and a `board` command on your machine. **For CLI use alone**, choose **No**. You can install both later with `alto setup`.

Replace the example address with your own.

```sh
alto attach 'https://alto-os.com/sam/trip.md' --as trip
alto files
alto trip --help
alto trip read --json
```

1. Follow the sign-in instructions in your terminal. Check the account, host and access requested before approving. A CLI sign-in can cover more than one file. For a client that should act in just one, use [the file’s MCP server](../03-ai-and-agents/06-connect-an-agent.md).
2. `trip` is a local command name. `alto files` lists attached files. `alto trip --help` shows this app’s tools, which vary by app.
3. Markdown’s `read` returns the text and a revision. Try `alto trip write --help` before considering an edit. A write replaces the document and requires the revision you read.

To drop this local name, run `alto detach trip`. To sign out of the cloud from the CLI, use `alto logout https://alto-os.com`. Check other work using that sign-in first.

## Use several files with an agent

An **agent session** has its own MCP address. You decide which files to open there. For example, make a session for reviewing the trip plan and open the file with view access.

```sh
alto login https://alto-os.com
alto session new 'Trip review'
alto session ls
```

Replace `SESSION_ID` with the ID beginning with `as_` and use your own file address.

```sh
alto session open SESSION_ID 'https://alto-os.com/sam/trip.md' --as plan --view
```

Open [Agents](https://alto-os.com/agents) and find the session. Check which files are open and leave **Agents can open files** off to limit it to the ones you choose. Connect the client using **MCP URL**. If it only reads tools once, use the alternate address labeled for those clients.

Once you’re finished, close the file or end the session.

```sh
alto session close SESSION_ID plan
alto session end SESSION_ID
```

## More commands

Browse the [CLI reference](#/cli-reference), [build and release flags](#/release-commands) or [agent and Board commands](#/agent-commands).

- `alto drive ls` lists your cloud files. `alto drive ls --all` also shows Trash.
- `alto board help` covers the Board app’s separate commands. `alto board boards` lists attached boards.
- `alto sign` makes a signed bundle. `alto publish` also writes an update feed. [Choose an identity](03-distribute.md#choose-an-identity) before distributing the first copy.
- `alto update` checks for a newer CLI. Set `ALTO_AUTO_UPDATE=0` to disable automatic checks.

Keep the CLI’s configuration, keys and login files private. Commands such as `alto headers` print credentials for another program. Never paste that output in a support request or agent conversation.
