# Notifications

Applets tell the person things through the `notify` domain (NAP-NOTIFY). The shell tells them things too: an applet was stopped, a request could not be taken, the firewall could not keep its answers. kernl sends all of these down one path, and the person decides where each one shows ([D-081](../decisions.md#d-081)).

## One path, two halves

The **kernel** keeps NAP-NOTIFY. It is part of the floor:

- **Attribution.** The kernel names the applet a notification came from, using the window's verified summary. An applet cannot claim to be another applet, or kernl.
- **Bounds.** Titles, bodies and actions are bounded and copied.
- **Cleanup.** A window's notifications are withdrawn when it closes or is revoked, as NAP-NOTIFY requires.

Everything after that goes to a **notification sink**. At most one module may provide the sink. kernl's own is `notificationsModule`, in `@kernlize/modules/notifications` and in kernl's preset. A shell without it draws every notification through `KernlHost.notify`, as it did before.

kernl's own notices take the same path. Each has a **kind** its owner declared:

| Owner | How it declares kinds | How it raises a notice |
| --- | --- | --- |
| The kernel | `KERNEL_NOTICE_KINDS` | internally |
| A module | `KernlModule.notices`, each id `<module id>.*` | `context.notify({ kind, title })` |
| The host | `KernelOptions.notices`, each id `shell.*` | `kernl.notify({ kind, title })` |
| An applet | its channels (`notify.channel.register`), or `default` | `notify.send` |

An undeclared kind is refused. The same is true of a kind outside its owner's name. A notice raised before the sink is attached is held until it is.

## Quiet by default

The `notify` grant allows quiet delivery. A notification goes to the **list** behind the bell, and normal and higher priority also **pop up**. It never goes **outside kernl** until the person allows that applet. An applet's channel cannot make itself louder than this. Developer kinds start off.

The person's choices are kept per identity, and the browser's own choices per browser:

- per applet: a switch, and per kind, list, pop-up and outside;
- do not disturb, and whether urgent breaks through it;
- how the list is grouped, and whether repeats fold;
- whether the list opens as a dropdown or a drawer.

The policy is a pipeline that only narrows. The person's standing choice is the only thing that refuses a notification: the applet answers `permission denied`. After that, stages only narrow where a notification shows, never whether it is accepted:

- do not disturb;
- the window the person is in;
- the browser's permission;
- whether the page is in view.

Outside kernl is used only while the page is hidden. A host can add stages of its own. Each is clipped to what it was given, so it can never widen past the person's choices.

## Asking

An applet may ask for permission. The kernel puts a `notify.permission` ask to the person ([Asks](./asks.md)):

| Answer | Effect |
| --- | --- |
| **Allow** | Adds outside kernl for that exact code. |
| **Never** | Mutes the applet across versions. |
| **Not now**, or no answer | Keeps it quiet for the visit. |

The question is withdrawn at the firewall's deadline.

Asking the browser is separate. It only happens from the person's click, on the banner at the top of the list or in Settings.

## What is kept

Nothing a notification says is written to storage. The list lives in memory. Outside kernl, a sealed applet's text (one that reads messages, [D-046](../decisions.md#d-046)) is hidden unless the person chooses to show it.

## Interactions

The applet hears `notify.clicked` and `notify.action` when the person opens a notification or chooses an action, and its window is brought forward. It hears `notify.dismissed` only when the item leaves the list. kehto forgets a notification once that is sent, so a pop-up that times out says nothing.
