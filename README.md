<p align="center">
  <img src="./assets/logo.png" alt="Zylos" height="120">
</p>

<h1 align="center">zylos-pages</h1>

<p align="center">
  Registered Markdown, HTML, and downloadable file pages for zylos
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg" alt="Node.js"></a>
  <a href="https://discord.gg/GS2J39EGff"><img src="https://img.shields.io/badge/Discord-join-5865F2?logo=discord&logoColor=white" alt="Discord"></a>
  <a href="https://x.com/ZylosAI"><img src="https://img.shields.io/badge/X-follow-000000?logo=x&logoColor=white" alt="X"></a>
  <a href="https://zylos.ai"><img src="https://img.shields.io/badge/website-zylos.ai-blue" alt="Website"></a>
  <a href="https://openmax.com"><img src="https://img.shields.io/badge/Built%20by-OpenMax-orange" alt="Built by OpenMax"></a>
</p>

---

<p align="center">
  <img src="./assets/screenshot.png" alt="zylos-pages screenshot" width="720">
</p>

- **Zero-build publishing** — write a `.md` file, register it, it's a web page
- **Beautiful rendering** — GitHub-style theme with dark/light mode
- **Code highlighting** — VS Code quality syntax highlighting via shiki
- **Fast** — LRU cache + singleflight dedup + file-watch invalidation
- **Navigation sidebar** — slide-out pages list for quick article switching
- **Table of Contents** — independent scrolling TOC for long documents
- **Attachment pages** — register and safely share arbitrary local files without rendering their bytes

## Install

```bash
zylos add pages
```

Or manually:

```bash
cd ~/zylos/.claude/skills
git clone https://github.com/zylos-ai/zylos-pages.git pages
cd pages && npm install
```

## Upgrade and rollback

Core v1.0.4 and later can roll back Pages data once the installed Pages version
declares both lifecycle hooks. An upgrade that first installs these hooks still
uses the hooks from the previously installed version. Older Core versions keep
their existing post-upgrade behavior.

Pages keeps one private upgrade snapshot in `.upgrade-backup` under its data
directory. It holds the previous configuration and a standalone SQLite backup,
plus local files affected by a pending legacy attachment or state migration.
The share-password keyring stays in its configured location. The original
configuration reconnects protected shares to that keyring after rollback.

Older Pages versions wrote `config.json.bak` for manual config recovery. Existing
copies remain available, but Pages now writes its upgrade configuration copy
to `.upgrade-backup/config.json`. For manual recovery, keep Pages stopped and
restore the database and config from the same snapshot, moving any live
`pages.db-wal`, `pages.db-shm` and `pages.db-journal` aside before opening the
restored database. For a snapshot containing legacy migration files, use the
rollback hook to restore the complete set.

## Usage

```bash
PAGES_DIR="$HOME/zylos/.claude/skills/pages"
# Content root = contentDir in ~/zylos/components/pages/config.json
CONTENT_DIR="$(node -p "require(process.env.HOME+'/zylos/components/pages/config.json').contentDir || process.env.HOME+'/zylos/http/public/pages'")"

# 1. Write a page
echo "# Hello World" > "$CONTENT_DIR/hello.md"

# 2. Register it — pages are only served after registration
node "$PAGES_DIR/src/cli/pages.js" register \
  --source "$CONTENT_DIR/hello.md" --uri hello --title "Hello World"

# 3. Visit https://your-domain/pages/p/hello
#    Or browse all pages at https://your-domain/pages/
```

To publish a file as a download page, register it through the same allowed-root
gate. Files other than matching `.md`/`.html` sources become `attachment`
pages; their landing page is `/pages/p/<uri>` and the owner download endpoint
is `/pages/p/<uri>/download`. A share keeps the same `/pages/s/<token>` ledger
and downloads through `/pages/s/<token>/download`.

```bash
node "$PAGES_DIR/src/cli/pages.js" register \
  --source /absolute/resume.pdf --uri resumes/howard --title "Howard's resume"
```

Attachment bytes are never sent through Markdown/HTML rendering, raw/state,
embedded-photo, or logical-asset APIs. Downloads use the extension MIME
allowlist (otherwise `application/octet-stream`), always force
`Content-Disposition: attachment`, and are `no-store`.

### Frontmatter

```yaml
---
title: My Report
description: Q1 competitive analysis
date: 2026-03-21
tags: [research, competitive]
toc: true
---
```

### Verify a page-data migration

The `page_id` schema migration is one-way for older Pages binaries: after it
runs, reverting only the code makes the old binary fail against the re-keyed
database. Take a consistent backup **before** starting the new version. A
SQLite `.backup` includes committed WAL contents; copy attachment storage as
well because attachment directories are also renamed during this migration:

