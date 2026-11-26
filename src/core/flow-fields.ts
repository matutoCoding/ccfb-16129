// 解析流场：均匀流 / 兰金涡 / 剪切层 / 圆柱绕流（势流解）
// 坐标单位：像素；速度单位：px/s；图像坐标 x 向右、y 向下
import type { FlowParams, Vec2 } from '../types';

export function defaultFlowParams(width: number, height: number): FlowParams {
  return {
    type: 'uniform',
    u0: 100,
    center: { x: width / 2, y: height / 2 },
    coreRadius: 80,
    vortexStrength: 80,
    shearRate: 0.8,
    cylinderRadius: 60,
    circulation: 0,
  };
}

/** 单点解析速度 (px/s) */
export function velocityAt(p: FlowParams, x: number, y: number): Vec2 {
  switch (p.type) {
    case 'uniform':
      return { x: p.u0, y: 0 };

    case 'rankine': {
      const dx = x - p.center.x;
      const dy = y - p.center.y;
      const r = Math.hypot(dx, dy);
      if (r < 1e-9) return { x: 0, y: 0 };
      const gamma = p.vortexStrength * p.coreRadius; // Γ' = vθ,max * Rc
      const vTheta = r <= p.coreRadius ? (gamma * r) / (p.coreRadius * p.coreRadius) : gamma / r;
      // 逆时针为正（数学约定）：切向单位向量 (-dy/r, dx/r)
      return { x: -vTheta * (dy / r), y: vTheta * (dx / r) };
    }

    case 'shear':
      return { x: p.u0 + p.shearRate * (y - p.center.y), y: 0 };

    case 'cylinder': {
      const dx = x - p.center.x;
      const dy = y - p.center.y;
      const r2 = dx * dx + dy * dy;
      const a = p.cylinderRadius;
      if (r2 <= a * a) {
        // 圆柱内部按静止固体处理
        return { x: 0, y: 0 };
      }
      const r4 = r2 * r2;
      const U = p.u0;
      let u = U * (1 - (a * a * (dx * dx - dy * dy)) / r4);
      let v = U * ((-2 * a * a * dx * dy) / r4);
      if (p.circulation !== 0) {
        const g = p.circulation;
        u += (-g * dy) / (2 * Math.PI * r2);
        v += (g * dx) / (2 * Math.PI * r2);
      }
      return { x: u, y: v };
    }
  }
}

/** 中点法积分 dt 后的位移（px），二阶精度，足以匹配 0.1px 验收 */
export function displace(p: FlowParams, x: number, y: number, dt: number): Vec2 {
  const v1 = velocityAt(p, x, y);
  const mx = x + 0.5 * dt * v1.x;
  const my = y + 0.5 * dt * v1.y;
  const v2 = velocityAt(p, mx, my);
  return { x: dt * v2.x, y: dt * v2.y };
}

export const FLOW_LABELS: Record<FlowParams['type'], string> = {
  uniform: '均匀流',
  rankine: '兰金涡',
  shear: '剪切层',
  cylinder: '圆柱绕流',
};
