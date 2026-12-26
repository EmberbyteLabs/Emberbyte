# How a post crosses nodes

One successful sequence. A relay can forward before it acknowledges. Relays acknowledge independently. Local acceptance alone tells the browser nothing about remote delivery.

```mermaid
sequenceDiagram
    participant Author as Author
    participant Origin as Local node
    participant Relay as Open relay
    participant Peer as Remote node
    participant Reader as Reader
    Peer->>Relay: REQ kind 8077
    Relay-->>Peer: EOSE end of history
    Author->>Origin: GET info
    Note over Author: Sign on device
    Author->>Origin: POST events
    Note over Origin: Verify, dedupe, limit<br/>Commit with outbox
    Origin-->>Author: 200 saved locally
    Origin->>Relay: EVENT signed wrapper
    Relay-->>Origin: OK for outer ID
    Relay-->>Peer: EVENT same wrapper
    Note over Peer: Verify both layers<br/>Dedupe by inner ID
    Reader->>Peer: GET events?after=N
    Peer-->>Reader: Events, cursor, more
    Note over Reader: Verify, save cursor<br/>Merge and rank
```

[Mermaid](./forum-sync-en.mmd) · [PNG](./forum-sync-en.png)
