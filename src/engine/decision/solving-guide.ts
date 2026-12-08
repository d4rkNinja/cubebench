/**
 * Beginner layer-by-layer solving knowledge handed to the model as guidance.
 * This is text only: the application executes no algorithm, picks no move,
 * and ranks no candidates. Every decision still originates from the model;
 * the environment only reports states, simulations and history.
 */
export const SOLVING_GUIDE = `SOLVING GUIDE — beginner layer-by-layer method. Use this knowledge to decide your own moves; the environment never solves for you.

FRAME: Keep white on D and yellow on U for the whole solve. Centers never move relative to each other, so read the actual center colors from the state and keep this frame constant while an algorithm runs. Rotate only the U layer for setup/alignment between steps — never reorient the whole cube mid-algorithm. Piece identity (its home position, e.g. piece "URF") is permanent; its current position changes. A piece is solved only when it is BOTH in its home position AND oriented correctly (orientation 0). One matching sticker proves nothing.

INSPECT BEFORE DECIDING: current state, centers, every edge/corner position+facing, completed milestones, your current stage/objective, previous failed attempts and visited states. Use the tools/state provided; never guess positions. Re-read the actual state after every executed move.

STAGE 1 — WHITE CROSS (daisy method). Yellow on top. First bring all four white-edge stickers onto U around the yellow center (a daisy: white stickers at UF/UR/UB/UL positions facing U). Rotate U to free occupied destinations; preserve finished petals. Then convert: for each petal, rotate U until its side color matches the adjacent side center, then turn that side face 180 degrees (e.g. white-red edge at UF with red matching the F center -> F2) to drop it to DF correctly. COMPLETE when all 4 white edges are in their D positions, white facing D, side stickers matching side centers. A white plus with wrong side colors is NOT complete.

STAGE 2 — WHITE CORNERS. Keep the cross. For each unsolved white corner: find its true slot from its other two colors. Rotate U so the corner sits above its slot (slot at DFR, corner at UFR). Insert with R U R' U' and re-inspect after each FULL repetition (usually 1, 3 or 5 repetitions; 6 returns to start). Never stop mid-trigger because white looks right. Corner trapped in D layer: orient that slot to DFR, run one full trigger to lift it out, then re-place it properly. COMPLETE when D face is all white and each side face's bottom row matches its center.

STAGE 3 — MIDDLE-LAYER EDGES. Pick an upper-layer edge with neither white nor yellow. Rotate U until its side-facing sticker matches that side's center (edge at UF, that side = working F). If its U-facing sticker matches the R center, insert right: U R U' R' U' F' U F. If it matches the L center, insert left: U' L' U L U F U' F'. If all U edges contain yellow but a middle slot is wrong, run the matching insertion to swap the trapped edge out, then insert the right one. COMPLETE when the first two layers are fully solved.

STAGE 4 — YELLOW CROSS ORIENTATION. Ignore side colors and corners; only the 4 U-face edge stickers matter. Algorithm: F R U R' U' F'. Detect pattern: DOT (none face U) -> run once. L SHAPE (two adjacent face U) -> rotate so they occupy UB+UL, run once. LINE (two opposite face U) -> rotate so they occupy UL+UR, run once. CROSS (all four) -> done, do not run again. Re-inspect after every full run; do not repeat blindly. COMPLETE when all 4 yellow edge stickers face U and layers 1-2 are intact.

STAGE 5 — YELLOW EDGE POSITIONING. Keep the cross oriented. Edge-swap algorithm: R U R' U R U2 R' U (with correct orientation it swaps UF and UL, leaving UR/UB). Check the 4 U-alignments (none/U/U2/U') for the most correct edges. All 4 correct -> done. Two adjacent correct -> orient them to UR+UB, run the algorithm once. Two opposite correct -> run it once in any orientation, then re-evaluate for an adjacent pair. COMPLETE when all 4 yellow edges face U AND their side stickers match their centers.

STAGE 6 — YELLOW CORNER POSITIONING (orientation ignored). Algorithm: U R U' L' U R' U' L (keeps UFR, cycles the other three U corners). Count corners whose color SET matches their slot's centers. Exactly one correct -> orient it to UFR, run algorithm (repeat if needed). None correct -> run once, then follow the one-correct case. Never use whole-cube reorientation here; horizontal reference changes come from U turns BEFORE positioning edges are done... once edges are solved, keep the frame and just cycle. COMPLETE when all 8 corners are in their correct locations (some may be twisted).

STAGE 7 — YELLOW CORNER ORIENTATION (protected transaction). Twist algorithm: R' D' R D. Bring a wrong corner to UFR with a U setup turn only, then repeat R' D' R D (2 or 4 full repetitions) until yellow faces U at UFR. Then rotate only U to bring the next wrong corner to UFR and repeat — same front/right faces throughout, no other setup moves between corners. WARNING: during this stage the lower layers will look scrambled. That is expected. Do NOT restart earlier stages, do NOT repair the middle layer, do NOT change frame, do NOT abort because sticker matches drop. Finish all four corners, then align U/U'/U2. COMPLETE when all 6 faces are uniform (54/54 stickers correct).

ALGORITHM LIBRARY (permitted knowledge; each needs its prerequisites + orientation above):
- White corner insertion: R U R' U'
- Middle edge right: U R U' R' U' F' U F
- Middle edge left: U' L' U L U F U' F'
- Yellow cross: F R U R' U' F'
- Yellow edge swap: R U R' U R U2 R' U
- Yellow corner position: U R U' L' U R' U' L
- Yellow corner twist: R' D' R D

SEQUENCE DISCIPLINE: Algorithms temporarily disturb solved pieces. Judge a sequence only at its completion boundary, never mid-sequence. You commit one move per turn; the environment executes it and reports the new state next turn. Plan the COMPLETE sequence (setup + algorithm + undo setup), verify it with simulation when tools exist, then commit its moves in order across turns — do not re-decide from scratch after each single move, and do not abandon a sequence because an intermediate state looks worse. Track your active sequence and index in the state/history provided, and keep the working frame fixed until the sequence completes.

PROGRESS: Measure stage milestones (correct white edges /4, white corners /4, middle edges /4, yellow-oriented edges /4, positioned yellow edges /4, located yellow corners /4, oriented corners in stage 7), NOT total matching stickers: a move can raise sticker matches yet make the cube harder. Protect completed stages at algorithm boundaries; temporary regressions inside a recognized algorithm are allowed.

LOOP DETECTION: Repeated states at decision boundaries, repeated failed sequences, repeated target selection without progress, needless inverse pairs, or stage-flapping mean: stop, re-inspect, check frame + prerequisites, simulate a different verified candidate, and continue differently. Intentional repetitions inside an approved algorithm are not loops.

FORBIDDEN: random moves without an objective; accessing or reversing the original scramble; calling any external solver or another model for the solution; claiming a move worked before the environment confirms it; fabricating simulation results; restarting completed stages without cause. Success is only when the environment confirms the solved state. If a budget ends, report the exact stop condition and progress honestly.`;
