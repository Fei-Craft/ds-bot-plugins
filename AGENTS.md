# AGENTS.md

Instructions for AI coding agents that work on this repository. Human contributors: see [CONTRIBUTING.md](CONTRIBUTING.md), which has the same rules with more detail.

## What this repo is

This is the official plugin registry for [DS Bot](https://github.com/Fei-Craft/DS-Bot), the plugin repository that DS Bot's **Plugins** panel reads:

- `registry.json`: the generated index the Plugins panel reads, so users can discover, install and hot-swap Bot plugins in one click.
- `manifests/*.json`: one manifest per listed plugin. Each manifest names the plugin, its kind (`dsh` or `mcp`), its slot and its install spec.
- `plugins/`: the plugin code that this repository itself hosts (for example a `dsh` plugin whose `install.spec` points at a path in this repository).
- `templates/`: starter templates for a general Bot plugin (`defineBotPlugin`) and a replaceable browser plugin (`defineBrowserProvider`).

A listed plugin is usually a short manifest; a plugin hosted here also carries its code, tests and license notice under `plugins/<name>/`. Plugins that live in other repositories are listed by manifest only; their code follows the rules of that repository.

## Hard rules

1. **No secrets.** Never write, print or commit API keys, tokens, cookies, credentials or `DSH_HOME` contents. A sensitive env value or header in a manifest references DS Bot Secrets as `$DSH_SECRET_<NAME>`; never put a plaintext value or key there. Use an isolated `DSH_HOME` when you try a plugin, and never point anything at `~/.dsh`.
2. **Only original material; respect upstream licenses.** Do not copy code, text, icons, logos or graphics from other products or websites. Do not vendor files whose license forbids redistribution or mirroring. Code under a license compatible with Apache 2.0 is the only exception: say where it comes from and add its notice (see the `NOTICE.md` under `plugins/<name>/` and its `licenses/` folder). To name a third-party product that a plugin connects to, use that product's official logo, with its source and owner noted.
3. **`registry.json` is generated.** Change `manifests/*.json` (and `plugins/` or `templates/` when they change), then run `npm run build` and commit the new `registry.json`. Never edit `registry.json` by hand.
4. **Self-hosted install specs are pinned.** A `dsh` manifest whose `install.spec` points at this repository (`github:Fei-Craft/ds-bot-plugins#<commit>&path:plugins/<name>`) names a full commit, renewed with `npm run pin` (when the repository has a pin script). Never hand-edit the commit, and never leave a placeholder in a spec.
5. **Do not touch the user's own DSH data.** Tests and manual checks use their own temporary folder (`HOME`/`DSH_HOME` under the system temp folder). Never point a test at `~/.dsh` or at a DSH that the user runs.

## Commands

Run at the repository root with Node.js 22.19 or later (or 24 and later).

```sh
npm run build      # validate manifests and regenerate registry.json
npm run validate   # validate manifests and check that registry.json is current (what CI runs)
npm run pin        # renew the pinned commit of self-hosted install specs (when the repository has a pin script)
npm test           # plugin tests, when the repo has a test script
```

A change is done when `npm run validate` passes, and `npm test` passes when the repository has a test script. CI (`.github/workflows/validate.yml`) runs `npm run validate` for every pull request and for every push to `main`; `.github/workflows/guard-scripts.yml` runs the tests of the guard scripts.

## Branches, pull requests and issues

The full workflow is in [CONTRIBUTING.md](CONTRIBUTING.md#how-we-work). The parts that an agent must follow:

- `main` is the only long-lived branch. Start work from the latest `main` on a branch named `fix/<issue>-<name>`, `feat/<issue>-<name>`, `docs/<name>` or `chore/<name>`. Never start a branch name with `dev/`. Open the pull request into `main`.
- Bring a branch up to date with `git merge origin/main` (or `git merge upstream/main` when you work from a fork). Never rebase a pushed branch and never force-push.
- Fill in the pull request template. Link the issue with `Fixes #<number>`; a bug fix names the bug it fixes. Write the user-visible change in the Changelog field (one sentence a user notices in the Plugins panel, or "none").
- When opening a pull request as an AI agent:
  - Write `Agent: <Agent> (<Model>)` in the PR body (for example, `Agent: Claude Code (Claude Opus 5.5)` or `Agent: Codex (GPT-5.1 Codex)`).
  - Add the matching `agent/*` label (`agent/antigravity`, `agent/claude-code`, `agent/codex`, `agent/devin`, `agent/dsbot`, or `agent/other`). A fork pull request has no label rights: put the Agent line in the body and `.github/workflows/pr-triage-labels.yml` sets the label when that workflow is on the repository's default branch. Until then ask the maintainer to add it.
  - Still keep the human requester as the git commit author without an AI `Co-authored-by`.
- When a PR fixes or implements a substantive external issue or accepted idea (clear reproduction, root-cause trace, or accepted feature proposal, not a one-line wish or a self-filed issue):
  - At maintainer discretion (and unless the reporter opted out), credit them at the end of the implementing commit, or on the merge commit into `main` if the branch is already pushed rather than amending or force-pushing, using their GitHub noreply address fetched via `gh api users/<login> --jq '"\(.id)+\(.login)@users.noreply.github.com"'`:
    ```text
    Fixes #<number>
    Reported-by: @<login>
    Co-authored-by: <login> <noreply-address>
    ```
  - Use `Idea-by: @<login>` for accepted feature ideas. Never put a personal email in commit history, and mention the planned credit in the issue before merging when practical so the author can opt out.
- When completing an independent review on a pull request:
  - Post a structured comment (or review) on the PR starting with:
    ```
    Review: approved | changes-requested | needs-decision
    Reviewer: <Agent> (<Model>) @ <short-sha>
    ```
  - Immediately set the mutually-exclusive `review/*` label (`review/approved`, `review/changes-requested`, `review/needs-decision`, or `review/re-review`) and add the matching `reviewed-by/*` label (`reviewed-by/antigravity`, `reviewed-by/claude-code`, `reviewed-by/codex`, `reviewed-by/devin`, `reviewed-by/dsbot`, or `reviewed-by/other`).
  - When new commits are pushed after `review/approved` or `review/changes-requested`, switch the review status label to `review/re-review` and remove stale `reviewed-by/*` labels until re-reviewed (automated by `.github/workflows/pr-triage-labels.yml` once it is on the default branch).
- Do not start work on an issue or pull request with the `maintainer` label; it waits for the maintainer. Do not take an issue that someone else is assigned to.
- A pull request with the `needs-product-ok` label is not merged: `.github/workflows/pr-merge-guard.yml` keeps its `PR merge guard` commit status failed until the maintainer removes the label.
- Do not close an issue without evidence: the pull request or commit that fixed it, the issue it duplicates, or the reason it will not be fixed.
- To triage issues, follow [.agents/skills/issue-triage/SKILL.md](.agents/skills/issue-triage/SKILL.md) (in Chinese).

## Style

- Follow the code around your change. Keep functions small and names plain.
- Write a comment only when the reason is not clear from the code: a hidden constraint, an invariant, a workaround. Do not describe what the code does.
- Commit messages in English, imperative subject, the reason in the body. Keep commits small.
- The person who asked for the change is the commit author. Do not set an AI agent or bot as author or committer, and do not add `Co-authored-by` lines for one. Human authors of substantive external issues or accepted ideas may be credited via `Co-authored-by` using their GitHub noreply address (see [CONTRIBUTING.md](CONTRIBUTING.md#issue-co-author-credit)).
- User-facing text in a plugin is English. Keep `README.md` and `README.zh.md` (and `CONTRIBUTING.md` and `CONTRIBUTING.zh.md`) in step when you change one of them.
