---
"@kernlize/kernel": patch
"@kernlize/modules": patch
---

Pass the selected intent contract and source window to the host opener. The web shell uses them to review grants for a verified handler before delivering a request when the handler was installed but never granted permission to receive it.
