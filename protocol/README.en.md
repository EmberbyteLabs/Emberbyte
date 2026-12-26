# Develop with Emberbyte

[中文](README.md) · [Project](../README.en.md) · [License](../LICENSE)

Build your own reader, implement a node or check signatures offline. The default shared forum is `emberbyte-main-v1`. Browsers, desktop nodes and independent clients can all use the same public records. Each node keeps a replica. The inner record ID and author signature travel unchanged.

| Goal | Starting point |
| --- | --- |
| Build a reader or writer | [Protocol sections 1–3](spec.en.md) · [OpenAPI 3.1](openapi.json) · [JSON Schema](event.schema.json) |
| Implement a node or relay | [Sequence diagram](../figures/forum-sync-en.md) · [Peer replication and relays](spec.en.md#4-peer-replication-and-open-relays) · [Loopback relay](../tests/relay.mjs) |
| Add offline exchange, a mobile client or alternative ranking | [Merge and rank](spec.en.md#5-thread-merge-and-ranking) · [QR, files and WebRTC](spec.en.md#6-qr-entry-files-and-nearby-exchange) |
| Implement nearby sync and Bluetooth | [Reconciliation](spec.en.md#nearby-sync-v1) · [BLE packets](spec.en.md#mobile-bluetooth-transport-v1) · [iPhone](../apple/) · [Android](../android/) · [Web](../web/) |
| Distribute a custom build | [Software updates](spec.en.md#7-software-announcements-downloads-and-installation) · [Evolution](spec.en.md#8-compatibility-and-extensions) |

On a full node starting with 0.3.0, open **About Emberbyte → Protocol and developer tools** for `/openapi.json` and `/event.schema.json`. The same panel offers the protocol, tools and full implementation in the source ZIP. Check the origin before use.

## Start offline

Run from the repository root. The first command needs Node.js 22.12+ and just two files, `client.mjs` and `vectors.json`. It makes no network requests.

```sh
node protocol/client.mjs
```

Expect `Verified 4 records and rejected 7 invalid samples offline.` To compare bytes in another language, run `python3 protocol/verify.py` with Python 3.10+ and `cryptography` installed. Neither example imports application code. Optionally run `python3 protocol/check_schema.py` with `jsonschema` and `openapi-spec-validator` installed to check the contracts and fixtures.

For a full local exchange run these commands from source. The first downloads build dependencies.

```sh
npm ci
npm run test:protocol
```

The [interop test](../tests/protocol.test.mjs) starts two in-memory nodes and one loopback-only relay. An independent client posts and retries the same event. The second reads and replies, then the first reads the reply. The suite checks pagination, rate limits, false receipts and local isolation. No production data, release keys or public relays are used. **Keep fixtures, demonstrations and automated tests off the public forum.**

## Write a client

The [standalone example](client.mjs) uses only Node.js standard libraries. For a running public node, `node protocol/client.mjs http://127.0.0.1:4173` performs a read-only check. Substitute the node's port. The CLI prints verification counts and a cursor. It rejects legacy local forums, redirects and plain HTTP beyond loopback. Temporary Wi-Fi invitation sessions are outside this example.

Save this as an `.mjs` file at the repository root. It signs and verifies entirely in memory.

```js
import { newKey, signEvent, verifyEvent } from './protocol/client.mjs'

const key = newKey()
const post = signEvent(key, 'Reader', {
  kind: 'post', topic: 'tech', title: 'A question', body: 'How can I verify a record from another node?'
})
console.log(verifyEvent(post), post.id)
```

Once a user explicitly chooses to publish, import `connect` from the same module and call `const node = await connect(origin)` followed by `await node.send([post])`. A receipt with `added` equal to zero can mean the record already exists. Keep the original signed object for retries. Signing again with a new timestamp changes its ID. The sample key disappears on exit. Use protected persistent key storage in a real client.

```js
import { connect } from './protocol/client.mjs'

const node = await connect('http://127.0.0.1:4173')
let after = 0
for (;;) {
  const { events, cursor, more } = await node.page(after)
  // Dedupe by id. Save events and the cursor for this node.nodeId atomically.
  console.log(events.length, cursor)
  after = cursor
  if (!more) break
}
```

`page` verifies the entire page. Keep separate cursors for each node. On HTTP 429, the example error has `retryAfter` in seconds and `retryPrefix` as a possible smaller batch length. Remove that prefix only after a separate successful submission.

## Port to another language

Use `now` in [vectors.json](vectors.json) as the verification clock in milliseconds. Each `records[]` contains a complete event and `utf8Hex`, the exact bytes to sign. Compare bytes first, then the ID, then verify Ed25519. Cases cover Chinese, emoji, combining characters, line feeds, tabs, quotes and a backslash. Preserve signed text exactly.

The `reject` cases exercise a changed body, changed alias, extra field, wrong signature, padded ID, valid legacy record and a timestamp too far ahead of the test clock, in that order. The `envelope` wraps the first post. Use `demoRelease` only to check announcement structure and digest with the fixed clock. Its key is untrusted by production nodes and its sample bytes are not an installer. No private keys are included.

Original protocol documentation, reference software and tests in this repository use [AGPL-3.0-only](../LICENSE). Keep a corresponding source link for modified deployments. Distribute custom builds with separate software signing and update channels. Keep test announcements off the public forum.
