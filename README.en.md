<p align="center">
  <img src="docs/landscape.png" width="580" alt="A pine forest, a tent and a campfire at sunset">
</p>

<h1 align="center">A single spark can start a prairie fire</h1>

<p align="center"><strong>Emberbyte</strong> · A forum anyone can host</p>

<p align="center">
  <a href="README.md">中文</a> · <a href="https://github.com/EmberbyteLabs/Emberbyte/releases/latest">Download</a> · <a href="#scan-to-join">Scan to join</a> · <a href="#quick-start">Install</a> · <a href="docs/node.en.md">Host a node</a> · <a href="protocol/README.en.md">Develop</a>
</p>

Someone writes about an injustice they experienced. Others reply with eyewitness accounts, questions and corrections. Removing one post can erase the whole conversation.

We built Emberbyte to resist censorship through network firewalls and the arbitrary removal of posts. **We stand against injustice, monopolies over information and dictatorship.** No platform or government should have the sole power to decide who can speak and what stays on the public record.

Emberbyte is a decentralized forum run by its community. You can post from your phone, save a copy on a home computer or exchange posts with someone nearby. If the original site goes offline, anyone with a copy can keep the conversation going.

**One scan joins the shared public forum.** Each device saves its own identity and posts and syncs while open. Scroll to read more. Pull down or tap Refresh to check for new posts. Three independent public relays help online, and nearby devices can exchange records offline. Earlier local records remain separate.

<details>
<summary>Preview the forum on mobile and desktop</summary>

<p align="center">
  <img src="docs/mobile.en.png" width="22%" alt="Popular discussions on mobile">
  <img src="docs/forum.en.png" width="73%" alt="The desktop feed and invitation button">
</p>

The screenshots show fictional posts. Your feed depends on which records have reached your node.

</details>

## Scan to join

<p align="center">
  <a href="https://emberbytelabs.github.io/Emberbyte/"><img src="docs/join.png" width="222" alt="Scan with your phone to join the Emberbyte public forum"></a><br>
  <strong><a href="https://emberbytelabs.github.io/Emberbyte/">Open the public forum</a></strong>
</p>

