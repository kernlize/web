---
'@kernlize/modules': patch
---

Read the `icon` tag on legacy manifests. kehto fills `icon` only for current manifests, so applets published by the legacy toolchain were listed with the first letter of their title instead of their logo. The store now reads the same NIP-5D icon declaration from the event, keeping the spec's rules: at most one declaration, a lowercase-hex sha256, and a supported image MIME type.
