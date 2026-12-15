<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Cursor Cloud specific instructions

Single Next.js 16 app (App Router), package manager is **npm** (`package-lock.json`). Standard commands live in `README.md` / `package.json` scripts: `npm run dev` (dashboard on port 3000 at `/`), `npm run lint`, `npm run test` (Vitest), `npm run build`.

Non-obvious notes for future agents:
- The dev server is the only service needed. The app's `src/app/api/*` BFF routes proxy to **public** external APIs (Coinbase for the live BTC price/candles, Kalshi for live BTC markets/pricing). No API keys/secrets are required for the core dashboard, but live UI use needs outbound internet to `api.exchange.coinbase.com` and `external-api.kalshi.com`.
- `npm run lint`, `npm run test`, and `npm run build` need **no** network — all external calls are mocked in the test suite.
- The many `scripts/research/*`, `scripts/import/*`, etc. `tsx` CLIs are offline research/backtesting tools that read/write `data/`; they are not part of the running app and are not needed to run or test the dashboard.
- Install the local worktree pre-commit guard with `npm run worktree:install-hooks` on multi-worktree machines. Cloud VMs may lack the hook — still do not share one absolute checkout across concurrent agents.

## Concurrent agents (mandatory)

Linked worktrees isolate checkouts; they do **not** stop two agents from sharing one absolute directory or switching each other’s branches. See `docs/worktree-isolation.md` and `.cursor/rules/worktree.mdc`.

Existing guards (kept): `worktree:assign`, `pre-commit-worktree-guard.sh`.

Added fail-closed controls: `worktree:bootstrap`, `worktree:own`, `worktree:preflight`, `worktree:private-layout`.

```bash
export KALSHI_AGENT_ID=<unique>   # set BEFORE bootstrap so ownership matches preflight
npm run worktree:bootstrap -- --slug <unique> --branch feature/<branch> --start-point origin/<base>
cd <dedicated-path>               # must equal Cursor agent root
# Ownership already acquired for $KALSHI_AGENT_ID — do not re-acquire under a different id.
npm run worktree:preflight -- --expect-root "$PWD" --expect-branch feature/<branch> --require-owner
```

**Never** `git stash` across concurrent agents (stash is shared via `git-common-dir`). **Never** auto-checkout “my branch” after a preflight failure in a foreign tree. Write research outputs to `data/local-private-out/`, not a shared `LATEST` pointer. Shared `data/local-private` is RO **by convention** only.
