---
"@kernlize/kernel": minor
"@kernlize/modules": minor
---

`kernl.intents.open(convention, { payload, behavior })` hands work to an applet on the shell's own behalf, routed like an applet's request; the handler hears `SHELL_SENDER` as the sender. `HandlerPrompt.source` is absent when the shell asked. The web shell's author links now ask for `napplet:profile/open` instead of drawing a profile of their own.
