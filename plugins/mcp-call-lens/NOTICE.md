# NOTICE

This plugin takes its subject and its alert model from **mcp-lens**.

- Upstream: <https://github.com/isaquegozzi/mcp-lens>
- Author: Isaque Gozzi Duarte
- License: MIT (full text in `licenses/mcp-lens-MIT.txt`)

## What comes from upstream

Ideas, not code:

- What a lens for MCP traffic is for: per-call latency, failures, payload size and inline binary, with the worst calls called out as alerts.
- The alert vocabulary and its default thresholds: `HIGH_LATENCY` (2 s warning, 10 s critical), `REPEATED_ERRORS` (two failures per tool, four critical), `RESPONSE_PAYLOAD_BLOAT` and `BASE64_BLOB_IN_CONTEXT` (4 KB of inline base64).
- The call record's shape: a status that separates a clean call from a tool-reported failure, a start time, a duration, request and response sizes.
- A bounded ring buffer of recent calls, and a nearest-rank percentile for latency.

## What is new here

Everything that runs. The panel reads DS Bot's own `api/bot` route (`mcp-calls`) and draws the result with the React subset DS Bot hands a UI plugin; the aggregation, the charts and the tests are written for this plugin.

The recording rule is stricter than upstream's. mcp-lens keeps whole JSON-RPC messages and redacts known-sensitive headers and keys. The host log this panel reads stores metadata only: no argument values, no result content, no error text. The payload thresholds count bytes, not `o200k` tokens.

## What is not carried over

The proxy and its stdio, HTTP and SSE transports, the web dashboard and its JSON inspector, the tokenizer, replay, diffing, trace export and import, and server `stderr` capture. DS Bot's renderer cannot open a socket to a local proxy, and the host does not see raw JSON-RPC without patching DSH.
