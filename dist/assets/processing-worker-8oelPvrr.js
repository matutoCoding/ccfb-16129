const ee=(e,t)=>t.some(r=>e instanceof r);let ge,ye;function Le(){return ge||(ge=[IDBIndex,IDBObjectStore,IDBCursor,IDBDatabase,IDBTransaction])}function Oe(){return ye||(ye=["advance","continue","continuePrimaryKey"].map(e=>IDBCursor.prototype[e]))}const te=new WeakMap,K=new WeakMap,X=new WeakMap;function Te(e){const t=new Promise((r,n)=>{const o=()=>{e.removeEventListener("success",i),e.removeEventListener("error",a)},i=()=>{r(G(e.result)),o()},a=()=>{n(e.error),o()};e.addEventListener("success",i),e.addEventListener("error",a)});return X.set(t,e),t}function je(e){if(te.has(e))return;const t=new Promise((r,n)=>{const o=()=>{e.removeEventListener("complete",i),e.removeEventListener("error",a),e.removeEventListener("abort",a)},i=()=>{r(),o()},a=()=>{n(e.error||new DOMException("AbortError","AbortError")),o()};e.addEventListener("complete",i),e.addEventListener("error",a),e.addEventListener("abort",a)});te.set(e,t)}let re={get(e,t,r){if(e instanceof IDBTransaction){if(t==="done")return te.get(e);if(t==="store")return r.objectStoreNames[1]?void 0:r.objectStore(r.objectStoreNames[0])}return G(e[t])},set(e,t,r){return e[t]=r,!0},has(e,t){return e instanceof IDBTransaction&&(t==="done"||t==="store")?!0:t in e}};function Se(e){re=e(re)}function We(e){return Oe().includes(e)?function(...t){return e.apply(ne(this),t),G(this.request)}:function(...t){return G(e.apply(ne(this),t))}}function ze(e){return typeof e=="function"?We(e):(e instanceof IDBTransaction&&je(e),ee(e,Le())?new Proxy(e,re):e)}function G(e){if(e instanceof IDBRequest)return Te(e);if(K.has(e))return K.get(e);const t=ze(e);return Object.is(t,e)||(K.set(e,t),X.set(t,e)),t}const ne=e=>X.get(e);function qe(e,t,{blocked:r,upgrade:n,blocking:o,terminated:i}={}){const a=indexedDB.open(e,t),s=G(a);return n&&a.addEventListener("upgradeneeded",l=>{n(G(a.result),l.oldVersion,l.newVersion,G(a.transaction),l)}),r&&a.addEventListener("blocked",l=>r(l.oldVersion,l.newVersion,l)),s.then(l=>{i&&l.addEventListener("close",()=>i()),o&&l.addEventListener("versionchange",u=>o(u.oldVersion,u.newVersion,u))}).catch(()=>{}),s}const Ve=["get","getKey","getAll","getAllKeys","count"],Ye=["put","add","delete","clear"],J={};function he(e,t){if(!(e instanceof IDBDatabase&&!(t in e)&&typeof t=="string"))return;if(J[t])return J[t];const r=t.replace(/FromIndex$/,""),n=t!==r,o=Ye.includes(r);if(!(r in(n?IDBIndex:IDBObjectStore).prototype)||!(o||Ve.includes(r)))return;const i=async function(a,...s){const l=this.transaction(a,o?"readwrite":"readonly");let u=l.store;return n&&(u=u.index(s.shift())),(await Promise.all([u[r](...s),o&&l.done]))[0]};return J[t]=i}Se(e=>({...e,get:(t,r,n)=>he(t,r)||e.get(t,r,n),has:(t,r)=>!!he(t,r)||e.has(t,r)}));const Ne=["advance","continue","continuePrimaryKey"],be={},oe=new WeakMap,Ce=new WeakMap,Xe={get(e,t){if(!Ne.includes(t))return e[t];let r=be[t];return r||(r=be[t]=function(...n){oe.set(this,Ce.get(this)[t](...n))}),r}};async function*$e(...e){let t=this;if(t instanceof IDBCursor||(t=await t.openCursor(...e)),!t)return;t=t;const r=new Proxy(t,Xe);for(Ce.set(r,t),X.set(r,ne(t));t;)yield r,t=await(oe.get(r)||t.continue()),oe.delete(r)}function we(e,t){return t===Symbol.asyncIterator&&ee(e,[IDBIndex,IDBObjectStore,IDBCursor])||t==="iterate"&&ee(e,[IDBIndex,IDBObjectStore])}Se(e=>({...e,get(t,r,n){return we(t,r)?$e:e.get(t,r,n)},has(t,r){return we(t,r)||e.has(t,r)}}));const Ke="piv-studio",Je=1;let Q=null;function $(){return Q||(Q=qe(Ke,Je,{upgrade(e){e.createObjectStore("experiments",{keyPath:"id"}).createIndex("by-updatedAt","updatedAt"),e.createObjectStore("imagePairs",{keyPath:"id"}).createIndex("by-experiment","experimentId"),e.createObjectStore("results",{keyPath:"id"}).createIndex("by-pair","imagePairId"),e.createObjectStore("jobs",{keyPath:"id"}),e.createObjectStore("settings")}})),Q}async function Qe(e){return(await $()).get("imagePairs",e)}async function xe(e){const t=await e.arrayBuffer();return new Uint16Array(t)}async function Ze(e){await(await $()).put("results",e)}async function R(e){e.updatedAt=Date.now(),await(await $()).put("jobs",e)}async function V(){return(await $()).getAll("jobs")}function ve(e,t){const r=e.length;if(r&r-1)throw new Error(`FFT 长度必须是 2 的幂，收到 ${r}`);for(let n=1,o=0;n<r;n++){let i=r>>1;for(;o&i;i>>=1)o^=i;if(o^=i,n<o){const a=e[n];e[n]=e[o],e[o]=a;const s=t[n];t[n]=t[o],t[o]=s}}for(let n=2;n<=r;n<<=1){const o=-2*Math.PI/n,i=Math.cos(o),a=Math.sin(o),s=n>>1;for(let l=0;l<r;l+=n){let u=1,c=0;for(let m=0;m<s;m++){const f=l+m,p=f+s,g=u*e[p]-c*t[p],d=u*t[p]+c*e[p];e[p]=e[f]-g,t[p]=t[f]-d,e[f]+=g,t[f]+=d;const h=u*i-c*a;c=u*a+c*i,u=h}}}}function Pe(e,t,r){const n=r*r,o=Float64Array.from(e),i=new Float64Array(n),a=Float64Array.from(t),s=new Float64Array(n);ie(o,i,r),ie(a,s,r);const l=new Float64Array(n),u=new Float64Array(n);for(let c=0;c<n;c++)l[c]=o[c]*a[c]+i[c]*s[c],u[c]=i[c]*a[c]-o[c]*s[c];return He(l,u,r),Float32Array.from(l)}function ie(e,t,r){const n=new Float64Array(r),o=new Float64Array(r);for(let i=0;i<r;i++){const a=i*r;for(let s=0;s<r;s++)n[s]=e[a+s],o[s]=t[a+s];ve(n,o);for(let s=0;s<r;s++)e[a+s]=n[s],t[a+s]=o[s]}for(let i=0;i<r;i++){for(let a=0;a<r;a++)n[a]=e[a*r+i],o[a]=t[a*r+i];ve(n,o);for(let a=0;a<r;a++)e[a*r+i]=n[a],t[a*r+i]=o[a]}}function He(e,t,r){for(let o=0;o<e.length;o++)t[o]=-t[o];ie(e,t,r);const n=e.length;for(let o=0;o<n;o++)e[o]/=n,t[o]=-t[o]/n}function et(e="id"){return`${e}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,9)}`}function tt(e,t,r,n,o){const i=Math.floor(n),a=Math.floor(o),s=Math.min(t-1,i+1),l=Math.min(r-1,a+1),u=Math.min(Math.max(i,0),t-1),c=Math.min(Math.max(a,0),r-1),m=n-i,f=o-a,p=e[c*t+u],g=e[c*t+s],d=e[l*t+u],h=e[l*t+s];return p*(1-m)*(1-f)+g*m*(1-f)+d*(1-m)*f+h*m*f}function rt(e,t,r){switch(e.type){case"uniform":return{x:e.u0,y:0};case"rankine":{const n=t-e.center.x,o=r-e.center.y,i=Math.hypot(n,o);if(i<1e-9)return{x:0,y:0};const a=e.vortexStrength*e.coreRadius,s=i<=e.coreRadius?a*i/(e.coreRadius*e.coreRadius):a/i;return{x:-s*(o/i),y:s*(n/i)}}case"shear":return{x:e.u0+e.shearRate*(r-e.center.y),y:0};case"cylinder":{const n=t-e.center.x,o=r-e.center.y,i=n*n+o*o,a=e.cylinderRadius;if(i<=a*a)return{x:0,y:0};const s=i*i,l=e.u0;let u=l*(1-a*a*(n*n-o*o)/s),c=l*(-2*a*a*n*o/s);if(e.circulation!==0){const m=e.circulation;u+=-m*o/(2*Math.PI*i),c+=m*n/(2*Math.PI*i)}return{x:u,y:c}}}}function _e(e,t,r,n){const o=Math.max(1,Math.round(r*(1-nt(n)))),i=Math.max(1,Math.floor((e-r)/o)+1),a=Math.max(1,Math.floor((t-r)/o)+1),s=i*a,l=new Int32Array(s),u=new Int32Array(s),c=new Float32Array(s),m=new Float32Array(s);let f=0;for(let p=0;p<a;p++)for(let g=0;g<i;g++){const d=g*o,h=p*o;l[f]=d,u[f]=h,c[f]=d+r/2,m[f]=h+r/2,f++}return{cols:i,rows:a,step:o,ws:r,x0:l,y0:u,cx:c,cy:m}}function nt(e){return Math.min(1,Math.max(0,e))}function Be(e,t,r,n,o){const i=new Float32Array(o*o);let a=0;for(let c=0;c<o;c++){const m=(n+c)*t+r,f=c*o;for(let p=0;p<o;p++)a+=i[f+p]=e[m+p]}const s=a/(o*o);let l=0;for(let c=0;c<i.length;c++)i[c]-=s,l+=i[c]*i[c];const u=Math.sqrt(l/i.length)||1;for(let c=0;c<i.length;c++)i[c]/=u;return i}function ot(e,t,r,n,o,i,a,s,l){const u=new Float32Array(i*i);let c=0;for(let g=0;g<i;g++)for(let d=0;d<i;d++){const h=n+d,w=o+g,y=N(a,l,h,w),v=N(s,l,h,w),B=tt(e,t,r,h+y,w+v);u[g*i+d]=B,c+=B}const m=c/(i*i);let f=0;for(let g=0;g<u.length;g++)u[g]-=m,f+=u[g]*u[g];const p=Math.sqrt(f/u.length)||1;for(let g=0;g<u.length;g++)u[g]/=p;return u}function N(e,t,r,n){const o=(r-t.cx[0])/t.step,i=(n-t.cy[0])/t.step,a=Math.floor(o),s=Math.floor(i),l=o-a,u=i-s,c=Math.min(t.cols-1,a+1),m=Math.min(t.rows-1,s+1),f=Math.max(0,a),p=Math.max(0,s),g=p*t.cols+f,d=p*t.cols+c,h=m*t.cols+f,w=m*t.cols+c;return e[g]*(1-l)*(1-u)+e[d]*l*(1-u)+e[h]*(1-l)*u+e[w]*l*u}function Me(e,t){let r=0,n=-1/0;for(let x=0;x<e.length;x++)e[x]>n&&(n=e[x],r=x);const o=r%t,i=r/t|0;let a=-1/0;for(let x=0;x<t;x++)for(let b=0;b<t;b++){if(Math.abs(x-i)<=1&&Math.abs(b-o)<=1)continue;const k=e[x*t+b];k>a&&(a=k)}const s=a>0?n/a:n>0?99:0;let l=0,u=0;for(let x=0;x<t;x++)for(let b=0;b<t;b++)Math.abs(x-i)<=1&&Math.abs(b-o)<=1||(l+=e[x*t+b]**2,u++);const c=Math.sqrt(l/Math.max(1,u)),m=c>1e-12?n/c:99,f=x=>x>t/2?x-t:x,p=-f(o),g=-f(i),d=(x,b,k)=>{if(x<=0||b<=0||k<=0)return 0;const _=Math.log(x),A=Math.log(b),I=Math.log(k),C=_-2*A+I;return Math.abs(C)<1e-12?0:.5*(_-I)/C},h=e[i*t+(o-1+t)%t],w=e[i*t+(o+1)%t],y=e[(i-1+t)%t*t+o],v=e[(i+1)%t*t+o],B=-d(h,n,w),M=-d(y,n,v);return{dx:p+B,dy:g+M,peakRatio:s,snr:m}}function Ie(e,t,r,n,o,i=!1){const a=performance.now(),s=ke(e),l=ke(t);let u=null,c=null;for(let f=0;f<o.passes.length;f++){const{windowSize:p,overlap:g}=o.passes[f],d=_e(r,n,p,g),h=d.cols*d.rows,w=new Float32Array(h),y=new Float32Array(h),v=new Float32Array(h),B=new Float32Array(h),M=i?new Array(h):void 0;for(let b=0;b<h;b++){const k=Be(s,r,d.x0[b],d.y0[b],p);let _;if(o.deformation&&u){const A=ot(l,r,n,d.x0[b],d.y0[b],p,u.dx,u.dy,u.grid),I=Pe(k,A,p),C=Me(I,p),U=N(u.dx,u.grid,d.cx[b],d.cy[b]),F=N(u.dy,u.grid,d.cx[b],d.cy[b]);w[b]=U+C.dx,y[b]=F+C.dy,v[b]=C.peakRatio,B[b]=C.snr,M&&(M[b]=I)}else{_=Be(l,r,d.x0[b],d.y0[b],p);const A=Pe(k,_,p),I=Me(A,p);w[b]=I.dx,y[b]=I.dy,v[b]=I.peakRatio,B[b]=I.snr,M&&(M[b]=A)}}c={meta:{cols:d.cols,rows:d.rows,windowSize:p,overlap:g,step:d.step,width:r,height:n},x:Float32Array.from(d.cx),y:Float32Array.from(d.cy),dx:w,dy:y,peakRatio:v,snr:B,planes:M,flag:new Uint8Array(h)},u={grid:d,dx:w,dy:y}}const m=performance.now()-a;return{field:c,elapsedMs:m}}function ke(e){if(e instanceof Float32Array)return e;const t=new Float32Array(e.length);for(let r=0;r<e.length;r++)t[r]=e[r]/65535;return t}function it(e,t,r){const n=r.x.length,o=new Float32Array(n),i=new Float32Array(n);for(let a=0;a<n;a++){const s=e(r.x[a],r.y[a]);o[a]=s.x*t,i[a]=s.y*t}return{dx:o,dy:i}}const at=`const PI: f32 = 3.141592653589793;
`,st=`
${at}
struct Params {
  nWindows: u32,
  ws: u32,
  inverse: u32,
  stride: u32,    // 行变换=1，列变换=ws
  lineStride: u32, // 行变换=ws，列变换=1
};
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> re: array<f32>;
@group(0) @binding(2) var<storage, read_write> im: array<f32>;

var<workgroup> wre: array<f32, 64>;
var<workgroup> wim: array<f32, 64>;

@compute @workgroup_size(64)
fn fft1d(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let windowId = gid.y;
  let lineId = gid.x;
  let t = lid.x;
  let n = params.ws;
  let valid = windowId < params.nWindows && t < n;
  var base = 0u;
  var idxLin = 0u;
  if (valid) {
    base = windowId * n * n + lineId * params.stride;
    // 位反转
    var j: u32 = 0u;
    var tmp: u32 = t;
    let bits: u32 = u32(log2(f32(n)));
    for (var b: u32 = 0u; b < bits; b++) {
      j = (j << 1) | (tmp & 1u);
      tmp = tmp >> 1;
    }
    idxLin = base + t * params.lineStride;
    let idxRev = base + j * params.lineStride;
    wre[t] = re[idxRev];
    wim[t] = im[idxRev];
  }
  workgroupBarrier();

  var len: u32 = 2u;
  loop {
    if (len > n) { break; }
    if (valid) {
      let ang = select(-2.0 * PI / f32(len), 2.0 * PI / f32(len), params.inverse == 1u);
      let half = len >> 1;
      let block = t / len;
      let k = t % len;
      if (k < half) {
        let evenIdx = block * len + k;
        let oddIdx = evenIdx + half;
        let angle = f32(k) * ang;
        let twR = cos(angle);
        let twI = sin(angle);
        let er = wre[evenIdx];
        let ei = wim[evenIdx];
        let or2 = wre[oddIdx];
        let oi2 = wim[oddIdx];
        let tr = twR * or2 - twI * oi2;
        let ti = twR * oi2 + twI * or2;
        wre[evenIdx] = er + tr;
        wim[evenIdx] = ei + ti;
        wre[oddIdx] = er - tr;
        wim[oddIdx] = ei - ti;
      }
    }
    workgroupBarrier();
    len = len << 1;
  }

  if (valid) {
    if (params.inverse == 1u) {
      wre[t] = wre[t] / f32(n);
      wim[t] = wim[t] / f32(n);
    }
    re[idxLin] = wre[t];
    im[idxLin] = wim[t];
  }
}
`,ct=`
struct ExtractParams {
  nWindows: u32, ws: u32, width: u32, height: u32,
  which: u32, // 0=A 原始, 1=B 原始, 2=B 变形
  prevCols: u32, prevStep: u32, prevWs: u32,
};
@group(0) @binding(0) var<uniform> params: ExtractParams;
@group(0) @binding(1) var<storage, read> img: array<f32>;
@group(0) @binding(2) var<storage, read> x0: array<i32>;
@group(0) @binding(3) var<storage, read> y0: array<i32>;
@group(0) @binding(4) var<storage, read> dispX: array<f32>;
@group(0) @binding(5) var<storage, read> dispY: array<f32>;
@group(0) @binding(6) var<storage, read_write> out: array<f32>;

fn sampleImg(px: f32, py: f32) -> f32 {
  let w = i32(params.width);
  let x0i = clamp(i32(floor(px)), 0, w - 2);
  let y0i = clamp(i32(floor(py)), 0, i32(params.height) - 2);
  let tx = clamp(px - f32(x0i), 0.0, 1.0);
  let ty = clamp(py - f32(y0i), 0.0, 1.0);
  let v00 = img[y0i * w + x0i];
  let v01 = img[y0i * w + x0i + 1];
  let v10 = img[(y0i + 1) * w + x0i];
  let v11 = img[(y0i + 1) * w + x0i + 1];
  return v00*(1.0-tx)*(1.0-ty) + v01*tx*(1.0-ty) + v10*(1.0-tx)*ty + v11*tx*ty;
}

@compute @workgroup_size(64)
fn extract(@builtin(global_invocation_id) gid: vec3<u32>) {
  // 2D 网格：gid.y = 窗口号，gid.x = 窗口内像素线性索引（无 workgroup 内循环）
  let win = gid.y;
  let t = gid.x;
  if (win >= params.nWindows || t >= params.ws * params.ws) { return; }
  let ws = params.ws;
  let r = t / ws;
  let c = t % ws;
  let gx = x0[win];
  let gy = y0[win];
  var v: f32;
  if (params.which == 2u) {
    // 上一轮位移场按窗口中心双线性采样（与 CPU sampleField 同构）
    let px = f32(gx + i32(c));
    let py = f32(gy + i32(r));
    let fx = (px - f32(x0[0]) - f32(params.prevWs) * 0.5) / f32(params.prevStep);
    let fy = (py - f32(y0[0]) - f32(params.prevWs) * 0.5) / f32(params.prevStep);
    var c0 = i32(floor(fx));
    var r0 = i32(floor(fy));
    let tx = clamp(fx - f32(c0), 0.0, 1.0);
    let ty = clamp(fy - f32(r0), 0.0, 1.0);
    let c1 = min(c0 + 1, i32(params.prevCols) - 1);
    let r1 = r0 + 1;
    c0 = clamp(c0, 0, i32(params.prevCols) - 1);
    r0 = clamp(r0, 0, 255);
    let i00 = r0 * i32(params.prevCols) + c0;
    let i01 = r0 * i32(params.prevCols) + c1;
    let i10 = r1 * i32(params.prevCols) + c0;
    let i11 = r1 * i32(params.prevCols) + c1;
    let ddx = dispX[i00]*(1.0-tx)*(1.0-ty) + dispX[i01]*tx*(1.0-ty)
            + dispX[i10]*(1.0-tx)*ty + dispX[i11]*tx*ty;
    let ddy = dispY[i00]*(1.0-tx)*(1.0-ty) + dispY[i01]*tx*(1.0-ty)
            + dispY[i10]*(1.0-tx)*ty + dispY[i11]*tx*ty;
    v = sampleImg(px + ddx, py + ddy);
  } else {
    let row = gy + i32(r);
    let col = gx + i32(c);
    v = img[row * i32(params.width) + col];
  }
  out[win * ws * ws + t] = v;
}
`,ut=`
struct NormParams { nWindows: u32, area: u32 };
@group(0) @binding(0) var<uniform> params: NormParams;
@group(0) @binding(1) var<storage, read_write> data: array<f32>;

// 两阶段归一化：pass 0 求每窗口均值/标准差并写入辅助缓冲，pass 1 逐元素归一化
struct Stats { mean: f32, sd: f32 };
@group(0) @binding(2) var<storage, read_write> stats: array<Stats>;

var<workgroup> wsum: array<f32, 64>;
var<workgroup> wvar: array<f32, 64>;

@compute @workgroup_size(64)
fn reduceStats(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let windowId = gid.x;
  let valid = windowId < params.nWindows;
  let base = windowId * params.area;
  // 单 workgroup 遍历整个窗口（area ≤ 4096，循环次数有限）
  var sum = 0.0;
  var sq = 0.0;
  if (valid) {
    for (var i: u32 = lid.x; i < params.area; i = i + 64u) {
      let val = data[base + i];
      sum += val;
      sq += val * val;
    }
  }
  // workgroup 共享内存树形归约
  wsum[lid.x] = sum;
  wvar[lid.x] = sq;
  workgroupBarrier();
  if (lid.x < 32u) { wsum[lid.x] += wsum[lid.x + 32u]; wvar[lid.x] += wvar[lid.x + 32u]; }
  workgroupBarrier();
  if (lid.x < 16u) { wsum[lid.x] += wsum[lid.x + 16u]; wvar[lid.x] += wvar[lid.x + 16u]; }
  workgroupBarrier();
  if (lid.x < 8u) { wsum[lid.x] += wsum[lid.x + 8u]; wvar[lid.x] += wvar[lid.x + 8u]; }
  workgroupBarrier();
  if (lid.x < 4u) { wsum[lid.x] += wsum[lid.x + 4u]; wvar[lid.x] += wvar[lid.x + 4u]; }
  workgroupBarrier();
  if (lid.x < 2u) { wsum[lid.x] += wsum[lid.x + 2u]; wvar[lid.x] += wvar[lid.x + 2u]; }
  workgroupBarrier();
  if (lid.x < 1u) {
    wsum[lid.x] += wsum[lid.x + 1u];
    wvar[lid.x] += wvar[lid.x + 1u];
    if (valid) {
      let mean = wsum[0] / f32(params.area);
      let variance = wvar[0] / f32(params.area) - mean * mean;
      stats[windowId].mean = mean;
      stats[windowId].sd = max(sqrt(max(variance, 0.0)), 1e-9);
    }
  }
}

@compute @workgroup_size(64)
fn applyNorm(@builtin(global_invocation_id) gid: vec3<u32>) {
  let windowId = gid.y;
  let t = gid.x;
  if (windowId >= params.nWindows || t >= params.area) { return; }
  let idx = windowId * params.area + t;
  let st = stats[windowId];
  data[idx] = (data[idx] - st.mean) / st.sd;
}
`,dt=`
struct MulParams { count: u32 };
@group(0) @binding(0) var<uniform> params: MulParams;
@group(0) @binding(1) var<storage, read> reA: array<f32>;
@group(0) @binding(2) var<storage, read> imA: array<f32>;
@group(0) @binding(3) var<storage, read> reB: array<f32>;
@group(0) @binding(4) var<storage, read> imB: array<f32>;
@group(0) @binding(5) var<storage, read_write> reR: array<f32>;
@group(0) @binding(6) var<storage, read_write> imR: array<f32>;

@compute @workgroup_size(256)
fn multiply(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.count) { return; }
  // A * conj(B)
  reR[i] = reA[i] * reB[i] + imA[i] * imB[i];
  imR[i] = imA[i] * reB[i] - reA[i] * imB[i];
}
`,lt=`
struct PeakParams { nWindows: u32, ws: u32 };
@group(0) @binding(0) var<uniform> params: PeakParams;
@group(0) @binding(1) var<storage, read> plane: array<f32>;
@group(0) @binding(2) var<storage, read_write> dxOut: array<f32>;
@group(0) @binding(3) var<storage, read_write> dyOut: array<f32>;
@group(0) @binding(4) var<storage, read_write> peakRatioOut: array<f32>;
@group(0) @binding(5) var<storage, read_write> snrOut: array<f32>;

fn wrapShift(i: u32) -> i32 {
  let n = params.ws;
  if (i > n / 2u) { return i32(i) - i32(n); }
  return i32(i);
}
fn gaussSub(rm: f32, r0: f32, rp: f32) -> f32 {
  if (rm <= 0.0 || r0 <= 0.0 || rp <= 0.0) { return 0.0; }
  let lm = log(rm); let l0 = log(r0); let lp = log(rp);
  let denom = lm - 2.0 * l0 + lp;
  if (abs(denom) < 1e-12) { return 0.0; }
  return 0.5 * (lm - lp) / denom;
}

@compute @workgroup_size(1)
fn findPeak(@builtin(global_invocation_id) gid: vec3<u32>) {
  let win = gid.x;
  if (win >= params.nWindows) { return; }
  let n = params.ws;
  let base = win * n * n;
  var peakVal = -1e30;
  var peakIdx: u32 = 0u;
  for (var i: u32 = 0u; i < n * n; i++) {
    let v = plane[base + i];
    if (v > peakVal) { peakVal = v; peakIdx = i; }
  }
  let pc = peakIdx % n;
  let pr = peakIdx / n;

  var second = -1e30;
  var sq = 0.0;
  var cnt: u32 = 0u;
  for (var r: u32 = 0u; r < n; r++) {
    for (var c: u32 = 0u; c < n; c++) {
      if (abs(i32(r) - i32(pr)) <= 1 && abs(i32(c) - i32(pc)) <= 1) { continue; }
      let v = plane[base + r * n + c];
      if (v > second) { second = v; }
      sq += v * v;
      cnt++;
    }
  }
  peakRatioOut[win] = select(peakVal / max(second, 1e-12), 99.0, second <= 0.0);
  let bgRms = max(sqrt(sq / f32(cnt)), 1e-12);
  snrOut[win] = peakVal / bgRms;

  let left = plane[base + pr * n + (pc + n - 1u) % n];
  let right = plane[base + pr * n + (pc + 1u) % n];
  let up = plane[base + ((pr + n - 1u) % n) * n + pc];
  let down = plane[base + ((pr + 1u) % n) * n + pc];
  let subX = -gaussSub(left, peakVal, right);
  let subY = -gaussSub(up, peakVal, down);
  dxOut[win] = f32(-wrapShift(pc)) + subX;
  dyOut[win] = f32(-wrapShift(pr)) + subY;
}
`,ft=`
struct SplatParams { count: u32, width: u32, height: u32, radius: u32, invTwoSigma2: f32 };
struct Particle { x: f32, y: f32, peak: f32 };
@group(0) @binding(0) var<uniform> params: SplatParams;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> buf: array<f32>;

@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) gid: vec3<u32>) {
  let p = gid.y;
  let t = gid.x;
  if (p >= params.count) { return; }
  let part = particles[p];
  let side = 2u * params.radius + 1u;
  if (t >= side * side) { return; }
  let dy = i32(t / side) - i32(params.radius);
  let dx = i32(t % side) - i32(params.radius);
  let px = i32(part.x) + dx;
  let py = i32(part.y) + dy;
  if (px < 0 || py < 0 || px >= i32(params.width) || py >= i32(params.height)) { return; }
  let d2 = f32(dx * dx + dy * dy);
  // 原子加，避免粒子重叠写冲突（buf 需为 atomic<f32> 不支持，改用 f32 缓冲 + 中间转换）
  let idx: u32 = u32(py) * params.width + u32(px);
  let contribution = part.peak * exp(-d2 * params.invTwoSigma2);
  // WGSL 无 atomic float add，用原子位操作不可行；此处缓冲为 f32，依赖单粒子区域无并发写
  buf[idx] = buf[idx] + contribution;
}
`;async function pt(){return typeof navigator<"u"&&!!navigator.gpu&&await navigator.gpu.requestAdapter()!=null}class ae{device;constructor(t){this.device=t}static async create(){if(typeof navigator>"u"||!navigator.gpu)return null;const t=await navigator.gpu.requestAdapter();if(!t)return null;try{const r=await t.requestDevice(),n=new ae(r);return await n.dispatchSelfTest()?n:(console.warn("WebGPU 多 workgroup 调度自检失败，回退 CPU 后端"),null)}catch(r){return console.warn("WebGPU 初始化失败，回退 CPU：",r),null}}async dispatchSelfTest(){try{const i=this.device.createShaderModule({code:`
@group(0) @binding(0) var<storage, read_write> out: array<u32>;
@compute @workgroup_size(64)
fn probe(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  out[gid.x * 64u + lid.x] = gid.x * 64u + lid.x + 1u;
}`});if((await i.getCompilationInfo()).messages.some(d=>d.type==="error"))return!1;const s=this.device.createComputePipeline({layout:"auto",compute:{module:i,entryPoint:"probe"}}),l=this.device.createBuffer({size:Math.max(16,1024*4),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}),u=this.device.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:l}}]}),c=this.device.createCommandEncoder(),m=c.beginComputePass();m.setPipeline(s),m.setBindGroup(0,u),m.dispatchWorkgroups(16),m.end(),this.device.queue.submit([c.finish()]),await this.device.queue.onSubmittedWorkDone();const f=this.device.createBuffer({size:l.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),p=this.device.createCommandEncoder();p.copyBufferToBuffer(l,0,f,0,l.size),this.device.queue.submit([p.finish()]),await f.mapAsync(GPUMapMode.READ);const g=new Uint32Array(f.getMappedRange().slice(0,1024*4));f.unmap();for(let d=0;d<1024;d++)if(g[d]!==d+1)return!1;return!0}catch{return!1}}moduleCache=new Map;module(t){let r=this.moduleCache.get(t);return r||(r=this.device.createShaderModule({code:t}),this.moduleCache.set(t,r)),r}uniformBuffer(t){const r=this.device.createBuffer({size:Math.max(16,t.byteLength),usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});return this.device.queue.writeBuffer(r,0,t),r}storage(t,r=GPUBufferUsage.STORAGE){const n=this.device.createBuffer({size:Math.max(16,t.byteLength),usage:r|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC});return this.device.queue.writeBuffer(n,0,t.buffer,t.byteOffset,t.byteLength),n}emptyStorage(t){return this.device.createBuffer({size:Math.max(16,t),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST})}fft2d(t,r,n,o,i){const a=this.module(st),s=this.device.createComputePipeline({layout:"auto",compute:{module:a,entryPoint:"fft1d"}});for(const[l,u]of[[1,o],[o,1]]){const c=this.uniformBuffer(new Uint32Array([n,o,i,l,u]).buffer),m=this.device.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:c}},{binding:1,resource:{buffer:t}},{binding:2,resource:{buffer:r}}]}),f=this.device.createCommandEncoder(),p=f.beginComputePass();p.setPipeline(s),p.setBindGroup(0,m),p.dispatchWorkgroups(o,n),p.end(),this.device.queue.submit([f.finish()])}}extract(t,r,n,o,i,a,s,l,u,c){const m=this.module(ct),f=this.device.createComputePipeline({layout:"auto",compute:{module:m,entryPoint:"extract"}}),p=this.uniformBuffer(new Uint32Array([a,s,l,u,i,c?.cols??0,c?.step??0,c?.ws??0]).buffer),g=this.emptyStorage(16),d=this.emptyStorage(a*s*s*4),h=this.device.createBindGroup({layout:f.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:p}},{binding:1,resource:{buffer:t}},{binding:2,resource:{buffer:r}},{binding:3,resource:{buffer:n}},{binding:4,resource:{buffer:o?o[0]:g}},{binding:5,resource:{buffer:o?o[1]:g}},{binding:6,resource:{buffer:d}}]}),w=this.device.createCommandEncoder(),y=w.beginComputePass();return y.setPipeline(f),y.setBindGroup(0,h),y.dispatchWorkgroups(Math.ceil(s*s/64),a),y.end(),this.device.queue.submit([w.finish()]),d}normalize(t,r,n){const o=this.module(ut),i=this.uniformBuffer(new Uint32Array([r,n]).buffer),a=this.emptyStorage(Math.max(16,r*8)),s=this.device.createComputePipeline({layout:"auto",compute:{module:o,entryPoint:"reduceStats"}}),l=this.device.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:i}},{binding:1,resource:{buffer:t}},{binding:2,resource:{buffer:a}}]}),u=this.device.createComputePipeline({layout:"auto",compute:{module:o,entryPoint:"applyNorm"}}),c=this.device.createBindGroup({layout:u.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:i}},{binding:1,resource:{buffer:t}},{binding:2,resource:{buffer:a}}]}),m=this.device.createCommandEncoder(),f=m.beginComputePass();f.setPipeline(s),f.setBindGroup(0,l),f.dispatchWorkgroups(r),f.setPipeline(u),f.setBindGroup(0,c),f.dispatchWorkgroups(Math.ceil(n/64),r),f.end(),this.device.queue.submit([m.finish()])}correlate(t,r,n,o,i){const a=this.module(dt),s=this.device.createComputePipeline({layout:"auto",compute:{module:a,entryPoint:"multiply"}}),l=this.emptyStorage(i*4),u=this.emptyStorage(i*4),c=this.uniformBuffer(new Uint32Array([i]).buffer),m=this.device.createBindGroup({layout:s.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:c}},{binding:1,resource:{buffer:t}},{binding:2,resource:{buffer:r}},{binding:3,resource:{buffer:n}},{binding:4,resource:{buffer:o}},{binding:5,resource:{buffer:l}},{binding:6,resource:{buffer:u}}]}),f=this.device.createCommandEncoder(),p=f.beginComputePass();return p.setPipeline(s),p.setBindGroup(0,m),p.dispatchWorkgroups(Math.ceil(i/256)),p.end(),this.device.queue.submit([f.finish()]),[l,u]}async readBuffer(t,r){const n=this.device.createCommandEncoder(),o=this.device.createBuffer({size:t.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});n.copyBufferToBuffer(t,0,o,0,t.size),this.device.queue.submit([n.finish()]),await o.mapAsync(GPUMapMode.READ);const i=new Float32Array(o.getMappedRange().slice(0,r*4));return o.unmap(),o.destroy(),i}async runCorrelation(t,r,n,o,i,a){const s=performance.now(),l=g=>g instanceof Float32Array?g:Float32Array.from(g,d=>d/65535),u=this.storage(l(t)),c=this.storage(l(r));let m=null,f=null,p;for(let g=0;g<i.passes.length;g++){const{windowSize:d,overlap:h}=i.passes[g],w=_e(n,o,d,h),y=w.cols*w.rows,v=this.storage(w.x0),B=this.storage(w.y0),M=this.extract(u,v,B,null,0,y,d,n,o,null);let x;i.deformation&&m?x=this.extract(c,v,B,[m.dx,m.dy],2,y,d,n,o,{cols:m.grid.cols,step:m.grid.step,ws:m.grid.ws}):x=this.extract(c,v,B,null,1,y,d,n,o,null),this.normalize(M,y,d*d),this.normalize(x,y,d*d);const b=y*d*d,k=this.emptyStorage(b*4),_=this.emptyStorage(b*4);this.fft2d(M,k,y,d,0),this.fft2d(x,_,y,d,0);const[A,I]=this.correlate(M,k,x,_,b);this.fft2d(A,I,y,d,1);const C=this.module(lt),U=this.device.createComputePipeline({layout:"auto",compute:{module:C,entryPoint:"findPeak"}}),F=this.emptyStorage(y*4),se=this.emptyStorage(y*4),ce=this.emptyStorage(y*4),ue=this.emptyStorage(y*4),Ge=this.uniformBuffer(new Uint32Array([y,d]).buffer),Re=this.device.createBindGroup({layout:U.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:Ge}},{binding:1,resource:{buffer:A}},{binding:2,resource:{buffer:F}},{binding:3,resource:{buffer:se}},{binding:4,resource:{buffer:ce}},{binding:5,resource:{buffer:ue}}]}),de=this.device.createCommandEncoder(),E=de.beginComputePass();E.setPipeline(U),E.setBindGroup(0,Re),E.dispatchWorkgroups(y),E.end(),this.device.queue.submit([de.finish()]);let L=await this.readBuffer(F,y),O=await this.readBuffer(se,y);const De=await this.readBuffer(ce,y),Ue=await this.readBuffer(ue,y);if(i.deformation&&m){const T=(P,Fe,Ee)=>{const S=m.grid,le=(Fe-S.cx[0])/S.step,fe=(Ee-S.cy[0])/S.step,j=Math.max(0,Math.floor(le)),W=Math.max(0,Math.floor(fe)),pe=Math.min(S.cols-1,j+1),me=Math.min(S.rows-1,W+1),z=le-j,q=fe-W;return P[W*S.cols+j]*(1-z)*(1-q)+P[W*S.cols+pe]*z*(1-q)+P[me*S.cols+j]*(1-z)*q+P[me*S.cols+pe]*z*q};for(let P=0;P<y;P++)L[P]+=T(m.dxCpu,w.cx[P],w.cy[P]),O[P]+=T(m.dyCpu,w.cx[P],w.cy[P])}if(a){const T=await this.readBuffer(A,b);p=new Array(y);for(let P=0;P<y;P++)p[P]=T.slice(P*d*d,(P+1)*d*d)}f={meta:{cols:w.cols,rows:w.rows,windowSize:d,overlap:h,step:w.step,width:n,height:o},x:Float32Array.from(w.cx),y:Float32Array.from(w.cy),dx:L,dy:O,peakRatio:De,snr:Ue,planes:p,flag:new Uint8Array(y)},m={grid:w,dx:this.storage(L),dy:this.storage(O),dxCpu:L,dyCpu:O}}return await this.device.queue.onSubmittedWorkDone(),{field:f,elapsedMs:performance.now()-s}}async splatParticles(t,r,n,o){const i=this.module(ft),a=this.device.createComputePipeline({layout:"auto",compute:{module:i,entryPoint:"splat"}}),s=Math.max(1,Math.ceil(o*1.25)),l=o/(2*Math.SQRT2),u=new Float32Array(n.length*3);n.forEach((h,w)=>{u[w*3]=h.x,u[w*3+1]=h.y,u[w*3+2]=h.peak});const c=this.storage(u),m=this.emptyStorage(t*r*4),f=this.uniformBuffer(new Float32Array([n.length,t,r,s,1/(2*l*l)]).buffer),p=this.device.createBindGroup({layout:a.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:f}},{binding:1,resource:{buffer:c}},{binding:2,resource:{buffer:m}}]}),g=this.device.createCommandEncoder(),d=g.beginComputePass();return d.setPipeline(a),d.setBindGroup(0,p),d.dispatchWorkgroups(Math.ceil((2*s+1)**2/64),n.length),d.end(),this.device.queue.submit([g.finish()]),this.readBuffer(m,t*r)}}const D={epsilon:.1,threshold:2};function Ae(e){const t=e.length;if(t===0)return 0;const r=t>>1;return t%2?e[r]:.5*(e[r-1]+e[r])}function mt(e,t=D){const{cols:r,rows:n}=e.meta,o=s=>{const l=[];for(let u=0;u<n;u++)for(let c=0;c<r;c++){const m=u*r+c,f=[];for(let y=-1;y<=1;y++)for(let v=-1;v<=1;v++){if(y===0&&v===0)continue;const B=u+y,M=c+v;if(B<0||B>=n||M<0||M>=r)continue;const x=B*r+M;e.flag[x]!==1&&f.push(s[x])}if(f.length<4)continue;const p=[...f].sort((y,v)=>y-v),g=Ae(p),d=p.map(y=>Math.abs(y-g)).sort((y,v)=>y-v),h=Ae(d);Math.abs(s[m]-g)/(h+t.epsilon)>t.threshold&&l.push(m)}return l},i=o(e.dx),a=o(e.dy);return Array.from(new Set([...i,...a]))}function gt(e,t=D){const r=mt(e,t);for(const a of r)e.flag[a]=1;const{cols:n,rows:o}=e.meta;let i=new Set(r);for(;i.size>0;){const a=[];for(const s of i){const l=s/n|0,u=s%n;let c=0,m=0,f=0;for(let p=-1;p<=1;p++)for(let g=-1;g<=1;g++){if(p===0&&g===0)continue;const d=l+p,h=u+g;if(d<0||d>=o||h<0||h>=n)continue;const w=d*n+h;if(e.flag[w]===1)continue;const y=1/Math.hypot(p,g);c+=y,m+=y*e.dx[w],f+=y*e.dy[w]}c>0&&(e.dx[s]=m/c,e.dy[s]=f/c,e.flag[s]=2,a.push(s))}if(a.length===0)break;for(const s of a)i.delete(s)}return r}function yt(e){const r=new Array(20).fill(0);let n=0;for(let i=0;i<e.dx.length;i++)if(e.flag[i]!==1)for(const a of[e.dx[i],e.dy[i]]){const s=a-Math.floor(a);r[Math.min(19,Math.floor(s*20))]++,n++}if(n===0)return 0;let o=0;for(const i of r)o+=Math.abs(i/n-1/20);return o/2}function ht(e,t){const r=e.dx.length;let n=0,o=0,i=0,a=0,s=0,l=0,u=0;for(let c=0;c<r;c++){if(e.flag[c]===1)continue;n++;const m=Math.hypot(e.dx[c],e.dy[c]);if(o+=m,i=Math.max(i,m),a+=e.peakRatio[c],s+=e.snr[c],t){const f=e.dx[c]-t.dx[c],p=e.dy[c]-t.dy[c];l+=f*f+p*p,u+=2}}return{totalVectors:r,validVectors:n,outlierFraction:(r-n)/r,rmsePx:t&&u?Math.sqrt(l/u):void 0,meanDisplacement:n?o/n:0,maxDisplacement:i,meanPeakRatio:n?a/n:0,meanSnr:n?s/n:0,peakLockingIndex:yt(e)}}let Z;async function bt(){return Z===void 0&&(Z=await pt()?await ae.create():null),Z}async function wt(e,t,r,n,o,i,a){const s=await bt(),l=s&&o.passes.every(d=>d.windowSize<=64);let u,c,m;if(l&&s)try{const d=await s.runCorrelation(e,t,r,n,o,a.storePlanes);u=d.field,c=d.elapsedMs,m="webgpu"}catch(d){console.warn("WebGPU 处理失败，回退 CPU：",d);const h=Ie(e,t,r,n,o,a.storePlanes);u=h.field,c=h.elapsedMs,m="cpu"}else{const d=Ie(e,t,r,n,o,a.storePlanes);u=d.field,c=d.elapsedMs,m="cpu"}const f=gt(u,D),p=a.flow&&a.dt!==void 0?it((d,h)=>rt(a.flow,d,h),a.dt,u):void 0,g=ht(u,p);return{id:et("res"),imagePairId:i,config:o,field:u,post:{epsilon:D.epsilon,threshold:D.threshold,replaced:f},stats:g,elapsedMs:c,backend:m,createdAt:Date.now()}}const Y=new Set;async function H(e){const t=e.imagePairIds.filter(r=>!e.completedPairs.includes(r));for(const r of t){if(Y.has(e.id)){e.status="paused",await R(e);return}const n=await Qe(r);if(!n||!n.frameA||!n.frameB)continue;const[o,i]=await Promise.all([xe(n.frameA),xe(n.frameB)]),a=e.config,s=await wt(o,i,n.width,n.height,a,n.id,{backend:"auto",storePlanes:!1,flow:n.flowParams,dt:n.syntheticConfig?.dt});await Ze(s),e.completedPairs.push(r),e.resultIds.push(s.id),e.status="running",await R(e);const l={type:"progress",jobId:e.id,done:e.completedPairs.length,total:e.imagePairIds.length,currentPair:n.name,backend:s.backend};self.postMessage(l)}e.status="done",await R(e),self.postMessage({type:"done",jobId:e.id})}self.onmessage=async e=>{const t=e.data;try{if(t.type==="pause"&&t.jobId){Y.add(t.jobId);return}if(t.type==="resume"&&t.jobId){Y.delete(t.jobId);const n=(await V()).find(o=>o.id===t.jobId);n&&n.status==="paused"&&(n.status="running",await R(n),await H(n));return}if(t.type==="start"&&t.jobId){Y.delete(t.jobId);const n=(await V()).find(o=>o.id===t.jobId);n&&await H(n);return}if(t.type==="rescan"){const r=await V();for(const n of r)(n.status==="queued"||n.status==="running")&&n.completedPairs.length<n.imagePairIds.length&&(n.status="running",await R(n),await H(n))}}catch(r){const n=r instanceof Error?r.message:String(r);if(t.jobId){const i=(await V()).find(a=>a.id===t.jobId);i&&(i.status="error",i.error=n,await R(i))}self.postMessage({type:"error",jobId:t.jobId,message:n})}};
