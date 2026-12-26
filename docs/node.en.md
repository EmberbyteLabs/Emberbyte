# Run a home node

[简体中文](node.zh.md) · [Back to README](../README.en.md) · [Protocol](../protocol/spec.en.md)

Every default installation joins `emberbyte-main-v1`. The server listens on loopback while the node connects to `relay.primal.net`, `relay.nostr.net` and `nos.lol`. No public IP or port forwarding is needed. Desktop browsers sync with their own node. Explicit HTTP peers can also receive all channels.

Nodes use [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md) with kind `8077` and tag `t=emberbyte-main-v1`. They page backwards from recent history and subscribe to live records. Authors sign with Ed25519. A disposable key signs only the transport envelope, with the same outer ID for retries. Inner IDs deduplicate records and relay echoes are not rebroadcast. Relays see the node’s IP and public content. Relay policies, pagination limits, partitions and storage capacity can all affect coverage.

Open **Node & sync**. An online relay has answered the subscription. Unconfirmed records are saved on the node and waiting for a positive receipt from any relay. Each outstanding copy is retried independently. A running node keeps syncing after you close the page. Stop the process to stop relay traffic.

## Standalone browser node

`npm run build` also generates `build/site/`. Publish its contents, including `.nojekyll`, on a trusted HTTPS static host. A subdirectory with a trailing slash works. Keep the repository and data directory outside the site. Preserve the file bytes, JavaScript MIME type and service worker scope. This host serves the client and its corresponding source. It needs no forum HTTP API and exposes no incoming node connections. The first visit requires trust in the site. Use a dedicated origin because scripts under the same origin can access its storage.

Open online once. Under **About Emberbyte**, wait for **Ready to open offline**. The device creates its own author key, keeps a local browser database and queue, and connects to the three relays directly. The host sees visitor IPs. Relays see the device’s IP and public records. Switching networks or shutting down the desktop leaves this device independent. Returning to the foreground resumes subscriptions. Locking the phone or quitting may suspend sync. Pausing closes the app’s relay connections here. A first visit requires access to the host. Afterwards you can read, write and share posts nearby while offline. Internet delivery needs at least one reachable relay.

