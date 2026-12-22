# CubeBench

A frontend-only benchmark for sequential AI decision making on a standard 3×3 Rubik's Cube. CubeBench provides the environment, memory, execution runner, persistence, metrics, and inspection UI. The solving decision is made by **SubQ Snap** through the SubQ Decisions API, or by an **LLM agent** through any OpenAI-compatible API when the LLM switch is on.

The application contains **no solver of its own**. There is no Kociemba, BFS/DFS/A*, IDA*, beam search, MCTS, OLL/PLL, inverse-scramble shortcut, heuristic ranking, fallback move, or automatic move correction. Every executed solving move is one validated action ID returned by the model.

## The single workflow

**Memory-Aware AI Successor Decision**

1. Serialize the authoritative cube state: 54 facelets, face grids, and physical cubies.
2. Generate all 18 legal successors from that same state. Nothing is scored or sorted.
3. Rebuild decision memory from committed decisions: visit counts, transitions, cycles, and repetition observations.
4. Send the state, every successor, and the memory to the active model. SubQ Snap returns exactly one of the 18 action IDs; SubQ Savant returns text that must parse to exactly one ID.
5. Validate the exact ID, apply that one move, and commit the decision, request, response, and memory tables in one IndexedDB transaction.

There is no strategy selector and no second solving mode.

## What the app guarantees

- An invalid, missing, or out-of-set choice fails the step. There is no fallback move.
- Stale responses are discarded by a session revision guard.
- The solver switch selects SubQ Snap (decision) or SubQ Savant (LLM). An unparseable or ambiguous LLM answer fails the run; there is no fallback move.
- One active inference per session, enforced with a Web Locks cross-tab lock and an in-process fallback.
- The original scramble is never sent to the model. The model sees the initial configuration and its own decisions.
- The SubQ API key is held in memory only. It is never written to IndexedDB, localStorage, sessionStorage, exports, logs, or a request body.
- A solved run is reported as a solved run. It is not presented as proof of general solving ability.

## Stack

React 19, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui primitives, cubing.js, Zustand, Dexie.js/IndexedDB, Zod, Lucide, Recharts, native Fetch, Vitest, Playwright, pnpm. No backend, serverless functions, database server, Docker, or monorepo.

## Getting started

```bash
pnpm install
pnpm dev
```

Open the printed URL. Enter a SubQ API key from **Connect API**. The key stays in this browser tab only and is cleared on reload.

### Scripts

```bash
pnpm dev        # Vite dev server
pnpm build      # tsc --noEmit && vite build (static dist/)
pnpm preview    # preview the production build
pnpm test       # Vitest unit/component tests
pnpm test:e2e   # Playwright browser tests
pnpm lint       # tsc -b --pretty false
```

Playwright needs a browser once: `pnpm exec playwright install chromium`.

## API configuration