Use your phone camera or follow the link above. **Your phone is a node. The computer can be off.** Connect to the Internet for the first visit. No email or password is required. If you want a Home Screen app, [install it](#install-on-a-phone) before posting.

1. Your computer and phone create separate identities. Open **My identity** from the avatar menu to compare public keys or choose distinct names.
2. Tap **+ Post**. Another device on the public forum can read the synchronized thread, reply and like it. **Invite** shares the long-term address. Each discussion also has its own link.
3. Wait for **Offline ready** on the feed. You can now read and write offline. Locking the phone or switching apps may pause sync. Returning to the app with a reachable relay resumes delivery.

> [!IMPORTANT]
> **Posts, replies and likes are public and may be stored indefinitely.** GitHub Pages distributes the static app and sees visitor IPs. Relays see each connecting device’s IP. The QR code contains only a URL. First use and web updates require trust in the host. Temporary LAN identities, drafts and queued actions do not migrate automatically.

<details>
<summary>Load a temporary copy from a nearby computer without Internet access</summary>

On a trusted shared Wi-Fi network or hotspot, [start a computer node](#quick-start). Select **Invite → Temporary Wi-Fi sharing → Start Wi-Fi sharing**. Local mode shows the switch directly. Keep the computer on while sharing. HTTP is unencrypted. Anyone on the subnet with the code can read and post. Public-mode posts can still reach the Internet. Stopping sharing or restarting the node expires the temporary code. Use the long-term link above to run independently.

</details>

## Quick start

**Run the package** — Download `Emberbyte-0.5.0.zip` from [Releases](https://github.com/EmberbyteLabs/Emberbyte/releases/latest), extract it to a writable folder and open `Start.command` on macOS or `Start.cmd` on Windows. On Linux, run `npm start` inside the folder. See [Verify a release](docs/node.en.md#verify-a-release).

Install [Node.js](https://nodejs.org/) 22.12 or later, preferably a supported LTS release. The first installation from source requires an internet connection.

```sh
git clone https://github.com/EmberbyteLabs/Emberbyte.git
cd Emberbyte
npm ci
npm run build
npm start
```

Open **[http://127.0.0.1:4173](http://127.0.0.1:4173/)**. Your browser creates a local signing identity without collecting a hardware serial number. Browsing leaves no public registration record. Open the avatar menu and select **English**.

The web server listens on loopback by default. The node makes outbound connections to public relays. They can see the node’s IP and may store posts and reactions. For nearby exchange use `npm start -- --offline`. A normal restart resumes delivery of queued public records. For a separate local trial, set `EMBER_NETWORK=local` before startup. To enable Wi-Fi sharing at startup, replace the last command with `npm run share`. Press `Ctrl+C` to stop the node.

<details>
<summary>Source ZIP and startup messages</summary>

- **GitHub source archive** · Extract the **Download ZIP** archive, open the project directory and run the commands above starting at `npm ci`.
- **Startup messages** · If you see an experimental SQLite or Ed25519 warning, wait for the startup address to appear.

</details>

<details>
<summary>Write a first post, search and read offline</summary>

1. Open the avatar menu and choose **Edit name**. Names can overlap. Select an author to compare the full public key.
2. Pick a channel and post. Sort by Hot or New, or search local posts, replies and authors. Bookmarks and mutes stay in this browser.
3. Pause synchronization under **Node & sync**, write a post and refresh. It should be pending. Resume synchronization and open the same address in another browser to see it there.
4. Once **About Emberbyte** says **Ready to open offline**, stop the node and refresh. You can keep reading and writing. Leave the page open when the node returns to send queued records.

</details>

## Install on a phone

Open the [standalone app](https://emberbytelabs.github.io/Emberbyte/) on your phone. No server setup is needed. You can also [host the static site yourself](docs/node.en.md#standalone-browser-node).

- **iPhone** · In Safari’s share menu, select **Add to Home Screen**.
- **Android** · In Chrome, choose **Install app** or **Add to Home screen**. [Installation guide](https://web.dev/learn/pwa/installation/)

Launch from the Home Screen once and check **About Emberbyte → Ready to open offline**. Keep using the same app. Some systems separate Home Screen and browser storage, so switching may create a second identity. Private browsing, clearing site data and storage eviction can lose your identity and unsent work.

## Exchange posts without the original site

Open the feed to receive updates. Scroll to read more. **Pull down at the top or tap Refresh** to check reachable relays and nearby peers. When fully isolated you can read saved discussions, write, reply and like. Sync resumes when a path is available.

| Situation | What to do |
| --- | --- |
| [Browser node](web/) | Scan the permanent code once. When you see **Offline ready**, the computer can switch off. Reopen with the same browser or installed Home Screen app. |
| [iPhone](apple/) or [Android](android/) app | The interface is built in. On your first pull to refresh, opt in and allow Bluetooth for automatic discovery while open. Disable it under **Node & sync**. Background and lock-screen operation are not guaranteed. |
| Two browsers with a shared Wi-Fi network or hotspot | Choose **Invite → Receive in person → Same Wi-Fi**. Exchange an invitation and a response once. Posts travel while the pages remain connected. After leaving, that local path may need a new exchange. |
| No shared Wi-Fi | Choose **Share thread → Show offline post**. The recipient chooses **Invite → Receive in person → Scan a post**. Confirm to store the signed post. Long posts can use several codes. Export a file for an entire discussion. |

Bluetooth and Same Wi-Fi share unmuted public records, including queued ones. Peers can save and forward them. Wi-Fi peers may see network addresses. Web browsers cannot reliably discover nearby Bluetooth peers automatically. Device capabilities, permission and router isolation affect connectivity.

<details>
<summary>Older clients, local archives and the developer log</summary>

- Versions 0.2.0 through 0.5.0 use the same v2 public records. Use **One-time exchange with older versions** with a compatible older browser. Including pending records is optional. **Node & sync → Export** includes muted and pending records. Plaintext exports contain no private keys and are limited to 5,000 records or 8 MiB. Only import material suitable for public distribution.
- The early local forum stays separate. Start the new desktop node with the original data directory and open **Menu → Local archive** for a read-only preview. A v1 export also works. Old posts are never automatically published. [Archive guide](docs/node.en.md#finding-earlier-posts)
- Choose **Channels → Developer log** or open the [developer log](https://emberbytelabs.github.io/Emberbyte/#/updates). Only announcements and articles verified by the pinned developer keys appear there. A matching nickname grants no access. [Signing workflow](protocol/spec.en.md#developer-log)

</details>

## Run your own nodes

Open **Node & sync** to see connected relays and unconfirmed deliveries. An unconfirmed record is saved on your node and waiting for a relay to accept it. Relays can refuse, throttle or discard records, or go offline. Views can differ. Nodes without a common reachable relay can still use explicit peers, nearby exchange and files.

The default forum is `emberbyte-main-v1`. Read 0.1 data with `EMBER_NETWORK=local npm start` at the original data directory and browser origin. Legacy identities, aliases and outgoing records stay separate. Legacy signatures cannot be imported directly into the public forum.

<details>
<summary>Try a three-node relay on one computer</summary>

To try three nodes on one computer, run each command from the project directory in a separate terminal. Each process has a separate database. These examples use macOS or Linux shell syntax.

```sh
# A
EMBER_NETWORK=local PORT=4173 EMBER_DATA=.emberbyte/a npm start

# B
EMBER_NETWORK=local PORT=4174 EMBER_DATA=.emberbyte/b EMBER_PEERS=http://127.0.0.1:4173 npm start

# C
EMBER_NETWORK=local PORT=4175 EMBER_DATA=.emberbyte/c EMBER_PEERS=http://127.0.0.1:4174 npm start
```

Post on A. Once [B](http://127.0.0.1:4174) has the post, stop A. Reply on [C](http://127.0.0.1:4175). Restart A once B has the reply. All three should converge. Each configured peer is contacted every ten seconds by default. Only one side needs to list the other. Across machines, substitute reachable addresses you trust.

</details>

[Node configuration, backups, upgrades and limits](docs/node.en.md) · [Public relay outage test](tests/browser/commons.spec.mjs) · [Three-node test](tests/browser/relay.spec.mjs) · [Early simulation](docs/demo.html) (download and open locally for an illustration)

## Pass on an update

Open **About Emberbyte** to see the version. When a signed announcement arrives, a computer with a complete official build can offer the same installer. Downloading and starting that copy lets another computer share it too. Configured peers can also transfer verified updates. The browser checks the file again before saving.

**Automatic computer node updates are off by default.** Users of 0.2.0 can install 0.5.0 manually. Nodes running 0.3.0 or later can opt into automatic updates. Choose **About Emberbyte → Automatic node updates** locally. A running node verifies and tests signed releases, and rolls back failed starts. It may contact GitHub. A brief restart expires temporary Wi-Fi invitations. The long-term code still works. Standalone devices get web updates from their host. Save drafts before reloading. [Back up first and check rollback limits](docs/node.en.md#automatic-updates).

[Update distribution, signing and installation](docs/node.en.md#sharing-software-updates)

## Spam controls

Each signing identity can submit up to **3 posts, 10 replies and 30 reactions** per minute. Repeating the same post or the same reply in a thread within two minutes is restricted, even with a different nickname or extra spaces. Nodes also check connection sources and use their own receipt times. Offline records stay queued during cooldown and reading continues.

## Trust and privacy

| Mechanism | What it does | Limits |
| --- | --- | --- |
| Signed records | The browser signs posts, replies, likes and unlikes with Ed25519. Nodes and readers validate them independently and deduplicate by SHA-256 content ID. | A signature cannot prove a statement true. Names can overlap and activities under one key can be linked. |
| HTTPS and loopback identity | IndexedDB holds a non-exportable signing key, records and the outbox. Older WebViews can seal a signing seed with a non-exportable key. The private key is never uploaded by the app. | Clearing site data loses the identity and unsent records. Another browser, origin or storage context may create another identity. A malicious web app can still request signatures. |
| Computer node storage | SQLite record bodies are encrypted with a separate AES-256-GCM node key. | IDs, counts and some metadata remain visible. Anyone with both the key and database can read the records. The public API and exports are readable. |
| Local ranking | Each device counts distinct likes once and distinct repliers twice, with time decay. | Repeated replies and self-interactions add no weight. A person can still create multiple identities. |
| Updates | Nodes and browsers verify the publisher signature, version, size and SHA-256. The service worker checks a complete set of web assets. | First use and web updates require a trusted origin. A single publisher controls the signing key. |

A node can refuse, hide or delete its own copies. Records already shared cannot be recalled across the network. The software cannot guarantee anonymity, delivery or permanent storage. Keep private information out of posts. This preview does not automatically bypass network blocks or provide comprehensive abuse controls for public deployment.

## Develop and test

[Web](web/), [iPhone](apple/) and [Android](android/) have separate build directories. They use the same [shared](shared/) signing, deduplication, rate limiting and nearby sync protocol. Desktop node code is in [node](node/). Bluetooth has been tested on two Android emulators. Physical and cross-platform radio testing is still needed.

Start with the [developer guide](protocol/README.en.md) to build an independent client. The [protocol](protocol/spec.en.md) covers signing, synchronization, relays, offline exchange and software updates. See the [OpenAPI contract](protocol/openapi.json) and [sequence diagram](figures/forum-sync-en.md). Run `node protocol/client.mjs` for offline signature checks. Use `npm run test:protocol` to test delivery between two disposable nodes and a loopback relay.

The app uses React, TypeScript, Vite, IndexedDB and a service worker. The node uses SQLite built into Node.js. Signing and merge logic live in [shared](shared). The node loads web assets at startup, so rebuild and restart after editing the app.

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run bundle
npm run test:package
npm run test:upgrade
```

From an extracted release ZIP, run `node scripts/build-device.mjs` to reproduce the static site in `build/site/` without installing dependencies.

`npm run bundle` creates a ZIP containing the runtime and source, plus a SHA-256 checksum, under `release/`. A checksum is useful for comparing copies when you have a trusted reference. Update [sources.txt](sources.txt) when adding build inputs, so downloads contain the corresponding source. Use fictional data when [reporting issues](https://github.com/EmberbyteLabs/Emberbyte/issues). Leave out keys, identifying information and real conversations.

## License

© 2026 EmberbyteLabs. Original software is distributed under [GNU AGPL version 3 only](LICENSE) (`AGPL-3.0-only`), without warranty. **About Emberbyte** links to the node’s corresponding source. When offering a modified version over a network, keep the corresponding source available to remote users. Dependencies retain their own licenses. See [NOTICE](NOTICE) and the generated `dist/THIRD_PARTY.md`. The software license grants no additional rights over users’ posts.
