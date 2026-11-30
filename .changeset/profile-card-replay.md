---
"@kernlize/modules": patch
---

`profiles.card$(pubkey)` replays the current card to a watcher that subscribes while the previous watcher's lookup is still kept alive, instead of staying silent until the profile changes. Signing the same identity back in within the keep-alive window no longer leaves the shell without a session.
