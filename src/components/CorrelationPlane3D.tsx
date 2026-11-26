// 相关平面 3D 可视化：双峰 / 噪声峰识别
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export function CorrelationPlane3D({ plane, ws }: { plane: Float32Array; ws: number }) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const w = mount.clientWidth || 420;
    const h = 300;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f141b);
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
    camera.position.set(ws * 0.9, -ws * 1.1, ws * 1.4);
    camera.lookAt(ws / 2, ws / 2, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    mount.appendChild(renderer.domElement);

    const geo = new THREE.PlaneGeometry(ws, ws, ws - 1, ws - 1);
    geo.rotateX(-Math.PI / 2);
    let max = 1e-9;
    let min = Infinity;
    for (const v of plane) {
      max = Math.max(max, v);
      min = Math.min(min, v);
    }
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const v = plane[i];
      const t = (v - min) / (max - min || 1);
      pos.setZ(i, t * ws * 0.4);
      color.setHSL(0.66 - 0.66 * t, 0.85, 0.35 + 0.35 * t);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.position.set(ws / 2, ws / 2, 0);
    scene.add(mesh);

    const grid = new THREE.GridHelper(ws, ws, 0x2a3646, 0x1e2733);
    grid.position.set(ws / 2, ws / 2, -0.01);
    scene.add(grid);
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(ws, -ws, ws * 2);
    scene.add(dir);

    let raf = 0;
    let angle = 0;
    const render = () => {
      angle += 0.004;
      mesh.rotation.z = angle;
      grid.rotation.z = angle;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(render);
    };
    render();

    return () => {
      cancelAnimationFrame(raf);
      geo.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [plane, ws]);

  return <div ref={mountRef} style={{ width: '100%', height: 300 }} />;
}
