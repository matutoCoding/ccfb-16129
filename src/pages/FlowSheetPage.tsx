// 流场与片光：四种解析流场参数 + 片光厚度/高斯包络 + 三维切片预览
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { FlowParams, LightSheetParams } from '../types';
import { FLOW_LABELS, velocityAt } from '../core/flow-fields';
import { sheetIntensity } from '../core/synthesis';
import { useSynthStore } from '../synth-store';

const W = 512;
const H = 512;

export function FlowSheetPage() {
  const flow = useSynthStore((s) => s.flow);
  const sheet = useSynthStore((s) => s.sheet);
  const setFlow = useSynthStore((s) => s.setFlow);
  const setSheet = useSynthStore((s) => s.setSheet);

  return (
    <div>
      <h2 className="page-title">流场与片光</h2>
      <p className="page-sub">选择有解析解的流场并调节参数；三维视图显示高斯片光切过流场的位置，箭头为解析速度矢量。</p>
      <div className="grid-3">
        <div className="panel">
          <h3>流场类型</h3>
          <div className="tabs">
            {(Object.keys(FLOW_LABELS) as FlowParams['type'][]).map((t) => (
              <button key={t} className={flow.type === t ? 'active' : ''} onClick={() => setFlow({ ...flow, type: t })}>
                {FLOW_LABELS[t]}
              </button>
            ))}
          </div>

          <label className="field">
            <span>来流速度 u0 (px/s) <b>{flow.u0}</b></span>
            <input type="range" min={0} max={20000} step={50} value={flow.u0}
              onChange={(e) => setFlow({ ...flow, u0: +e.target.value })} />
          </label>
          {flow.type === 'rankine' && (
            <>
              <label className="field">
                <span>涡核半径 (px) <b>{flow.coreRadius}</b></span>
                <input type="range" min={20} max={200} value={flow.coreRadius}
                  onChange={(e) => setFlow({ ...flow, coreRadius: +e.target.value })} />
              </label>
              <label className="field">
                <span>最大周向速度 (px/s) <b>{flow.vortexStrength}</b></span>
                <input type="range" min={10} max={300} value={flow.vortexStrength}
                  onChange={(e) => setFlow({ ...flow, vortexStrength: +e.target.value })} />
              </label>
            </>
          )}
          {flow.type === 'shear' && (
            <label className="field">
              <span>剪切率 du/dy (1/s) <b>{flow.shearRate}</b></span>
              <input type="range" min={0} max={3} step={0.05} value={flow.shearRate}
                onChange={(e) => setFlow({ ...flow, shearRate: +e.target.value })} />
            </label>
          )}
          {flow.type === 'cylinder' && (
            <>
              <label className="field">
                <span>圆柱半径 (px) <b>{flow.cylinderRadius}</b></span>
                <input type="range" min={20} max={150} value={flow.cylinderRadius}
                  onChange={(e) => setFlow({ ...flow, cylinderRadius: +e.target.value })} />
              </label>
              <label className="field">
                <span>环量参数 <b>{flow.circulation}</b></span>
                <input type="range" min={0} max={4000} step={50} value={flow.circulation}
                  onChange={(e) => setFlow({ ...flow, circulation: +e.target.value })} />
              </label>
            </>
          )}

          <h3>片光</h3>
          <label className="field">
            <span>片光厚度 1/e² 全宽 (mm) <b>{(sheet.thickness * 1000).toFixed(2)}</b></span>
            <input type="range" min={0.2} max={8} step={0.1} value={sheet.thickness * 1000}
              onChange={(e) => setSheet({ ...sheet, thickness: +e.target.value / 1000 })} />
          </label>
          <label className="field">
            <span>片光中心 z (mm) <b>{(sheet.zCenter * 1000).toFixed(1)}</b></span>
            <input type="range" min={-10} max={10} step={0.5} value={sheet.zCenter * 1000}
              onChange={(e) => setSheet({ ...sheet, zCenter: +e.target.value / 1000 })} />
          </label>
          <label className="field">
            <span>峰值光强系数 <b>{sheet.peakIntensity.toFixed(2)}</b></span>
            <input type="range" min={0.2} max={1.5} step={0.05} value={sheet.peakIntensity}
              onChange={(e) => setSheet({ ...sheet, peakIntensity: +e.target.value })} />
          </label>
          <label className="field">
            <span>片光偏航角 (°) <b>{sheet.yaw}</b></span>
            <input type="range" min={-30} max={30} value={sheet.yaw}
              onChange={(e) => setSheet({ ...sheet, yaw: +e.target.value })} />
          </label>
          <GaussianProfile sheet={sheet} />
        </div>

        <div className="panel">
          <h3>二维解析速度场</h3>
          <FlowCanvas flow={flow} />
        </div>

        <div className="panel">
          <h3>三维片光切片</h3>
          <Sheet3D flow={flow} sheet={sheet} />
        </div>
      </div>
    </div>
  );
}

