---
"@kernlize/kernel": minor
"@kernlize/modules": minor
"@kernlize/preset": minor
"@kernlize/ui-model": minor
"@kernlize/applet-samples": minor
---

Notifications (D-080). The kernel keeps NAP-NOTIFY, attributes every notification to its window's verified applet, and hands it to one `NotificationSink`, falling back to `KernlHost.notify` when no module provides one. Kernel parts, modules (`KernlModule.notices`, `context.notify`) and hosts (`KernelOptions.notices`, `kernl.notify`) raise notices of declared kinds through the same path. A new ask kind, `notify.permission`, answers an applet's permission request.

`notificationsModule` in `@kernlize/modules/notifications` (and in kernl's preset) fills the sink. It keeps the list in memory, shows pop-ups, badges and system notifications, groups the list, and keeps the person's choices per identity and per browser. It is quiet by default. Its parts are exported for hosts that compose their own. `@kernlize/ui-model` adds `createNotificationCenter` and `createNotificationSettings`. The sample applets add "Remind me in 3 seconds", "Ask to notify" and "Count one more".

Breaking: `createKernlIntents` now requires `notify` for a request a handler could not take.
