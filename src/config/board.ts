// Default board: 9'6" classic single-fin log. All values are game-model defaults and can be changed later.
export interface BoardSpec {
  name: string;
  length: number; // m
  width: number; // m (wide point)
  thickness: number; // m
  noseRocker: number; // m
  tailRocker: number; // m
  tailWidth: number; // m at the very tail (square tail)
  noseRoundness: number; // exponent; higher = wider, rounder nose
  railRound: number; // 0..1, 0.5 = 50/50 rail
  finArea: number; // m^2
  finDepth: number; // m
  finFromTail: number; // m from tail to fin centre
  mass: number; // kg
}

export const LOG_9_6: BoardSpec = {
  name: "9'6\" Classic Single Fin Log",
  length: 2.896,
  width: 0.584,
  thickness: 0.076,
  noseRocker: 0.105,
  tailRocker: 0.055,
  tailWidth: 0.37,
  noseRoundness: 3.2,
  railRound: 0.5,
  finArea: 0.024,
  finDepth: 0.23,
  finFromTail: 0.24,
  mass: 8.2,
};
