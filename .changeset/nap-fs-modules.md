---
"@kernlize/modules": minor
"@kernlize/preset": minor
---

The `fs` domain (NAP-FS): `fsModule` from `@kernlize/modules/fs` lets an applet ask the person to pick a file, files, a folder or a place to save, and read or write what they picked in place under `/picked`. That works in any browser, with nothing switched on. Shared files are an extra the person can switch on where the browser has an origin-private file system: one `/files` root that every applet with the domain sees, and that a picker can answer from too. kernl's preset loads the module, and its api is `kernl.fs` (D-090).
