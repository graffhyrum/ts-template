# ts-template

`ts-template` is a private TypeScript project in this workspace. `package.json` sets `"packageManager": "bun@1.4.5"` and `"private": true`. You run the sample here after `bun install` at the repository root.

The dev dependencies `@graff/rule-validator`, `@stepdown/analyzer`, `@graffhyrum/crap4ts`, and `mutate4ts` use `workspace:*`. Those specifiers resolve inside this workspace. A directory copied out of the workspace still has them. From the repository root, `bun scripts/export-template.ts` copies the committed template into an empty directory and replaces each `workspace:` specifier from a JSON map. It refuses a specifier the map does not name. The export steps are in [Migration notes](../../docs/MIGRATION.md).

## Run the sample

You need [Bun](https://bun.sh) 1.4.5. From this directory, after `bun install` at the repository root, start the sample:

```bash
bun run start
```

`bun run start` is `bun src/index.ts`. It prints `Todo app listening on http://localhost:` and the port. `config.ts` reads `PORT` with `@arkenv/core` and defaults that value to 3000. `NODE_ENV` defaults to `development`. The page served at `/` has the title `Multi-tenant Todo`.

`bun run dev` is `bun --watch src/index.ts`. `bun run build` writes `./dist` with `bun build`.

## Run the gate

```bash
bun run vet
bun run vet --quiet
```

`scripts/vet.ts` parallelizes independent checks and shows live step progress with elapsed time (in-place TTY updates, or append-only lines in non-TTY/CI environments). Pass `--quiet` or `-q` to preserve quiet mode (silent on pass, captured output on failure).

- **Concurrent phase**: `fmt`, `audit`, `typecheck`, `lint`, `stepdown`, and `test` run in parallel; `coverage-threshold` and `crap4ts` run in parallel as soon as `test` finishes.
- **Exclusive phase**: `mutate4ts` runs alone after all concurrent checks pass so in-place mutations to `src/store.ts` cannot race with other tools.

| Step               | Script                          |
| ------------------ | ------------------------------- |
| fmt                | `bun run fmt:check`             |
| audit              | `bun audit`                     |
| typecheck          | `bun run typecheck`             |
| lint               | `bun run lint`                  |
| stepdown           | `bun run stepdown`              |
| test               | `bun run test:coverage`         |
| coverage-threshold | `scripts/coverage-threshold.ts` |
| crap4ts            | `bun run crap4ts`               |
| mutate4ts          | `bun run mutate4ts`             |

`bun audit` needs network access. `bun run fmt` writes formatting. `bun run lint:fix` writes lint fixes. `fmt:check` is `bun fmt --no-script --check`. `typecheck` is `bun check`. `lint` is `bun lint --no-script`. Its `.oxlintrc.json` extends the local rule pack and sets `typeAware` and `denyWarnings` in `options`, so the custom rules run with the native oxlint rules. `test:coverage` is `scripts/coverage-threshold.ts`, which requires 100% function coverage and 100% line coverage for the files it gates.

The version of each workspace package is the `version` field in that package.

`bun install` runs `prepare`, which sets `git config core.hooksPath .githooks` when `.git` is present. `.githooks/pre-commit` checks staged files (format, `bun lint --no-script`, and `stepdown-rule`) and refuses a staged path that also has unstaged edits. `.githooks/pre-push` and `.githooks/pre-merge-commit` run `bun run vet`. `.cursor/hooks.json` runs `bun run vet --quiet` when an agent stops. This template has no pull request CI workflow. [`.github/workflows/publish.yml`](.github/workflows/publish.yml) is the `v*` release workflow: it runs vet, then `npm publish --provenance --access public`, then `gh release create`.

## Commands

| Command                 | Script                                                |
| ----------------------- | ----------------------------------------------------- |
| `bun run dev`           | `bun --watch src/index.ts`                            |
| `bun run build`         | `bun build src/index.ts --target bun --outdir ./dist` |
| `bun run start`         | `bun src/index.ts`                                    |
| `bun run test`          | `bun test`                                            |
| `bun run test:coverage` | `bun scripts/coverage-threshold.ts`                   |
| `bun run typecheck`     | `bun check`                                           |
| `bun run lint`          | `bun lint --no-script`                                |
| `bun run fmt`           | `bun fmt --no-script`                                 |
| `bun run vet`           | `bun scripts/vet.ts`                                  |

The same rules for agents are in [AGENTS.md](AGENTS.md).

## Changesets

`@changesets/cli` is a dev dependency. `bun changeset` runs that package's binary. It is not a script in `package.json`. `package.json` defines `version-packages` as `changeset version` and `release` as `changeset publish`. This package is private, so you can leave those commands unused.
