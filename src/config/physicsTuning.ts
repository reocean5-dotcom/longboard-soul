// Live-tunable physics coefficients (the F2 debug tuning panel mutates this object).
export const TUNING = {
  riderMass: 58,
  /** planing pressure coefficient (dimensionless, ~ CL of a planing plate) */
  planingCp: 1.25,
  /** planing-lift multiplier on the nose stations (nose concave of a classic log) */
  noseConcave: 2.6,
  /** linear heave damping, N per (m/s) per m^2 of wetted area */
  heaveDamping: 700,
  /** quadratic slam coefficient */
  slam: 300,
  /** suction coefficient when the hull moves away from the water */
  suction: 0.25,
  /** skin + form friction coefficient (tangential) */
  friction: 0.006,
  /** extra drag coefficient when water flows over the deck */
  deckDrag: 0.9,
  finLiftSlope: 3.2,
  finStall: 0.28,
  finDrag: 0.02,
  /** carve yaw coefficient (banked rocker line) */
  carve: 1.6,
  /** rider rail torque (N m) at full A/D */
  railTorque: 220,
  /** rider pivot / steering torque (N m) at full A/D when weight is on the tail */
  pivotTorque: 70,
  dropKneePivotBoost: 1.6,
  /** tail stabilisation gain (spec 10.2) */
  tailStab: 1.0,
  /** curl dynamic-pressure coefficient used by tail stabilisation */
  curlCoeff: 1.0,
  paddleForce: 105,
  angDampRoll: 30,
  angDampPitch: 40,
  angDampYaw: 30,
  airDrag: 0.35,
  maxSpeed: 22,
  maxAngular: 7,
  // balance
  riderReflexKp: 85,
  riderReflexKd: 16,
  comHeight: 0.92,
};
export type Tuning = typeof TUNING;

/** Noseride stability weights (spec 10.6) – adjustable without touching code. */
export const NOSERIDE_WEIGHTS = {
  pocket: 0.22,
  tail: 0.22,
  noseClearance: 0.16,
  rail: 0.12,
  relativeSpeed: 0.13,
  com: 0.15,
};
