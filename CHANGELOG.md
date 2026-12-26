# Changelog

## [Unreleased]

### Added

- A thread that receives a handoff link from another thread of the same
  agent can check it before forwarding it: `{"operation":"verify","url":…}`
  on the secure-handoff client answers whether this Pages instance handed the
  link out and it is still usable (`ok` with `kind` and `expiresAt`, or
  `foreign_host` / `bad_id` / `not_found` / `expired` / `used` / `revoked` /
  `not_external`). It needs no management token, changes no state, never
  returns the value, and accepts only the link exactly as this process issues
  it (same origin as `publicBase`, character for character). Requires the `info` / `external` change
  above (#230).
- Agents can tell whether a returned link opens for an external reader
  without reading `config.json`. The secure-handoff client accepts
  `{"operation":"info"}` and returns `publicBase` (`state` `ok` / `missing` /
  `invalid`, `external`) for the configuration the running process loaded.
  `create`, `create_reveal` and share responses carry `external` (and a
  `warning` when it is `false` or the host is private). `external: true` means an absolute http(s)
  URL in public form: loopback, unspecified and link-local hosts are
  `external: false` (`public_base_url_local`); private-network hosts stay
  `external: true` with `public_base_url_private`. Links are still returned
  unchanged.

## [0.19.5] - 2026-12-14

### Fixed

- Restore Pages browser writes behind reverse proxies that rewrite `Host`,
  including creating share links. Share links use the configured public base
  URL and mount path when available (#228).

### Behavior changes

- Browser writes now need Fetch Metadata. Current Chromium, Firefox and Safari send it. A client without `Sec-Fetch-Site` can write only when it uses the exact `publicBaseUrl` origin. Without a valid `publicBaseUrl`, such a client can no longer write.
- Scripts or tools that write with a Pages session cookie must send `Sec-Fetch-Site: same-origin`. None exist in this repo.
- When `publicBaseUrl` is set, share links always use it, including links created while browsing the service directly.
- When `publicBaseUrl` is set, share unlock with a concrete `Origin` must match the configured origin. `Origin: null` with no `Referer` is still accepted.

## [0.19.4] - 2026-12-08

### Fixed

- Upgrade data hooks (`pre-upgrade` and `rollback`) now run with Node built-ins
  only, without loading `better-sqlite3` or other external dependencies.
  Snapshots copy the stopped service's configuration, SQLite database with any
  matching WAL or rollback journal, and optional legacy attachment/state paths;
  rollback stages the snapshot before replacing live data, removes stale SQLite
  sidecars, and keeps older standalone snapshots readable (#225).

## [0.19.3] - 2026-12-07

### Fixed

- Article breadcrumb links open the matching folder in the Pages list (#220).
- Pages snapshots its SQLite database, including committed WAL data, and its
  configuration before upgrades with Core 1.0.4 or later. Rolling back restores
  the snapshot, preserves database permissions, and restores files affected by
  pending migrations (#221).

## [0.19.2] - 2026-12-03

### Added

- After a prompt is copied, the annotation panel asks whether to clear the
  copied annotations (Keep / Clear). Ticking "Always clear after copying"
  clears them right after each later copy; "Clear after copying" in the More
  menu turns this on or off for all pages in this browser. Only the copied
  annotations are cleared; any added or edited since stay (#212).
- Copied prompts name the section a quoted passage sits in, e.g.
  「Pricing › Plans」里的原文, on Markdown and HTML pages (#212).

### Fixed

- The "Download file" button on attachment pages shows white text again instead of
  link-colored text on the same purple background (#215).

## [0.19.1] - 2026-11-29

### Fixed

- Image previews preserve the original aspect ratio when the page applies
  an image width style such as `img { width: 100% }` (#213).

## [0.19.0] - 2026-11-18

### Added

- Pages can play their own audio and video. Relative `.mp3`, `.m4a`, `.ogg`,
  `.wav`, `.mp4` and `.webm` assets next to a page are served with HTTP Range
  support, so seeking fetches only the needed part, and are streamed from disk
  instead of read into memory. They have their own size ceiling,
  `security.maxMediaFileSizeBytes` (default 200 MiB), so the page render
  ceiling no longer limits them. Access rules are the same as for images:
  owner session or a valid share, with the path confined to the page's folder.
  Media signed URLs stay valid for six hours (capped by the share's expiry) so
  a long recording can be paused and resumed; revoking, expiring or
  re-passwording a share still invalidates them immediately. CSP allows media
  from the site itself only (#207).
- Admin folder collapse state is remembered per instance across reloads and
  searches; remembered folders are pruned only after the server confirms they
  no longer exist (#208).
- Admin and CLI lists include all registered pages instead of the first 100,
  and the admin shows the total. CLI `pages list --limit N` optionally bounds
  the output (#209).
- Agent CLI `move <uri> <new-uri>` and `rename <uri> --title <title>` change a
  registered page's uri or title in place, the way the console's drag-to-move
  and rename already could. The page keeps its page id, so share links, state
  and attachments follow it. Before this the CLI could only unregister and
  re-register, which minted a new page id, tombstoned the page's share links
  and left its state and attachments behind (#201).
- `pages.js share-writable enable|disable <token-or-url>` grants or withdraws
  photo upload/delete on an existing share link from the agent CLI, as the
  console's per-link toggle already could. Before, the only CLI way to make a
  `--writable` link read-only was to revoke it and send a new one. The token,
  expiry and password stay the same and open sessions follow at once; only
  active links can change (`share_not_found` otherwise). `shares` and
  `share-info` default output now say which links are writable (#205).

### Changed

- The admin list and the page sidebar load one folder level at a time, 50
  items per batch, with a **Load more** button; title search runs on the
  server in the same batches. With 2,400 pages the admin's first load drops
  from about 1.1 MB to 3.4 KB and the per-page sidebar from about 777 KB to
  8.5 KB. Pages inside a folder stay most recently updated first. Owner
  navigation checks run on the server instead of embedding every page URI in
  the HTML; share pages keep their linked-destination allowlist. The new
  paged `GET /api/pages?folder=&limit=&offset=` (owner session only) sits
  beside the unchanged legacy form, whose `q` search keeps its 100-result
  cap (#210).

### Fixed

- Title search (`GET /api/pages?q=` and `pages.js list --q`) matches `%`, `_`
  and `\` literally. A query containing `_` or `%`, such as `Q3_report`,
  previously found nothing (#202).
- `share-info` and `share-password` accept a share's download link
  (`/s/<token>/download`, the attachment page's "Download file" button) and
  raw Markdown link (`/s/<token>.md`), not only `/s/<token>`. Those links
  failed with `share_not_found` although they belong to a live share (#206).

### Upgrade notes

- No config change is needed. When `security.maxMediaFileSizeBytes` is absent
  from `config.json` the 200 MiB default applies; upgrades do not write it.

## [0.18.0] - 2026-11-12

### Added

- Secure handoff accepts files from the human: a create request with
  `accept: "file"` renders a file picker instead of text fields, and
  `await` / `consume` return the files once as
  `{"files":[{filename, contentType, size, data}]}` with `data` in base64.
  Up to 5 files by default (`maxFiles` 1–10) and 5 MiB in total (`maxBytes`
  lowers it). Names are reduced to safe base names of at most 255 UTF-8
  bytes, and names that would clash on a case- or normalization-insensitive
  disk become `name (2).ext` within the same limit. Files stay in process
  memory only and are cleared on delivery, expiry, revoke or restart, like
  text values (#195, #200).
- One-time file download, the reverse direction: `create_reveal` accepts
  `files` (1–10, 5 MiB in total, base64) instead of `value`. The link shows
  file names and sizes; one click downloads a single file as itself or several
  as one ZIP, and the link is then used up. Downloads are always attachments
  (`nosniff`, sandbox CSP), never rendered, and unread files are zeroed on
  expiry or revoke. The local control socket now accepts requests up to the
  base64 size of 5 MiB plus 64 KiB and decodes them as a whole, so multi-byte
  UTF-8 labels and names are never split (#200).

### Changed

- The annotation panel's Prompt button copies the feedback prompt in one
  click and confirms in place (green "Copied" with a short animation, back to
  normal after 2 seconds) instead of opening the preview first. A new eye
  button beside it opens the read-only preview. If the clipboard is
  unavailable, the write is denied or the prompt is over 100,000 characters,
  the click opens the preview with the text selected for manual copying. At
  widths of 360px or less the panel header compacts so the annotation count
  stays visible (#194).
- Default render ceiling `security.maxFileSizeBytes` raised from 1 MiB to
  10 MiB, and the default request limit `rateLimit.max` from 60 to 600 per
  minute per client IP. A single HTML deck with inline images routinely
  exceeded 1 MiB ("File too large"), and splitting its images out made one
  page view cost ~45 requests, so a reader hit 429 after one refresh. New
  installs and absent keys get the new defaults; upgrades never change a value
  already present in `config.json`, even if it equals the old default (#197).

### Removed

- The unused `sanitizeRenderedHtml` helper, which was never called and would
  have allowed event-handler attributes had anyone used it; rendering keeps
  the sanitizer in the render worker (#199).

### Upgrade notes

- File handoff uploads can be up to 5 MiB. If a reverse proxy sits in front
  of Pages, its request body limit must allow that (nginx defaults to 1 MiB:
  set `client_max_body_size` to at least 6m for the handoff path).

## [0.17.0] - 2026-11-04

### Added

- Element annotations: besides selecting text, readers can pick a whole element
  (hover and click on desktop, tap on touch), move to its parent or child, and
  add a note from a toolbar beside it. Element notes share the list, count,
  delete and clear actions with text notes, are found again after reload, and
  appear in Copy Prompt as the element's tag and key attributes, its heading
  section and a short text excerpt. HTML pages work through the in-frame
  script (#190).
- Click to zoom: images, inline SVG and Mermaid diagrams in Markdown pages and
  in script-enabled HTML pages open in a viewer that zooms with the wheel,
  pinch or the −/+ buttons, pans by dragging, fits with 1:1 and closes with
  Esc, the close button or a click outside. Bitmaps never open above their
  original size. Images inside links, buttons and other controls, page-handled
  clicks, modifier-key clicks and clicks while text is selected keep their
  usual behaviour. In HTML pages the viewer runs inside the sandboxed frame;
  sandbox, CSP and outbound blocking are unchanged. Replaces the
  Mermaid-only zoom (#191).

### Fixed

- `npm test` runs only `test/*.test.js`, so helper files under `test/helpers`
  are no longer counted as tests (#192).

## [0.16.3] - 2026-10-27

### Changed

- The `+ Note` button appears where the selection ends (where the pointer was
  released) instead of at the left edge of the selection, so the pointer barely
  has to move. Backward selections, right-to-left and mixed-direction text,
  soft wraps and selections ending on an element boundary are handled; HTML
  pages in the sandboxed frame report the same end point (#187, #188).

## [0.16.2] - 2026-10-22

### Changed

- Annotation comments save with Enter and insert a newline with Shift+Enter,
  both when adding and editing. Input method composition and repeated Enter
  events do not trigger a save; failed saves preserve the draft.

## [0.16.1] - 2026-10-19

### Fixed

- Copy Prompt answers annotation questions directly, applies explicit edit
  requests, and asks for confirmation when intent or a design choice is unclear,
  instead of treating every annotation as a document modification request.

## [0.16.0] - 2026-10-18

### Changed

- Reading annotations use a compact selection button and an editor beside the
  original passage. Dismissing an unsaved draft releases the next selection;
  canceling an edit keeps the saved comment. Scroll and viewport resize keep
  the editor positioned without dropping its draft.
- Copy Prompt opens a complete feedback preview before copying. The compact
  Markdown includes document context, Agent instructions, and consecutive
  numbered quotes/comments with multiline content preserved.
- Share dialogs keep links and password controls in their corresponding active
  share rows, highlight newly generated links, and use readable URLs in both
  themes. Password warnings appear beside the relevant protection settings.

### Fixed

- Mobile annotation activation survives selection collapse, and tapping outside
  dismisses the annotation summary. Annotation lists scroll within their bounds;
  deletion confirmation stays near its action and dialog buttons use consistent
  primary, secondary, and destructive styles.
- Clipboard rejection preserves manual selection of share links and passwords.
  Failed share-list refreshes preserve newly generated results and known links;
  successful password, permission, and revoke operations reconcile cached state
  before refresh so obsolete protection or revoked links cannot reappear.

### Added

- Local reading annotations for Markdown and script-enabled sandboxed HTML:
  select text, save a comment, restore it after refresh, and manage annotations
  from the lower-right reader control. Copy Prompt exports readable Markdown
  quotes and comments, with a manual-copy fallback.
- Isolated browser storage per page, mount and viewing context, conservative
  quote relocation, stale-edit checks, and explicit storage/unavailable states.
  HTML annotation messages carry anchors only and do not grant backend access.

## [0.15.1] - 2026-10-09

### Fixed

- **Sandboxed HTML pages can navigate through the trusted shell again.**
  User-activated links can open exact registered owner-page paths, including
  canonical, legacy, relative, and fragment forms. Share visitors are sent
  through owner authentication instead of receiving access to private pages.
- **Cross-page fragments and rejected-navigation diagnostics are preserved.**
  Allowed targets retain their `#fragment`, while denied targets emit a stable
  warning and error code. API routes, raw-query variants, script-initiated
  opens, and outbound-denied external links remain blocked by the existing
  capability checks.

## [0.15.0] - 2026-10-06

### Added

- **Secure Handoff supports atomic named fields.** Create requests may define
  one to four unique `text` or `password` fields, and await/consume returns all
  submitted values together under the existing 4 KiB limit. Omitting `fields`
  preserves the original single-value contract.

## [0.14.0] - 2026-09-28

### Security

- **HTML artifact sandboxing is now the default for installs and upgrades.**
  The configuration is an explicit opt-out:
  `security.htmlArtifactSandboxDisabled: true` disables isolation. The 0.14.0
  upgrade removes the ambiguous legacy `htmlArtifactSandboxEnabled` key and
  prints compatibility and rollback guidance; later upgrades preserve the new
  opt-out setting.

### Fixed

- **Signed CSS asset rewriting no longer corrupts page JavaScript or text.**
  Only `url(...)` functions inside `<style>` content and `style` attributes are
  rewritten, with the original function-name casing preserved. Owner and share
  rendering continue to sign literal asset references, including those inside
  `<template>` elements.
- **Share shells no longer inject viewer state through a CSP-blocked inline
  script.** Viewer and attachment-editability state now use the existing HTML
  data attributes without adding `script-src 'unsafe-inline'`.

### Changed

- **Sandbox migration guidance covers JavaScript-built asset paths.** Relative
  paths created only at runtime cannot receive a server signature and return
  `403` from opaque-origin frames. The HTML authoring reference documents the
  signed `<template><img src>` pattern and the opt-out restart rollback.

## [0.13.0] - 2026-09-27

### Security

- **HTML page capabilities are narrow, opt-in, and page-scoped.** Read
  capabilities force the outbound-denied CSP, but WebRTC, preconnect, and DNS
  remain browser-level residual egress channels that CSP cannot fully block.
  Read capabilities must be granted only to trusted pages; the registration
  CLI prints a non-interactive warning when one is granted.

## [0.12.0] - 2026-09-27

### Security

- **Sandboxed HTML artifacts now render behind trusted owner and share shells.**
  Enabled instances serve HTML with an opaque-origin CSP sandbox and reject raw
  top-level document loads, while signed asset URLs keep same-directory images,
  styles, scripts, and fonts usable without ambient owner or share cookies.
- **Signed asset access is confined to each page's source directory.** Owner and
  share rendering now apply the same boundary, including traversal, symlink,
  extension-mismatch, and unsigned sibling rejection.
- **Pages consumes only its own authentication cookies.** The backend retains
  only the Pages owner session and recognized share-access cookies in private
  request state, then removes the incoming Cookie header before route handling
  so unrelated component cookies cannot enter logs or downstream requests.

### Changed

- **Older browsers get bilingual sandbox compatibility guidance.** When a raw
  HTML request omits `Sec-Fetch-Dest`, the fail-closed 403 explains how to
  proceed instead of appearing blank.
- **Sandbox activation is explicit and restart-bound.** Install and upgrade
  hooks preserve the per-instance feature switch; the running service logs that
  configuration changes require a restart, and the README documents the same
  requirement. Pages 0.12.0 has no minimum Core version.
- **Compatibility guidance covers sandbox rollout.** Operators can review known
  HTML/CSP behavior before enabling an instance; page scanning and focused smoke
  tooling remain follow-up work rather than shipped 0.12.0 commands.

## [0.11.1] - 2026-09-21

### Fixed

- **Secure-handoff reveal page UI polish (no security change).** (PR #156) The
  value field now fills the card width instead of sitting left-aligned; a
  copy-to-clipboard control sits at the field's right edge (external
  `assets/handoff.js`, CSP `script-src 'self'`, progressive enhancement with a
  legacy fallback and a "Copied" confirmation); and unavailable responses
  (invalid, expired, already used, rate-limited) now render a branded card
  instead of bare top-left text. Unavailable branches share one
  non-distinguishing body while keeping their own status codes (404 / 409 /
  429 + `Retry-After`); 403/413/415 continue to return their original plain
  responses directly. same-origin, CSRF, host binding, rate limiting,
  burn-after-read, and CSP are unchanged; +3 regression tests.

## [0.11.0] - 2026-09-03

### Added

- **Secure Handoff provides short-lived, single-use delivery of sensitive
  values to an active agent.** (#147, PR #148) A local client creates,
  awaits, consumes, checks, and revokes handoff sessions through a mode-0600
  Unix socket. The public surface accepts POST submissions without placing
  values in URLs, command arguments, environment variables, routine logs, or
  persistent Pages state, and fails closed across expiry, restart, duplicate
  submission, duplicate consumption, and cleanup.
- **Secure Handoff documentation and regression coverage.** The threat model,
  lifecycle, integration contract, and cleanup rules are documented, with
  tests for CSRF/origin enforcement, rate and body limits, concurrency,
  restart behavior, zero-retention markers, and existing Pages behavior.

### Fixed

- **Chrome opaque-origin handoff submissions now work without weakening the
  cross-site boundary.** (PR #149) `Origin: null` is accepted only when Fetch
  Metadata proves a same-origin navigation; cross-site and ambiguous requests
  continue to fail closed.
- **The successful handoff page now matches the submission form.** (PR #150)
  Completion uses the same brand, card, palette, and typography while retaining
  `no-store` behavior and never echoing submitted content.

## [0.10.1] - 2026-08-31

### Fixed

- **Share pages: in-page navigation no longer bounces viewers onto the
  private route.** (#144) Share renders injected `<base href="/p/<uri>">`
  (the private/owner path) while the document was served at `/s/<token>`.
  Because the base path differed from the document path, clicking any in-page
  `#fragment` link (tabs, table of contents) resolved to `/p/<uri>#…` and
  triggered a *full navigation* onto the private route instead of an in-page
  scroll, surfacing as an auth failure for share viewers. The share
  `<base href>` is now scoped to the share route (`/s/<token>`), so fragment
  links stay same-document and scroll in place with no request — consistent
  with the already share-scoped markdown-alternate and attachment-download
  links. The `/p/` share-cookie bypass remains as defense-in-depth for direct
  hits and legacy links.

## [0.10.0] - 2026-08-17

### Added

- **Attachment pages: register and share arbitrary files.** (#120, PR #138)
  A third logical page type alongside markdown and HTML artifacts: any file
  under an allowed source root can be registered as an attachment page and
  shared through the standard share-link flow (including password
  protection). Attachment shares serve the file as a download with a safe
  `Content-Disposition` header and never render it inline.
- **Independent share sessions coexist in one browser.** (#141, PR #142)
  Unlocking one protected share no longer evicts another: each grant is
  issued as its own `__Secure-share_access.<id>` cookie, scoped to its
  share and never authorizing another link. One Pages mount keeps at most
  16 grants within a 4096-byte recognized-cookie budget, evicting the
  least-recently-used grant (and its server-side session) first.
  Malformed, duplicate, or over-budget cookie sets fail closed. Owner
  login/logout clears every presented grant. Existing singleton
  `__Secure-share_access` sessions stay recognizable only for their
  remaining one-hour lifetime and rotate to the per-share form on use.
- **Cross-page navigation documentation rules.** (#136, PR #140) SKILL.md
  and the rendering docs now specify when multi-page deliverables may link
  between pages, which link forms survive each delivery surface (direct,
  share, raw), and how the sanitizer's anchor allowlist supports compliant
  inline links in markdown.

### Changed

- **Owner authentication is always on: `auth.enabled` removed.** (#135,
  PR #137) The config escape hatch that could disable the owner
  authentication wall is gone. Upgrades that had `auth.enabled` set have
  the key deleted automatically while preserving the stored password hash.

### Removed

- **Development-plan working documents removed from the repository.**
  (PR #139) Intermediate planning files do not belong in the shipped tree.

## [0.9.1] - 2026-08-12

### Fixed

- **Docs no longer contradict the v0.9.0 registration model.** SKILL.md's
  frontmatter description still said "Agent writes a .md file, it's
  immediately accessible via URL", its Quick Start and README's Usage still
  showed the pre-0.9.0 write-and-visit flow, while the Sharing section
  correctly required registration. An agent following those sections
  delivers a URL that 404s after login. All of them now document the actual
  flow — write the file, register it with the pages CLI, report the
  internal `/pages/p/<uri>` URL — with executable snippets: `PAGES_DIR`
  uses `$HOME` (the previous quoted `~` never expanded) and points at the
  real install path (`~/zylos/.claude/skills/pages`), and the content root
  is resolved from `config.json` instead of assuming a machine-specific
  path.
- **post-install now registers the seeded welcome page.** The hook wrote
  `welcome.md` but never registered it, so on a fresh install the sample
  page 404'd under the registration model. It is now registered at
  `/pages/p/welcome` (best-effort with a warning fallback), and the sample
  page's own "How It Works" text teaches the registered flow.
- **The configured contentDir is now an implicit allowed registration
  root.** `registerLogicalPage` only accepted sources under
  `externalFiles.allowedSources`, and the default config ships with only
  `recruit` — so on a fresh install nothing under the service's own content
  root could be registered (the welcome seed and the documented Quick Start
  both failed with `source is outside the configured allowed root`).
  `allowedSourceRoots` now always includes the effective `contentDir` as
  the `pages-content` root; an explicit `pages-content` entry in config
  still takes precedence. Locked by fresh-install regression tests
  (implicit root on default config, explicit-entry precedence, and an
  empty-HOME post-install run asserting `/pages/p/welcome` is registered).

## [0.9.0] - 2026-08-02

### Added

- **The CLI can now manage the password of an existing share**:
  `share-password enable|rotate|disable <token-or-url>`. `enable` and
  `rotate` generate a 6-digit password by default or accept a piped secret
  via `--password-stdin` (same 4–1024-byte bounds as the API); `disable`
  makes the link open without a password again. All three keep the share
  URL unchanged, bump the credential version (existing unlock sessions are
  invalidated), and mirror the owner API's semantics and error codes
  (`already_protected`, `not_protected`, `share_not_found`). Previously
  these operations existed only in the owner UIs and HTTP API, so an agent
  had to re-mint a share (changing its URL) to add a password to an
  already-circulated link.

## [0.8.1] - 2026-08-02

### Added

- **The share password wall is now self-describing for unfamiliar agents and
  API clients.** The browser unlock page shows a hint under the password
  field naming the `X-Zylos-Share-Password` request header; the agent-facing
  401 responses name it machine-readably in both channels —
  `WWW-Authenticate: ZylosShare realm="pages-share", header="X-Zylos-Share-Password"`
  and a `password_header` field in the problem+json body — so a client that
  has never seen the Pages component can unlock a protected share from the
  response alone. The header name is not a secret: protection continues to
  rest on the password hash and the pre-KDF rate limiter. Successful reads
  advertise nothing.

## [0.8.0] - 2026-08-02

### Added

- **Optional password protection for share links.** A share can now be created
  with a per-share password (provided or generated): browsers get an unlock
  page that mints a scoped, HttpOnly session cookie; agents can send the
  password via the `X-Zylos-Share-Password` header (GET/HEAD only). Passwords
  are held as self-describing scrypt hashes plus AES-256-GCM recoverable
  custody under a versioned external keyring; unlock attempts are bounded by a
  dedicated pre-KDF rate limiter. Owners can reveal, enable, rotate, and
  disable the password from both owner UIs and the CLI. Unprotected shares are
  fully unaffected.
- **Share password custody now initializes automatically.** The post-install
  and post-upgrade hooks detect a missing keyring configuration, set
  `sharing.passwordKeyFile` to a default outside the Pages data directory,
  and run the keyring init step, so password-protected shares work
  immediately after install or upgrade. Existing keyrings are left untouched;
  a configured-but-missing keyring is not recreated (lost-keyring recovery
  still fails closed), and custody setup failures warn without breaking the
  install/upgrade.
- **Search engine isolation (noindex) is now enforced at the component
  level.** Every Pages response carries `X-Robots-Tag: noindex, nofollow`
  via the security-headers middleware, and all HTML templates (pages, HTML
  artifacts, 404/error pages) inject
  `<meta name="robots" content="noindex, nofollow">`. Shared pages can no
  longer be indexed by search engines regardless of whether the document
  author remembered to add a meta tag; regression tests lock the boundary
  (including HEAD/304/302 and share routes).

### Changed

- **The share unlock page now uses the same styled card layout as the owner
  login page** — brand header, styled password field and submit button, an
  inline error banner for wrong-password re-display, and a mobile-friendly
  viewport — instead of bare unstyled HTML. The card styles are shared with
  the login page via a common template module; the page needs no JavaScript
  and the form semantics are unchanged.
- **Generated share passwords are now 6 numeric digits** (previously
  22-character base64url). Short numeric passwords are practical to relay in
  chat, and brute force is bounded by the per-token pre-KDF rate limiter
  rather than by password entropy — the share URL itself remains the primary
  128-bit bearer secret.
- **Provided share passwords now accept 4–1024 bytes** (previously
  8–1024). The floor is enforced consistently across the share API, the
  share manager, the CLI, and the owner-UI input hints.

### Fixed

- **Password unlock now works from opaque-origin webviews such as WeChat's
  built-in browser.** These webviews submit the unlock form with the literal
  `Origin: null`, which the same-origin CSRF check used to reject even with
  the correct password. The unlock endpoint now accepts the literal
  `Origin: null` as a route-local exception: a present Referer must still be
  same-origin, a missing Origin is not treated as null (both-missing stays
  rejected), real cross-site Origins stay rejected, and every other mutation
  route keeps the strict same-origin check.
- **The browser unlock page is now served with HTTP 200 instead of 401**, so
  in-app webviews that replace non-2xx main documents with their own error
  page (e.g. Lark's "load failed (401)") show the unlock form instead of
  swallowing it. Agent and API semantics are unchanged: the
  `X-Zylos-Share-Password` header path, the `/s/:tokenId.md` raw route, and
  all JSON/problem+json responses keep their real status codes
  (401/404/429), the auth state stays machine-readable via
  `X-Zylos-Share-Error`, and no session is minted by the challenge.

## [0.7.10] - 2026-07-26

This is the first public release after v0.7.8. Source version 0.7.9 was never
tagged or published; all changes recorded under its source-only milestone are
included in v0.7.10 together with the corrective integration work below.

### Added

- **A pre-upgrade backup and executable rollback runbook for the one-way
  `page_id` migration.** Operators must take a consistent SQLite backup and
  preserve attachment storage before starting the new version, then run the
  verifier. Rollback restores that backup and attachment tree before reverting
  code; reverting code alone is explicitly unsupported because the old binary
  cannot read the migrated schema.
- **Read-only, database-authoritative post-migration acceptance command.**
  `npm run verify-migration -- --json` checks the final `page_id` schema,
  orphan and duplicate rows, state/attachment snapshot retirement, attachment
  metadata against on-disk names and byte sizes, and untracked or legacy URI
  directories. It exits nonzero with structured failures and includes an
  impossible-page negative control. A state archive that is a strict superset
  of the current orphan set is classified explicitly as the crash/re-registration
  non-convergence case: the snapshot remains retry evidence and the command
  never advises manually dropping it.

### Fixed

- **Rowless empty legacy attachment directories now converge with the migration
  verifier.** During the active migration window, a directory whose name is a
  registered legacy URI is removed only when it is empty and is not a page-id
  directory. Non-empty, unknown, temporary, and page-id directories remain
  untouched; removal failures are logged and keep retry evidence for the next
  start.
- **Share-visitor governance for page state.** State writes made through a
  share link now have a per-page key ceiling (`state.maxKeysPerPage`, default
  50), a reachable aggregate UTF-8 JSON byte ceiling (`state.maxPageBytes`,
  default 1 MiB), and independent token/IP rate buckets for set and delete
  operations (`state.shareWriteRateLimit`, default 12/minute per token and
  30/minute per source address). The quota decision and write share one
  `BEGIN IMMEDIATE` transaction and replacement writes subtract the previous
  value's bytes before counting the new value. Authenticated owner writes are
  intentionally exempt, and the attachment capability remains unrelated.
  Lock contention is a retryable 503 with `Retry-After`, distinct from the 429
  that means the share grant exhausted its own rate allowance.
- **A structured audit line for every state mutation outcome.** Successes,
  CSRF and validation refusals, unknown pages, rate limits, quota refusals,
  internal failures, and idempotent deletes record the token id (never the
  cookie or token secret), canonical page id, artifact, key, source address,
  result and status.
- **Owner sessions now survive safe links opened from another site** (#115).
  The owner session cookie uses `SameSite=Lax` instead of `Strict`, so a
  top-level GET navigation from a workspace, chat client, or email carries an
  already-valid login instead of redirecting back to the login page. Unsafe
  cross-site requests remain excluded by the browser policy, and mutation
  routes keep their independent Origin/Referer CSRF checks.

## [0.7.9] - 2026-07-26 (not published)

This was a source-only milestone: no `v0.7.9` tag or GitHub Release was
created. Its changes are first publicly released as part of v0.7.10.

A share link can once again be given permission to upload and delete a page's
photos. This restores the original point of issue #49 — a passwordless link a
family member can use to help collect renovation photos — which PR #50 built,
PR #71 switched off, and which has been dead code with a live UI ever since.

**This reverses a previous security decision, so the reasoning is recorded in
full rather than summarised.** An audit of #49, #50 and #71 (their
descriptions, diffs and review comments) establishes only that #71
*deliberately* deprecated and tested away the capability during the DB-backed
page registry work. It records **no specific vulnerability, incident, or stated
concern** as the motive. Everything below is therefore a **present-day
re-evaluation**, not a reconstruction of what anyone decided in June — a
distinction worth keeping, because a guess about the past dressed as history is
the kind of thing the next reader would have no way to check.

**What a share link is, stated accurately.** A share is not a globally
read-only principal, and describing it that way would have been wrong before
this release too. Since v0.3.0 a share has had **state CRUD on its matching
page** — that is what lets a shared interactive page remember a ticked
checkbox. What this release adds is a *separate, opt-in* capability covering
**persistent file storage**, which is a different kind of risk: bytes on disk,
content hosted under someone else's domain, a link that can be forwarded. The
ceilings below exist for that risk specifically. The state surface is
deliberately **not** folded into this capability — governing checkbox saves
with a bit named "can write attachments" would be both semantically wrong and
an unannounced compatibility break — and is instead logged as its own security
backlog item, since it has no capability bit, no per-token audit and no
per-artifact ceiling of its own.

### Added
- **`canWriteAttachments`, an explicit per-token capability.** Off unless asked
  for, and only a real `true` grants it — `"true"`, `1` or a stray object are
  refused with a 400 rather than coerced in either direction. Available when
  creating a share (`POST /api/share`, the share dialog's existing "Allow photo
  upload/delete" checkbox, or `pages share <uri> --writable`) and toggleable
  afterwards on an existing link without changing its URL (`PATCH
  /api/share/:tokenId`, restoring what issue #51 asked for). Granting is
  refused on exactly the rows withdrawal is: a revoked, expired or tombstoned
  token cannot be brought back to life by upgrading it.
- **Ceilings that apply to share writers only.** A logged-in owner can already
  write the disk by other means, so capping them protects nothing; these bound
  what an unauthenticated link holder can deposit. `attachments.maxPerItem`
  (default 50) caps attachments on one item key, and
  `attachments.maxArtifactBytes` (default 100 MiB) caps total stored bytes per
  page — the count alone cannot bound storage, since it can be honoured with 50
  files of the maximum size. Both refuse with 409, decided in the same
  transaction that writes the row. Only the count ceiling can be applied before
  the upload is read, and only when the item is already full; the byte ceiling
  counts the incoming size, which is not known until the multipart body has
  been parsed. A pre-read check for the already-full case remains as a
  courtesy — it saves reading an upload that cannot land — but it is not the
  boundary, and describing it as one would promise something the byte ceiling
  cannot deliver.
- **Per-token, per-operation rate limiting** (`attachments.shareWriteRateLimit`,
  default 12/minute per token and 30/minute per source address). The app-wide
  limiter keys on IP, which is the wrong unit here: one link handed to twenty
  people is twenty addresses against a single grant, so the primary bucket is
  the token — the thing that was issued and the thing that can be revoked. IP
  remains as a secondary dimension because a single source hammering one link
  is invisible to a token bucket generous enough to be usable; neither subsumes
  the other, so a request charges both. Uploads and deletes are rationed
  separately, so a spent upload budget cannot strand the files it just created.
  A refused token never reaches the counter at all, so it cannot drain a live
  token's allowance.
- **A token- and operation-level audit line for every attachment mutation,
  allowed or refused**, carrying token id, page id, artifact, item key,
  attachment id, MIME type, size, result, status and source address, and never
  the cookie or token value. It cannot name a person — a share link is not an
  identity — but "which grant, against what page, doing what, with what result,
  from where, when" is now answerable, which is what makes a bad link revocable
  rather than merely regrettable. Deletes additionally record whether the file
  itself was removed, so the one outcome that is otherwise invisible to every
  read path — metadata gone, file orphaned on disk — is greppable.

### Changed
- **The attachment mutation gate is one function, crossed by both the upload
  and the delete route**, rather than a check per route, so a future mutation
  route cannot be added without passing it. It admits a logged-in session, or a
  share token that carries the capability **and** whose grant resolves to the
  same canonical `page_id` as the artifact being written. The binding compares
  page identity rather than the uri string: shares are keyed by `page_id`
  precisely so a link survives a rename, so comparing names would compare two
  labels for the thing instead of the thing. An unregistered or tombstoned page
  has no id to match and is refused there.
- A writable share viewer remains `authenticated=false`. The capability grants
  attachment writes on one page and nothing else — share creation, listing,
  revocation and every other auth-only surface stay out of reach.
- Revocation, expiry and withdrawal of the capability take effect immediately
  on sessions that are already open, because the share row is re-read on every
  request rather than snapshotted into the cookie.

### Fixed after review (PR #114, second round)

The first round's fixes were reviewed again on a frozen head and four findings
came back. All four are fixed here rather than deferred.

- **The `page_id` migration could not be restarted, and one interruption made
  the data permanently unreachable.** It committed the re-keyed table, then
  moved the directories, then dropped the uri mapping whether or not the moves
  had worked — and on the next start returned early because the table was
  already `page_id`-keyed. A crash in that gap left the metadata pointing at a
  directory that did not exist, the bytes under the old name, and nothing left
  that knew the two belonged together: a 404 no restart could clear. The
  migration now runs in stages that each survive being interrupted and repeated.
  Directories move **before** any metadata is re-keyed, so the leftover state of
  an interrupted run is "bytes moved, rows not yet re-keyed", which the next
  start can finish — the reverse order is what stranded them. The re-key itself
  is a single transaction. The uri mapping is retired only after a verification
  pass finds no bytes still sitting under an old name that a row now expects
  under the new one; anything else keeps the mapping and logs an error naming
  what was left, and the next start retries with the mapping intact. A move that
  fails no longer takes the rest of the migration down with it, and no longer
  makes itself permanent. Bytes already missing before the migration began are
  recorded but do not block completion — no later run can produce a file that
  does not exist, and blocking on one would mean never finishing.
  A start that finds the state the *previous* implementation could leave behind
  repairs it, so an instance already broken by it recovers by being restarted.
- **A routine cross-connection collision was answered with 500.** The quota
  transaction used a deferred `BEGIN`, taking no lock while it read the totals,
  so it could not promote its snapshot once another connection had the write
  lock. That refusal never consults the busy handler — `busy_timeout` does not
  apply and it fails at once — and it arrived as an untyped throw, which the
  upload route could only render as `internal_error`. The ceiling was never
  unsafe (the collision refuses rather than admits) but "internal error" tells a
  caller nothing about a condition that would have cleared on its own. The write
  lock is now taken at `BEGIN`, which turns the collision into ordinary
  contention that the busy handler does cover: the second writer waits and then
  decides against totals that include the first. If the wait is exhausted, the
  refusal is a **503 with `Retry-After`** rather than a 500 — not 429, which on
  this route already means the share link's own write allowance is spent, and a
  client that learns to back off should not have to guess which of the two it
  hit. Nothing is written on that path and the stored file is removed, so
  retrying is safe advice rather than a shrug; uploads carry no idempotency key,
  which is exactly why that had to be true before advertising a retry.
- **The audit exits added in the first round had no regression tests.** CSRF,
  invalid delete parameters and both delete 404s were implementation-only:
  provable by reading the source and by nothing else, while the release note
  claimed every terminal outcome was covered. Each now has an assertion through
  the route, read from the log an operator would actually see, including the
  raced delete — reachable only because the delete path now exposes the same
  kind of test hook the upload path already had.
- **The release note promised a boundary the byte ceiling cannot have.** It said
  both ceilings refuse before the upload is read; an incoming-byte overshoot can
  only be decided after the multipart body is parsed. Corrected above.

### Fixed after review (PR #114, `REQUEST_CHANGES`)
- **The storage ceilings were not ceilings.** They compared `current >= max`
  before the upload was read, so anything that started under the line finished
  over it by its own size — with a 12-byte cap, two 8-byte uploads both
  succeeded and left 16 bytes stored. The comparison now counts the incoming
  size, and the decision is made in the same step that writes the row, so two
  uploads that both pass the check before either commits can no longer both be
  admitted. A cheap pre-check remains, but only as a courtesy that avoids
  reading an upload for an obviously-full page; it is not the authority.
- **Attachments are keyed by `page_id`, not by the artifact string.** They were
  keyed by the page's *current* uri while the share grant follows the stable
  page id — so a rename carried the grant to the new name while the stored
  bytes stayed behind under the old one: absent from the total (a fresh ceiling
  on every rename) and unreachable by listing or deletion. Metadata rows,
  storage totals and on-disk directories now all use the page id. The migration
  that re-keys existing rows and moves their directories is described under the
  second review round below. A row whose uri no longer resolves to a page is
  **dropped**, not carried: the page it belonged to is gone, so the metadata was
  already unreachable. What is logged is the number dropped — the loss is
  visible, not prevented.
- **The audit contract now matches the code.** CSRF rejections, invalid delete
  parameters, and both 404 delete outcomes bypassed `auditMutation`, so
  repeated delete probes from a valid token left no record. Every terminal
  outcome of both mutation routes is audited, with "never existed" and "someone
  else deleted it first" recorded as distinct reasons.

### Tests
- Overshoot and concurrency are pinned by tests that fail against the previous
  implementation, as is the rename case: an upload after a rename must still be
  refused by the ceiling, and the earlier attachment must still be listed under
  the new name.
- **The page binding is tested directly rather than through HTTP, because over
  HTTP it cannot be tested at all.** The auth middleware refuses a mismatched
  page before a request can reach the gate, so every route-level assertion
  passes whether or not the gate re-checks the binding — which is precisely the
  property the gate exists for, being the check still standing if that
  middleware ever changes. This was found by falsification: deleting the
  binding left the entire route suite green. The direct suite fails on that
  same deletion.
- The route suite covers the grant end to end and its refusals: upload and
  delete on the owned page; a read-only link refused; grant and withdrawal
  taking effect mid-session on an already-issued cookie; revocation killing an
  open session; cross-page upload and cross-page delete refused with the
  foreign attachment asserted to survive; an attachment id addressed through
  the wrong page finding nothing, so an id alone can never delete anything; a
  page unregistered underneath a live session; count and byte ceilings; rate
  limiting including the separate upload and delete allowances and the proof
  that a refused token drains no budget; and that share management stays
  unreachable while the grant itself remains intact.
- **A negative control pins the state surface as independent of this
  capability**, asserting state CRUD works identically with the bit on and off,
  so a later change cannot quietly widen "can write attachments" into "can
  write anything" in either direction.
- The audit trail is asserted from the log output an operator would actually
  read, for an allowed write, a rate-limited one and a refused one, including
  that no cookie value appears anywhere in it. Each of the four exits added for
  the audit gap — CSRF on both routes, invalid delete parameters, and the two
  distinct delete 404s — is asserted separately, and removing any one of them
  fails its own assertion and no other.
- **The migration is tested against the states an interruption leaves, not
  against a happy path.** The fixtures construct the exact database and
  filesystem state each crash point produces — including the one the previous
  implementation could leave behind — and start the store against it. Restoring
  that implementation's early return fails every assertion in that file;
  removing only the row-restore fails the row assertions and leaves the file
  assertions green, so metadata and bytes are shown to be recovered by separate
  mechanisms rather than by one that happens to cover both.
- **A move that cannot succeed is tested, and so is the ordering that makes it
  survivable.** One directory is made to refuse to move: the others still
  migrate, the store still starts, the mapping is kept, the failure is logged as
  an error, and the next start completes what was left open. The ordering claim
  is asserted from inside the rename itself — the live table must still be
  uri-keyed at the moment bytes are moved — which is the only point where that
  claim is falsifiable. Performing the moves after the re-key instead fails that
  assertion and only that one; retiring the mapping unconditionally instead
  fails the retry and only the retry.
- **The cross-connection contract is pinned against a second process**, not two
  handles sharing this one — a synchronous transaction cannot demonstrate
  waiting for a lock that only a timer in the same process would release. A
  child holds the write lock for a fixed interval; the upload must wait it out
  and then decide against totals that include it. Reverting to the deferred
  begin fails that assertion with the measurement that shows why: the insert
  returns in about a millisecond against a 600ms lock under a 5000ms
  `busy_timeout`, because that refusal never reaches the busy handler.

## [0.7.8] - 2026-07-26

A shared link can now hand its Markdown source to a tool instead of its
rendered page. Who can read, and which page, are unchanged; what a holder of
that token gets back is not — the source is a wider representation than the
rendered page, and the difference is spelled out below rather than glossed.

This lands two of the three parts of a contributed PR (#106). The third — a
public `/llms.txt` index — was **rejected by the owner** and is deliberately
absent; the reasoning is recorded below rather than left to be rediscovered.

### Added
- **`GET /s/<tokenId>.md` — the Markdown behind a share link.** Appending `.md` to a short share link returns the shared page's original Markdown as `text/markdown`. **Audience and reach are unchanged** — the same one page, read-only, honouring expiry and revocation, 404 for a share whose page has no Markdown source, and no way to walk from it to a page that was never shared. **The representation is wider, and that is a real change, not a null one:** the route returns the source file verbatim, so a token holder now sees the frontmatter block itself and every key in it, whereas the rendered page strips that block and projects only `title`, `description`, `date` and `tags`. Anything else parked in frontmatter — internal notes, draft flags, ownership fields — was invisible to a share viewer before and is readable now. The raw route also has no size ceiling, so a page too large for the renderer to serve at all (`maxFileSizeBytes`, 1 MiB by default) is still returned in full here. Both follow from "hand the source to a tool" and neither widens who or which page; they are recorded because a reader deciding what is safe to share needs them stated, not inferred. Registered ahead of `/s/:tokenId`, which would otherwise swallow the suffix.
- **A `text/markdown` alternate declaration in the page `<head>`**, pointing at `/api/raw/<slug>` so convention-following tools can find the source the same way they find an RSS feed. Share views rewrite it to the token-scoped `/s/<tokenId>.md`, because `/api/raw` refuses share viewers outright.

### Rejected, not deferred
- **`GET /llms.txt` / `llms-full.txt`, public indexes of every live share, are not adopted.** The contributed version argued no new capability class: every byte they expose was already reachable through the corresponding token's rendered view. That holds byte-for-byte and fails as a statement about capability. A share token is an unguessable URL — holding one is the authorization. A public index turns the whole set of them into a directory: one well-known path, no session, every live share's title and description, and in the `-full` variant the documents themselves. That is the opposite direction from 0.7.5–0.7.7, which existed to narrow what a share exposes and to make the ledger able to answer which documents were exposed. The owner's ruling was to remove it. The removal is pinned by a test asserting both paths are not publicly served, so re-adding one is a failure rather than a silent change in exposure.

### Tests
- **The auth allowlist is tested as an extension of the share-token rule, not just as a hole that lets the new route through.** A 200 on `/s/<tokenId>.md` says nothing about how narrow the allowlist is on its own, so it is paired with an ordinary page that must still redirect to login.
- **The share view's alternate link is asserted from both sides.** The rewrite happens after the render is cached, on the share path only, so a rewrite that quietly stopped matching would leave share viewers holding a link that 403s and break no test. The rendered share HTML is now asserted to point at the token route *and* to contain no `/api/raw` reference at all, guarded by a check that an alternate declaration is present in the first place — otherwise an empty body would satisfy the absence half. Verified by falsification: breaking the rewrite pattern turns this test red.
- **The widened representation is pinned rather than only described.** Two paired assertions hold the statement above to the code: a frontmatter key the template never projects is readable through `.md` and absent from the rendered share view, and a source over `maxFileSizeBytes` is refused by the renderer while the raw route still serves it whole. Each pair is guarded so the negative half cannot pass on an empty or errored body. Verified by falsification on both: stripping frontmatter in the raw route, leaking an unprojected key into the template, and adding a size ceiling to the raw route each turn the corresponding test red.

## [0.7.7] - 2026-07-25

Logout now clears every credential cookie a browser can be carrying, and the
retired machinery behind one of them is deleted rather than left in the tree.
The boundary of what logout does — and does not — end is written down as tests
rather than left to be re-derived by the next person to ask.

A correction belongs at the top of this entry: the issue that prompted the fix
claimed a stale `__Secure-share_scope` cookie could still authorize signed
attachments for up to an hour. That is not true of this codebase. The
scope-cookie mechanism was retired in 0.7.0 when share views moved to signed
asset URLs (#73, `0b2a9b0` — the same commit deleted the middleware's only call
to `verifyShareScopeCookie`, which has had no caller since). Measured rather
than reasoned, against 0.7.6 while the helper still existed and a valid cookie
could still be constructed: a **valid** scope cookie was replayed against an
asset in scope, a loose asset, and the shared page, and all three were denied.
Each probe was paired with the status a logged-in session gets on that same
route — 200 for the in-scope asset and the shared page, and 404 for the loose
asset, which no viewer can reach because the legacy contentDir route is
disabled. So the loose probe showed the scope cookie failing at the asset guard
(403) rather than reaching absent content, which is a weaker statement than the
other two and is written as such. The defect is the asymmetry and the stale
credential, not a live bypass.

### Fixed
- **Logout clears the `__Secure-share_scope` cookie.** Login cleared all three credential cookies (session, share-access, share-scope); logout cleared two and left the scope cookie to expire on its own, up to an hour later. Logout means "clear this browser's credentials", and a cookie surviving it is wrong on its own terms.

### Removed
- **`createShareScopeCookie` and `verifyShareScopeCookie`**, and with them the four private pieces used by nothing else once they were gone: `directoryScope`, `computeShareScopeHmac`, `isAssetWithinScope`, and `SHARE_SCOPE_MAX_AGE_SECONDS`. The mechanism was superseded in 0.7.0 (#73) when share views moved to signed asset URLs; the verifier's only caller was deleted in that same commit. Clearing the cookie without removing the machinery would have left an exported verifier behind, so that anything re-wiring it would silently inherit a credential logout was believed to have removed — the owner's call was to remove it rather than keep dead code around. What survives is exactly the clear path: `SHARE_SCOPE_COOKIE_NAME` and `clearShareScopeCookieHeader`, used by login and logout to expire copies left in browsers by earlier versions.

### Tests
- **The deletion contract is tested as deletion, separately from policy.** Which stored cookie a `Set-Cookie` replaces is decided by name + Domain + Path (RFC 6265 §5.3), so that — plus an immediate expiry — is what the deletion test asserts, compared against the actual issuing headers rather than hand-copied literals: the login response for the session cookie, and the real share visit for share-access in `share-api.test.js`. `Secure` is asserted alongside them only because these names carry the `__Secure-` prefix, which a user agent rejects outright when the attribute is absent (draft-ietf-httpbis-rfc6265bis-22 §4.1.3.1 — a work-in-progress draft, so the section number is version-bound; cited, not measured here). `HttpOnly` and `SameSite` are checked in a separate test labelled as policy consistency, because they are not part of cookie identity: folding them into the deletion check would have failed a future deliberate hardening of issuance while logout was still deleting the right cookie. What keeps the deletion test and the policy test from passing vacuously is described below, and it is not the same mechanism for both.
- **The scope cookie gets its own contract instead of an issuance comparison.** Nothing issues it any more, so there is no issuing header to compare against, and synthesising a fake issuance would have re-invented a contract the code no longer has. It is asserted directly: expired, at the mount path, and carrying `Secure` — the last because a `__Secure-`-prefixed `Set-Cookie` is rejected without it. Session and share-access, which are genuinely issued, keep their comparison against real issuing headers.
- **Path is covered on prefixed mounts, with the failure mode as its own assertion.** Under `X-Forwarded-Prefix: /coco/pages` all three clears must carry `Path=/coco/pages`; a separate check asserts no `__Secure-` cookie is cleared at `Path=/`, since clearing at the wrong path leaves the real cookie alive while looking correct.
- **The deletion test and the policy test are protected by different evidence, not one blanket negative control.** What is negatively controlled is narrow: the pair of matchers that decide a cookie is *cleared* — empty value and immediate expiry — is run against a live login cookie, which must reject both, so a matcher too loose to tell a live cookie from an expired one fails there instead of passing vacuously. The identity and policy comparisons are not exercised that way; each guards itself by asserting its extractor actually found something (a non-empty issued `Path`; `HttpOnly` and a `SameSite` on the issuance), because two empty attribute sets compare equal no matter what either side does.
- **A browser still carrying a scope cookie is answered exactly like one carrying none** (`asset-route.test.js`). No expired-or-tampered scope-cookie test survives: both notions exist only relative to a verifier, and with the HMAC check deleted there is no such thing as an expired or tampered scope cookie, only bytes nobody reads — a test of one would assert a distinction the code can no longer make. What is worth holding is a property of routes that do still exist, and it is run as a pairing rather than inferred: each probe (in-scope asset, loose asset, shared page) is repeated without the cookie and compared on status, redirect target, and the absence of `Set-Cookie` on both sides — the server must not answer the residual cookie at all, including by refreshing or clearing it. On the 403 probe both redirect targets are null, so that comparison is vacuous there and the status carries it; where a redirect is expected, a real target is required. The fixture is an arbitrary string with no trace of the retired `directory:tokenId:expiresAt:hmac` shape, since a "valid" one is neither constructible nor meaningful, and a fixture still wearing the old format would imply otherwise.
- **What logout does not do is pinned too** (`share-api.test.js`). Logout clears this browser's copy of a share session; it is not a revocation. A client that keeps the cookie still has exactly the access the public share link grants, and revoking the share is what ends it. The test asserts all three states — granted before logout, still granted after, gone after revocation — so the boundary is a fixture rather than an assumption.
- **The live RFC 6265bis citations carry the draft version.** They pointed at a section number of a document that is still an Internet-Draft in the RFC Editor queue, where numbering can move between revisions.

## [0.7.6] - 2026-07-25

Closes the other half of the share-link incident follow-up. 0.7.5 made revocation
precise and the live inventory visible; this makes the ledger complete and adds
the lookup that answers "someone just sent me an old link — what was it?".

Note on scope: destroying the plaintext token on revocation was proposed and
**rejected by the owner**. Revocation stays a reversible marker so a mistaken
`unshare <uri>` can still be undone — the one recovery that has actually been
needed. SKILL.md now states that plainly rather than leaving it implied.

### Added
- **`share-info <token-or-url>`**: resolves a share link back to its document, reporting `status` (`active` / `expired` / `revoked`), creation time, duration, expiry, and revocation time. Deliberately resolves expired and revoked links — those are exactly the ones whose origin nobody remembers. Accepts the full `/s/<token>` URL or the bare token id. Unknown tokens and non-token input both fail with `share_not_found`. No such command existed: `shares` only lists live links and `unshare` revokes, so a link in hand could only be traced by opening the SQLite file by hand.

### Changed
- **Expired share rows are no longer deleted.** The hourly job ran `DELETE FROM shares WHERE expires_at != 0 AND expires_at <= now`, so once a timed link lapsed there was no record it had existed — the table was a complete ledger for revocations and amnesiac about expirations, and an inventory count was a snapshot rather than a history. Cleanup is now sessions-only; `share_sessions` rows are still deleted on expiry, since those are transient browser state. Growth from retaining rows is measured, not assumed: ~3.6 shares/day observed over 23 days, ~108 bytes/row, i.e. roughly 0.2 MB/year — no retention cap is set because none is needed at that scale.
- **`revoked` takes precedence over `expired` in reported status.** A link that was revoked and then outlived its expiry still reports `revoked`; the deliberate act should not be quietly rewritten by the passage of time.
- **SKILL.md states that revocation is a reversible marker, not destruction.** Previously it said "revocation is not deletion", which described the row but let the reader assume the credential was gone. It also no longer claims expired links are deleted.
- **`references/pages-cli.md` brought back in sync.** It still described `share --duration permanent` as gated by config (that gate was removed in 0.7.5) and documented neither `unshare --token` nor `shares --all`. Corrected here rather than by adding a commit to the 0.7.5 branch while it was under review.
- **One expiry boundary across the share surface.** The live listings ask SQL for `expires_at > now`, so a row whose expiry equals the current millisecond is already not live; `describeShare()` asked `now > expires_at` and reported that same row `active`. A status contract that contradicts the listing it explains is worse than either answer alone, so expiry is now one predicate (`now >= expires_at`, with `0` meaning permanent) used by the status lookup, the active-record resolver, legacy token verification, and the session check. Sessions, scope cookies and asset signatures share the boundary rule for the same reason.
- **Unregistering a document now leaves a tombstone instead of deleting its share rows.** Retaining expired rows was only half a ledger: `unregister <uri>` deleted every share row for that page, so the moment a document was removed, the links that had exposed it became permanently unattributable — exactly the question this release exists to answer. Keeping the rows is not sufficient on its own, because the uri lives only in the page row being deleted and `page_id` names nothing to a human; the rows are therefore stamped with the page's uri (`shares.origin_uri`) as it goes. Access is unaffected by the change: every path resolves through the page row, so the links died when the page did and still do. `share_sessions` are still deleted — those are what could otherwise still open the page. Found by self-audit and independently in review; the semantics were decided by the owner, not inside the PR.
- **`share-info` reports `document_deleted`, and `shares --all` excludes tombstones.** Status precedence is revoked > document_deleted > expired > active: the deliberate act outranks everything (it is also the only reversible one), and a deleted document outranks a spent clock because it says something about the content rather than the calendar. The underlying facts (`documentDeleted`, `revokedAt`, `expiresAt`) are all returned regardless, so no caller is forced to read the ranking. The live inventory deliberately does not list tombstones: `shares --all` answers "what does this box expose", and a link to a deleted document exposes nothing.
- **A tombstoned share can no longer be written by `PATCH /api/share/:tokenId`.** The permission UPDATE checked only revocation and expiry, both of which a tombstone passes — so the row was mutated and *then* the resolver noticed the page was gone and answered 404, reporting a refusal over a write that had already happened. The live-page requirement is now part of the WHERE clause (`EXISTS` on `logical_pages`) rather than a check wrapped around it. On an ordinary row the write was `false → false`, but a legacy or hand-edited row carrying `1` would have been silently cleared; more to the point, tombstones are an audit record and no live operation may touch them. Caught in review of this branch.
- **Contract change: `unregister` reports `tombstonedShares`, not `removedShares`** (CLI `unregister --json` and `DELETE /api/pages/:pageId`). The number now counts rows kept rather than rows deleted; leaving the old name would tell an operator the links had been purged. No in-tree consumer read the field.

### Tests
- **`test/share-expiry-boundary.test.js` (new).** Five cases pinning the equality instant with a driven clock (real time cannot be parked on one millisecond): live at `expires_at - 1`, agreed-gone at exactly `expires_at` across the status lookup, the active resolver and the live listing, still traceable at `+1`, a permanent share never expired even at instant 0, and a fixture guard proving the row really carries the expiry under test. Verified to **fail** with the old loose `>` restored.
- **`test/share-cli-output.test.js` extended to `share-info`.** Its nine original cases were all `--json`, the exact blind spot that shipped the two 0.7.5 stdout bugs, on the one command whose entire audience is a person holding a link they cannot place. Adds raw-stdout coverage for active, permanent (`Expires: never`, not a 1970 date), expired-but-still-named, revoked-with-timestamp, and the full-URL input form, plus the assertion that an active share prints no `Revoked:` line. Verified: removing the `share-info` branch from the humanizer fails 5 of the 9.
- **`test/share-api.test.js`: a tombstoned share refuses `PATCH` without mutating.** The row is seeded with `can_write_attachments = 1` first, precisely the state a silent write would have destroyed, so the test fails on the write rather than only on the status code. Verified to **fail** with the `EXISTS` clause removed.
- **Unregister coverage in `test/share-ledger-retention.test.js`.** Five cases for the tombstone: `register → share → unregister → share-info` still naming the historical document; the link being dead by every access path afterwards (`shares --all` empty, per-page listing refusing with `page_missing`, status `document_deleted`); an unrelated page's live share surviving the unregister; revoked-then-deleted keeping `revoked` while still reporting `documentDeleted`; and a negative control where the stamp is cleared by hand, which must degrade to a null uri rather than invent one. Verified: restoring the old `DELETE FROM shares` fails **7** of the suite's tests, including the two pre-existing ones that had locked the deletion in.
- **`test/share-ledger-retention.test.js` (new).** Nine cases: an expired row surviving cleanup; `share-info` resolving expired, active, and revoked links; revoked-then-expired precedence; the full-URL input form; two negative controls (a well-formed but never-issued token, and non-token input, both required to fail rather than return something); and that cleanup still deletes expired sessions, so a narrowed `cleanupShares` cannot be mistaken for a gutted one. The two retention tests were verified to **fail** with the old `DELETE` reinstated — the other seven pass either way, which is the point of separating them.

## [0.7.5] - 2026-07-25

Follow-up to an incident where a routine `unshare <uri>` cleanup revoked two
permanent links that were still in use. The CLI could not express "revoke just
this one", and could not list what links existed at all, so neither the mistake
nor its blast radius was visible before or after the fact.

### Added
- **`unshare --token <token-id>`**: revokes exactly one share. `revokeShare(tokenId)` and `DELETE /api/share/:tokenId` already existed for the web client; the CLI only imported `revokeAllForSlug`, so agents could revoke a whole page but never a single link. Unknown and already-revoked token ids both fail with `share_not_found` — the CLI deliberately does not distinguish them, and the error message says so.
- **`shares --all`**: lists every live share on the instance, with the uri each token exposes. Previously `shares <uri>` could only answer per-page, so "what passwordless links exist on this box right now?" had no CLI answer and required reading the SQLite file directly.

### Changed
- **`sharing.allowPermanent` removed; permanent links are always allowed.** The option defaulted to `false` in code while deployments set it to `true`, so the same command behaved differently per machine with nothing in the CLI surfacing which. If the key is still present in `config.json` it is ignored and startup logs a warning — removing the gate *loosens* behaviour for anyone who had set it to `false`, so that change is announced rather than silent. `createShare()` drops both of its now-dead parameters: `sharingConfig` (only ever read for `allowPermanent`) and `options` (already dead before this change — `canWriteAttachments` has been hardcoded `false` in the function body, so every caller's `options` was silently discarded). Test call sites were passing `{ allowPermanent: false }` positionally and would have silently re-bound it to `options` otherwise.
- **SKILL.md no longer presents passwordless sharing as a routine step.** The HTML quick-start previously ran `share ... --duration 30d` directly under a `# Create a public share link (no login required)` comment, which is where the default-share behaviour came from. Adds a Sharing section stating plainly that `/s/<token>` bypasses login, that registering (password-protected) is the default, and that `unshare <uri>` revokes every token on a page.
- **`--all` is parsed as a boolean flag.** `parseArgs` special-cased only `--json`, so `shares --all` failed with "missing value for --all". Replaced with a `BOOLEAN_FLAGS` set; flags outside it are unchanged and still consume the next argument.

### Tests
- **`test/share-permanent.test.js` (new).** The suite had no `permanent` case whatsoever, so it could not have caught the old gate or its removal. Covers permanent shares from a config with no `sharing` key (the exact shape the removed default governed), their appearance in `shares --all`, and — as a negative control — that an unknown duration is still rejected. Verified to fail when the old gate is reinstated.
- **`test/share-cli-output.test.js` (new).** Every existing share test asserted on `--json`, so the default human-readable path — the one an operator reads during an incident — had no coverage at all, which is exactly how both output bugs below shipped green. Asserts on raw stdout for `shares --all` and `unshare --token`, plus a negative control that per-page `shares <uri>` does *not* grow a uri column. Three of the four fail without the fix.

### Fixed
- **Hourly-cleanup comment corrected.** It claimed to clean up "expired/revoked shares", but the SQL only ever deleted expired rows — revoked rows stay forever. The comment implied revocation destroys the record, which is the opposite of what happens (and is why two revoked links could be restored by hand).
- **`shares --all` non-JSON output now prints the uri for each token.** It listed token id and expiry only, so the command built to answer "what is exposed on this box?" could not say *which document* each link exposed — the default output was unusable for the one job the flag exists for. Per-page `shares <uri>` is unchanged; the uri is implied there.
- **`unshare --token` no longer prints `revoked 1 share(s) for undefined`.** The `--token` branch never put a uri in its result, and the humanizer interpolated the missing field. It now resolves the share before revoking (afterwards it is no longer active and cannot be looked up) and falls back to the token id when the page row is gone.

### Known limitations (not addressed here)
- Expired shares are hard-deleted, so the `shares` table is a snapshot rather than a full ledger of every link ever minted. Fixed in 0.7.6.
- `token_id` is the secret in the `/s/<token>` URL and is stored in plaintext, so a revoked row still holds a re-activatable credential. **This is now a deliberate decision, not a pending item:** the owner chose to keep revocation reversible, because it is what allowed a mistaken bulk `unshare <uri>` to be undone. 0.7.6 states that contract explicitly in `SKILL.md`.
- **`canWriteAttachments` is handled inconsistently across the HTTP API**: `POST /api/share` accepts `true` and silently ignores it, while `PATCH /api/share/:tokenId` rejects the same value with 410. Pre-existing, untouched here, and deliberately out of scope for a CLI-focused change — fixing it means changing HTTP response codes, which needs its own review and its own tests. Tracked as a follow-up rather than left undecided.

## [0.7.4] - 2026-07-06

### Fixed
- **Cookie clash between multiple pages instances on one host** (#104): the session and share cookies were `__Host-` prefixed, which mandates `Path=/`, so two instances on the same domain (e.g. `/pages` and `/coco/pages`) shared one cookie slot — logging into one logged the other out, and each instance received the other's session token. Cookies are now `__Secure-` prefixed with `Path` bound to the instance's mount prefix (from `X-Forwarded-Prefix`, falling back to `/` for direct access), so each instance's cookies stay in its own subtree. Login/logout additionally expire the legacy host-wide `__Host-*` cookie names so stale cookies from earlier versions don't linger.

## [0.7.3] - 2026-07-02

### Fixed
- **Login session takes precedence over share-access cookies** (#102): the auth middleware now checks the login session before the share-access cookie bypass, so an authenticated user always gets the authenticated (shell) view on `/p/<uri>` even when the browser still carries a `__Host-share_access` cookie from a previously opened share link. Previously the share bypass ran first and misclassified logged-in owners as share visitors, serving the shell-less raw view. The share-access cookie remains the unauthenticated fallback and deliberately keeps matching `/p/` logical routes — share views carry `<base href=".../p/<uri>">`, so anchor/TOC navigation from a share depends on it.

## [0.7.2] - 2026-07-02

### Changed
- **Console UI refinements** (#99): console top bar now uses the same indigo mark + wordmark brand as the viewer sidebar, with a muted version caption read from `package.json` at startup; doc row titles drop to weight 500 (hierarchy via color depth) and folder names to 600 for cleaner CJK rendering; the admin container widens adaptively to `min(1200px, 100% - 48px)` while ≤600px keeps the prior full-width layout.
- **Viewer sidebar version caption + system-first font stack** (#100): the viewer sidebar brand shows the same version caption, with the version read shared via `src/lib/app-version.js`; `--font-body` now leads with `system-ui` and adds a full CJK fallback chain (`PingFang SC` → `Hiragino Sans GB` → `Microsoft YaHei` → `Noto Sans SC`), dropping the machine-dependent `Inter` entry and fixing Windows CJK falling through to SimSun; adds `-moz-osx-font-smoothing: grayscale`.

## [0.7.1] - 2026-07-02

### Added
- **Logical page unregister** (#97): `src/cli/pages.js unregister <uri> [--json]` removes the logical page registration and returns `page_missing` for absent pages.
- **`DELETE /api/pages/:pageId`** (#97): owner-authenticated endpoint reuses the same unregister service path for admin deletion.

### Changed
- Unregister/delete removes `share_sessions` and `shares` rows directly by stable `page_id` in the same transaction as the `logical_pages` delete, leaving the source file on disk untouched.

## [0.7.0] - 2026-07-02

### Added
- **Feishu-style document management console** (#95): the authenticated console's page-card grid is replaced by a folder tree + row list derived purely from `uri` path prefixes. Supports drag-to-move (native HTML5 DnD, changes the uri prefix), inline title rename (title only, decoupled from uri), and client-side New folder (materializes when a document is dropped in; empty folders are not persisted). The Register page button and dialog are removed — registration is CLI-only via `pages.js register`.
- **Local DB agent CLI for Pages registration/sharing** (#77, #78): `src/cli/pages.js` provides one agent-facing CLI for `register`, `list`, `share`, `shares`, `unshare`, and `allow-root add`, with JSON output and compatibility forwarding from `external-files.js`. Registration uses the shared `registerLogicalPage()` four-gate validation path; the share URL base is configurable (`config.publicBaseUrl`).
- **`PATCH /api/pages/:pageId`** (#95): admin-authenticated move (uri change, uniqueness-checked) and rename (title change) endpoint; the pages list API now returns `pageId`.
- **Back to console** icon button on the authenticated doc viewer top bar (#94) — hidden on share pages and for unauthenticated visitors.
- **Copy-link actions** for active shares in the console (#80) and in the page share dialog (#88).
- **Viewer markdown upgrades** (#92): fenced code blocks get a header bar with language label + copy button; four-tone callouts (`> [!NOTE]`-style info / tip / warn / ok) with Lucide SVG icons.

### Changed
- **BREAKING — stable `page_id` primary key** (#95): `logical_pages` is rebuilt around an internal `page_id` (uuid) primary key with `uri` demoted to a mutable unique column; `shares`/`share_sessions` are re-keyed from slug to `page_id`, so **share links survive page moves and renames**. A one-time idempotent startup migration backfills uuids; **legacy slug-keyed share rows are dropped** (not convertible) and the legacy `shares.json` import is removed. Source files on disk never move — move/rename only updates DB state.
- **Viewer UI modernization** (#91, #92, #93): left navigation sidebar + top toolbar redesign on the doc viewer, sticky glass header with responsive narrow-screen (375px) convergence, and a unified 34×34 icon-button family across viewer and admin (theme / logout / copy actions).
- **Console recolor** (#94): near-black pills and hover states (a `--color-code-bg` leak into UI surfaces) replaced with new `--color-status-bg` / `--color-hover-bg` tokens; the console now uses a single indigo accent.
- **Sidebar navigation sources from the logical page registry** (#79) instead of scanning the filesystem.

### Fixed
- Owner direct views resolve shared assets (#76).
- Share asset signature slug normalization — fixes share-image 403s from the `p/` prefix mismatch (#89).

### Security
- **Auth fails closed when no password is configured** (#82).
- **Page serving and asset resolution are restricted to registered pages** (#83, #84).
- **Legacy `?token=` share tokens deprecated and the bypass removed** (#86, #90); legacy pages routes cleaned up (#81).

## [0.6.0] - 2026-06-30

### Added
- **In-place share rendering + per-asset signed access** (#73): Share pages (`/s/:tokenId`) now render server-side with HTTP 200 and an injected `<base href>` so the address bar stays on the share URL instead of redirecting. Referenced images are served through a new per-asset signed endpoint (`/assets/:uri?path=&exp=&sig=`) whose HMAC signature binds the logical uri, the resolved real path, the expiry, and the tokenId; each asset request re-validates via realpath / allowed-root / extension checks, and links are rejected once the share expires or is revoked. The directory-level `share_scope` cookie is removed entirely.

### Changed
- **Authenticated root is the admin console** (#73, F1): the authenticated `/` is now the Pages admin console and the separate `/admin` mount is removed. The page list is sourced solely from the DB registry.
- **Admin console redesign** (#72): The admin React console was rebuilt for a beautiful, human-friendly experience using the existing Pages design tokens (GitHub/Linear style). Adds a centered max-width layout, card surfaces, a proper button system (the Register/Search buttons previously fell back to unstyled browser defaults — most visible as broken white buttons in dark mode), styled inputs with focus rings, field hints, success/error toasts, a polished empty state, and skeleton loading. Page rows are now cards showing an access-mode badge, component tag, and relative "updated" time. Share-link creation gained an expiry selector (24h / 7d / 30d / permanent), an inline result with one-click copy + expiry, and "copied" feedback. The login page was elevated to match (logo, vertical centering, soft shadow, focus ring).

### Fixed
- **Share cookies `SameSite=Strict` → `Lax`** (#72): `__Host-share_access` and `__Host-share_scope` cookies are now `SameSite=Lax` so share links open correctly inside IM in-app browsers (Telegram/Lark/etc.), which a top-level navigation from another origin would otherwise drop under `Strict`. The admin session cookie remains `SameSite=Strict`.

## [0.5.0] - 2026-06-27

### Added
- **HTML files in external-files registration** (#69): External-files registration now accepts `.html` sources. An `.html` source is linked at a `<slug>.html` path and rendered as a full-page HTML artifact (type `html`), instead of being misrouted through the Markdown pipeline. The symlink extension is now derived from the source file rather than hardcoded to `.md`, so future non-markdown source types register correctly.

## [0.4.2] - 2026-06-25

### Changed
- **Interview questions template side-by-side layout** (#66): Question blocks now use CSS Grid two-column layout — left column for question/notes/follow-ups, right column for reference answers (good/bad indicators + notes). Content width expanded to 1260px. Responsive fallback to single column below 900px.

## [0.4.1] - 2026-06-25

### Added
- **Interview questions HTML template** (#64): New `interview-questions.html` in `templates/html/` for structured interview question guides — candidate info card, prior round summary, core hypotheses, numbered question blocks with interviewer notes/follow-ups, pacing notes, judgment framework table, and badge variants (required/new/optional).

## [0.4.0] - 2026-06-25

### Added
- **Pages CLI** (#61): `src/cli/pages.js` with three commands — `templates` (list available HTML templates), `create --template <name> --slug <path>` (create page from template in correct content directory), `share <slug> --duration <dur>` (create public share link). Eliminates wrong-directory and manual-template-copy failure modes for agents.
- **SKILL.md CLI quick-start**: Added "Creating HTML Pages (CLI)" section at the top of SKILL.md for discoverability.

### Security
- Path traversal guard (`resolveSafePath()`) on both `create` and `share` commands — rejects slugs containing `..` segments.
- `share` command respects `sharing.enabled=false` configuration.

## [0.3.1] - 2026-06-24

### Added
- **SKILL.md references for HTML templates** (#57): Added References table and HTML Report Templates section so agents can discover `references/html-rendering.md` and the 4 HTML report templates.
- **SVG data visualization in HTML templates** (#58): Upgraded all 4 HTML report templates with inline SVG chart placeholders — bar charts, pie charts, radar charts, architecture diagrams, and Gantt timelines. Added a Data Visualization section to `references/html-rendering.md` with copy-paste SVG snippets for 5 chart types, dark mode tips, and responsive guidelines.

## [0.3.0] - 2026-06-21

### Added
- **HTML artifact support** (#28, #29): Serve `.html` files as full-page artifacts with pages chrome (header, sidebar, share controls). HTML artifacts get their own CSP policy allowing inline scripts.
- **Server-side state API for HTML artifacts** (#31, #33): JSON state persistence per artifact with share-token access, enabling interactive HTML pages (checklists, forms) that save state server-side.
- **Static asset serving under auth** (#36): Images and files referenced by pages are served under the same auth/share-token model. Share-scope cookies provide directory-level isolation with HMAC binding.
- **Short share links** (#39): Cookie-native short share URLs (`/s/:tokenId`) replacing long query-string tokens. Automatic cookie refresh on page visit.
- **Artifact attachment uploads** (#48): Server-backed photo/file uploads for HTML artifacts with thumbnail grid, preview dialog, and delete. Uploads scoped per artifact/item key.
- **Editable attachment share links** (#50): Share links can optionally allow photo upload/delete for collaborators without login.
- **Share attachment permission toggle** (#52): In-place toggle to change an existing share link's attachment edit permission without regenerating the URL.

### Fixed
- **HTML artifacts render without pages chrome for share viewers**: Shared HTML artifacts served directly without wrapper iframe for cleaner mobile experience.
- **Trust loopback proxy for rate limiting** (#46): Rate limiter now respects `X-Forwarded-For` behind reverse proxy.
- **Inject `window.__PAGES_BASE` into HTML artifacts** (#34): Browser-base-aware script injection for correct asset resolution under proxied paths.
- **Return 403 for unauthenticated asset requests** (#37): Assets behind auth return 403 instead of redirect loop.
- **Share editable flag in WeChat WebView** (#53): Fixed three compounding issues — ETag 304 returning stale cached HTML, `attachments.js` cached without `data-share-editable` fallback, and missing attribute in `injectShareViewer`. Server now rewrites `_assets/` URLs with version query for cache busting.

## [0.2.0] - 2026-06-14

### Added
- **Folder-aware page navigation** (#18, #26): Pages with path separators in their slug are automatically grouped into collapsible folder sections on the index page, with folder groups displayed above ungrouped pages. Sidebar navigation groups pages by folder with the current page's folder auto-expanded. Breadcrumb shows full folder path. Shared `buildPageTree()` utility in `src/utils/pageTree.js`.
- **Mermaid diagram rendering** (#23): Render Mermaid diagrams in Markdown files using fenced code blocks. Lazy-loaded, shared module, cache-busted. Includes entity decoding security fix.
- **Persistent sessions with remember-me** (#25): Login sessions persist across server restarts via SQLite-backed session store. "Remember me" checkbox extends session to 30 days.

## [0.1.8] - 2026-05-06

### Added
- **Copy raw Markdown button** (#21): Copy the original Markdown source text from the page header. Correctly hidden from share viewers.

### Fixed
- **Dynamic base-path auth routes** (#20): Removes hardcoded `/pages` base URL. All routes dynamically resolve from `X-Forwarded-Prefix` header, supporting both Caddy stripped-prefix proxy and direct local access. New `browser-base.js` module with prefix validation, open-redirect prevention, and dot-segment escape protection. Cache keys include browser base to prevent cross-prefix poisoning. 7 new tests added.

## [0.1.7] - 2026-04-27

### Added
- External file registration for component-owned Markdown files, with source allowlists and registry locking

### Fixed
- Hardened external file registration against malformed slugs, unknown symlinks, parent path conflicts, and unregister target drift

## [0.1.6] - 2026-04-07

### Added
- `CLAUDE.md` with project guidelines, source structure, security rules, and release checklist

## [0.1.5] - 2026-04-07

### Added
- TODO kanban board: interactive web-based task management with drag-and-drop columns
- Tab-based navigation on index page (Pages / Todo tabs) with URL state sync
- Security: `isSafeUrl()` link validation and `sanitizeTodoInput()`/`sanitizeLine()` to prevent XSS and markdown structure injection (code review by Jinglever)

### Fixed
- `resolveBoardPath` now handles object config format (`board.file`)
- Tab switching JS moved to external `tabs.js` for CSP `script-src 'self'` compliance (inline script was silently blocked)
- Invalid `tab` query parameter (e.g. `?tab=foo`) no longer causes blank page — falls back to `pages`

## [0.1.4] - 2026-03-23

### Added
- Navigation sidebar: slide-out drawer from left screen edge for quick article switching
- Hamburger toggle button in header to open/close pages list
- Overlay backdrop when drawer is open (click to close)
- Independent TOC scrolling: right-side table of contents scrolls independently from page content
- Screenshot added to README

### Fixed
- Inline nav toggle script blocked by CSP `script-src 'self'` — moved to external `nav.js`
- Replaced broken logo in README with Zylos mascot

## [0.1.3] - 2026-03-23

### Fixed
- Page index crash when frontmatter `date` is a YAML Date object (fix was lost in v0.1.2 squash merge)

## [0.1.2] - 2026-03-23

### Added
- Document sharing: public share links with HMAC-signed stateless tokens
  - Time-limited (24h/7d/30d) and permanent share options
  - Share modal UI with create/copy/list/revoke functionality
  - REST API: POST/DELETE/GET with CSRF protection
  - Auth bypass narrowly scoped to GET/HEAD on document routes only
  - Security: 16-byte tokenId, timing-safe compare, Referrer-Policy no-referrer
  - Permanent shares disabled by default (`sharing.allowPermanent` config)
  - Hourly cleanup of expired share records, revoked tombstones retained
- `sharing` config section (`enabled`, `allowPermanent`)

### Fixed
- Cache not updating after `sed -i` / vim edits (write-to-temp-then-rename pattern). Added mtime validation on cache reads as safety net for `fs.watch` limitations on Linux
- Page index crash when frontmatter `date` field is a YAML Date object instead of string. `gray-matter` auto-parses dates; now converts to ISO string before sorting

## [0.1.1] - 2026-03-22

### Fixed
- PM2 ecosystem config: `cwd` path used `zylos-pages` instead of `pages` (component install name), causing service startup failure on fresh installs

## [0.1.0] - 2026-03-22

### Added
- Markdown rendering with GFM support (tables, task lists, strikethrough)
- Code syntax highlighting via shiki (VS Code quality)
- YAML frontmatter parsing (title, description, date, tags)
- Auto-generated table of contents for long documents
- Directory index page listing all available pages
- LRU cache with TTL and singleflight dedup
- Content-hash ETag for HTTP caching
- File watcher for automatic cache invalidation
- Dark/light theme with auto-detection and manual toggle
- Cookie-based session authentication with scrypt password hashing
- CSRF protection (strict Origin/Referer validation)
- Per-IP brute-force protection (5 attempts/min)
- Login/logout pages with sign-out button
- Responsive layout with mobile table scroll fix
- Security: path traversal protection, HTML sanitization, CSP headers
- Rate limiting and file size limits
- Print stylesheet
- Structured JSON logging for observability

### Fixed
- Caddy reverse proxy strip_prefix for correct path routing
- 404 handling with ENOENT propagation from worker
- Cache invalidation and render timeout (P0 blockers)
- Post-login redirect behind HTTPS reverse proxy
- Logout CSRF hardening, Cache-Control no-store override
- Corrupted password hash resilience (try/catch in verifyPassword)
- CSP policy, H1 deduplication, cache-busting (CocoClaw review)
