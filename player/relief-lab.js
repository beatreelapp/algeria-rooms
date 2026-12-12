/*
Oran trial: walls/2.webp → MoGe-2 ViT-B normal ONNX (Ruicheng, revision
2d247a12, 1008x336) → MogePost + EdgeSnap (.045, 6px) → inverse depth
(1–99th percentiles, median 3, box downsample). No model loaded on device.
Edge splitting adapted from https://github.com/tomosud/Image_to_Mesh_web
js/viewer.js at ca84f22. Depth processing used the same project's JS.
MIT License

Copyright (c) 2026 tomosud

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
async function surface(T) {
  const img = new Image();
  img.src = depthURL;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 301; c.height = 101;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, 301, 101).data;
  const xyz = [], uv = [], indices = [];
  function vertex(i, source) {
    const x = i % 301, y = Math.floor(i / 301);
    const fade = T.MathUtils.smoothstep(Math.min(x, 300-x), 0, 10);
    xyz.push((x-150)*.06, (50-y)*.06, fade * data[source*4]/255);
    uv.push(source%301/300, 1-Math.floor(source/301)/100);
    return xyz.length/3-1;
  }
  for (let i=0; i<301*101; i++) vertex(i,i);
  function quad([a,b,c,d]) { indices.push(a,c,b, b,c,d); }
  const limit = 18; // cap slope across a 6 cm grid cell
  for (let y=0; y<100; y++) for (let x=0; x<300; x++) {
    const a = y*301+x, corners = [a,a+1,a+301,a+302];
    const z = corners.map(i => data[i*4]);
    const lo = Math.min(...z), hi = Math.max(...z);
    if (hi-lo <= limit) { quad(corners); continue; }
    // Extend each layer independently. Never stretch a triangle between layers.
    for (const near of [false,true]) {
      const match = k => (z[k] > (lo+hi)/2) === near;
      const layer = z.filter((_,k) => match(k));
      if (Math.max(...layer)-Math.min(...layer)>limit) continue;
      quad(corners.map((i,k) => {
        if (match(k)) return i;
        const ref = [k^1,k^2,k^3].find(match);
        return vertex(i,corners[ref]);
      }));
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  // Same lighting as the shader-displaced reference.
  const normals = new Float32Array(xyz.length);
  for (let k=2; k<normals.length; k+=3) normals[k]=1;
  g.setAttribute('normal',new T.BufferAttribute(normals,3));
  return g;
}

export async function build(T, room, map, depth, addRelief) {
  const group = new T.Group();
  group.position.set(-room.w/2+.025, room.h/2, -room.d/2);
  group.rotation.y = Math.PI/2;
  const mat = new T.MeshLambertMaterial({map, alphaTest:.4, emissive:0xffffff, emissiveMap:map, emissiveIntensity:.3});
  const fresh = new T.Mesh(await surface(T), mat);
  const fill = new T.Mesh(new T.PlaneGeometry(18,6), mat);
  fill.position.z = -.012;
  const old = new T.Mesh(new T.PlaneGeometry(18,6,300,100),mat.clone());
  addRelief(old.material, depth, null,-9,9);
  old.geometry.computeBoundingSphere();
  old.geometry.boundingSphere.radius += 1.5;
  group.add(fill,fresh,old);
  room.g.add(group);
  return (modern,power) => {
    old.visible = !modern;
    fresh.visible = !!modern;
    fresh.scale.z = Math.max(.0001,power);
    old.material.userData.relief.reliefD.value = power;
  };
}

const depthURL = 'data:image/png;base64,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';