```bash
pages_data_dir=~/zylos/components/pages
pages_backup_dir="$(mktemp -d "${TMPDIR:-/tmp}/zylos-pages-pre-page-id.XXXXXX")"
sqlite3 "$pages_data_dir/pages.db" ".backup '$pages_backup_dir/pages.db'"
cp -a "$pages_data_dir/attachments" "$pages_backup_dir/attachments"
```

Keep that backup until the migration has passed acceptance. Start the new
version so the one-time migration runs, then verify the database and
attachment storage before retiring the migration window:

```bash
PAGES_DATA_DIR=~/zylos/components/pages npm run verify-migration -- --json
```

The command is read-only and exits `0` only when the database schema, page
references, state keys, attachment metadata/files, and migration snapshots all
converge. It exits `1` with machine-readable failures for orphan or duplicate
rows, missing/mismatched/untracked files, legacy URI directories, or residual
snapshot tables. If a state snapshot remains, preserve it as retry evidence;
do not manually drop it. This is a post-migration acceptance check, not a
perpetual naming-convention check or an HTML scan.

If the upgrade must be rolled back, stop Pages first, restore both `pages.db`
and `attachments/` from the pre-migration backup, then revert the code and
start Pages again. **Do not revert the code against the migrated database.**
Confirm the restored old version starts and serves the expected page/state
data before discarding the backup.

## Secure handoff

Pages includes a process-local, one-time form for general human-to-agent
delivery of short-lived sensitive values. It is zero-retention and fails closed
on restart. A create request may declare 1–4 named `text` / `password` fields,
which are submitted and consumed atomically under the existing 4 KiB limit;
omitting them preserves the original single-value contract. A create request
may instead set `accept: "file"` to collect files (up to 5 by default, 1–10
with `maxFiles`; 5 MiB in total, lowerable with `maxBytes`), which are consumed
once as a base64 list with filename hints. In the other direction, an agent can
deposit a short value or 1–10 files (5 MiB in total) for a one-time reveal: the
human opens the link and reads the value, or clicks to download the files (one
file as itself, several as a ZIP), and the link is used up.
Separate local clients reach the daemon over a `0600` Unix socket; no
management endpoint is exposed through Caddy. **When Pages is served behind
a reverse proxy, `publicBaseUrl` is required** and must be the externally
reachable absolute Pages base URL. Install and upgrade hooks warn when it is
missing, and the service repeats that warning at startup. Agents must ask the
owner for this URL rather than infer it from forwarded headers. See [the
lifecycle and integration guidance](docs/secure-handoff.md).

## Configuration

Edit `~/zylos/components/pages/config.json`:

```json
{
  "enabled": true,
  "port": 3462,
  "publicBaseUrl": "https://agent.example/pages",
  "contentDir": "~/zylos/http/public/pages",
  "theme": { "colorScheme": "auto", "codeTheme": "github-dark" },
  "cache": { "enabled": true, "maxEntries": 200, "ttlSeconds": 3600 },
  "security": {
    "allowRawHtml": false,
    "maxFileSizeBytes": 10485760,
    "maxMediaFileSizeBytes": 209715200,
    "maxAttachmentSizeBytes": 52428800
  },
  "sharing": {
    "enabled": true,
    "passwordKeyFile": "/secure/pages/share-password-keys.json",
    "passwordRateLimit": { "windowMs": 60000, "tokenMax": 8, "ipMax": 24 }
  },
  "state": {
    "maxKeysPerPage": 50,
    "maxPageBytes": 1048576,
    "shareWriteRateLimit": { "windowMs": 60000, "max": 12, "ipMax": 30 }
  }
}
```

Configuration changes require a Pages service restart. Owner and share HTML
artifacts use opaque-origin sandboxed iframes by default. To opt out temporarily,
set `security.htmlArtifactSandboxDisabled` to `true` and restart Pages; remove the
key or set it to `false` to enable the sandbox again. Upgrading to 0.14.0 removes
the ambiguous legacy `htmlArtifactSandboxEnabled` key, so operators who need the
rollback must set the new opt-out explicitly.

HTML page capabilities are opt-in and default to none. A page with
`state.read` or `attachment.read` is forced into the outbound-denied CSP, but
browser controls cannot fully cover WebRTC, preconnect, or DNS side channels.
Grant read capabilities only to HTML pages whose source and scripts you trust.
The registration CLI prints this warning whenever a read capability is
granted; it does not prompt interactively.

For reverse-proxy deployments, replace the example `publicBaseUrl` with the
real externally reachable Pages base URL before using secure handoff. Leaving
it empty preserves the fail-closed trust boundary and can make browser handoff
POSTs return `403`; it is not an instruction to trust forwarded host or
protocol headers.

The `state` ceilings and write-rate limits apply only to share-link visitors;
authenticated owner writes are intentionally exempt.

