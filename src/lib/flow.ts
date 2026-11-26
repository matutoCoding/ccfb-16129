import type { FlowConfig, Vec2 } from '../types';

export interface PhysicalField {
  velocity: (xMm: number, yMm: number) => Vec2;
  displacement: (xMm: number, yMm: number, dtS: number) => Vec2;
}

const DEG = Math.PI / 180;

export function flowVelocity(f: FlowConfig, x: number, y: number): Vec2 {
  const dx = x - f.centerXMm;
  const dy = y - f.centerYMm;
  let v: Vec2;
  switch (f.kind) {
    case 'uniform': {
      const a = f.angleDeg * DEG;
      v = { x: f.velocity * Math.cos(a), y: f.velocity * Math.sin(a) };
      break;
    }
    case 'rankine': {
      const r = Math.hypot(dx, dy);
      const rc = Math.max(1e-9, f.coreRadiusMm);
      // Positive circulation gives counter-clockwise velocity.
      const vTheta = r <= rc
        ? (f.circulation / (2 * Math.PI * rc * rc)) * r
        : f.circulation / (2 * Math.PI * Math.max(r, 1e-9));
      v = { x: -vTheta * dy / Math.max(r, 1e-9), y: vTheta * dx / Math.max(r, 1e-9) };
      break;
    }
    case 'shear': {
      const u = f.velocity * Math.tanh((y - f.centerYMm) / Math.max(1e-6, f.shearThicknessMm));
      v = { x: u, y: 0 };
      break;
    }
    case 'cylinder': {
      // Potential flow around a cylinder, center at flow center.
      const a = Math.max(1e-6, f.cylinderRadiusMm);
      const r2 = dx * dx + dy * dy;
      if (r2 < a * a) { v = { x: 0, y: 0 }; break; }
      const U = f.velocity;
      const a2 = a * a;
      const r4 = r2 * r2;
      const u = U * (1 - a2 * (dx * dx - dy * dy) / r4);
      const vv = U * (-2 * a2 * dx * dy / r4);
      v = { x: u, y: vv };
      break;
    }
  }
  if (f.uniformOverlay?.enabled) {
    const a = f.uniformOverlay.angleDeg * DEG;
    v.x += f.uniformOverlay.velocity * Math.cos(a);
    v.y += f.uniformOverlay.velocity * Math.sin(a);
  }
  return v;
}

/** Exact or high-accuracy Lagrangian displacement in physical mm. */
export function flowDisplacement(f: FlowConfig, x: number, y: number, dt: number): Vec2 {
  if (dt === 0) return { x: 0, y: 0 };
  if (f.uniformOverlay?.enabled) {
    let px = x;
    let py = y;
    const h = dt / 12;
    for (let k = 0; k < 12; k++) {
      const k1 = flowVelocity(f, px, py);
      const k2 = flowVelocity(f, px + 0.5 * h * k1.x, py + 0.5 * h * k1.y);
      const k3 = flowVelocity(f, px + 0.5 * h * k2.x, py + 0.5 * h * k2.y);
      const k4 = flowVelocity(f, px + h * k3.x, py + h * k3.y);
      px += h / 6 * (k1.x + 2 * k2.x + 2 * k3.x + k4.x);
      py += h / 6 * (k1.y + 2 * k2.y + 2 * k3.y + k4.y);
    }
    return { x: px - x, y: py - y };
  }
  if (f.kind === 'uniform') {
    const v = flowVelocity(f, x, y);
    return { x: v.x * dt, y: v.y * dt };
  }
  if (f.kind === 'rankine') {
    const dx0 = x - f.centerXMm;
    const dy0 = y - f.centerYMm;
    const r = Math.hypot(dx0, dy0);
    const rc = Math.max(1e-9, f.coreRadiusMm);
    if (r < 1e-10) return { x: 0, y: 0 };
    let omegaDt: number;
    if (r <= rc) {
      omegaDt = f.circulation / (2 * Math.PI * rc * rc) * dt;
    } else {
      // dr/dt=0 and theta_dot = Gamma/(2πr²), hence exact finite rotation.
      omegaDt = f.circulation * dt / (2 * Math.PI * r * r);
    }
    const c = Math.cos(omegaDt);
    const s = Math.sin(omegaDt);
    const dx1 = dx0 * c - dy0 * s;
    const dy1 = dx0 * s + dy0 * c;
    return { x: dx1 - dx0, y: dy1 - dy0 };
  }
  if (f.kind === 'shear') {
    // u depends only on y and v=0, so y is constant and x shifts exactly.
    const u = flowVelocity(f, x, y).x;
    return { x: u * dt, y: 0 };
  }
  // Cylinder: RK4 integration is accurate far below 0.01 px for sane dt.
  let px = x;
  let py = y;
  const h = dt / 8;
  for (let k = 0; k < 8; k++) {
    const k1 = flowVelocity(f, px, py);
    const k2 = flowVelocity(f, px + 0.5 * h * k1.x, py + 0.5 * h * k1.y);
    const k3 = flowVelocity(f, px + 0.5 * h * k2.x, py + 0.5 * h * k2.y);
    const k4 = flowVelocity(f, px + h * k3.x, py + h * k3.y);
    px += h / 6 * (k1.x + 2 * k2.x + 2 * k3.x + k4.x);
    py += h / 6 * (k1.y + 2 * k2.y + 2 * k3.y + k4.y);
  }
  return { x: px - x, y: py - y };
}

export function pixelDisplacement(
  f: FlowConfig,
  xPx: number,
  yPx: number,
  pxPerMm: number,
  dtS: number,
): Vec2 {
  const d = flowDisplacement(f, xPx / pxPerMm, yPx / pxPerMm, dtS);
  return { x: d.x * pxPerMm, y: d.y * pxPerMm };
}

export function defaultFlow(width = 2048, height = 2048, pxPerMm = 10): FlowConfig {
  return {
    kind: 'rankine',
    velocity: 30,
    angleDeg: 0,
    centerXMm: width / pxPerMm / 2,
    centerYMm: height / pxPerMm / 2,
    coreRadiusMm: 30,
    circulation: 2 * Math.PI * 30 * 6, // core edge displacement ~6 px for 20 ms? recomputed by planner use
    shearThicknessMm: 12,
    cylinderRadiusMm: 18,
    sheetZMm: 0,
    sheetThicknessMm: 2,
    sheetWidthMm: width / pxPerMm,
    outOfPlaneVelocity: 0,
  };
}
