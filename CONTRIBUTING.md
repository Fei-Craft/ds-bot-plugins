# Contributing to DS Bot Plugins

English | [中文](CONTRIBUTING.zh.md)

Thank you for helping. This file explains how the repository works, how to submit a plugin, how to test a change and which rules a change must follow. For what the registry is and how users install plugins, see [README.md](README.md).

## Who can open pull requests

Anyone. Plugin submissions and fixes are welcome from a fork. Keep **Allow edits from maintainers** turned on for your pull request (see [How we work](#how-we-work)).

A clear bug report, root-cause trace, or accepted feature idea is as valuable as a pull request. When an external issue or idea directly leads to a shipped fix or feature, the maintainer may credit its author with `Co-authored-by` (see [Issue co-author credit](#issue-co-author-credit)).

## The rules that matter most

1. **No real secrets anywhere.** Do not commit API keys, tokens, cookies, credentials, `DSH_HOME` folders, logs or screenshots with personal data. A sensitive env value or header in a manifest references DS Bot Secrets as `$DSH_SECRET_<NAME>`; never put a plaintext value or key there.
2. **Only original material; respect upstream licenses.** Do not copy code, text, icons, logos or other graphics from other products or websites. Do not vendor files whose license forbids redistribution or mirroring: a plugin that wraps an upstream project fetches or depends on it, and does not copy its files. Code under a license compatible with Apache 2.0 is the only exception: say where it comes from and add its notice under `plugins/<name>/NOTICE.md` (with the license text under `plugins/<name>/licenses/`). To name a third-party product that a plugin connects to, use that product's official logo, with its source and owner noted.
3. **`registry.json` is generated.** Change `manifests/*.json` (and `plugins/` or `templates/` when they change), run `npm run build` and commit the new `registry.json`. Never edit `registry.json` by hand.
4. **Self-hosted install specs are pinned.** A `dsh` manifest whose `install.spec` points at this repository names a full commit; renew it with `npm run pin` (when the repository has a pin script; see [Merge conflicts](#merge-conflicts)).
5. **Every change is validated.** Run `npm run validate` for every change, and `npm test` when the repository has a test script (see [Test a change](#test-a-change)).

## How we work

Anyone can do any kind of work: triage, manifests, plugin code, templates, docs. Only some decisions belong to the maintainer: which plugins are featured or verified, which plugins are listed, the rules, and the direction of the registry. Issues and pull requests that need such a decision carry the `maintainer` label; wait for the maintainer's answer before you start on them.

### Branches

| Branch | What it is | Who merges |
|---|---|---|
| `main` | The only long-lived branch. Every pull request goes into `main` | The maintainer, when CI passes and review is approved |
| `fix/<issue>-<name>`, `feat/<issue>-<name>`, `docs/<name>`, `chore/<name>` | Your work. Start it from the latest `main` | — |

- Do not start a branch name with `dev/`. There is no `dev` branch.
- To bring your branch up to date, run `git merge origin/main` (or `git merge upstream/main` when you work from a fork). Do not rebase a pushed branch and do not force-push.

### Issues

1. **Triage.** Give each new issue a type, a priority and an area (see [Labels](#labels)). One priority label per issue. The steps, with a script that lists what needs triage, are in [.agents/skills/issue-triage/](.agents/skills/issue-triage/SKILL.md) (in Chinese); an AI agent can follow them as well.
   - A question (how to install, how to use): Discussions are disabled in this repository, so answer it if it is quick; otherwise point the reporter to [DS Bot Discussions](https://github.com/Fei-Craft/DS-Bot/discussions) and close it as `not planned`.
   - Not enough information to find the cause: add `needs-info` and ask for exactly what is missing. Say that the issue is closed after 14 days without an answer.
   - The cause is in DS Bot, DSH or the upstream project a plugin wraps: add `upstream` and link the place where it belongs. DS Bot issues go to [Fei-Craft/DS-Bot](https://github.com/Fei-Craft/DS-Bot/issues).
   - The same as an open issue: add `duplicate`, link the other issue and close this one.
2. **Claim.** Assign the issue to yourself and write "I'll take this" in it before you start, so that two people do not work on the same thing. Do not take an issue that already has an assignee; ask in the issue first.
3. **Features.** A new idea or a new plugin starts in [DS Bot Discussions](https://github.com/Fei-Craft/DS-Bot/discussions) (Ideas). When the maintainer agrees, it becomes an issue with the `enhancement` label. Before you build a feature, write in the issue how you plan to do it.
4. **Close with evidence.** When you close an issue, link the pull request or commit that fixed it, the issue it duplicates, or the reason it will not be fixed. Write the comment in the language of the issue.

### Labels

| Kind | Labels |
|---|---|
| Type | `bug` · `enhancement` · `documentation` |
| Priority | `P0` a plugin cannot be installed or used at all · `P1` hurts daily use · `P2` ordinary bug or feature · `P3` suggestion or narrow case |
| Area | `area/registry` manifests, `registry.json`, schema, build and pin scripts · `area/plugins` plugin code under `plugins/` · `area/templates` starter templates · `area/build` CI and GitHub workflows · `area/docs` README, CONTRIBUTING, docs |
| Flow | `maintainer` waits for the maintainer · `needs-info` waits for the reporter · `upstream` the cause is in DS Bot, DSH or the upstream project a plugin wraps · `duplicate` · `needs-product-ok` waits for maintainer product approval before merging |
| PR Agent | `agent/antigravity` · `agent/claude-code` · `agent/codex` · `agent/devin` · `agent/dsbot` · `agent/other` (which AI agent opened the PR) |
| PR Review | `review/approved` · `review/changes-requested` · `review/needs-decision` · `review/re-review` (mutually exclusive) · `reviewed-by/<agent>` (which AI agent reviewed the PR) |

An issue that spans several areas, or none, gets no area label.

### Pull requests

1. Open the pull request into `main` and fill in the template. Link the issue with `Fixes #<number>`; a bug fix always names the bug it fixes. When opening a pull request from a fork, keep **Allow edits from maintainers** turned on so that the maintainer can resolve conflicts or make small adjustments before merging.
2. Write one sentence about what users will notice in the **Changelog** field of the template, or "none".
3. When CI passes and independent review is approved (`review/approved`), merge into `main` with **Create a merge commit**, then delete the branch.
4. Merging into `main` is the release: there is no separate release step. A fix that is merged into `main` closes its issue through `Fixes #<number>`.

Keep one pull request to one issue, and the merge guard blocks a pull request that carries `needs-product-ok` until the maintainer removes that label.

### Issue co-author credit

A clear bug report, root-cause trace, or well-reasoned idea is often as valuable as a pull request. When an external issue or accepted idea directly leads to a shipped fix or feature, the maintainer may credit its author with a `Co-authored-by` trailer on the implementing commit, or on the merge commit into `main` if the branch is already pushed (do not rebase or force-push just to add a trailer):

- **Scope**: Granted at the maintainer's discretion for substantive contributions (clear reproduction, root-cause analysis, or an accepted feature proposal). Brief one-line wishes or duplicate/low-effort reports are not credited, and commit authors do not credit themselves.
- **Format & privacy**: Always use the author's GitHub noreply address, never a personal email, by looking up their numeric user ID:

  ```sh
  gh api users/<login> --jq '"\(.id)+\(.login)@users.noreply.github.com"'
  ```

  Add the trailer at the end of the commit message after a blank line, putting the command's output inside `<...>` alongside `Fixes #<number>` and `Reported-by: @<login>` (or `Idea-by: @<login>`) so Git history clearly distinguishes issue/idea credit from code authorship:

  ```text
  Fixes #<number>
  Reported-by: @<login>
  Co-authored-by: <login> <123456+login@users.noreply.github.com>
  ```

  (For legacy GitHub accounts created before July 2017 whose noreply omits the numeric ID, `<login>@users.noreply.github.com` can be used if the ID form does not link.)

- **Opt-out**: Mention the planned credit in the issue before merging when practical. If the author prefers not to be listed in Git history, omit `Co-authored-by`.
- **No AI co-authors**: This credit is for human issue and idea authors only. Never add an AI tool or bot as author, committer, or `Co-authored-by`.

### Merge conflicts

- **`registry.json`**: never resolve it by hand. Resolve the conflicts in `manifests/*.json`, run `npm run build`, and commit the new `registry.json`.
- **A pinned `install.spec`** (`github:Fei-Craft/ds-bot-plugins#<commit>&path:plugins/<name>`): take the `manifests/` side, then run `npm run pin` and `npm run build` and commit the result.

## Submitting a plugin

1. Fork this repository and add `manifests/<your-plugin-id>.json` following `schema/plugin.schema.json`. One manifest per plugin; a manifest already lists the plugin's `kind`, `name`, `description`, `category`, `slot`, `homepage`, `repository` and `install`.
2. If the plugin's code lives in this repository (a `dsh` plugin whose `install.spec` points at `plugins/<name>`), add it under `plugins/<name>/` with its tests and a `NOTICE.md` for any third-party material.
3. Run `npm run build` to regenerate `registry.json`, then verify with `npm run validate`.
4. Open a pull request into `main`. CI automatically validates schema compliance, safe HTTPS links, secret-handling rules (no hardcoded credentials), and `registry.json` freshness.

### Security rules for listed plugins

- All homepage and repository URLs must use `https://` with no embedded credentials.
- MCP manifests must never include plaintext tokens, passwords, or API keys: reference DS Bot Secrets via `$DSH_SECRET_<NAME>`.
- Exclusive-slot plugins (such as `slot: "browser"`) must declare accurate `toolPrefixes` so DS Bot cleanly isolates inactive backends.

## Test a change

Run at the repository root:

```sh
npm run build      # validate manifests and regenerate registry.json
npm run validate   # validate manifests and check that registry.json is current
npm run pin        # renew the pinned commit of self-hosted install specs (when the repository has a pin script)
npm test           # plugin tests, when the repo has a test script
```

CI runs `npm run validate` for every pull request to `main` and every push to `main` (`.github/workflows/validate.yml`), and runs the guard script tests (`.github/workflows/guard-scripts.yml`).

To try a plugin by hand, install it in an isolated `DSH_HOME` (a temporary folder you create for the test), never in your own `~/.dsh`.

## Write a change

- Keep a change to one subject.
- Do not edit `registry.json` by hand. Change `manifests/` (and `plugins/` or `templates/` when they change), run `npm run build` and commit the result.
- A self-hosted install spec names a full commit. Renew it with `npm run pin`; never hand-edit the commit or leave a placeholder.
- Follow the style of the code around your change. Write a comment only when the reason for the code is not clear from the code itself.
- Write commit messages in English. Use a short subject in the imperative mood ("Pin the Artideck compat spec") and explain the reason in the body.
- The author of a commit is the person who made the change. When an AI tool helped, do not add it as an author or with a `Co-authored-by` line; turn that setting off in the tool. Human authors of substantive external issues or accepted ideas may still be credited as co-authors (see [Issue co-author credit](#issue-co-author-credit)).
- Keep `README.md` and `README.zh.md` (and `CONTRIBUTING.md` and `CONTRIBUTING.zh.md`) in step when you change one of them.

## Report a problem

Open an issue with the **Bug report** template. It asks for:

- The DS Bot version and the DSH version (DSH Desktop or `@deepseek-ai/dsh`), your operating system, and whether you use DSH Desktop or DSH Web.
- The plugin id (for example `dsh:ds-bot-plugin-adeck`) and the install spec or commit you installed (from the Plugins panel or the manifest).
- What you did, what you expected and what happened, with the exact error text.
- A screenshot of the whole window, with the error.
- The steps that make it happen again.

Read the text before you post it, and remove personal data from screenshots.

For a security problem, do not open a public issue. Use **Report a vulnerability** on the repository's **Security** tab.

Issues are for bug reports. Questions, ideas and new plugin requests belong in [DS Bot Discussions](https://github.com/Fei-Craft/DS-Bot/discussions) (this repository has Discussions disabled). An idea that the maintainer accepts becomes an issue here.

## License

DS Bot Plugins is licensed under the [Apache License 2.0](LICENSE). When you submit a contribution, you agree that it is licensed under the same license, as section 5 of the license says.
