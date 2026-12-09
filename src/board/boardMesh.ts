import { BufferAttribute, BufferGeometry, Shape, ExtrudeGeometry } from 'three';
import { BoardShape } from '../surfboard/BoardGeometry';

/**
 * Lofted 9'6" log mesh built from the same analytic outline/rocker/thickness the physics uses.
 * Local frame: x toward nose, y up, z toward the right rail; origin = bottom centre at lowest rocker.
 * Vertex colour encodes the deck (resin cream), rails (slightly darker), bottom, and the wooden stringer.
 */
export function buildBoardGeometry(shape: BoardShape, nL = 96, nC = 40): BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const deck = [0.965, 0.945, 0.9], bottom = [0.93, 0.9, 0.84], rail = [0.86, 0.82, 0.74], wood = [0.55, 0.36, 0.2], pin = [0.45, 0.72, 0.68];
  for (let i = 0; i <= nL; i++) {
    // denser at the ends
    const u = i / nL;
    const xi = 0.5 - 0.5 * Math.cos(Math.PI * u);
    const xiC = Math.min(0.9995, Math.max(0.0005, xi));
    const hw = Math.max(0.004, shape.halfWidth(xiC));
    const r = shape.rocker(xiC);
    const th = Math.max(0.006, shape.thickness(xiC));
    const x = shape.x(xi);
    for (let j = 0; j <= nC; j++) {
      const a = (j / nC) * Math.PI * 2; // 0 = right rail, pi/2 = deck centre, pi = left rail, 3pi/2 = bottom
      const c = Math.cos(a), s = Math.sin(a);
      // rail profile: soft 50/50 rail of a log, flat-ish deck with crown, slight belly bottom
      const zc = Math.sign(c) * Math.pow(Math.abs(c), 0.42);
      const ys = s >= 0 ? Math.pow(s, 0.55) : -Math.pow(-s, 0.9);
      const z = hw * zc;
      const yMid = r + th * 0.42;
      const y = s >= 0 ? yMid + (th * 0.58) * ys * (1 - 0.1 * Math.pow(Math.abs(c), 2)) : yMid + th * 0.42 * ys;
      pos.push(x, Math.max(r, y), z);
      // colour
      let cc = s > 0.55 ? deck : s < -0.55 ? bottom : rail;
      if (s > 0.98 && Math.abs(z) < 0.0045 + 0.0001) cc = wood;
      // pinline + resin tint band on the deck near the rails
      if (s > 0.35 && s < 0.5) cc = pin;
      col.push(cc[0], cc[1], cc[2]);
    }
  }
  for (let i = 0; i < nL; i++) for (let j = 0; j < nC; j++) {
    const a = i * (nC + 1) + j, b = a + 1, c = a + nC + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Thin wooden stringer strip laid on the deck centre line. */
export function buildStringerGeometry(shape: BoardShape, n = 80): BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const w = 0.006;
  for (let i = 0; i <= n; i++) {
    const xi = 0.004 + (0.992 * i) / n;
    const x = shape.x(xi), y = shape.deckY(x) + 0.0015;
    pos.push(x, y, -w, x, y, w);
  }
  for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Classic flex/D-fin outline, extruded thin. Placed under the tail at spec.finFromTail. */
export function buildFinGeometry(depth: number, base = 0.2): BufferGeometry {
  const s = new Shape();
  s.moveTo(0, 0);
  s.lineTo(base, 0);
  s.bezierCurveTo(base * 0.95, -depth * 0.35, base * 0.6, -depth * 0.85, base * 0.15, -depth);
  s.bezierCurveTo(base * 0.02, -depth * 0.8, -base * 0.05, -depth * 0.3, 0, 0);
  const g = new ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 16 });
  g.translate(-base * 0.5, 0, -0.004);
  return g;
}
