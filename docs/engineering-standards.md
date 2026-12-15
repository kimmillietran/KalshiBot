# Engineering standards

Permanent guidance for all contributors and coding agents. Editor rule mirrors may exist
under `.cursor/rules/`; those are conveniences — this document is the human-readable source.

## Architecture principles

KalshiBot uses a **feature-module (vertical slice)** product architecture plus a large
offline research tree:

- **`src/app/`** — Thin routing / BFF only. No business logic.
- **`src/features/`** — Product capabilities (`components`, `hooks`, `api`, `types`, barrel).
- **`src/components/`** — Shared presentational UI.
- **`src/lib/`** — Infrastructure, design system, and `src/lib/data/research/*` studies.
- **`scripts/`** — Offline CLIs (research, import, capture, git guards).

### Rules of thumb

1. Analyze which module owns the change before building.
2. Reuse and extend before creating parallel pipelines.
3. Keep pages thin — compose features.
4. Cross-feature imports via `index.ts` barrels.
5. Design system first (`src/lib/design-system/`, `src/styles/tokens.css`).

See [architecture.md](architecture.md) for research-runtime and data-flow detail.

## Testing

| Layer | Expectation |
| --- | --- |
| Pure utilities | Unit tests with edge cases |
| Hooks | Tests when behavior is non-trivial |
| Shared components | Smoke tests |
| API routes | Success and failure paths |
| Bug fixes | Regression test |
| Research modules | Focused unit tests beside source |

Stack: Vitest, React Testing Library, jsdom, `@testing-library/jest-dom`.

Practical tests only — no large brittle snapshots; no raw Tailwind string asserts outside
design-system exports.

## Definition of done

```bash
npm run lint
npm run build
npm run test
```

Plus: no secrets/private datasets in git; docs/commands verified; scope limited to the
requested milestone.

## Roadmap discipline

Implement only what was asked. Stubs/TODOs are fine for later milestones; full early
implementation is not. Auth, DB, AI providers, live order routing, and notifications stay
out unless explicitly requested.

Research stop decisions in [research/STATUS.md](research/STATUS.md) override curiosity.
