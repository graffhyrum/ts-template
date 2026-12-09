# Deep Modules

Copy-me package layout:

```text
src/packages/<name>/
  index.ts        # entry point
  client.ts       # optional additional entry point
  lib/            # implementation
  tests/          # tests and private fixtures
```

Import only through a package's entry points (its root files); anything in a subfolder is private. Run `bun run lint:boundaries` to check the rules.

**Entry-point boundary:** App code and other packages may import a package's root files, but never its internals in subfolders.

**Intra-package freedom:** Files within a package may import one another freely; package internals should not be exposed through giant barrel files. Prefer several small root entry points over re-exporting a whole subtree through one index.

**Tests through entry points:** Package tests should exercise behavior through package entry points; they may use their own `tests/` fixtures, but may not import implementation internals. Other code may not import a package's tests or fixtures.

**No cycles:** Dependencies must not form circular import chains.
