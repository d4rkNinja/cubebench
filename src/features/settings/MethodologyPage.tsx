import {
  Braces,
  Cpu,
  Database,
  FlaskConical,
  KeyRound,
  Layers,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ACTIONS } from "@/engine/cube/cube-moves";
import { MoveNotation } from "@/components/cube/MoveNotation";

const STACK = [
  "React 19",
  "TypeScript strict",
  "Vite",
  "Tailwind CSS",
  "shadcn/ui",
  "cubing.js",
  "Zustand",
  "Dexie / IndexedDB",
  "Zod",
  "Recharts",
  "Vitest",
  "Playwright",
];

const WORKFLOW = [
  {
    step: "1",
    title: "Observe",
    body: "The environment serializes the current cube as 54 facelets, face grids, and physical cubies.",
  },
  {
    step: "2",
    title: "Enumerate",
    body: "All 18 legal successors are generated independently from the same state. Nothing is scored or sorted.",
  },
  {
    step: "3",
    title: "Remember",
    body: "Committed decisions rebuild visit counts, transitions, cycles, and repetition observations.",
  },
  {
    step: "4",
    title: "Decide",
    body: "SubQ Snap receives the state, every successor, and the memory, then returns exactly one action ID.",
  },
  {
    step: "5",
    title: "Execute",
    body: "The runner validates the exact ID, applies that one move, and commits the decision transactionally.",
  },
];

const GUARANTEES = [
  "Every executed solving move comes from a validated model response.",
  "An invalid or missing choice fails the step. There is no fallback move.",
  "No search, heuristic ranking, pattern database, or inverse-scramble shortcut exists.",
  "The original scramble is never sent to the model.",
  "The API key stays in memory and is never persisted, exported, or logged.",
  "Stale responses are discarded through a session revision guard.",
];

const DIAGNOSTICS = [
  {
    title: "Mathematical",
    body: "Sticker counts, centers, unique pieces, corner twist sum, edge flip sum, and permutation parity. Move sequences are cross-checked with cubing.js and known group orders.",
  },
  {
    title: "Decision memory",
    body: "Visits, transitions, cycles, coverage caps, and the exact request payload are rebuilt deterministically from committed records.",
  },
  {
    title: "Browser",
    body: "IndexedDB persistence, revision-guarded commits, cross-tab session locks, exports, and responsive layout at 320px and above.",
  },
  {
    title: "Live AI",
    body: "Connection test, solved-cube no-request test, all 18 one-move fixtures, then 2, 3, 5, 10, 15, and 20-move sequential runs. These require a SubQ API key and count separately from software correctness.",
  },
];

