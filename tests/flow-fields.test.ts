import { describe, it, expect } from 'vitest';
import { velocityAt, displace, defaultFlowParams } from '../src/core/flow-fields';

describe('解析流场', () => {
  it('均匀流速度恒定', () => {
    const p = { ...defaultFlowParams(256, 256), type: 'uniform' as const, u0: 120 };
    expect(velocityAt(p, 10, 20)).toEqual({ x: 120, y: 0 });
    expect(velocityAt(p, 200, 200)).toEqual({ x: 120, y: 0 });
  });

  it('兰金涡核内线性、核外 1/r，核半径处连续', () => {
    const p = { ...defaultFlowParams(256, 256), type: 'rankine' as const, center: { x: 128, y: 128 }, coreRadius: 40, vortexStrength: 100 };
    const vInside = velocityAt(p, 128 + 20, 128);
    const vAtEdge = velocityAt(p, 128 + 40, 128);
    const vOutside = velocityAt(p, 128 + 80, 128);
    // 核内周向速度与 r 成正比：r=20 处应为最大值的一半
    expect(Math.hypot(vInside.x, vInside.y)).toBeCloseTo(50, 6);
    expect(Math.hypot(vAtEdge.x, vAtEdge.y)).toBeCloseTo(100, 6);
    // 核外 1/r：r=80 处为最大值的一半
    expect(Math.hypot(vOutside.x, vOutside.y)).toBeCloseTo(50, 6);
    // 旋转方向（图像坐标 y 向下）：涡右侧（x>cx,dy=0）数学逆时针 → v=(0,+vθ)，即 y 增大
    expect(vAtEdge.y).toBeGreaterThan(0);
    expect(vAtEdge.x).toBeCloseTo(0, 10);
  });

  it('圆柱表面法向速度为零（不可穿透边界）', () => {
    const p = {
      ...defaultFlowParams(256, 256), type: 'cylinder' as const,
      center: { x: 128, y: 128 }, cylinderRadius: 30, u0: 100, circulation: 0,
    };
    for (const ang of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
      const x = 128 + 30 * Math.cos(ang);
      const y = 128 + 30 * Math.sin(ang);
      const v = velocityAt(p, x, y);
      const nx = Math.cos(ang);
      const ny = Math.sin(ang);
      expect(Math.abs(v.x * nx + v.y * ny)).toBeLessThan(1e-9);
    }
  });

  it('中点法位移与 dt 呈线性（小 dt）', () => {
    const p = { ...defaultFlowParams(256, 256), type: 'uniform' as const, u0: 1000 };
    const d1 = displace(p, 50, 50, 0.001);
    const d2 = displace(p, 50, 50, 0.002);
    expect(d1.x).toBeCloseTo(1, 10);
    expect(d2.x).toBeCloseTo(2, 10);
  });
});
