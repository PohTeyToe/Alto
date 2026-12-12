- appOS is an OS on top of web app bundles. It rethinks what software looks like when developers don't host it.
- Without hosting, apps no longer have to be data islands or walled gardens. They can be simple screens over data people own.
- Every app still runs on its own; working with other apps is optional.

## How we build

- These are overrides of a coding agent's defaults. If a line is already a default, it doesn't belong here.
- People own the PHILOSOPHY.md files. Agents own everything else, and may change it.
- Less is more correct; systems naturally accumulate unless there is pressure to cut.
- Agents check correctness better than people can. People check that it's what they meant.
- Push to main. A code-review bot runs on main and opens GitHub issues; severe issues get rolled back.
- No unit tests. We test in prod: an automation watches production data and triggers an agent to fix forward or roll back when something goes wrong.
