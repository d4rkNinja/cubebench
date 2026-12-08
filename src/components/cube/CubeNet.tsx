import { getFaceGrids } from "@/engine/cube/cube-serialization";
import type { Face } from "@/engine/cube/cube-state";
import { FaceGrid } from "./FaceGrid";

type CubeNetSize = "sm" | "md" | "lg";

export interface CubeNetProps {
  facelets: string;
  size?: CubeNetSize;
  showLabels?: boolean;
}

/**
 * Standard cube net cross:
 *
 *         U
 *     L   F   R   B
 *         D
 *
 * Each face is drawn from outside the cube in the engine's documented
 * orientation, so neighbouring rows and columns line up like an unfolded cube.
 */
const NET_LAYOUT: ReadonlyArray<{ face: Face; position: string }> = [
  { face: "U", position: "col-start-2 row-start-1" },
  { face: "L", position: "col-start-1 row-start-2" },
  { face: "F", position: "col-start-2 row-start-2" },
  { face: "R", position: "col-start-3 row-start-2" },
  { face: "B", position: "col-start-4 row-start-2" },
  { face: "D", position: "col-start-2 row-start-3" },
];

export function CubeNet({ facelets, size = "md", showLabels = false }: CubeNetProps) {
  const grids = getFaceGrids({ facelets });

  return (
    <div
      data-testid="cube-net"
      role="group"
      aria-label="Cube net"
      className="grid w-fit grid-cols-4 grid-rows-3 gap-1.5"
    >
      {NET_LAYOUT.map(({ face, position }) => (
        <div key={face} className={position}>
          <FaceGrid
            face={face}
            stickers={grids[face]}
            size={size}
            showLabel={showLabels}
          />
        </div>
      ))}
    </div>
  );
}