export function MethodologyPage() {
  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-3 px-2 py-2 sm:px-3 sm:py-3">
      <header className="border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <FlaskConical className="size-4 text-primary-ink" />
          <h1 className="font-pixel text-lg leading-none text-foreground">
            METHODOLOGY
          </h1>
          <Badge
            variant="outline"
            className="h-5 rounded-sm border-primary/40 px-1.5 font-mono text-[9px] text-primary-ink"
          >
            v1 · one workflow
          </Badge>
        </div>
        <p className="mt-2 max-w-2xl font-mono text-[10px] leading-relaxed text-muted-foreground">
          CubeBench measures whether a SubQ model can solve a standard 3×3
          Rubik&apos;s Cube through sequential decisions. The environment is
          deterministic and inspectable. The solving intelligence is the model,
          not the application.
        </p>
        <p className="mt-1 max-w-2xl font-mono text-[9px] leading-relaxed text-muted-foreground">
          The solver switch runs either SubQ Snap (typed decision) or SubQ
          Savant (Chat Completions text, parsed to one exact action ID). An
          unparseable LLM answer fails the run; there is no fallback move.
        </p>
      </header>

      <section className="border border-border bg-card">
        <h2 className="flex items-center gap-1.5 border-b border-border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <Layers className="size-3" />
          Memory-Aware AI Successor Decision
        </h2>
        <div className="grid gap-1.5 p-2 sm:grid-cols-5">
          {WORKFLOW.map((item) => (
            <div
              key={item.step}
              className="relative border border-border bg-background p-2"
            >
              <div className="mb-1 flex items-center gap-1">
                <span className="grid size-4 place-items-center bg-primary/15 font-mono text-[9px] text-primary-ink">
                  {item.step}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-foreground">
                  {item.title}
                </span>
              </div>
              <p className="font-mono text-[9px] leading-relaxed text-muted-foreground">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <section className="border border-border bg-card p-3">
          <h2 className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <Cpu className="size-3" />
            Division of responsibility
          </h2>
          <dl className="grid gap-2 font-mono text-[9px] leading-relaxed">
            <div>
              <dt className="text-foreground">Environment</dt>
              <dd className="text-muted-foreground">
                Legal moves, successor generation, state validation, memory
                reconstruction, execution, persistence, metrics, and exports.
              </dd>
            </div>
            <div>
              <dt className="text-foreground">SubQ Snap</dt>
              <dd className="text-muted-foreground">
                Exactly one decision per request: which of the 18 action IDs to
                execute next. It sees its own past decisions and their
                consequences, not the scramble.
              </dd>
            </div>
            <div>
              <dt className="text-foreground">Researcher</dt>
              <dd className="text-muted-foreground">
                Chooses difficulty and budgets, supplies the API key, reads the
                request and response, and decides what a result supports.
              </dd>
            </div>
          </dl>
        </section>

        <section className="border border-border bg-card p-3">
          <h2 className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <ShieldCheck className="size-3" />
            What the app guarantees
          </h2>
          <ul className="grid gap-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
            {GUARANTEES.map((item) => (
              <li key={item} className="flex gap-1.5">
                <span className="text-primary-ink">▸</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="border border-border bg-card">
        <h2 className="flex items-center gap-1.5 border-b border-border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <Braces className="size-3" />
          Representation
        </h2>
        <div className="grid gap-2 p-3 font-mono text-[9px] leading-relaxed text-muted-foreground">
          <p>
            Facelets are 54 characters in <span className="text-foreground">U R F
            D L B</span> order, each face read row-major from outside the cube.
            The solved state is:
          </p>
          <code className="break-all border border-border bg-background px-2 py-1 text-[9px] text-primary-ink">
            UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB
          </code>
          <p>
            A state is identified by its facelet string. Pieces carry explicit
            position, identity, orientation, and home-face to current-face
            sticker maps. Corner orientation uses a right-handed ordered-face
            convention. Edge orientation uses the face priority U/D, then F/B,
            then R/L.
          </p>
        </div>
      </section>

      <section className="border border-border bg-card">
        <h2 className="flex items-center gap-1.5 border-b border-border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <Database className="size-3" />
          The 18 legal actions
        </h2>
        <div className="grid grid-cols-2 gap-1 p-2 sm:grid-cols-3 lg:grid-cols-6">
          {ACTIONS.map((action) => (
            <div
              key={action.id}
              className="flex items-center gap-1.5 border border-border bg-background px-1.5 py-1"
            >
              <MoveNotation
                move={action.move}
                size="sm"
                className="h-5 min-w-5 px-1 text-[10px]"
              />
              <span className="truncate font-mono text-[8px] text-muted-foreground">
                {action.id}
              </span>
            </div>
          ))}
        </div>
        <p className="border-t border-border px-3 py-1.5 font-mono text-[9px] text-muted-foreground">
          Lookup is exact by identifier, never substring matching. The model
          must return one of these IDs; anything else is rejected.
        </p>
      </section>

      <section className="border border-border bg-card p-3">
        <h2 className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <FlaskConical className="size-3" />
          Diagnostics are separate
        </h2>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {DIAGNOSTICS.map((item) => (
            <div
              key={item.title}
              className="border border-border bg-background p-2"
            >
              <div className="font-mono text-[10px] text-foreground">
                {item.title}
              </div>
              <p className="font-mono text-[9px] leading-relaxed text-muted-foreground">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <section className="border border-border bg-card p-3">
          <h2 className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <TriangleAlert className="size-3" />
            Limitations
          </h2>
          <ul className="grid gap-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
            <li>• A solved run is evidence for that run, not proof of general solving ability.</li>
            <li>• The model can loop, repeat states, or fail within the move budget.</li>
            <li>• Browser access can still fail for network reasons. The current unauthenticated preflight allows browser origins, but authenticated calls are the real test.</li>
            <li>• Token estimates are characters ÷ 4, not tokenizer output.</li>
            <li>• Pricing is a captured snapshot and may change upstream.</li>
          </ul>
        </section>

        <section className="border border-border bg-card p-3">
          <h2 className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <KeyRound className="size-3" />
            Credentials and stack
          </h2>
          <p className="font-mono text-[9px] leading-relaxed text-muted-foreground">
            The SubQ key is held in a Zustand store in memory only. It is not
            written to IndexedDB, localStorage, sessionStorage, exports, or
            logs. Reloading the page clears it.
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {STACK.map((item) => (
              <Badge
                key={item}
                variant="outline"
                className="h-5 rounded-sm px-1.5 font-mono text-[8px] text-muted-foreground"
              >
                {item}
              </Badge>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
