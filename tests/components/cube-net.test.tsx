import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CubeNet } from "@/components/cube/CubeNet";
import { applyMoves, createSolved } from "@/engine/cube/cube-engine";
import type { CubeMove } from "@/engine/cube/cube-moves";
import { FACES, SOLVED_FACELETS } from "@/engine/cube/cube-state";

describe("CubeNet", () => {
  it("renders all six faces and 54 stickers for a solved cube", () => {
    render(<CubeNet facelets={SOLVED_FACELETS} />);

    expect(screen.getByTestId("cube-net")).toBeInTheDocument();
    for (const face of FACES) {
      expect(screen.getByTestId(`face-${face}`)).toBeInTheDocument();
    }
    expect(screen.getAllByTestId("sticker")).toHaveLength(54);
  });

  it("keeps 54 stickers after a scramble", () => {
    const scramble: CubeMove[] = ["R", "U", "F'", "L2", "B"];
    const scrambled = applyMoves(createSolved(), scramble);

    render(<CubeNet facelets={scrambled.facelets} />);

    for (const face of FACES) {
      expect(screen.getByTestId(`face-${face}`)).toBeInTheDocument();
    }
    expect(screen.getAllByTestId("sticker")).toHaveLength(54);
  });
});
