# Repo X-Ray (`ds-bot-plugin-repo-xray`)

A sidebar tab for DS Bot Desktop that reads a Git repository's history and shows where change
concentrates: a drill-down code map, hotspots and bug magnets, owners, commit cadence and
firefighting.

Its design and metrics follow [repo-xray](https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/yujiachen-y/repo-xray)
by yujiachen-y (MIT). See [NOTICE.md](./NOTICE.md) for what was adapted.

## What it shows

- **Repository picker.** Every repository the session can see, with a refresh that re-reads all of it.
- **Overview.** Vitals, the problems and recommendations the report lists, monthly commit cadence,
  the last year of daily activity, the firefighting ratio and contributor concentration with the bus factor.
- **Map.** A treemap of the repository sized by files or by churn, with a lens for heat, bug share,
  owner, last change and knowledge loss. Clicking a folder drills in, the breadcrumb leads back out
  and clicking a file opens its history.
- **Risk.** Hotspot files, bug magnets and the high-risk files that appear in both, with the owner
  and share of each high-risk file. Every row opens the file's detail.
- **File detail.** Owners, fix count and share, monthly touches, recent commits and the files that
  change with it.
- **People.** Contributors ranked by commits, with share, first and last commit and recent activity,
  and a detail view per person.
- **Search.** Files and contributors by name.
- **Stack.** Languages, frameworks, tooling and package managers the host detects.

## Where the data comes from

| Part | Host endpoint | What it answers |
| --- | --- | --- |
| Picker | `repo-analysis-repos` | the repositories the session can see |
| Overview, Risk, People | `repo-analysis-report` | vitals, hotspots, bug magnets, high risk, contributors, bus factor, momentum, firefighting, problems, recommendations, activity |
| Map | `repo-analysis-map` | the blocks of one folder with their churn, fixes, owners, last change and knowledge loss |
| File detail | `repo-analysis-file` | owners, fixes, monthly touches, commits and coupling of one file |
| Person detail | `repo-analysis-person` | one contributor's commits, files and folders |
| Search | `repo-analysis-search` | files and contributors matching a query |
| Stack | `repo-analysis-tech` | the detected tech stack |

The panel runs in DS Bot's renderer and reaches the host through the same-origin `api/bot` route.
It makes no other network requests and ships no dependencies. The host runs Git and the analysis;
this plugin renders what the endpoints answer and adds no figures of its own.

## Requirements

- DS Bot Desktop with the `repo-analysis-*` endpoints. DSH Web does not mount side apps.
- The [rhp Charts](../rhp-charts) plugin. The panel declares `"inject": ["rhpCharts"]` and draws
  its charts with that kit, so it does not mount until the service is there.

## How the upstream app maps onto DS Bot

| Upstream | Here |
| --- | --- |
| Full-window treemap with every lens | A sidebar treemap: the same lenses, labelled only where a block is large enough |
| Report, file, person, search and tech-stack views | Kept, laid out for a narrow column |
| Charts drawn by the page | Drawn with the rhpCharts kit under the renderer's CSP |
| Node server that runs Git and caches reports | Dropped: the host owns the Git work and the endpoints |

Findings, recommendations and evidence notes are shown as the host words them.

## Install

From DS Bot's Plugins panel once the manifest is in the registry, or with DSH:

```sh
dsh plugin --profile <profile> add "github:Fei-Craft/ds-bot-plugins#<commit>&path:plugins/repo-xray"
```

The panel is a desktop UI plugin (`dsBot.ui` in `package.json`).

## Verify

```sh
node --test plugins/repo-xray/test/
```

## License

Apache-2.0, like this repository. The upstream MIT notice is kept in `licenses/repo-xray-MIT.txt`.
