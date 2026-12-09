/** Abstract per-step input (keyboard, gamepad, bots and tests all produce this). */
export interface InputState {
  paddle: boolean; // Space held
  paddlePressed: boolean; // Space edge
  stepFwd: boolean; // W held (one step per cadence)
  stepBack: boolean; // S held
  turn: number; // A/D  -1..1 (+ = board right)
  lean: number; // Q/E  -1..1 (+ = toward board right)
  tail: boolean; // Shift
  toesPressed: boolean; // F edge
  arch: boolean; // X
  dropKnee: boolean; // R
}
export const emptyInput = (): InputState => ({ paddle: false, paddlePressed: false, stepFwd: false, stepBack: false, turn: 0, lean: 0, tail: false, toesPressed: false, arch: false, dropKnee: false });