- Endpoint: `POST https://api.subq.ai/v1/systemone`
- Model: `subq-snap-1.3`
- Auth: `Authorization: Bearer <key>` header, never the body
- Context limit used for the UI estimate: 393,216 tokens (editable for the LLM agent)
- LLM agent: configurable directly from **Connect API** or Settings with an OpenAI-compatible base URL, model name, max token window, max output tokens (0 = provider default) and reasoning effort (`default`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`). The default endpoint is SubQ Savant (`https://api.subq.ai/v1`, `subq-savant-1.4`), and any other OpenAI-compatible endpoint uses its own memory-only API key.

The request is one `choice` question named `next_move` with all 18 action IDs as criteria. The response must contain `answers.next_move` with a choice, confidence, probabilities, and usage.

### Pricing snapshot

$0.04 per 1M input tokens, output free, captured 2026-12-08 from `https://subq.ai/snap`. Pricing is a local snapshot and may change upstream. The UI labels estimated cost as an estimate.

## Cube representation

- Facelets: 54 characters in `U R F D L B` order, each face row-major from outside the cube.
- Solved state: `UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB`.
- A state is identified by its facelet string.
- Move permutation tables are derived from 3D sticker geometry, not hand-written sticker permutations.
- Validation checks sticker counts, centers, unique pieces, corner twist sum mod 3, edge flip sum mod 2, and permutation parity.
- Corner orientation uses a right-handed ordered-face convention. Edge orientation uses face priority `U/D`, then `F/B`, then `R/L`.

The 18 actions are exactly: `UP_CW`, `UP_CCW`, `UP_180`, `RIGHT_CW`, `RIGHT_CCW`, `RIGHT_180`, `FRONT_CW`, `FRONT_CCW`, `FRONT_180`, `DOWN_CW`, `DOWN_CCW`, `DOWN_180`, `LEFT_CW`, `LEFT_CCW`, `LEFT_180`, `BACK_CW`, `BACK_CCW`, `BACK_180`. Lookup is exact by identifier, never substring matching.

## Architecture

```
src/
  app/                  App shell and hash routes (playground, results, methodology)
  components/
    cube/               3D viewer (lazy), 2D net, face grids, move notation
    layout/             Header
    ui/                 shadcn-style primitives, chart wrapper
  engine/
    cube/               State, moves, serialization, validation, engine
    benchmark/          Seeded scrambles and fixtures
    decision/           Memory, cycle detection, candidates, request builder
    runner/             Session machine, budgets, solver runner
  features/
    playground/         Cube stage, stats, controls, timeline, inspector, memory, charts
    results/            Run history, comparison, exports
    settings/           API key dialog, settings, methodology
  lib/                  Formatting, exports, pricing, IDs, locks, session view
  providers/subq/       Client, errors, Zod schemas
  storage/              Dexie database and repositories
  stores/               Zustand stores (API key, settings, UI, session)
  types/                Session, decision, and SubQ types
tests/
  engine/               Cube, memory, runner, request builder
  components/           Cube net
  providers/            SubQ client with mocked Fetch
  storage/              Dexie transactions and stale commits
  lib/                  Export formats and sanitization
  e2e/                  Playwright shell, responsive, 3D, and memory-only key tests
```

Key modules: `src/engine/decision/request-builder.ts`, `src/engine/runner/solver-runner.ts`, `src/providers/subq/subq-client.ts`, `src/storage/repositories/dexie-repository.ts`, and `src/stores/session-store.ts`.

## Decision memory

Memory is rebuilt deterministically from committed records, not from hidden model state. Each request carries:

- Recent state → action → state transitions (up to 32)
- Visits and repeat counts, including a compact visit history (up to 80)
- Transition counts for the same state and action
- Detected state cycles (up to 8), with length and occurrences
- Repetition observations: longest identical-action streak, immediate inverses, repeated transitions, and face distribution
- Coverage numbers so the model knows what was included

The inspector shows the same data, plus candidate-specific observations for every successor: previous visits, last visit step, times this action was taken from this state, and whether the successor returns to the preceding state. These are facts, not scores.

## Persistence and exports

Dexie tables: `sessions`, `decisions`, `requests`, `visits`, `transitions`, `cycles`.

Exports from the results page:

- JSON session report (sanitized)
- JSONL decisions
- CSV metrics
- Markdown summary

Exports omit the API key, request headers, raw provider payloads, and the original scramble. The exact transmitted request and raw provider response remain inspectable in the app's request/response tabs.

## Diagnostics

These are kept separate:

- **Mathematical**: cube invariants and move-group cross-checks against cubing.js.
- **Decision memory**: deterministic rebuild, coverage caps, cycle detection, request contents.
- **Browser**: IndexedDB transactions, revision guards, cross-tab locks, exports, responsive layout at 320, 375, 430, 768, 1024, and 1440px.
- **Live AI**: connection test, solved-cube no-request test, all 18 one-move fixtures, then 2, 3, 5, 10, 15, and 20-move sequential runs.

The automated suite covers the first three groups. **Live AI diagnostics require a SubQ API key.** No key is included in this repository, and live authenticated API behavior was not verified in the development environment that built it. An unauthenticated CORS preflight succeeded on 2026-12-08, so browser-origin support is not expected to be the blocker. Run the live diagnostics manually after entering a key.

## Known limitations

- Browser CORS: an unauthenticated preflight check on 2026-12-08 returned `access-control-allow-origin: *`, `access-control-allow-methods: GET,HEAD,POST`, and `access-control-allow-headers: authorization,content-type`. CORS is therefore not expected to block browser calls, but authenticated live calls were not verified without a key. A network error is still reported honestly rather than retried as a wrong-key error.
- Browser-held credentials cannot provide server-secret isolation. Anyone with access to the tab could read the key.
- A solved run is evidence for that run, not proof of general solving ability. The model can loop, repeat states, or exhaust the move budget.
- Token estimates in the UI are characters ÷ 4, not tokenizer output.
- Pricing is a snapshot.
- The 3D viewer is lazy-loaded and animates exactly the newly appended move; non-sequential jumps (scramble, reset, timeline seek) snap to the target state. The 2D net transitions sticker colors. The 2D facelet net is always available as a fallback.

## Deployment

`pnpm build` produces a static `dist/` directory. Serve it from any static host. No server process is required.

## Author

Made by **d4rkninja**

- X: [@th3d4rkninja](https://x.com/th3d4rkninja)
- Profile: [d4rkninja.devprofile.info](https://d4rkninja.devprofile.info)