function GaussianProfile({ sheet }: { sheet: LightSheetParams }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    c.width = 280;
    c.height = 110;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#4da3ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const half = sheet.thickness / 2;
    for (let i = 0; i < c.width; i++) {
      const z = ((i / c.width) * 2 - 1) * half * 2.4 + sheet.zCenter * 0.02;
      const v = sheetIntensity(z, sheet.thickness);
      const y = c.height - 12 - v * (c.height - 24);
      if (i === 0) ctx.moveTo(i, y);
      else ctx.lineTo(i, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#8a99ab';
    ctx.font = '10px sans-serif';
    ctx.fillText('z 向光强高斯分布（1/e² 宽度=片光厚度）', 8, 14);
  }, [sheet]);
  return <canvas ref={ref} style={{ width: '100%' }} />;
}

function FlowCanvas({ flow }: { flow: FlowParams }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    c.width = W;
    c.height = H;
    ctx.fillStyle = '#0a0f16';
    ctx.fillRect(0, 0, W, H);
    const step = 32;
    let maxV = 1;
    const vals: { x: number; y: number; v: { x: number; y: number } }[] = [];
    for (let y = step / 2; y < H; y += step) {
      for (let x = step / 2; x < W; x += step) {
        const v = velocityAt(flow, x, y);
        vals.push({ x, y, v });
        maxV = Math.max(maxV, Math.hypot(v.x, v.y));
      }
    }
    for (const { x, y, v } of vals) {
      const sp = Math.hypot(v.x, v.y) / maxV;
      const hue = 220 - sp * 200;
      ctx.strokeStyle = `hsl(${hue},80%,60%)`;
      ctx.fillStyle = ctx.strokeStyle;
      const len = 6 + sp * 16;
      const a = Math.atan2(v.y, v.x);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [flow]);
  return <canvas ref={ref} style={{ width: '100%' }} />;
}

function Sheet3D({ flow, sheet }: { flow: FlowParams; sheet: LightSheetParams }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{ renderer?: THREE.WebGLRenderer; scene?: THREE.Scene; camera?: THREE.PerspectiveCamera; raf?: number }>({});

  const geometry = null;
  void geometry;

  useEffect(() => {
    const mount = mountRef.current!;
    const w = mount.clientWidth || 300;
    const h = 360;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    mount.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f141b);
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 2000);
    camera.position.set(320, -420, 320);
    camera.lookAt(0, 0, 0);
    scene.add(new THREE.AmbientLight(0xffffff, 1.2));

    // 视场框
    const box = new THREE.BoxGeometry(W, H, 160);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: 0x2a3646 }),
    );
    scene.add(edges);

    // 片光半透明平面（厚度按毫米比例放大显示）
    const sheetGeo = new THREE.PlaneGeometry(W, H);
    const sheetMesh = new THREE.Mesh(
      sheetGeo,
      new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide }),
    );
    sheetMesh.rotation.y = (sheet.yaw * Math.PI) / 180;
    sheetMesh.position.z = sheet.zCenter * 4000;
    scene.add(sheetMesh);

    // 速度矢量点
    const pts: THREE.Vector3[] = [];
    const cols: THREE.Color[] = [];
    let maxV = 1;
    for (let y = -H / 2 + 24; y < H / 2; y += 40) {
      for (let x = -W / 2 + 24; x < W / 2; x += 40) {
        const v = velocityAt(flow, x + W / 2, y + H / 2);
        maxV = Math.max(maxV, Math.hypot(v.x, v.y));
        pts.push(new THREE.Vector3(x, -y, 0));
        cols.push(new THREE.Color());
      }
    }
    const pGeo = new THREE.BufferGeometry().setFromPoints(pts);
    pGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols.flatMap((c) => [c.r, c.g, c.b]), 3));
    const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 4, vertexColors: true }));
    scene.add(points);

    let angle = 0;
    const render = () => {
      angle += 0.003;
      edges.rotation.z = angle;
      sheetMesh.rotation.z = angle;
      points.rotation.z = angle;
      renderer.render(scene, camera);
      stateRef.current.raf = requestAnimationFrame(render);
    };
    render();
    Object.assign(stateRef.current, { renderer, scene, camera });
    return () => {
      cancelAnimationFrame(stateRef.current.raf!);
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [flow, sheet]);

  return <div ref={mountRef} style={{ width: '100%', height: 360 }} />;
}
