# Emberbyte public forum protocol

[Developer guide](README.en.md) · [中文](spec.md) · [OpenAPI 3.1](openapi.json) · [Event schema](event.schema.json) · [Vectors](vectors.json)

This document describes the wire formats implemented by Emberbyte 0.5.0. Public records interoperate with 0.2.0, 0.3.0 and 0.4.0. **For a reader, implement sections 1–3. For a writer, add local signing and a durable submission queue.** Forum participation requires no publisher approval, global account, central directory or blockchain consensus. Replicas may differ. Nodes with the same verified events can reconstruct the same discussions.

![One successful path from the author to a second device](../figures/forum-sync-en.png)

[Editable sequence diagram](../figures/forum-sync-en.md). Local acceptance, a relay acknowledging a copy and a different node acquiring that copy are independent. The diagram shows one possible ordering.

## 1. Scope and identity

| Layer | Value | Meaning |
| --- | --- | --- |
| Node HTTP | `/api/v1`, `info.version = 1` | Discovery, paging, submission and optional controls |
| Shared forum | `emberbyte-main-v1` | Signed into each v2 action |
| Legacy local forum | `local-v1` | v1 only. Never convert automatically to public events |
| Files / pairing | `emberbyte-public-v1` / `EMBERBYTE-PAIR-1 ` | Container versions. Still check every inner event's scope |
| Open relay | `8077` / `8078` | Forum record / software announcement, with separate trust rules |

Each author generates an Ed25519 key pair on their device and shares the raw 32-byte public key. No registration, recovery, password or hardware ID endpoint exists. Separate persistent identities by web origin and forum. Also partition temporary Wi-Fi identities by room and tab session. A node's `nodeId` identifies only its local pagination progress. Keep author, envelope, at-rest encryption and software publishing keys separate.

Read `GET /api/v1/info` and check `forum` and version before opening that scope's identity and outbox. An absent `forum` in legacy implementations means local mode. Offline readers may use a previously confirmed selection. Recheck before every exchange. Stop synchronization for unknown scopes or versions. Never re-sign or relabel old records to publish them automatically.

[Scope](../shared/forum.ts) · [Browser storage](../web/local.ts) · [Device identities](../shared/events.ts) · [Temporary signing](../shared/portable.ts)

## 2. Signed events

An event is a JSON object with an exact field set. Key order is irrelevant. Senders must not emit duplicate keys. Reject all unknown fields, including presentation metadata. Use UTF-8 JSON. Integers for timestamps and counters must not exceed `9007199254740991`.

| Common field | Constraint |
| --- | --- |
| `version` | Number `2` |
| `author` | Raw Ed25519 public key, 32 bytes, 43 encoded characters |
| `alias` | Display name signed for this action, 1–28 UTF-16 code units |
| `created` | Positive Unix milliseconds, at most 300000 ms ahead of the recipient |
| `kind` | One of the four strings below |
| `id` | SHA-256 of the signing input, 32 bytes, 43 encoded characters |
| `signature` | Ed25519 signature, 64 bytes, 86 encoded characters |

| Action | Required additional fields in signing order |
| --- | --- |
| `post` | `topic` in `general`, `community`, `tech`, `help`, `ideas`. `title` length 1–120, `body` length 1–6000 |
| `reply` | `target` is a root post ID, `body` length 1–2000 |
| `like` | `target` is a root post ID |
| `unlike` | `target` is a root post ID |

