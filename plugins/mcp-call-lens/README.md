# MCP Call Lens

A side app for DS Bot's right sidebar that shows the MCP tool calls the team's Bots make: how much traffic, how slow, what fails.

## What it shows

- **Figures** for a time window (5 min, 1 hour, 24 hours, or everything the host still holds): calls, failures and failure rate, p50, p95, slowest call, bytes returned.
- **Alerts**, worst first, each naming a server and a tool: `HIGH_LATENCY`, `REPEATED_ERRORS`, `RESPONSE_PAYLOAD_BLOAT`, `BASE64_BLOB_IN_CONTEXT`.
- **Charts**: one bar per server for a chosen metric (calls, errors, p95 latency, returned bytes), and one latency line per server.
- **Servers** and **tools** tables. Click a server to filter everything else by it.
- **Calls**, newest first, with a search box and a failures-only switch. A call opens to show its sizes, its argument names and, when it failed, the failure class.

## Where the data comes from

The host's `mcp-calls` endpoint on `POST api/bot`. It needs a DS Bot that answers it: [DS-Bot PR #4168](https://github.com/Fei-Craft/DS-Bot/pull/4168) adds the endpoint. On an older build the panel says so and shows nothing else.

The host keeps the newest 2,000 calls in memory, writes none of them to disk, and starts over when it restarts. The panel polls every 5 seconds while its tab is visible and **Auto** is on, and asks only for calls newer than the newest one it already holds. The host numbers its entries in the order the calls finish, so a slow call that started earlier can finish after the cursor has moved past its start time; the panel checks the ids it received against the host's count and follows such a page with a full read, so a slow call is never lost.

## What is recorded, and what is not

The host records metadata only:

| Recorded | Not recorded |
|---|---|
| Server and tool name | Argument values |
| Start time and duration | Result content |
| Status: ok, tool-reported failure, error | Error text |
| Error class and code | |
| Top-level argument names, argument size | |
| Returned size, inline binary size and count | |
| Session and Bot that made the call | |

That is the trade-off this plugin makes. An MCP tool's arguments and results can carry keys, file contents and private data; a log that keeps them is a second copy of that data outside the session log, with its own retention and permissions to get wrong. So the panel can tell you *which* tool is slow, failing or bloated, and how big the exchange was, but not what was sent or what came back. The chat's own tool card still shows those.

The alternative, recording payloads and redacting known-sensitive keys and headers, is what [mcp-lens](https://github.com/isaquegozzi/mcp-lens) does for its exported traces. It shows more, and it depends on a redaction list staying ahead of what tools call their fields.

## What it cannot see

- `tools/list`, tool schema sizes, server `stderr` and raw JSON-RPC. Those live inside DSH's MCP client, and DS Bot does not patch DSH.
- Calls that external agents make on DS Bot's own `/mcp`, and calls local agent CLIs make through the loopback MCP server.
- Calls older than the host's buffer.

## Charts

With the **rhp Charts** plugin installed, the panel draws its charts through that plugin's `rhpCharts` service and never loads a chart runtime of its own. Without it, the bar chart is drawn as plain bars and the latency lines are left out.

The dependency is deliberately soft: the panel does not declare `"inject": ["rhpCharts"]`, because a declared dependency that is missing keeps the whole panel from loading, and the panel is useful without charts.

## Tests

```sh
node --test plugins/mcp-call-lens/test
```

## Licence

This plugin's own code is Apache-2.0, like the rest of this repository. Its alert model and call record follow mcp-lens (MIT); see `NOTICE.md`.
