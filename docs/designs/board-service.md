---
title: Private board service
tags: [boards, workers, durable-objects, persistence]
status: active
---
# Private board service

## Context

[Issue #8](https://github.com/victoryforphil/vic-jam/issues/8) gives both shells a single-author persistence API. [Issue #9](https://github.com/victoryforphil/vic-jam/issues/9) adds revocable review links independent of live editing. A successful save acknowledges a committed [board document](board-format.md). [Local files](portable-files.md) remain independent. No production endpoint, account key or remote binding is needed for development.

## Architecture

The [Worker](../../worker/src/index.ts) serves built web assets at `/assets/` and routes `/api/*` and `/mcp` to the Worker first. Only page routes such as `/b/<uuid>` and `/desktop` fall back to the root shell. A missing asset returns 404 rather than HTML, including when a tab still references a chunk from an earlier build. Each board ID selects one [SQLite Durable Object](../../worker/src/room.ts). The initial Wrangler migration registers the class. The first authorized create initializes its tables. Add subsequent migrations in order and preserve existing data.

- Creation requires a [verified Cloudflare Access assertion](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/). Configure the trusted team slug in `ACCESS_TEAM` and application audience in `ACCESS_AUDIENCE`. The Worker checks signature, issuer, audience, subject and expiry. Missing configuration denies creation. A loopback-only development override is passed explicitly by the dev script.
- For private boards, create a fresh random owner token before sending the first request. The caller must retain it separately from the document. Losing it loses access. Never put it in a file export, URL, log, screenshot or build variable. The service stores its SHA-256 digest. Owner reads and saves require the matching token even for an authenticated creator. Unknown and inaccessible private boards return the same denial.
- An edit can span several local revisions. Save the full validated snapshot with the last acknowledged revision as the baseline. A single synchronous transaction updates the snapshot and saves an idempotency receipt. The last 64 request IDs retain their input fingerprints. Repeating the same request acknowledges the original write without repeating it. Private boards return the original acknowledgement; web edit retries return the current snapshot, which may include a newer write. A different payload under a retained request ID fails. An evicted retry fails the stale revision check.
- Both clients use the same [client library](../../app/src/board/cloud.ts). Production requests are same-origin. Only loopback development accepts the explicit Tauri and Vite origins. Never connect a PR preview to real board storage.

## Interfaces

Private board requests use `Authorization: Bearer <64 lowercase hex characters>`. Writes use JSON with a 1 MiB request limit. Board and request IDs use 1–128 ASCII letters, digits, hyphens or underscores. Use UUIDs for new IDs. The API returns `{ board }` or `{ error }` with caching disabled.

| Client method | HTTP operation on `/api/boards/:id` | Behavior |
| --- | --- | --- |
| `create(board, ownerToken)` | POST with `{ board }` | Creates once. An exact retry with the same grant returns the saved document. |
| `read(id, token)` | GET | Reopens the latest committed revision. |
| `save(board, ownerToken, baseRevision, requestId)` | PUT with `{ board, baseRevision, requestId }` | Requires a matching saved revision and a strictly higher new revision. Reuse the request ID only for the same retry. |
| `allowViewer(id, ownerToken, viewerToken)` | PUT `/viewer` with `{ viewerToken }` | Owner only. Set or replace the single independent read grant. |
| `view(id, viewerToken)` | GET `/viewer` | Read the latest published revision. A viewer cannot use any owner endpoint. |
| `revokeViewer(id, ownerToken)` | DELETE `/viewer` | Owner only. Deny subsequent reads, including after a restart. |

Use `newOwnerToken()` to generate the initial grant and `boardService()` to create the client. A `BoardServiceError` with status 0 means the outcome is uncertain. Preserve the local copy and retry the exact request. On 409, retain the local edits, fetch the saved board and resolve the conflict before retrying. Never silently overwrite the other revision. A 401 or 403 requires valid access. A 413 requires a smaller board or portable file.

### Edit a web cloud board

[Issue #115](https://github.com/victoryforphil/vic-jam/issues/115) delivers the protected web slice of [#10](https://github.com/victoryforphil/vic-jam/issues/10), independently of packaged desktop sign-in [#57](https://github.com/victoryforphil/vic-jam/issues/57). **New board** allocates the canonical `/b/<uuid>` before writing. `POST /api/boards/:id/edit` reserves a revision-zero board with no nodes or edges and the [shared default title](portable-files.md#new-drawing-titles). The journal keeps the reservation title separately so retrying does not reroll it or drop title edits made before the reservation is acknowledged. Only the verified creator's identity can retry that reservation; retries never reset the document. The room records an explicit `access-link` mode with a digest of the verified issuer and subject. Unmarked rooms keep their private owner and viewer grants.

The same-origin edit API verifies the Access assertion on every `GET` and conditional `PUT` at `/edit` and every image `GET` or `PUT` at `/edit/images/:assetId`. Any verified site identity with the canonical URL can edit a link board. This mode gives no private API credentials, and MCP stays off until an account [turns it on](#allow-mcp-on-a-drawing). Existing `#view` links still use the private viewer endpoint and never open an edit session.

The web editor journals unsynced snapshots and the exact revision/request ID for an in-flight save in browser storage. Image bytes are cached separately in IndexedDB. It debounces network writes and uploads referenced images before committing the snapshot. Reload retries an unacknowledged request unchanged; a stale write keeps the draft without overwriting the cloud version. My documents (and its On this device group) keeps local drafts, cloud links and unsynced recovery copies distinct. Live merging ([#11](https://github.com/victoryforphil/vic-jam/issues/11)) and full offline sync ([#26](https://github.com/victoryforphil/vic-jam/issues/26)) are out of scope.

### See who is here

[Issue #240](https://github.com/victoryforphil/vic-jam/issues/240) shows every window that has a cloud board open and brings each saved revision to the others without a reload. It is a step toward live editing ([#11](https://github.com/victoryforphil/vic-jam/issues/11)), not a replacement for it: whole revisions still move, and edits are never merged.

- **Route.** `POST /api/boards/:id/presence` uses the same verified identity as `/edit`. It needs an `Origin` equal to the site and a JSON body of at most 2 KiB. Private boards, viewer links and local drafts have no presence.
- **Body.** `client` (a random UUID for this visit), `kind` (`web` or `desktop`), `name`, `visible`, `editing`, `cursor`, `trail` and optional `leave`. The Worker refuses unknown fields.
- **Answer.** `{ revision, self, peers }`. It never contains the document, an account or an email address. `mine` is true if the verified identity is the same. The room makes that comparison and does not send the identity.
- **Room memory.** `BoardRoom` keeps at most 32 windows for 30 seconds each, in memory only. Nothing is written to storage. A closed window says goodbye. A window that crashes disappears after 30 seconds.
- **Pace.** The interval is 1 second with company, 4 seconds alone, 10 seconds after two quiet minutes alone and 20 seconds in the background. Beats stop offline. Failures wait up to 30 seconds and never block a save.

`cloudSync` reads the document only if the room reports a newer revision and nothing here is unsaved. The new version then waits for a drag, an open label or a text field with the caret. When it appears, undo starts over, because an older snapshot can remove the other person's work. An edit made over a waiting version keeps its old base, so the room refuses that save. The recovery draft keeps the local edits.

**Names.** `app/src/board/display-name.ts` holds the California place names, `cleanName()` and the `Attribution` type `{ name, mine }`. A name is untrusted display text of at most 40 characters. It gives no access and does not identify a person. Any feature that credits an author stores the verified digest on the Worker, answers with `attribute()` and never sends the digest.

**Pointers.** Each beat carries the pointer and up to eight points of its path in board coordinates. The other window replays that path over the next second. Pointers are therefore smooth but one to two seconds behind. With reduced motion, they jump.

Regular beats keep a room active while a board is open, which counts toward Durable Object duration.

### Discuss a drawing

[Issue #245](https://github.com/victoryforphil/vic-jam/issues/245) adds pinned conversations to cloud drawings. Comments live beside the drawing in the same room and never inside it. A comment does not change the document, its revision, undo, recovery drafts, exports or review links.

- **Route.** `POST /api/boards/:id/comments` uses the same verified identity as `/edit`. It needs an `Origin` equal to the site, also for reads, and a JSON body of at most 16 KiB. Private boards, viewer links and local drafts have no comments.
- **Operations.** `read`, `start`, `reply`, `resolve` and `reopen`. Each one names `since`, the last version that this client has. The answer is only what changed after it, in pages of 200.
- **News.** Each presence answer carries the newest comment version. A client asks for comments only if that number is higher than its own. A drawing without comments causes no extra requests. Failures wait up to 30 seconds and never block a save.
- **Authors.** The room stores the verified digest and gives each account a small number on that board. Answers contain the number, the display name and `mine`. They never contain the digest or an email address. Two accounts with one name appear as **Name** and **Name (2)**.
- **Retries.** The client chooses the IDs. A repeated request with the same IDs and words adds nothing. The same IDs with other words, or from another account, get `409`.
- **Pins.** A pin stores its item and a relative place on that item, so it follows a move or a resize. If a save removes the item, the room records the last place and the pin waits there. If the item returns, the pin returns to it.

A comment has at most 2,000 characters, a conversation 200 comments and a drawing 500 conversations. Deleting the drawing deletes its comments.

**Limits.** You cannot edit or delete a comment, drag a pin or mention a person. Connectors do not hold pins. Pins at one place overlap. Words that are not posted stay only until the page closes. Read marks belong to one browser profile, and the desktop app forgets them when it closes. Reviewer roles stay in [#12](https://github.com/victoryforphil/vic-jam/issues/12).

After you build the app, `npm --prefix app run test:comments` runs two synthetic accounts and a synthetic desktop against a local Worker.

### Allow MCP on a drawing

[Issue #299](https://github.com/victoryforphil/vic-jam/issues/299) lets a signed-in person give their own MCP agents access to one cloud drawing for 24 hours. Private boards keep their grants, and neither kind of access works on the other kind of board.

- **Route.** `GET /api/boards/:id/mcp-access` answers `{ scope, expiresAt }`. `scope` is `off`, `read` or `edit`. `expiresAt` is Unix milliseconds, or 0 when access is off. `POST` with `{ "scope": … }` gives the same answer and starts a new 24 hours. It uses the same verified identity as `/edit`. A change needs an `Origin` equal to the site.
- **One account, one drawing.** The room stores the verified digest, the scope and the end time. Nobody can turn on access for another account. Deleting the drawing deletes the row.
- **Every call.** The room checks the scope in the same turn as each read, preview or commit. Turning access off, a lower scope or the end time therefore also stops open connections and retries. `read` allows `board_graph` only.
- **Presence.** A successful `board_graph`, `board_preview` or `board_commit` lists the session as kind `agent`, named `MCP`, for 30 seconds. `board_guide` doesn't. A presence request can't use this kind. Turning access off removes that account's agents at once.

**Limit.** The `Origin` check stops other websites. It can't stop a local program that already holds the person's Access session, because such a program can send any header.

The [MCP contract](agent-interface.md#signed-in-drawings) lists the headers and errors.

### My documents

[Issue #176](https://github.com/victoryforphil/vic-jam/issues/176) adds a per-person library of link boards so a fresh browser or machine finds its cloud boards without a copied URL. **File → My documents** lists **Cloud documents** and, separately, **On this device** (local drafts and unsynced recovery drafts). The decision record is in [Human Requests](../human-requests.md#my-documents-identity-decision-176).

The Worker also serves the app shell at `/documents` ([#187](https://github.com/victoryforphil/vic-jam/issues/187)). Cloudflare Access protects this route like the rest of the site. The page loads the library without mounting an editor, creating a board, or changing the last-opened board or Recents. Opening a cloud entry explicitly navigates to `/b/<uuid>`. In Tauri, **Open My documents on the web** opens only the fixed production route in the system browser; no local board data or app credentials cross that boundary.

- **Identity and storage.** `/api/library/*` requires the verified Access assertion (see `siteIdentity()` in `worker/src/auth.ts`). A missing, expired, wrong-audience or wrong-issuer assertion gets `403` and no list. The `UserLibrary` Durable Object is named by the digest of the verified principal and exposes RPC only. Responses are `Cache-Control: no-store`; changes need the same `Origin` and a JSON body. Nothing is logged.
- **Offline titles need a verified session.** The saved list in `localStorage` is shown during a network error or 5xx only after this page load received a successful library answer whose library ID matches the saved list. A fresh load, a sign-in failure or a different ID shows no titles. Creating or explicitly opening a board registers it; a failed registration stays in a per-tab pending list with a visible **Retry** (the Worker still authorizes every add).
- **Pointers, never grants.** An entry holds the board ID, a cached title, last-opened and last-edited times, and a removed marker. Opening still goes through `/api/boards/:id/edit`. The Worker adds a board only if `BoardRoom.summary()` shows this identity can open it as a link board, so private owner-token boards and review or viewer tokens never enter a library.
- **Routes.** `GET /api/library?sort=opened|edited|title&q=&offset=` (pages of 50, at most 500 listed entries, titles to 200 characters); `POST /entries` (explicit open, create or add by link); `POST /refresh` (visible rows: live title, revision, unavailable); `DELETE /entries/:id` and `POST /entries/:id/restore` (remove and Undo); `PUT /entries/:id/title` (rename with `baseRevision`, a revision-checked commit through the same room `save`); `POST /import` (up to 30 IDs, counts only).
- **Remove is not delete.** It sets a tombstone on this person's entry. The board, its links and other libraries are untouched. Only an explicit open or add by link restores it. Passive resume, refresh, import and autosave cannot add or restore. [Deletion](#delete-a-drawing) is a separate action.
- **Last edited.** Each room records a write time (`stamp` table, additive) when it commits. Rooms older than this change show an unknown edit time until their next save.
- **Browser cache.** The browser keeps the last list under an opaque library ID from the Worker and clears it when the ID changes. It is shown, marked stale, only for network and server failures, never while sign-in is unproven. Old `vic-jam:web-recents` entries are never imported silently. **Add from this browser** is explicit, adds only boards the identity can open and skips anything the person removed. The first account to claim them owns them; another account is told they were saved by someone else and can clear them.
- **Limits.** The Worker cannot enumerate boards that were never opened under this identity, so Add from this browser and add by pasted `/b/<uuid>` address are the only backfill. Showing or editing this library inside the Tauri WebView remains out of scope ([#57](https://github.com/victoryforphil/vic-jam/issues/57)).

### Delete a drawing

[Issue #178](https://github.com/victoryforphil/vic-jam/issues/178) adds permanent deletion, one explicit drawing at a time. There is no bulk delete, migration, trash or restore.

- **Route.** `DELETE /api/boards/:id/edit` needs a verified Access assertion and an `Origin` header equal to the site. A missing `Origin` is refused. The answer is `200 { deleted: true }`, or `410` if the board was already deleted. Clients treat both as success, so a retry after a lost response is safe.
- **Who.** The room compares its stored `access-link:` owner digest with the caller's verified identity digest. Editing is not ownership. Private owner-token boards and unmarked rooms have no verified creator, so this route answers `403` for them. `POST /api/library/refresh` reports `canDelete` for display only. The room decides again on every request.
- **Tombstone.** One synchronous transaction drops every table (document, receipts, images, viewer grant, agent receipts) and writes one row with the time. After that, every board, image, viewer, graph and agent route answers `410 { deleted: true }`, and MCP answers `BOARD_DELETED`. `POST /edit` cannot recreate the ID. Cloudflare can keep its own point-in-time recovery data for a limited time. Vic Jam has no route that uses it.
- **Libraries.** The creator's own pointer is removed. Other people's pointers are not changed. Their next refresh returns `deleted`, and the row offers only Remove.
- **Open editors.** `cloudSync` has a terminal **Deleted** state. It stops all requests, refuses edits and keeps unsynced edits in their journal as a labeled recovery copy. Only an explicit **Delete recovery copy…** removes that journal, and only after its cloud drawing is deleted.
- **Local drafts.** Under the draft lock, deletion writes an ID to `vic-jam:drafts-deleted:v1` first, then removes the current and previous copies, the index entry, the last-opened pointer and the hidden flag. A stale tab then fails with a read-only deleted state. Importing an old JSON file makes a new draft. Cloud recovery journals are never deleted with a draft.
- **Local images.** IndexedDB images are shared by content hash. An image is removed only if no draft, previous copy or journal uses it, every copy is readable, and no other tab has an editor open (each editor holds a shared Web Lock). Otherwise its hash waits in `vic-jam:images-unused:v1`, and the next deletion or visit to My documents tries again. Cleanup looks only at images from deleted drafts.
- **Previews.** The browser renders gallery pictures from the signed-in `/edit` reads, for visible cards only, two at a time and at most 640 pixels on the long side. The renderer ships in the main bundle, so a deploy cannot remove it from under an open tab. They live in memory as object URLs, keyed by library ID, board ID and revision. They are revoked on delete, sign-out, library change and close.

### Review a board

Desktop boards and existing web local drafts still use explicit publication. Opening Share checks for an existing link without uploading edits. **Create review link** publishes the current board and assigns a fresh 256-bit viewer credential. **Copy review link** copies a URL with the board ID and viewer credential in the fragment. A selectable field appears when the clipboard is unavailable. Treat the URL as sensitive, including in browser history and screenshots.

Reviewers need both site access and the link. Sign in to the protected site first if required. The viewer sends the credential only as a bearer header to the configured service. The Worker stores SHA-256 digests in the board’s Durable Object and checks the viewer digest before reading the document. A missing, wrong or revoked grant gives no document. Keep request bodies, authorization headers and URL fragments out of logs.

**Publish revision** updates the board behind the same link. Local autosave and **Save** keep further edits private until publication. In a separate browser, **Refresh** loads the latest publication. **Revoke** denies future reads. A reviewer can retain what they have already seen. Creating another link leaves the old one revoked.

The owner profile keeps its credentials in separate local storage scoped by service and board. A portable file contains only the board. Revoke links before clearing profile data, since losing the owner token also loses the ability to manage that link. The viewer can pan, zoom, fit and change appearance. It bypasses draft loading and autosave, so a review cannot replace an unrelated local board.

[Owner controls](../verification/share-link.png) · [Review](../verification/review-link.png) · [Narrow screen](../verification/review-narrow.png) · [Revoked](../verification/review-revoked.png)

### Link to a section

A section link is the review link plus a target: `#view=<board>.<viewer token>&at=<section ID>`. The ID is percent-encoded and stays in the fragment, so neither the target nor the credential reaches a server log. The URL never contains the section title.

- **Access and navigation are separate.** The target adds and removes no access. Anyone holding a section link can view the whole published board. Copying makes one `GET /viewer` and never writes. With no active link, Share opens with the section named and leaves **Create review link** to the owner. A section missing from the published revision needs **Publish revision** first.
- **Grant first, target second.** The viewer loads the board with its credential before looking up the section. Missing, wrong and revoked grants show the same message whether or not the section exists, without echoing the target.
- **Stable by ID.** Rename, move and reparent keep the link working once published. A deleted or unknown target opens the whole board with a dismissible notice. Revoking the board link revokes every section link made from it, and a replacement link does not revive them.

[Copy and open](../verification/section-link.gif) · [Share](../verification/section-link-share.png) · [Review](../verification/section-link-review.png) · [Narrow and stale target](../verification/section-link-narrow.png) · [Desktop](../verification/section-link-tauri.png)

### Pair a desktop session

The packaged app on macOS and Linux opens `https://jam.victoryfor.dev/desktop` via the system browser. Linux requires `xdg-open`. Use a browser that permits a user-initiated loopback popup and preserves its opener. Windows is not supported for pairing. The browser must already be eligible for the site's Cloudflare Access policy. Complete any identity or consent prompts yourself. The code from **Sign in**, in **My documents**, **Settings → Cloud** or **Share**, identifies a random loopback port and a single-use secret. Never send it to a reviewer.

The browser checks `GET /api/desktop-session` at pairing and before each relayed review-link or Notion request, using the same verified Access assertion required for creation. The popup talks to its exact opener and origin using `postMessage` and to the app over a same-origin loopback WebSocket. The app checks Host, Origin and the code, then stops listening. The relay explicitly allows board and [Notion](notion.md) operations; it is not a general browser proxy. Access cookies stay in the browser. Board grants and explicitly published content pass through the browser in memory. API redirects are errors. There is no remote WebView or added shell permission.

[Issue #238](https://github.com/victoryforphil/vic-jam/issues/238) uses the same pairing for **My documents** and cloud drawings:

- **Allowlist.** `app/src/board/desktop-request.ts` lists each method, path and body limit: the library, link board reads and saves, images, `POST /api/boards/:id/presence` and `POST /api/boards/:id/comments`. Permanent deletion and library import are not on the list. The desktop cannot send a header, an address or a grant with these routes.
- **Account.** `GET /api/desktop-session` returns an opaque account ID in `X-Vic-Jam-Account`. The page keeps the ID from pairing and sends it with each cloud request. The Worker answers `401` before it runs a route if the browser is now another account. The header can only refuse a request. It never gives access.
- **Concurrent requests.** Each relayed request has an ID, so a large image does not delay autosave or presence. At most 8 requests run at a time and 64 wait. A session ends after 45 seconds without an answer.
- **Lost network or lost session.** A network failure returns status `0` and keeps the session. An Access redirect, a `401` or a page that is not JSON ends it. The editor keeps edits on this computer in both cases.
- **Data on this computer.** Only unsynced edits and deletion notices go to disk, under the account ID. Titles, the library list and recents stay in memory. Sign-out removes cached cloud pictures unless a local draft or an unsynced edit uses them. Unsynced edits are not encrypted.
- **Release order.** Deploy the site before you release the app, because this app needs request IDs from the new `/desktop` page. Older installed apps continue to work with the new page.

After you build the app, `npm --prefix app run test:desktop` exercises the desktop UI with a synthetic native layer. `worker/test/desktop.test.ts` joins the desktop client, the paired page and a local Worker.

Cancel or close Share while waiting to stop pairing. A failed attempt or two minutes ends pairing. **Sign out**, disconnecting the browser, quitting or one hour ends a connected session. An expired Access login stops the next request. Reconnect via Share and check the published revision before retrying a write: signing out interrupts local waiting but cannot undo a write the service already accepted. Signing out keeps local owner grants and drafts and does not sign out of the browser or revoke a link.

For a bundled local rehearsal, build with `VIC_JAM_LOCAL_SHARING=1 npm --prefix app run tauri -- build --debug --bundles deb` (use `app` on macOS). From `worker/` run `npx wrangler dev --local --ip 127.0.0.1 --port 8757 --var LOCAL_AUTH:loopback`. Only debug builds accept this switch, which pins pairing to `http://127.0.0.1:8757`. This does not demonstrate production identity.

To verify [#57](https://github.com/victoryforphil/vic-jam/issues/57) on main, use the default bundle and a synthetic local draft. In **Share → Sign in**, complete any Access prompt yourself on the protected site and enter the code from that desktop dialog. Verify that pairing alone does not publish; create a review link explicitly. In a separate authorized web session, open the link, confirm the original revision remains visible until you publish an update, then revoke and reload to verify denial. Sign out, cancel a new sign-in and reopen a saved draft without Access. Check reauthentication after actual Access expiry. Redact pairing codes and review URLs from evidence.

### Images

Paste validates PNG or JPEG before decoding, then writes a normalized PNG to IndexedDB. Source and converted image are capped at 8 MiB, 8192 pixels per side and 16,777,216 pixels total. The JSON retains only an `assetId` and normal node properties. A missing local image is shown in place, not dropped.

Publishing first reserves an owner-only room if needed. `PUT /api/boards/:id/images/:assetId` accepts a PNG matching its digest. The paired desktop relay base64-encodes this separate request for its text channel; the browser sends binary bytes. SQLite stores immutable chunks in the board room. Retry reuses the same digest. A revision with missing images cannot replace the published snapshot. Old chunks remain for undo and retries; garbage collection is deferred.

`GET` on the same route checks the owner grant or the **current** viewer grant and published image membership on each request. Responses are `no-store`. Reviewers fetch with the grant, never via local draft storage or a public URL. Revocation denies future requests; it cannot recall downloaded pixels.

After building the app and installing Worker dependencies, `npm --prefix app run test:images` exercises a synthetic paste through review and revocation on a disposable local Worker.

### Local development

From the repo root use Node 24, the checked-in lockfiles and local bindings. Build the web assets before starting Wrangler. The [Wrangler configuration](../../worker/wrangler.jsonc) is the single project configuration. The [Cloudflare CLI](https://developers.cloudflare.com/cf/wrangler/) inspect script searches local command metadata and prints the namespace list schema without calling an account.

```sh
npm --prefix app ci
npm --prefix app run build
npm --prefix worker ci
npm --prefix worker run inspect
npm --prefix worker run check
npm --prefix worker test
npm --prefix worker run dev
```

Open `http://127.0.0.1:8791`. The dev command runs `wrangler dev --local` on loopback, preserves data under the ignored `worker/.wrangler` directory and explicitly enables local creation. Keep this port on loopback. The integration tests use separate temporary storage. The check command regenerates binding types before checking Worker, client and test code.

For desktop development, use another terminal.

```sh
VITE_BOARD_SERVICE_ORIGIN=http://127.0.0.1:8791 npm --prefix app run tauri -- dev --config src-tauri/tauri.local.json
```

### Cross-client verification

Stop Vite on 1420 before running the opt-in check. Build the debug wrapper with the normal Tauri prerequisites. Set `CHROMIUM_PATH` to the absolute path of a local Chromium executable. A graphical session or a GTK test display is needed for the Linux wrapper.

```sh
cargo build --locked -p vic-jam
npm --prefix worker run test:clients
```

The temporary loopback page exercises the same client library in two real processes. Chromium creates a synthetic board. The harness restarts Wrangler with the same SQLite directory. Tauri verifies the initial document, saves revision 1 and grants read access. A fresh browser process checks the saved title and revision using only the viewer grant. The harness removes its test profile and state afterward. This checks the two runtimes independently of the editor UI.

## Trade-offs

Full snapshots simplify conditional saves. The 1 MiB service bound intentionally accommodates less content than portable files. Uploads and incremental changes need their own limits. The owner token is a bearer capability. Any holder can write. Do not share the owner token. Account recovery, rotation, production Access enrollment in the desktop client, and monitoring are deployment decisions.

## Current status

Local service and client tests cover process restart, duplicate retry, concurrent saves, malformed data, denial and offline recovery. [Verification screenshot](../verification/board-service.png). Static PR previews have no bindings. Loopback links only work on the same machine. The checks above leave the live Access tenant unchanged.
