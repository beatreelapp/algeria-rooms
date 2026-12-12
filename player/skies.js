// Project the same world direction on every sky surface, independent of
// camera translation, wall UVs and vertex displacement.
export function createSkies(T, rooms, imageCanvas, getMedia, storeMedia, save, refresh) {
  const sources = new Map(), panels = new Map(), choices = {}, versions = [];
  function material(texture) {
    return new T.ShaderMaterial({
      uniforms: { panorama: {value:texture} },
      vertexShader: `
        varying vec3 ray;
        void main(){
          vec4 world = modelMatrix * vec4(position,1.);
          ray = world.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: `
        uniform sampler2D panorama;
        varying vec3 ray;
        void main(){
          vec3 d = normalize(ray);
          vec2 st = vec2(atan(d.z,d.x)*0.159154943, asin(clamp(d.y,-1.,1.))*0.318309886) + 0.5;
          // A longitude wrap must not force a blurry mip level across the join.
          vec2 dx = dFdx(st), dy = dFdy(st);
          dx.x -= floor(dx.x+.5);
          dy.x -= floor(dy.x+.5);
          gl_FragColor = textureGrad(panorama,st,dx,dy);
          float seam = min(st.x,1.-st.x);
          if (seam < .012) {
            vec4 other = textureGrad(panorama,vec2(1.-st.x,st.y),dx,dy);
            gl_FragColor = mix(other,gl_FragColor,.5+.5*smoothstep(0.,.012,seam));
          }
          #include <colorspace_fragment>
        }`
    });
  }
  async function load(ref, file) {
    const src = ref === 'blue' ? 'skies/blue.webp' : file || await getMedia(ref);
    if (!src) throw Error('missing sky');
    const {c,url} = await imageCanvas(src,2048);
    if (typeof src !== 'string') URL.revokeObjectURL(url);
    const texture = new T.CanvasTexture(c);
    texture.colorSpace = T.SRGBColorSpace;
    texture.wrapS = T.RepeatWrapping;
    return material(texture);
  }
  function release(entry) {
    if (!entry || --entry.uses) return;
    sources.delete(entry.key);
    if (entry.mat) {
      entry.mat.uniforms.panorama.value.dispose();
      entry.mat.dispose();
    }
  }
  function paint(r) {
    for (const mesh of r.skyFaces) {
      mesh.userData.originalSky ||= mesh.material;
      mesh.material = r.panorama?.mat || mesh.userData.originalSky;
    }
    for (const lamp of r.ceilingLights || []) lamp.visible = !r.panorama;
  }
  async function choose(k, ref, file) {
    const r = rooms[k], note = panels.get(k), version = versions[k] = (versions[k]||0)+1;
    let entry;
    if (note) note.textContent = 'جارٍ تحميل السماء…';
    try {
      if (ref !== 'original') {
        const key = ref.h || ref;
        entry = sources.get(key);
        if (!entry) {
          entry = {key,uses:0,ready:load(ref,file)};
          sources.set(key,entry);
        }
        entry.uses++;
        entry.mat = await entry.ready;
        if (file) ref = await storeMedia(file,file.name);
      }
    } catch (e) {
      release(entry);
      if (note && versions[k]===version) note.textContent='تعذّر تحميل السماء. جرّب صورة أخرى.';
      return false;
    }
    if (versions[k]!==version) { release(entry); return false; }
    release(r.panorama);
    r.panorama = entry;
    choices[k] = ref;
    paint(r);
    refresh(k);
    if (note) note.textContent = ref==='blue' ? 'سماء زرقاء' : ref==='original' ? 'المشهد الأصلي' : ref.name || 'سماء مخصّصة';
    return true;
  }
  function panel(k,parent) {
    const box=document.createElement('div');
    box.className='skyBox';
    box.innerHTML='<h5>السماء 360°</h5><div class="row"><label class="btn pri file">تغيير السماء<input type="file" accept="image/*"></label><button class="btn">الزرقاء</button><button class="btn">الأصلية</button></div><div class="note">اختر صورة بانورامية بعرض ضعف ارتفاعها. تظهر خلف الأجزاء الشفافة من الجدران.</div><div class="note" role="status"></div>';
    panels.set(k,box.querySelector('[role=status]'));
    box.addEventListener('click',e=>e.stopPropagation());
    box.addEventListener('input',e=>e.stopPropagation());
    box.onchange=async e=>{
      e.stopPropagation();
      const f=e.target.files[0]; e.target.value='';
      if (f && await choose(k,{},f)) save();
    };
    box.querySelectorAll('button').forEach((b,i)=>b.onclick=async()=>{
      if (await choose(k,i?'original':'blue')) save();
    });
    parent.before(box);
  }
  async function restore(saved, defaults) {
    const pending=[];
    for (const r of rooms) {
      const blue = defaults && (r.skyMat || r.k===12);
      const ref = saved?.[r.k] || (blue?'blue':'original');
      if (ref==='blue' || ref==='original') pending.push(choose(r.k,ref));
      else await choose(r.k,ref);
    }
    await Promise.all(pending);
  }
  return {panel, restore, paint, snapshot:()=>({...choices})};
}
