# sigport, packed

The sigport signer (`apps/web/src/shell/signers/sigport.ts`, D-087) runs on
[sigport](https://sigport.dev)'s `@sigport/core`, and on `@sigport/apps` for its
lists of extensions and signer apps. Neither is on npm yet
(sigport/sigport#16), so both are kept here as the tarballs `pnpm pack` makes.
`apps/web/package.json` names `@sigport/core` with `file:`, and
`pnpm-workspace.yaml` overrides `@sigport/apps`, because `@sigport/core` asks
npm for it by name.

Packed from [sigport/sigport](https://github.com/sigport/sigport) at
`ce811b72e5e504a0040a8c11babfdebf16e31613`:

```sh
git clone https://github.com/sigport/sigport && cd sigport
git checkout ce811b72e5e504a0040a8c11babfdebf16e31613
pnpm install --frozen-lockfile
pnpm --filter @sigport/apps --filter @sigport/core build
(cd packages/apps && pnpm pack --pack-destination <here>)
(cd packages/core && pnpm pack --pack-destination <here>)
```

| File | sha256 |
|---|---|
| `sigport-apps-1.0.0.tgz` | `0664897cf64fbbd043357b4265ddda6050adbb9c9b2c2d3875f423dbc99495a6` |
| `sigport-core-0.1.0.tgz` | `55efe20d705c54616fe879ae57d8772ff0d598cb47c96563d9de68c8ad3dfba7` |

Once they are published, name the versions in `apps/web/package.json`, drop
the override, and delete this folder.