[Browsers can evict data](https://webkit.org/blog/14403/updates-to-storage-policy/). Clearing data, private browsing, changing browsers or launching a separately stored Home Screen app may lose or isolate your identity and unsent work. Choose the entry point you intend to keep before posting. Published records remain available wherever other copies survive. Temporary LAN sessions are never auto-migrated. Standalone stores hold up to 20,000 records. Rate limits also apply to file imports and nearby exchange. Split large imports by thread.

## Configuration

Follow the [build instructions](../README.en.md) first. Configuration comes from the environment at startup. The program does not read `.env` automatically.

| Variable | Default | Purpose |
| --- | --- | --- |
| `EMBER_NETWORK` | `public` | Shared forum. Use `local` for 0.1 records, identities and queues at the original directory, key and origin. It disables public relays but still supports local-mode peers. |
| `EMBER_RELAYS` | Three relays above | Override with 1–8 comma-separated `wss://` URLs. Plain `ws://` is limited to numeric loopback addresses. Disjoint sets may need another sync path. |
| `EMBER_RELEASE_FILE` | Empty | Optional signed announcement JSON file to import at startup in public mode, including offline, for onward distribution. Unverified packages cannot be served. |
| `EMBER_HOST` | `127.0.0.1` | Listen address. Choose a specific interface for LAN access. |
| `PORT` | `4173` | Listen port. `0` requests a temporary port. |
| `EMBER_DATA` | `.emberbyte` | Private directory for public `public-v1.sqlite`, local `forum.sqlite`, write-ahead logs and keys. |
| `EMBER_KEY_FILE` | `<database path>.key` | A 32-byte binary storage key, generated for a new database. Prefer a separate protected directory. Its parent must exist. |
| `EMBER_LIMIT` | `20000` | Maximum records. Posts, individual replies, likes and unlikes each count. |
| `EMBER_PEERS` | Empty | Comma-separated HTTP or HTTPS origins with optional ports. |
| `EMBER_SYNC_MS` | `10000` | Milliseconds between peer rounds. Range 1000 to 3600000. |
| `EMBER_TLS_CERT` and `EMBER_TLS_KEY` | Empty | Paths to a PEM certificate chain and private key. Set both together. |

Run concurrent nodes with separate data directories. Keep databases, keys, TLS private keys and logs out of `public/`, `dist/`, the source manifest and version control. Check that `EMBER_KEY_FILE` does not point to an unrelated file.

## Camera invitations

The public forum shares the [standalone app](https://emberbytelabs.github.io/Emberbyte/) by default. The URL contains no session token. Self-hosted static clients share their own HTTPS directory. The following temporary mode needs the host computer to stay on.

The desktop launchers and `npm start` offer a sharing switch on the local page. Select **Invite → Temporary Wi-Fi sharing → Start Wi-Fi sharing**, or use `npm run share` to open a second listener on one private IPv4 address at the same port as loopback. Use a fixed port without public URLs, TLS or explicit HTTP peers. Public relays still work. If multiple adapters exist, set `EMBER_LAN_IP` to the private IPv4 address of your Wi-Fi adapter. This changes no firewall settings and creates no internet tunnel.

Each sharing session generates a new random link. Only the local page can turn sharing on or off. Stopping closes the LAN listener and leaves the local forum running. Joining sets an HttpOnly session cookie for this sharing session. Stopping sharing or restarting the node invalidates the previous link and session. Anyone on the same subnet with the link can join. HTTP cannot protect against interception or modification. Use this only for public discussions on a trusted network.

Select **Share this node instead** for the current HTTPS node’s origin. Set `EMBER_PUBLIC_URL=https://forum.example.org` to show the reverse proxy’s QR code on a local dashboard. Only root origins are supported. Ensure the address already routes to your node. Setting the variable does not create a public endpoint.

## Phones and other computers

If you have a trusted HTTPS endpoint, proxy the root of a dedicated domain to `127.0.0.1:4173`. Include both `/api/` and static assets. Preserve response headers, allow GET and JSON POST, and avoid caching the API, `sw.js` or HTML. Do not rewrite assets. The offline installation checks their content digests.

Alternatively, use a certificate matching the hostname and trusted by the devices. Replace these example addresses and paths with your own.

```sh
EMBER_HOST=192.168.1.20 PORT=8443 \
EMBER_TLS_CERT=/secure/certs/fullchain.pem \
EMBER_TLS_KEY=/secure/certs/privkey.pem \
npm start
```

Open the hostname that resolves to this computer, such as `https://forum.example.org:8443/`. Resolve certificate warnings before testing offline access. Limit access to trusted devices. The current API needs no login. Any connected client can read public records, submit signed records and consume storage. Do not expose this preview directly through public port forwarding.

Use HTTPS between nodes. Reserve HTTP for loopback or isolated experiments. Signatures protect signed fields. They cannot hide network addresses or prevent eavesdropping, lost data or denial of service. Direct connections can reveal network information to a peer. [WebRTC address privacy](https://www.w3.org/TR/webrtc/#revealing-ip-addresses)

## Backup and recovery

1. Press `Ctrl+C` and wait for the process to exit. Copy the entire `EMBER_DATA` directory, including any SQLite sidecar files. Back up an external key separately. Protect both backups and avoid sharing them together.
2. Restore the database and original key into an empty destination before starting with the original configuration. Losing the key makes the existing database unreadable. Startup will not create a replacement key for an existing database.
3. The storage key is separate from the author identity. Node backups do not include browser signing keys. Exports contain public records only. Uninstalling, clearing site data or changing browser or origin may prevent you from posting with the same identity.

Records are encrypted before storage and authenticated against the node ID and record ID. By default the key is beside the database. Someone copying both can decrypt it. Record IDs, order, counts and peer progress remain visible. Older plaintext development databases cannot be opened directly. Preserve the originals, start in a new directory and import verified copies.

## Updates and troubleshooting

- **Upgrade** by backing up and stopping the old node, then building trusted source in a new directory. Reuse the absolute data directory, key path and web origin. Reload when the app offers the update. Keep your only copy of the data separate from the new ZIP.
- **Offline access** requires an initial online visit. Check readiness in About, then check the origin, certificate, browser and site storage permissions. Avoid clearing site data as a routine fix.
- **Stalled synchronization** may reflect a pause, queued records or unreachable peers. Check **Node & sync**. Each batch carries at most 24 records. Until forwarded, new records stay on the device. A closed or suspended browser cannot keep relaying.
- **Node full** means the batch exceeding the limit was rolled back. Existing records remain readable. Check disk capacity, raise `EMBER_LIMIT` and restart if appropriate. Old posts are not automatically deleted.
- **Nearby pairing** needs both pages in the foreground on a reachable local network. Guest Wi-Fi can isolate devices and some browsers restrict local connections. Try public file transfer if needed.

A node’s `nodeId` identifies its sync cursor. Signatures distinguish local records (v1) from the shared forum `emberbyte-main-v1` (v2). Browser keys, aliases and queues are separate. Browsers, nodes and file imports reject mixed records. Keep the original data directory. Renaming a file cannot migrate signatures.

For read-only diagnostics, visit `/api/v1/info` and `/api/v1/events?after=0`. Cursors are specific to one node. Verify signatures on every record. IDs and counts alone do not prove integrity.

## Rate limits and retries

A connection source may make up to 90 submission requests per minute, with up to 100 new records including at most 36 posts and replies combined. Retransmitting a record ID does not count as a new record. Per-identity limits apply as well. Counters are in memory and reset on restart. Clients behind a reverse proxy may share one source quota. The node ignores client-supplied forwarding addresses.

Excess traffic receives HTTP 429 and `Retry-After`. The browser retains unacknowledged records. Batches can drain gradually without duplicating confirmed events. Multiple identities and independent network sources can still coordinate spam. These limits alone are insufficient for an open public deployment.

## Sharing software updates

Public nodes subscribe to NIP-01 kind `8078` separately from discussions. Only well-formed, unexpired stable releases signed by the built-in publisher key are considered. If one relay lacks the announcement, the original proof can cross through a node that has it. A node forwards the same proof to each relay at most once per day. Public relays carry metadata and signatures only. Nodes retain the highest verified version across restarts and reject downgrades and substitutions. Expiration depends on the system clock. Filtering, outages and incorrect clocks can delay discovery.

- **Share after installation** — When a valid announcement matches the installed version, the node rebuilds the ZIP using `sources.txt` and a fixed build manifest. It offers the copy only when its size and SHA-256 match the signed release. Modified installations may be unable to reproduce an official package. Forum traffic continues. Readers still need access to the node.
- **Peer transfer** — A node configured with `EMBER_PEERS` requests proofs and missing packages from peers that sync successfully. It caches verified bytes as `verified-release.zip` in its data directory and can serve downstream copies. Keep plain HTTP on trusted networks. The updater uses configured peer origins and ignores links in messages.
- **Manual download** — Open **About Emberbyte**. The browser checks the signature, size and SHA-256 again. When the node lacks a copy, the default desktop’s local operator can explicitly fetch one from GitHub. GitHub sees the node's IP. Downloading alone does not start installation. Back up and stop the old node, extract to a new directory and use your original public data directory. Stopping Wi-Fi sharing closes the QR download path.
- **Web app** — PWA assets still update through the web origin and Service Worker integrity checks. Phone users do not need to install the desktop ZIP. Independent package checks cannot authenticate the first page load or a substituted web app.
- **API** — `GET /api/v1/release` returns the signed proof. `GET /api/v1/release/<sha256>.zip` serves a verified copy under a current proof and returns 404 when absent. The LAN API still requires an invitation and room header.

## Automatic updates

**Off by default, for public nodes only.** Version 0.2.0 can show an update notice. Install 0.5.0 manually when upgrading from 0.2.0. Automatic updates are supported starting with 0.3.0. Stop the previous node, [back up the entire data directory and any external key](#backup-and-recovery), verify the package and extract it to a new folder. Reuse the original configuration, especially the absolute `EMBER_DATA` path, external key path and browser origin including the port. Never let two nodes operate on one database concurrently.

1. Use a desktop launcher, `npm start` or `npm run share`. On the loopback page, choose **Avatar → About Emberbyte → Automatic node updates** and confirm once. Turn it off any time. Consent belongs to that data directory. Phones, LAN visitors and forwarded requests cannot use this switch.
2. For TLS, proxy deployments, explicit peers or headless nodes, use the commands below on the node itself. Set the same `EMBER_DATA` for each command as for startup. Build first when using source. Running `build/node/main.js` directly bypasses the updater.
3. A running node prefers verified local copies and gives configured peers about 15 seconds before it may use official GitHub Releases. GitHub may see the node IP. Failed downloads are retried. With automatic updates off, notices, peer caching and manual downloads still work.
4. The launcher independently checks the publisher, expiration, version, size, SHA-256 and ZIP paths. It tests a temporary node on loopback without connecting to relays. Only after that passes does it drain the old node, snapshot public SQLite files and check identity, record progress and the original port. Expect a brief restart. Reissue temporary Wi-Fi invitations and reload the web interface. The long-term HTTPS address is unaffected.

```sh
npm run updates -- status
npm run updates -- enable
npm run updates -- disable
```

**Rollback window**　A failed trial leaves the original process running. A failed start before writes are enabled restores the snapshot and previous program. If the new process exits during the first four seconds after activation, only the program rolls back, preserving new records. A failed version is skipped until a higher version arrives. Later crashes, incompatible schema changes, damaged storage or malicious signed code may need manual recovery. Maintain independent backups and allow extra disk space.

Keep the original installation and launcher. Packages and state live in `EMBER_DATA/updates/`. On subsequent starts the same launcher rechecks and loads the installed program. Disabling automatic updates keeps the currently installed version. The feature does not configure OS startup, upgrade Node.js or install software on other devices. For custom builds leave automatic updates off and use your own signing key and distribution channel. Run `npm run bundle` and `npm run test:upgrade` in the source tree for an isolated rehearsal.

## Verify a release

Place the matching `Emberbyte-VERSION.zip` and `Emberbyte-VERSION.json` from the release in `release/` under a trusted copy of that version’s source. Run `npm ci`, `npm run build:node` and `npm run release:verify` to check the version, expiry, publisher signature, size and SHA-256. Check the [publisher key](../shared/release.ts) through an independent trusted channel. Modified software could substitute its own key on first use.

## Maintainers

Build with `npm run bundle`, then run `npm run release:sign -- /path/to/private-key`. Keep the private key outside the repository. Signing neither uploads files nor overwrites an existing announcement. Proofs last 180 days. A renewal must retain the same version and archive digest. Back up the key offline. The current model uses a single publisher key without threshold signing or automatic key rotation.

After release, use `npm run release:check` for a read-only relay check. Only for a deliberate public release, run `npm run release:announce -- <announcement-id>` using the final field from `npm run release:verify`. The tool submits the same signed announcement to relays missing it and reads back with a new connection. Keep test traffic off public relays. Run `npm run test:package -- --signed` to verify reproduction and delivery between clean installations on an isolated relay.

When adding source files or build inputs, list them in [sources.txt](../sources.txt), review for personal information and run `npm run bundle`. Live nodes serve the build’s source at `/emberbyte-source.zip`, and notices at `/license.txt` and `/THIRD_PARTY.md`. Modified deployments should offer their own corresponding source. The archive cannot authenticate a first visit to an untrusted site.

## Finding earlier posts

Open Menu → Local archive in the public forum. Only the loopback desktop owner can read pages from the separate `forum.sqlite` and its original `forum.sqlite.key` in the same data directory. For a custom key, export JSON from the original local forum and preview the file in Local archive. A standalone phone can preview that file offline. Protect plaintext exports. Closing the preview discards it. No records enter the forum, outbox or relays. My posts only lists posts from the current author's key.

`POST /api/v1/archive?after=0` is an owner-only preview endpoint. It uses the same loopback, origin and header checks as the sharing controls. The response contains verified v1 events, cursor and more. LAN visitors cannot use it.

## Nearby-only operation

Start this version with `npm start -- --offline` or `EMBER_OFFLINE=1`. The desktop keeps the public database, authors and pending deliveries. It starts no relay connections or automatic upgrades. Use temporary LAN invitations or explicitly set `EMBER_PEERS` to loopback and private IPv4 origins only. Peers may forward these public posts. A normal restart resumes queued deliveries. Use local-v1 to isolate content.

Run `node scripts/build-device.mjs --offline` after building for a relay-free `build/offline/` with same-origin connections only. Use trusted HTTPS or loopback. In the ordinary standalone app, pause sync in Node & sync and explicitly exchange records with Nearby exchange. A paused device stays paused after switching back to a standard site.

## Before going offline

Wait for Offline ready on the standalone home screen. The app checks each offline asset against its SHA-256. Reconnecting can repair missing assets automatically from the original host. Pausing sync or using the nearby-only build disables automatic repair. For manual recovery use Check offline files → Repair offline files with the original host reachable. Request persistent storage if supported. Keep using the same entry point and avoid clearing site data. Offline reading covers the records already saved or received from other devices.
