import { cn } from "@/lib/utils";

type MoveNotationSize = "sm" | "md" | "lg";

export interface MoveNotationProps {
  move: string;
  size?: MoveNotationSize;
  active?: boolean;
  muted?: boolean;
  className?: string;
}

const MOVE_PATTERN = /^([URFDLB])([2']?)$/;

const SIZE_STYLES: Record<MoveNotationSize, string> = {
  sm: "h-7 min-w-7 px-1.5 text-sm",
  md: "h-9 min-w-9 px-2 text-base",
  lg: "h-12 min-w-12 px-2.5 text-xl",
};

interface ParsedMove {
  face: string;
  suffix: string;
  label: string;
}

function parseMove(move: string): ParsedMove {
  const match = MOVE_PATTERN.exec(move);
  if (!match) {
    return { face: move, suffix: "", label: move };
  }
  const face = match[1]!;
  const suffix = match[2] ?? "";
  const label =
    suffix === "'" ? `${face} prime` : suffix === "2" ? `${face} double` : face;
  return { face, suffix, label };
}

/** A single move token, e.g. `R`, `R'`, `R2`, with an accessible label. */
export function MoveNotation({
  move,
  size = "md",
  active = false,
  muted = false,
  className,
}: MoveNotationProps) {
  const { face, suffix, label } = parseMove(move);

  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "inline-flex items-center justify-center rounded-[3px] border font-mono font-semibold leading-none tabular-nums transition-colors",
        SIZE_STYLES[size],
        "border-border bg-muted/40 text-foreground",
        muted && !active && "border-transparent bg-transparent text-muted-foreground",
        active && "border-primary bg-primary/15 text-primary-ink",
        className,
      )}
    >
      <span aria-hidden="true">
        {face}
        {suffix === "'" ? (
          <sup className="ml-px text-[0.62em] leading-none">′</sup>
        ) : null}
        {suffix === "2" ? (
          <sup className="ml-px text-[0.62em] leading-none">2</sup>
        ) : null}
      </span>
    </span>
  );
}