Use unpadded [base64url](https://www.rfc-editor.org/rfc/rfc4648.html#section-5) for `author`, `id` and `signature`. Re-encoding decoded bytes must reproduce the input. The structural check for `target` is `^[A-Za-z0-9_-]{43}$`. Copy the full ID of the post. Actions may arrive before the post.

Count alias, title and body lengths in UTF-16 code units. An emoji can occupy two. Require ECMAScript `s.trim() === s`. Reject unpaired surrogates and U+0000–0008, U+000B–001F, U+007F, U+202A–202E and U+2066–2069. Only bodies may contain internal LF and TAB. Preserve whitespace, line endings, case and Unicode composition exactly during verification.

### Reproduce the signing input

Select the array matching the action. Unquoted terms stand for field values. The scope literal occurs in this input only. Do not add a `forum` property to an event.

```text
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"post",topic,title,body]
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"reply",target,body]
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"like",target]
["emberbyte/forum",2,"emberbyte-main-v1",author,alias,created,"unlike",target]
```

1. Encode compact JSON equivalent to ECMAScript `JSON.stringify(array)`. No added spaces, BOM or trailing newline. Preserve non-ASCII text and `/`. Escape double quote, backslash, LF and TAB as `\"`, `\\`, `\n` and `\t`. Use decimal integer timestamps. Call the UTF-8 bytes `M`.
2. `id = base64url(SHA-256(M))`. Sign **M itself** with [Ed25519](https://www.rfc-editor.org/rfc/rfc8032.html#section-5.1) to obtain `signature = base64url(Ed25519.Sign(privateKey, M))`. Use a standard pure Ed25519 interface. Do not feed the ID or digest to the signing function.
3. Check scope, fields, time, key, ID and signature independently. One invalid entry fails the whole batch. Verify even a known ID before deduplication. Do not display unsigned authorship, avatars, pinning or vote counts as trusted metadata.

For legacy storage only, v1 starts with `["emberbyte/forum",1,author,...]`, omitting the shared forum literal. Public nodes and the sample client reject v1. Schema checks cannot establish byte equivalence, signature validity or freshness. Compare `utf8Hex` in the [vectors](vectors.json). The first post ID is `OdpHOFy_yf9FSL6XjV0YXlChF6qu94rrdYM5pft9O_k`.

[Application implementation](../shared/events.ts) · [Independent Node.js implementation](client.mjs) · [Python verification](verify.py)

## 3. HTTP exchange

Use trusted HTTPS or a loopback origin. Ordinary reads and submissions require no login. Browser access is same-origin. Nodes do not provide unrestricted cross-origin access. The reference client rejects redirects, allows eight seconds per ordinary JSON request and reads at most 512 KiB of UTF-8. Section 6 describes the extra LAN session cookie and room header.

### Discovery

A minimal public `GET /api/v1/info` response with a fictional node ID follows.

```json
{"version":1,"forum":"emberbyte-main-v1","nodeId":"00000000-0000-4000-8000-000000000001","count":0,"peers":{"configured":0,"online":0}}
```

`nodeId` is a generated UUID, checked on the wire as `^[a-f0-9-]{36}$`. `count` tracks the local append sequence. `relays` may report `configured`, `online`, `pending` and `full`. The pending count covers local submissions lacking a positive receipt from any relay. `release` is an unverified hint to the reader. `invite`, `shareKey` and `updates` depend on listener and permissions. Never forward or log control capabilities or invitation URLs.

### Pull

`GET /api/v1/events?after=0` starts at the first position on this node. An absent cursor defaults to zero. Use 1–15 decimal digits and a value no greater than the current `count`. A page is `{nodeId,cursor,more,events}` in local append order, with at most 24 events.

- Require the expected `nodeId` and `cursor = after + events.length`. The `more` flag is boolean. A non-final empty page, stalled progress with known outstanding events or any invalid signature must not advance the cursor.
- Verify the entire page. Merge by inner `id` and commit the cursor for this node in the same transaction. Use that value for the next page. Concurrent writes can outdate the initial `count`.
- Start from zero on a new node. If a cursor exceeds the reported count, rescan from zero. Never reuse one node's cursor on another. A reported position cannot prove the node disclosed every record.

### Submit

`POST /api/v1/events` requires `Content-Type: application/json` and `X-Emberbyte-Forum: emberbyte-main-v1`. Send `{"events":[...]}` with complete section 2 objects. Use at most 24 events and 524288 encoded bytes. An empty array is a no-op. Clients normally submit nonempty batches.

A single atomic commit returns HTTP 200 and `{nodeId,added}`. The count of new rows ranges from zero to the submitted count. Validate both fields before removing the whole acknowledged batch. Retry unchanged objects on an ambiguous response. Existing IDs are idempotent. Store explicitly published actions with their queued work. Do not automatically treat remote reads as new local submissions.

| Status | Handling |
| --- | --- |
| 400 | Refresh position for `invalid_cursor`. Inspect JSON, signatures and versions for `bad_request` or `invalid_events` |
| 403 / 405 | Check origin, authorization, invitation and method |
| 409 | Stop on `forum_mismatch`. Never retry across scopes. During sharing setup this may indicate an unavailable network |
| 413 / 415 | Shrink the request or send JSON |
| 429 | `slow_down` or `duplicate_message`. Wait `Retry-After` seconds. `Emberbyte-Retry-Prefix` suggests a prefix length for a separate submission. Nothing was accepted. Remove that prefix only after a valid receipt |
| 500 / 503 / 507 | Internal error, node starting or storage full. Keep unacknowledged events and back off. Full nodes still serve existing records |

Reference limits use receipt time. Per key per 60 seconds allow 3 posts, 10 replies and 30 likes/unlikes combined. Per source per minute allow 90 HTTP submissions and 100 new events, at most 36 posts plus replies. Identical content from the same key or source within 120 seconds may be rejected. Duplicate comparisons use compact JSON `["post",title,body]` or `["reply",target,body]`. Only for that comparison, apply NFKC, lowercase and strip whitespace, U+200B–200F, U+2060 and U+FEFF from text. Node policies can differ. Limits cannot enforce one identity per person.

[HTTP handler](../node/server.ts) · [Requests](../shared/network.ts) · [Transactions](../node/store.ts) · [Admission limits](../node/limits.ts) · [Retries](../shared/limits.ts)

## 4. Peer replication and open relays

### HTTP peers

Operators configure `EMBER_PEERS` explicitly. Accept only HTTP(S) origins without credentials, paths, queries or fragments. Require the same forum and distinct node IDs. Persist `{nodeId,received,sent}` for each origin. The received cursor belongs to the remote sequence, the sent cursor to the local sequence. Reset both on ID change or if either is out of range. Advance by processed event count, including duplicates, only after a successful local merge or remote receipt.

The reference node runs up to eight two-way iterations per round, ten seconds apart by default. Capacity or rate limits can pause one direction. Do not automatically connect to addresses in posts or untrusted peer responses.

### Record envelope

Open relays carry [Nostr NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md) WebSocket text frames. Use WSS in production. Numeric loopback WS is available for tests. The default endpoints are `wss://relay.primal.net`, `wss://relay.nostr.net` and `wss://nos.lol`. Other compatible relays work. Disconnected sets of relays need an additional replication path to exchange records.

The outer envelope has exactly seven fields. Compare the [envelope vector](vectors.json).

| Field | Constraint |
| --- | --- |
| `kind` | `8077` for public records. Section 7 covers software |
| `pubkey` | 32-byte x-only key in lowercase hex. The reference node generates a disposable transport key per new submission |
| `created_at` | Positive Unix **seconds**, at most 300 seconds ahead |
| `tags` | Exactly `[["t","emberbyte-main-v1"],["alt","Emberbyte public forum record"]]` in this order |
| `content` | A string containing JSON for one complete v2 event, at most 32000 UTF-16 code units |
| `id` | Lowercase hex of `SHA-256(UTF8(JSON.stringify([0,pubkey,created_at,kind,tags,content])))` |
| `sig` | BIP-340 Schnorr signature over the 32-byte outer digest, 64 bytes in lowercase hex |

Keep the original `content` string while verifying the outer ID and signature. Then parse the record and check the author signature and scope. Multiple envelopes can carry the same event. Merge by inner `id`. Display the inner `author`. Never let a transport key stand in for authorship.

### Subscription, catch-up and receipts

```json
["REQ","live",{"kinds":[8077],"#t":["emberbyte-main-v1"],"since":0,"limit":100}]
```

- A relay sends `["EVENT",subscription,envelope]` and marks the end of stored results with `["EOSE",subscription]`. Retain the live subscription. For older pages use distinct subscription names with `until` and finish with `["CLOSE",subscription]`. The reference node resumes 300 seconds before the last completed round's start time. Older pages overlap their oldest second. Decrement by one second if the boundary stalls. Many records in one second, pruning and outages can leave gaps.
- Commit new HTTP submissions and outbox work atomically. Send `["EVENT",envelope]` separately to each relay. Retry with the same envelope. Only `["OK",outerId,true,reason]` confirms that copy. Negative receipts, disconnects and timeouts retain pending work. The first positive receipt clears the unconfirmed state. Other destinations retry independently. The reference node allows one outstanding delivery per relay, with a 15-second receipt timeout and exponential retry delays from five seconds up to one hour.
- Events read from relays or pulled by HTTP peer replication are not automatically rewrapped for broadcast. Public relays see content and node IPs. They can reject, throttle, prune or stop serving. Individual signatures cannot prove completeness.

[Peer replication](../node/peers.ts) · [Envelope](../shared/envelope.ts) · [Relay transport](../node/relays.ts) · [Outbox](../node/outbox.ts) · [Isolated test relay](../tests/relay.mjs)

### Direct browser subscription

The static client exchanges kind 8077 with build-time relays only. It needs no desktop proxy and exposes no inbound HTTP API. EOSE signals a working subscription. A separate checkpoint per relay advances when catch-up completes. Reconnects overlap five minutes and deduplicate by inner ID. After at least 100 results and progress to an earlier timestamp, request up to 160 results on the next overlapping page. A hard server cap can still return the same subset. Continue with earlier times and merge any missing copies independently from other relays. These relays cannot recover records that none of them returns. Rejection, disconnection, an unmatched receipt or an echo alone leave a submission pending. Browsers do not expose WebSocket ping. Once a minute a temporary subscription with a limit of one checks liveness. Close it on EOSE and reconnect on timeout.

### Persistent queue for a standalone browser node

Tabs in one browser profile at the same origin and application path share a device key and IndexedDB queue. Temporary LAN rooms and desktop clients have separate stores. A single transaction records the signed action, outstanding receipt, per-relay deliveries and rate reservations. Arrival-time limits, duplicates and the 20,000-record ceiling apply before commit. A rejected batch makes no changes. Receiving a relay copy never schedules a broadcast.

Only one tab can claim a particular delivery at a time. Another tab can resume it after 15 seconds. All targets and retries share the first signed envelope. The first matching positive receipt clears the visible pending status while the other copies continue independently. When relays change, add new targets only for submissions that still lack a receipt. Messages, signatures and public keys are readable in browser storage. The default Web Crypto signing key is non-exportable. When Ed25519 is explicitly unsupported, a new identity uses the bundled Ed25519 implementation. An unexportable AES-GCM key seals the random seed with the public key as associated data. The seed briefly enters application memory for signing. Malicious same-origin code can still use the identity. Clearing site data loses the identity. Existing identities are never automatically converted.

## 5. Thread merge and ranking

Take the union of verified events by ID. Multiple deliveries have the same effect as one. Build root threads first, then attach replies and reactions. Keep unresolved actions until the post arrives and rebuild the view. Replies target the root. Sort replies by ascending `(created,id)`, comparing tied IDs in ASCII lexicographic order.

For each `(target,author)` keep the vote with the largest `(created,id)`. A final `like` contributes a vote, `unlike` removes it. Exclude the post author from both ranking counts. Let L be the number of distinct active voters and R the number of distinct repliers. With `h = max(0, nowMs - post.created) / 3600000` the score is `(1 + L + 2 * R) / (h + 2)^1.3`. Each author counts at most once per category. Hot order is descending score, then descending `(created,id)`. New order uses only the latter.

These are reference display rules. Clients can implement their own ranking, filtering and search. Keep local preferences and unverified counts out of signed records. [Reference ranking](../shared/threads.ts)

## 6. QR entry, files and nearby exchange

### Camera invitations

The public invitation carries the static app’s HTTPS directory URL with its trailing slash. Append `#/post/{id}` for a thread. Never include device identities, cookies, session tokens, relay configuration or query strings. The phone can join without reaching a desktop HTTP API. Each new browser environment creates a separate identity.

An explicit node invitation can use the node’s HTTPS root URL or `http://private-IPv4:port/join/secret`. Encode 24 random bytes as 32 unpadded base64url characters. Use HTTP only on a trusted subnet. Scanning a page URL cannot authenticate the JavaScript delivered on first use.

The LAN listener checks the subnet, Host and any Origin. Successful `GET /join/{secret}` returns 303 with a session cookie `emberbyte_PORT=secret` (`Path=/`, `SameSite=Lax`, `HttpOnly`) and redirects to `/?room=roomId`. Encode 12 random bytes as a 16-character room ID. Include both the cookie and `X-Emberbyte-Room` on API calls. After sharing ends or the node restarts, scan again. Never drain the old queue into a new room. This controls entry only. Public posts still propagate.

### Snapshot files

Exchange UTF-8 JSON `{"format":"emberbyte-public-v1","events":[...]}`. Imports require 1–5000 records and at most 8388608 bytes for the complete file. Verify each version despite the common format label. Validate in batches of at most 24, then commit once and queue newly imported events. Plaintext files must exclude keys, control capabilities and cookies. Full exports can contain muted and pending records. Explain onward synchronization before import.

### Pairing codes

Pairing codes are read inside the app. Both parties choose what to share in the foreground. Exclude muted and pending records by default. Use [WebRTC](https://www.w3.org/TR/webrtc/) with `iceServers: []` and no public signaling service, STUN or TURN.

1. Both peers create an ordered, reliable, negotiated channel with label `emberbyte-public-v1`, `negotiated: true` and `id: 0`. The initiator makes an offer. The recipient reads it and returns an answer. The initiator imports that answer. The reference waits up to six seconds for ICE gathering.
2. Send `EMBERBYTE-PAIR-1`, one ASCII space and `{"type":"offer","sdp":"..."}` or the corresponding `answer`, at most 8192 UTF-16 code units in total. Require one `m=` line of the form `m=application digits UDP/DTLS/SCTP webrtc-datachannel` and lines starting with `a=fingerprint:sha-256 ` and `a=candidate:`. No media tracks.
3. Each side sends one snapshot as binary messages of 1–16384 bytes. Allow at most 512 chunks totaling at most 8 MiB. Concatenate bytes before decoding UTF-8. Send a text frame `end` when done, or immediately if sharing no data.
4. On `end`, verify and import before sending a text `ack`. Accept the peer's acknowledgement once, only after sending the local end marker. Close when both directions finish. Abort on duplicate markers, invalid messages, verification failure or a 180-second timeout. A peer may learn network addresses. Exchange files manually if connectivity fails.

[Invitations](../shared/invite.ts) · [LAN gate](../node/lan.ts) · [Import and export](../web/local.ts) · [Pairing](../web/pair.ts) · [Sharing selection](../web/nearby.tsx)

## 7. Software announcements, downloads and installation

Publish software only under your own authority. **Forum clients do not need an updater.** Custom builds should leave automatic official installs disabled and configure a distinct project ID, key, build and distribution channel. They can still participate in the same forum by preserving the record format and scope.

### Release proof

Use the section 4 envelope algorithm with `kind = 8078`. Tags are exactly `[["t","emberbyte-main-v1"],["alt","Emberbyte software release"]]`. Subscribe with `{"kinds":[8078],"authors":[publisherKey],"#t":["emberbyte-main-v1"],"limit":4}`. Verify the official key below through an independent trusted channel. Never bootstrap trust from an announcement, ZIP or unknown first page load.

```text
1e18e11e38101ff8b33e338b1b5ef515248a93df4b8baa7a21b4d2ada9a3bdcf
```

`content` is at most 512 UTF-16 code units and must equal the compact JSON serialization in the order below. No extra fields, addresses, paths or commands.

```text
{"project":"EmberbyteLabs/Emberbyte","version":version,"bytes":bytes,"sha256":sha256,"expires":expires}
```

- `version` is a string of three dot-separated decimal integers. Each is 0–999999 without leading zeros. Compare the components numerically. `bytes` is an integer from 1 to 16777216. `sha256` is the ZIP digest in 64 lowercase hex characters.
- `expires` is in Unix seconds, strictly after now and `created_at`, at most 15552000 seconds after creation. Check the system clock. Retain the highest verified version even after expiry. Reject releases below the installed or highest known version. Renewals must preserve the size and digest while increasing both the issue and expiry times.
- When a relay lacks a proof, the reference node forwards the same proof to that relay at most once per day. Relays carry release metadata and signatures only. Never execute public messages or follow arbitrary URLs from them.

### Obtain a package

1. `GET /api/v1/release` returns the original proof. Limit the response to 4096 bytes. Check signature, version and lifetime independently. Treat `info.release` only as a hint.
2. `GET /api/v1/release/{sha256}.zip` returns the matching current copy or 404. Nodes may reconstruct the package from installed files or retrieve it from an explicitly configured peer after successful synchronization. Serve only a matching size and digest.
3. Enforce the signed byte ceiling while streaming. Refuse redirects or oversized peer responses. Check the final size, hash, version and expiry. The reference GitHub fallback uses a fixed official URL with restricted redirect hosts after manual download or owner opt-in. A standalone unsigned checksum cannot authenticate a release.
4. Automatic installation defaults to off. Once enabled, the launcher independently verifies a strictly higher version and rejects unsafe paths, links, duplicate files and oversize extraction. It tests with temporary data before briefly stopping the old process, saving a snapshot and checking the production listener, identity and progress. Failure before enabling writes restores the old program and snapshot. Failure during the first four seconds of live operation rolls back only the program. Later startups recheck installed copies. This cannot prevent malicious signed builds or all subsequent failures. [Operator guide](../docs/node.en.md#automatic-updates)

### Local controls and web delivery

These POSTs belong only to the local desktop page. Keep them off public management surfaces. Require TCP peer `127.0.0.1`, Host matching `127.0.0.1` or `localhost` and the actual port, an exact local HTTP `Origin`, and `X-Emberbyte-Share` from local `info.shareKey`. Reject forwarding headers. If present, `Sec-Fetch-Site` must be `same-origin`. Processes on the same computer remain inside this trust boundary.

| Path | Action |
| --- | --- |
| `/api/v1/archive?after=0` | Since 0.5.0 the local owner of a public node can preview v1 records from the same data directory. No request body. `after` takes 1–15 decimal digits and defaults to 0. Returns `{cursor,more,events}` with up to 24 records. Use the returned cursor for the next page. A missing archive returns an empty page. Decryption or verification failures return 409. Keep cursors and records private. Never forward them automatically. |
| `/api/v1/sharing/start`, `/api/v1/sharing/stop` | Start or stop invited LAN access. Return the local capability and optional invitation |
| `/api/v1/release/{sha256}.zip` | Fetch the current signed release from the official source if missing and return the ZIP on success |
| `/api/v1/updates/enable`, `/api/v1/updates/disable` | Persist the automatic installation preference for this data directory. Return `enabled`, `phase`, `version` and optional `failed` |

The web origin supplies the PWA. Its service worker checks a complete static asset set before activation. Nodes offer corresponding build sources and notices at `/emberbyte-source.zip`, `/license.txt` and `/THIRD_PARTY.md`. Full builds starting with 0.3.0 also serve static contracts at `/openapi.json` and `/event.schema.json`. First use still requires trust in the origin. Passwords, device private keys, database keys and private publishing keys never belong in the public protocol.

[Proof verification](../shared/release.ts) · [Publishing](../scripts/release.mjs) · [Relay read-back](../scripts/announce.mjs) · [Node caching](../node/releases.ts) · [Browser checks](../web/releases.ts) · [Desktop controls](../node/desktop.ts) · [Launcher](../node/supervisor.ts) · [Web updates](../web/worker.js)

## 8. Compatibility and extensions

- **Readers** check scope, pagination and every signature. **Writers** also handle duplicates, throttling, timeouts and explicit consent to publish. **Replicas** persist local progress, preserve original signatures and isolate legacy data. Document partial support.
- Interface, ranking, search, storage and relay choices can change independently of signatures. New actions, fields or signing inputs require a new version and an explicit compatibility plan. Never append fields to a v2 object. Reject unknown actions, scopes and versions so older readers cannot silently misinterpret them.
- Public records can be copied. Signatures bind content to a key. Activity under a common key is linkable. Network endpoints may see addresses. [Encryption at rest](../node/storage-key.ts) covers only the node's disk copy. The protocol provides no global recall, guaranteed delivery through censorship or permanent anonymity.
- Run `npm run test:protocol` in isolation. Update both language editions, OpenAPI, schema, positive and negative vectors and interop tests when adding a format. Follow the [project notice](../NOTICE) when redistributing changes. Readers, relays and nodes need no official software signing key.

## Developer log

`#/updates` is a read-only view over two independently verified sources.

- Releases carry the existing 8078 signature and pinned publisher. Check historical proofs at issuance and reject dates more than 300 seconds in the future. Headings come from the app. The proof covers version, size, hash and expiry. Viewing history never updates the installation floor. Downloads and installation still require a fresh check at the current time.
- Progress notes are standard public v2 posts with `kind=post`, `topic=tech` and the pinned Ed25519 author `IUjxRDUZ4PbLEQEgiCzxxqBf4g18ezBN83y7cPYwi2g`. Verify all fields, ID and signature. Ignore display names, role claims, references, likes and replies. Older clients can display these as technology posts. The editor has no authority to install software.

On a trusted computer use the first line of a plain text file as title and the rest as body. Run `npm run build:node`, then `node scripts/devlog.mjs draft.txt signed.json`. This offline command reads the owner's protected `~/.config/emberbyte/devlog-v1.key` (Ed25519 PKCS#8 DER). Review the plaintext output, then confirm Node & sync → Import in the public forum to publish. Never upload the private key. Independent forks should use their own keys, [editor](../shared/journal.ts) and forum scope.

## Offline post cards

Use [cards](../shared/card.ts) for one verified public v2 post. Encode its JSON in UTF-8 and unpadded base64url. Split it into at most 40 parts of 720 characters each. Each fragment has the form `#/carry/<record ID>/<index>.<count>/<data>`. Indexing starts at 1. Only the last part can be shorter. Append the fragment to an HTTPS entry point for ordinary cameras. History and clipboard may retain these plaintext links.

In-app scanners process the fragment without visiting the supplied host. Require a single ID and part count, accept identical duplicates and out-of-order parts, and reject conflicting data. Decode strictly and check the signature, ID, version and post kind before showing a preview. Only explicit confirmation admits the original signed entry to the normal queue. To carry a post onward use Share thread → Show offline post. Replies, reactions and local v1 records are excluded.

## Nearby sync v1

[Mesh](../shared/mesh.ts) uses ordered reliable bidirectional UTF-8 messages up to 24,576 bytes each. Both directions run concurrently. With explicit approval, share unmuted public records including pending and newly created entries. A second active connection can carry received entries onward. Closing drops the pairing state. Public keys, signatures and record IDs stay unchanged.

1. For LAN, use the single-exchange SDP procedure with prefix `EMBERBYTE-LIVE-1 `, no STUN/TURN servers and an ordered negotiated WebRTC channel named `emberbyte-mesh-1`, ID 1. Where local names fail, the user can explicitly provide their own private IPv4 for this invitation's host candidates. Both sides start with `["hello","emberbyte-main-v1"]`. Close on scope mismatch.
   The initial hello alone can include an optional third element, one recent verified kind 8078 proof of at most 2,048 serialized characters. Independently verify the publisher, signature, project, version and expiry. Ignore invalid or expired proofs. The developer log may keep a valid announcement and pass it on. This path never queues a post, downloads software or initiates installation.
2. Send `["offer",[IDs…]]` with at most 16 distinct IDs. Reply with `["need",[missing IDs…]]`, a subset of that page. An empty list advances to the next page. Recheck eligibility at send time.
3. Send `["item",entry]` in order, one outstanding per direction. Check the original signature, ID, public scope, size and admission limits before persisting and responding with `["saved",ID]`. Withdraw using `["skip",ID]` and `["skipped",ID]`. On rate limiting reply `["retry",[ID,seconds]]`, 1–300 seconds, and requeue the remainder. Invalid frames or 120 seconds without expected progress close the link.
4. On manual refresh send `["refresh","emberbyte-main-v1"]` to reconcile again in both directions at most once every three seconds. Receipts refer only to the direct neighbor. They never clear public relay work. Deduplicate by ID and reconcile again on reconnection. Older clients retain single transfers and file exchange from section 6. An independent browser needs no desktop API. Closing or suspending the tab may terminate connections.

## Mobile Bluetooth transport v1

After user opt-in, foreground apps alternate short discovery and advertising windows and stop on backgrounding. Broadcast the service UUID `6b1a2f50-9c2d-4d97-8f52-39ce6c00b750` only. Omit user names, keys, IPs, posts and device names. Change the first UUID group to `6b1a2f51` for central writes with response and to `6b1a2f52` for notifications. Serve one peer per link. The central writes after subscribing. The peripheral waits for that first write to send notifications. Start a new session on reconnection.

[BluetoothFrames](../shared/ble.ts) transports the ordered UTF-8 messages above. Prefix each message with a two-byte unsigned big-endian length, 1–24,576. Each GATT packet starts with an independent per-direction sequence byte starting at zero and wrapping modulo 256. Reset on reconnect. Packet length including sequence is 2–180 bytes, minimum 4 for the first packet. Negotiate the actual transmit limit per direction. Include the length and at least one message byte in the first packet. Send one packet at a time and advance on completion. Fail closed on gaps, reordering, overrun and invalid UTF-8. Limit buffering to 128 KiB and packet acknowledgment time to 15 seconds.

Apart from the optional verified release above, only public v2 records with valid signatures are admitted. Neighbors need no real-world identity and message content is public. Enabling proximity sync lets others read and forward queued posts. Discovery signals, device addresses and receipts cannot establish authorship.
