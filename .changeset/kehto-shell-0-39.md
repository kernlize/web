---
"@kernlize/kernel": minor
"@kernlize/core": minor
---

Upgrade to `@kehto/shell` 0.39.0. Hosts must put `KERNL_FRAME_POLICY_META` in the page head before creating any iframe and pass the attached `HTMLIFrameElement` to `mount`. `FrameLike` now names that element. Without the policy, the kernel removes the frame and refuses the mount with `denied:frame-policy`.

The applet prelude locks native WebRTC before handoff. The bridge revokes an applet that holds a child frame. Remove `dns-prefetch`, `preconnect` and `prerender` links from applets before signing them, as planning now refuses them with `denied:resource-hint`.
