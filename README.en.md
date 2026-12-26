<p align="center">
  <img src="assets/emberbyte.png" width="88" height="88" alt="Emberbyte">
</p>

# A single spark can start a prairie fire

[简体中文](README.md) · **English**

We started **Emberbyte** to resist censorship through network firewalls and the arbitrary removal of posts. **We stand against injustice, monopolies over information, and dictatorship.**

When someone writes about an injustice they experienced, others may reply with eyewitness accounts, questions, or corrections. Deleting one post can erase that entire conversation. We believe no platform or government should have the sole power to decide who can speak and what stays on the public record.

That’s why we’re designing a decentralized forum run by its community. Readers can join discussions from a browser. People who want to share storage and bandwidth can use their home computers to keep and relay copies of posts. Our goal is for communities to preserve those records and keep talking even if the original site is blocked or shut down.

> **Project status**　You can run an offline demo that passes a post and a reply between three simulated devices. Cross-device sync, the forum client, and the node software are still in design.

## How does a post reach someone offline?

Saturday’s book swap just moved to the ground floor. Xiaohe posts the change at the entrance, but the community computer inside has lost its internet connection. As Shu walks past the entrance, his phone picks up the notice. Inside, it passes the notice to the computer. A reader there leaves a reply, which Shu’s phone can carry back on the way out.

![Step 5 of the offline demo. All three devices have the notice, but only the community computer has the reply.](docs/relay.en.png)

This is **store, carry, and forward**. Xiaohe’s phone and the community computer never have to be online at the same time. A discussion can travel as long as someone keeps a copy and later encounters another node willing to sync.

## Set up and run the demo

All you need is a modern browser. Once you have the files, the demo works offline without an account, dependencies, or a local server.

1. [Download the ZIP](https://github.com/EmberbyteLabs/Emberbyte/archive/refs/heads/main.zip) and extract it.
2. Double-click [`docs/demo.html`](docs/demo.html) in the extracted folder. Opening the file on GitHub shows its source code.
3. Select **English**, then follow the prompts to publish the notice, sync devices, and bring the reply back.

If you prefer Git, clone the repository and open the same file in your browser.

```sh
git clone https://github.com/EmberbyteLabs/Emberbyte.git
cd Emberbyte
```

## Try the round trip

| Action | What to look for |
| --- | --- |
| Publish the notice on A | Only A has the post. |
| Sync A ↔ B, then B ↔ C | C receives the notice even though A and C never connect directly. |
| Reply on C | Only C has the reply so far. |
| Sync B ↔ C, then A ↔ B | A receives the reply. All three devices now hold the full discussion. |
| Sync either pair again | The devices add zero records. The reply still appears only once. |

The demo keeps a separate set of records for each device in the current page’s memory. It uses no network, Bluetooth, or location services. Refresh the page to clear all records.

## What we want to build

| How to participate | Design goal |
| --- | --- |
| Browser | Open a link or scan a QR code to read, post, and reply. Read cached threads offline and fill in missing records after reconnecting. |
| Home node | Host selected communities on a desktop, spare computer, or NAS. Choose how much storage and bandwidth to contribute and how long to keep posts. |
| Mobile node | Opt in to exchange records with nearby devices over Bluetooth or a local network where the operating system allows it. A locked phone or a brief encounter may prevent a sync from finishing. |

**Each device ranks posts locally.** We plan to weigh distinct participants, replies, and post age. During a short encounter, devices would prioritize popular threads and reserve some bandwidth for new posts. Disconnected communities may see different rankings. When they reconnect, devices merge records and remove duplicates before ranking posts again.

**Authors sign and readers verify.** We plan to have authors sign each post and revision so readers’ clients can detect changes before displaying them. Signatures cannot force a node to forward a post or prove that a claim is true. Anyone can copy public posts, so keep private information out of them.

**Multiple nodes can distribute updates.** We plan to have several maintainers sign a release manifest. Clients will check the signatures, file hashes, and version. The first visit still requires a trusted web entry point because whoever serves the page can also replace its verification code.

## Help test the idea

Our first real-world test is simple. **If the original author’s device goes offline, can two other devices exchange a stored post and a new reply, then bring all three copies into agreement when the author reconnects?**

Share a scenario in [Issues](https://github.com/EmberbyteLabs/Emberbyte/issues). Include the devices, network conditions, sequence of actions, and when you expect each message to arrive. Use fictional examples and leave out personal details and real conversations.
