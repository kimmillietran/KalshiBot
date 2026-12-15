# Scripts

Offline and operator entrypoints. **Source of truth for command names is root
`package.json`** — verify before documenting or invoking.

| Prefix / area | Role |
| --- | --- |
| `scripts/research/` | Deterministic research CLIs (`npm run research:*`) |
| `scripts/import/` | Historical import / expansion helpers (`import:*` where wired) |
| `scripts/operator/` | Authenticated capture/operator launchers (`operator:*`) |
| `scripts/git/` | Worktree assignment / guards (`worktree:*`) |
| `scripts/github/` | PR auto-merge / LRM gate helpers (CI/trusted automation) |
| `scripts/lib/` | Shared CLI utilities (e.g. argv normalization) |

Dashboard runtime does **not** require these scripts. Many research commands need
local `data/` trees that are gitignored.

Grouped research examples (non-exhaustive):

```bash
npm run research:manual-trade-hybrid-pilot
npm run research:actual-manual-trade-path-char
npm run research:actual-manual-trade-exit-policy-compare
npm run research:actual-manual-trade-partial-profit-compare
npm run research:intrabar-timescale-path-char
npm run research:external-btc-delayed-repricing-pilot
npm run research:pipeline
npm run research:full
```

See [docs/development.md](../docs/development.md) and [docs/research/STATUS.md](../docs/research/STATUS.md).
