import { FACES, type Face } from "@/engine/cube/cube-state";
import { cn } from "@/lib/utils";
import { FACE_COLORS, stickerTextColor } from "./colors";

type FaceGridSize = "sm" | "md" | "lg";

export interface FaceGridProps {
  face: Face;
  stickers: string[][];
  size?: FaceGridSize;
  showLabel?: boolean;
}

const SIZE_STYLES: Record<
  FaceGridSize,
  { cell: string; text: string; label: string; gap: string }
> = {
  sm: { cell: "h-3.5 w-3.5", text: "text-[6px]", label: "text-[9px]", gap: "gap-1" },
  md: { cell: "h-5 w-5", text: "text-[10px]", label: "text-[10px]", gap: "gap-1" },
  lg: { cell: "h-8 w-8", text: "text-xs", label: "text-xs", gap: "gap-1.5" },
};

const FACE_SET: ReadonlySet<string> = new Set<string>(FACES);

function toFace(value: string, fallback: Face): Face {
  return FACE_SET.has(value) ? (value as Face) : fallback;
}

/**
 * A single face of the cube as a crisp 3x3 sticker grid. Rows are rendered
 * top to bottom exactly as supplied, i.e. as seen from outside the cube.
 */
export function FaceGrid({
  face,
  stickers,
  size = "md",
  showLabel = false,
}: FaceGridProps) {
  const sizing = SIZE_STYLES[size];

  return (
    <div
      data-testid={`face-${face}`}
      className={cn("inline-flex flex-col items-center", sizing.gap)}
    >
      {showLabel ? (
        <span
          className={cn(
            "font-mono font-semibold uppercase tracking-[0.2em] text-muted-foreground",
            sizing.label,
          )}
        >
          {face}
        </span>
      ) : null}
      <div
        role="img"
        aria-label={`${face} face, 3 by 3 stickers`}
        className="grid grid-cols-3 gap-px border border-black/60 bg-[#08090a] p-px"
      >
        {stickers.map((row, rowIndex) =>
          row.map((sticker, columnIndex) => {
            const identity = toFace(sticker, face);
            return (
              <span
                key={`${rowIndex}-${columnIndex}`}
                data-testid="sticker"
                aria-hidden="true"
                className={cn(
                  "flex select-none items-center justify-center font-mono font-semibold leading-none transition-colors duration-300 motion-reduce:transition-none",
                  sizing.cell,
                  sizing.text,
                )}
                style={{
                  backgroundColor: FACE_COLORS[identity],
                  color: stickerTextColor(identity),
                }}
              >
                {size === "sm" ? null : identity}
              </span>
            );
          }),
        )}
      </div>
    </div>
  );
}