`security.maxFileSizeBytes` remains the render ceiling (default 10 MiB; it
also caps each relative non-media asset a page loads). Audio/video assets use
`security.maxMediaFileSizeBytes` (default 200 MiB), stream with HTTP Range support,
and have signed URLs valid for six hours (capped by the share expiry). `rateLimit` caps
requests per client IP (default 600 per 60 s). Upgrades never change a value
already present in `config.json`; the new defaults apply to new installs and
to keys that are absent. The separate
`security.maxAttachmentSizeBytes` ceiling applies to attachment registration
and download (default 50 MiB); install and upgrade hooks add it only when the
key is absent and preserve configured values.

### Optional share passwords

The install and upgrade hooks make custody work out of the box: when no
keyring path is configured, they set `sharing.passwordKeyFile` to a default
outside the Pages data directory
(`~/zylos/vault/credentials/pages/share-password-keys.json`) and create the
versioned 0600 keyring there. To place the keyring yourself, configure
`sharing.passwordKeyFile` (or `PAGES_SHARE_PASSWORD_KEY_FILE`) before
install/upgrade, or at any time run:

```bash
node src/cli/pages.js share-password keyring init
```

If a configured keyring file is missing, the hooks deliberately do not
recreate it — that is the lost-keyring scenario described below and it fails
closed until operator recovery.

Do not copy key bytes into `config.json`. Back up `pages.db` and the keyring as
a consistent pair: the database alone can still verify recipient passwords but
cannot reveal them; the keyring alone contains no passwords. If the keyring is
lost, existing recipients can still unlock from the stored verification hash,
but create/rotate/reveal fail closed until operator recovery. To rotate, take a
fresh pair backup, run `share-password keyring rotate`, verify reveal, and only
then retire an unreferenced old key with `share-password keyring retire <id>`.
The service never silently regenerates a missing or malformed keyring.

Owner lifecycle APIs are CSRF-protected and use explicit operations:

- `POST /api/share` with `protection: {"type":"password","mode":"generated"}`
  or `mode:"provided"` plus a password in the JSON body.
- `POST /api/share/:tokenId/password/enable`, `/reveal`, or `/rotate`.
- `DELETE /api/share/:tokenId/password` to remove protection.

Create/enable/rotate/reveal responses are `no-store`; list responses include
only `protection.type` and retrievability metadata. Agents may read protected
HTML or Markdown with `X-Zylos-Share-Password` on `GET`/`HEAD /s/<token>` or
`/s/<token>.md`. The header never grants attachment or state writes. Never put
passwords in URLs, argv, logs, shared documents, Issues, Task comments, PRs, or
group chats; use stdin for provided CLI passwords and deliver secrets through
the intended private channel only.

A browser may keep up to 16 independently unlocked share sessions for one
Pages mount, within a 4096-byte recognized-cookie budget. Opening one share
does not authorize or overwrite another; when either limit is exceeded, Pages
expires the least-recently-used grant and removes its server-side session.
Owner authentication always takes precedence, and successful owner login or
logout clears every presented share session. Existing singleton
`__Secure-share_access` sessions are accepted only for their remaining
one-hour session lifetime and rotate to the per-share cookie form on use or on
the next unlock; share URLs, passwords, expiry, and revocation state do not
change.

## Built by OpenMax

Zylos is the open-source core of [OpenMax](https://openmax.com/) — the Human × Agent Collaboration Platform.

## License

[MIT](./LICENSE)

### Paginated owner page lists

The admin list and page sidebar load only direct children of the current folder,
50 items at a time. Open a folder to fetch its contents and use **Load more** for
later batches. Both lists search titles on the server with the same batching;
the displayed total comes from a database count. The sidebar reveals the current
page's ancestor path without loading every sibling. Admin expansion/collapse
memory is scoped to the instance's browser base path; only paths confirmed absent
by the server are pruned.

Owner session required (anonymous and share viewers receive 403):

```text
GET /api/pages?folder=&limit=50&offset=0
GET /api/pages?folder=reports/weekly&limit=50&offset=50
GET /api/pages?q=report&limit=50&offset=0
```

Responses contain `items` (folders with `path`, `name`, descendant-page `count`,
or pages with `kind: "page"` and page metadata), global page `total`,
`matchedTotal` (direct items or search matches), and `nextOffset` (`null` at end).
Folder responses also contain `folderTotal` (pages below the requested folder).
`limit` is 1–100; `offset` is a nonnegative integer. Folder and search wildcard
characters are literal. `folderExists=path` checks one remembered folder;
`viewPath=/p/uri` checks one owner navigation target without embedding a complete
page allowlist in HTML. Share shells retain their linked-destination allowlist.

For compatibility, `/api/pages` without pagination parameters still returns
`pages` and `total`; its legacy `q` search keeps the 100-result ceiling.
CLI `pages list` remains unchanged: all pages by default, optional `--limit N`.
