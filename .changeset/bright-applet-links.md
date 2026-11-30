---
"@kernlize/kernel": minor
"@kernlize/core": minor
"@kernlize/modules": patch
"@kernlize/ui-model": patch
---

Open a named applet address from NAP-LINK inside the shell. The kernel refuses any `nostr:` link that names no named applet before the firewall asks, then puts the address to the person as `link.open-applet`; the host resolves and reviews the verified target before mounting it. A link's relay hints are cut to secure public relays and named in the lookup prompt. `KernlHost.openAppletLink` is gone and `createKernlServices` takes the ask channel and the source applet. The installed artifact hash is retained so a new version is not mistaken for one already reviewed.
