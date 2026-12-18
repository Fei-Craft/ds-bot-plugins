# DS Bot Bitwarden Secrets

Official Bitwarden / Vaultwarden external secret provider plugin for DS Bot. It adds the `bw://` reference source to Settings → Tools → Secrets and `request_secret`.

Requires DS Bot >= 0.4.13, plus the Bitwarden CLI (`bw`) or the `rbw` CLI.

## Install

Install `ds-bot-bitwarden-secrets` from the DS Bot official plugin registry, or install this directory as a local DSH bundle. The package declares one native DS Bot plugin: `ext:bitwarden-secrets` (`supportsPerBot: false`).

## References

| Reference | Meaning |
|---|---|
| `bw://<item>/password` | Login password |
| `bw://<item>/username` | Login username |
| `bw://<item>/notes` | Item notes |
| `bw://<item>/uri` | First login URI |
| `bw://<item>/totp` | Current one-time code |
| `bw://<item>/field/<name>` | Custom field |

`<item>` accepts a UUID or an exact item name; ambiguous names and missing fields fail explicitly. TOTP values are short-lived and never cached long-term.

## Configuration

- `backend`: `auto` (default), `bw`, or `rbw`. `auto` prefers `bw` and falls back to `rbw` only when `bw` is unavailable.
- `serverUrl`: optional HTTPS URL; must match the server the CLI is logged in to.

## Security

The CLI session lives only in memory. An existing `BW_SESSION` environment variable is used when present. The master password is accepted only in the local trusted window and is cleared immediately after the unlock attempt. Locking with `rbw` only detaches this plugin's session; it never locks the external `rbw` daemon.

## Tests

```sh
node --test test/bitwarden.test.js
```
