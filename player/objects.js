import * as THREE from 'three';

// Static props have their own transforms. Never clone or move the game's guests.
export function createObjects({rooms, renderer, scene, getMedia, loadKit, save, roomName, build, canBuild, storeMedia, renderOnly}) {
  const layouts = rooms.map(() => []);
  const cache = new Map(), instances = new Map();
  const clamp = THREE.MathUtils.clamp;
  let active = null, lastRoom = -1;
  const groups = rooms.map(r => {
    const group = new THREE.Group();
    group.name = 'Room objects';
    r.g.add(group);
    return group;
  });
  function focus(k) {
    if (k === lastRoom) return;
    lastRoom = k;
    const here = rooms[k];
    groups.forEach((g,i) => {
      g.visible = i === k || Object.values(here.exits || {}).some(d => d.a === i || d.b === i);
    });
  }
  async function asset(ref) {
    if (!cache.has(ref.h)) {
      const promise = (async () => {
        const [[{GLTFLoader}], blob] = await Promise.all([loadKit(), getMedia(ref)]);
        if (!blob) throw Error('المجسّم غير موجود على الجهاز.');
        const {scene: root} = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), '');
        const box = new THREE.Box3().setFromObject(root, true);
        const size = box.getSize(new THREE.Vector3());
        const longest = Math.max(size.x, size.y, size.z);
        if (!Number.isFinite(longest) || longest <= 0) throw Error('المجسّم فارغ.');
        const center = box.getCenter(new THREE.Vector3());
        const base = new THREE.Group();
        root.position.sub(center.setY(box.min.y));
        base.add(root);
        base.scale.setScalar(1 / longest);
        base.userData.dimensions = [size.x / longest, size.z / longest];
        return base;
      })();
      cache.set(ref.h, promise);
      promise.catch(() => cache.delete(ref.h));
    }
    return cache.get(ref.h);
  }
  function place(r, item, node) {
    const a = THREE.MathUtils.degToRad(item.angle);
    const [w,d] = node.children[0].userData.dimensions;
    const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const x = (w*c+d*s)*item.size/2 + 0.15, z = (w*s+d*c)*item.size/2 + 0.15;
    item.x = clamp(item.x, x-r.w/2, r.w/2-x);
    item.z = clamp(item.z, z-r.d, -z);
    node.position.set(item.x, 0.008, item.z);
    node.rotation.y = a;
    node.scale.setScalar(item.size);
  }
  async function mount(k,item) {
    const base = await asset(item.model);
    if (!layouts[k].includes(item) || instances.has(item)) return;
    const node = new THREE.Group();
    node.add(base.clone());
    place(rooms[k], item, node);
    groups[k].add(node);
    instances.set(item,node);
  }
  async function restore(data) {
    if (!Array.isArray(data)) return;
    // Restore every room's data before the first asynchronous media read.
    layouts.forEach((_,k) => {
      layouts[k] = Array.isArray(data[k]) ? data[k].filter(o => o?.model?.h) : [];
    });
    for (let k=0;k<layouts.length;k++) {
      for (const item of layouts[k]) {
        try { await mount(k,item); }
        catch (e) { if (renderOnly) throw e; console.warn('Room object', k, e); }
      }
      if (!renderOnly) refresh(k);
    }
  }
  const snapshot = () => layouts.map(list => list.map(o => ({...o})));
  const api = {restore, snapshot, focus, draw: () => false};
  if (renderOnly) return api;

  const overlay = document.createElement('div');
  overlay.id = 'objectEditor';
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="objHead"><strong></strong><button class="btn" data-op="view">معاينة</button></div>
    <div class="objTouch"></div>
    <div class="objTools"><div class="objHint"></div>
      <div><button class="btn" data-op="right" aria-label="تدوير يمين">↻</button>
      <button class="btn" data-op="left" aria-label="تدوير يسار">↺</button>
      <button class="btn" data-op="bigger" aria-label="تكبير">＋</button>
      <button class="btn" data-op="smaller" aria-label="تصغير">−</button></div>
      <div><button class="btn pri" data-op="save">حفظ المكان</button>
      <button class="btn" data-op="cancel">إلغاء</button></div>
    </div>`;
  document.body.append(overlay);
  const surface = overlay.querySelector('.objTouch');
  const map = new THREE.Scene(), top = new THREE.OrthographicCamera(-1,1,1,-1,0.1,100);
  const eye = new THREE.PerspectiveCamera(64,1,0.05,80);
  map.background = new THREE.Color(0x171820);
  const lamp = new THREE.DirectionalLight(0xffefd7, 2);
  lamp.position.set(4,8,2);
  map.add(new THREE.HemisphereLight(0xffffff,0x998877,2),lamp);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({color:0x544e49}));
  floor.rotation.x = -Math.PI/2;
  const grid = new THREE.GridHelper(18,18,0xb7a787,0x988c79);
  grid.material.transparent = true; grid.material.opacity = 0.4;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.94,1,56),new THREE.MeshBasicMaterial({color:0xffcb5a,depthTest:false,transparent:true}));
  ring.rotation.x = -Math.PI/2; ring.renderOrder = 20;
  const copies = new THREE.Group();
  map.add(floor,grid,ring,copies);
  const marker = new THREE.Mesh(new THREE.BoxGeometry(1.2,0.04,0.17),new THREE.MeshBasicMaterial({color:0x80e4c4}));
  function edit(k,item) {
    const r = rooms[k], node = instances.get(item);
    if (!node) return;
    copies.clear();
    floor.scale.set(r.w,r.d,1); floor.position.set(0,-0.02,-r.d/2);
    grid.position.z = -r.d/2; grid.scale.set(r.w/18,1,r.d/18);
    for (const [edge,x,z] of [['front',0,-r.d],['back',0,0],['left',-r.w/2,-r.d/2],['right',r.w/2,-r.d/2]]) {
      if (!r.exits?.[edge]) continue;
      const door = marker.clone(); door.position.set(x,0,z); if (x) door.rotation.y = Math.PI/2; copies.add(door);
    }
    if (r.prop) {
      const prop = marker.clone();
      prop.scale.set(r.prop.r*2/1.2,1,r.prop.r*2/0.17);
      prop.position.set(r.prop.lx,0,r.prop.lz); copies.add(prop);
    }
    for (const other of groups[k].children) if (other !== node) copies.add(other.clone());
    const copy = node.clone(); copies.add(copy);
    active = {k,r,item,node,copy,old:{...item},preview:false,dirty:true,orbit:0};
    overlay.hidden = false;
    document.body.classList.add('placingObject');
    overlay.querySelector('strong').textContent = roomName(k);
    update();
  }
  function update() {
    const a = active;
    place(a.r,a.item,a.node);
    a.copy.position.copy(a.node.position); a.copy.rotation.copy(a.node.rotation); a.copy.scale.copy(a.node.scale);
    ring.position.copy(a.copy.position); ring.scale.setScalar(Math.max(0.5,a.item.size*0.68));
    overlay.querySelector('.objHint').textContent = (a.preview ? 'اسحب لتغيير زاوية النظر' : 'اسحب الغرض أو المس مكانه الجديد') + ' · ' + a.item.size.toFixed(1) + ' م';
    overlay.querySelector('[data-op=view]').textContent = a.preview ? 'المخطط' : 'معاينة';
    a.dirty = true;
  }
  function close(commit) {
    const a = active;
    pointer=null;
    if (!commit) { Object.assign(a.item,a.old); place(a.r,a.item,a.node); }
    else save();
    active = null; copies.clear(); overlay.hidden = true;
    document.body.classList.remove('placingObject');
    lastRoom = -1;
    refresh(a.k);
  }
  overlay.addEventListener('click', e => {
    const op = e.target.closest('[data-op]')?.dataset.op;
    if (!op || !active) return;
    const o = active.item;
    if (op === 'save' || op === 'cancel') return close(op === 'save');
    if (op === 'view') active.preview = !active.preview;
    if (op === 'left' || op === 'right') o.angle = (o.angle + (op === 'left' ? 15 : 345)) % 360;
    if (op === 'bigger' || op === 'smaller') o.size = clamp(Math.round(o.size*10) + (op === 'bigger' ? 1 : -1),2,50)/10;
    update();
  });
  let pointer = null, prevX = 0;
  function drag(e) {
    if (!active || pointer !== e.pointerId) return;
    if (active.preview) active.orbit += (prevX-e.clientX)*0.012;
    else {
      const a = active;
      a.item.x = (e.clientX-innerWidth/2)*a.units;
      a.item.z = (e.clientY-a.center)*a.units-a.r.d/2;
    }
    prevX = e.clientX; update();
  }
  surface.onpointerdown = e => {
    if (pointer !== null || !active?.units) return;
    pointer=e.pointerId; prevX=e.clientX; surface.setPointerCapture(pointer); drag(e);
  };
  surface.onpointermove = drag;
  surface.onlostpointercapture = () => {pointer=null;};
  api.draw = () => {
    if (!active) return false;
    const a=active, r=a.r, w=innerWidth, h=innerHeight;
    if (!a.dirty && a.w===w && a.h===h) return true;
    a.dirty=false; a.w=w; a.h=h;
    const rect=surface.getBoundingClientRect();
    a.units=Math.max((r.w+0.9)/w,(r.d+0.9)/Math.max(1,rect.height));
    a.center=rect.top+rect.height/2;
    if (!a.preview) {
      top.left=-w*a.units/2; top.right=-top.left; top.top=h*a.units/2; top.bottom=-top.top;
      top.position.set(0,20,-r.d/2+(h/2-a.center)*a.units);
      top.rotation.x=-Math.PI/2; top.updateProjectionMatrix(); renderer.render(map,top);
    } else {
      focus(a.k);
      const target = a.node.getWorldPosition(new THREE.Vector3());
      target.y = a.item.size*0.32;
      const d=Math.max(1.25,a.item.size*1.35/Math.min(1,w/h));
      const angle=a.orbit+Math.atan2(-a.item.x,-r.d/2-a.item.z);
      eye.position.set(r.ox+clamp(a.item.x+d*Math.sin(angle),-r.w/2+0.3,r.w/2-0.3),
        Math.min(r.h-0.4,1.3+a.item.size*0.55),r.oz+clamp(a.item.z+d*Math.cos(angle),-r.d+0.3,-0.3));
      eye.aspect=w/h; eye.lookAt(target); eye.updateProjectionMatrix(); renderer.render(scene,eye);
    }
    return true;
  };
  function releaseUnused(key) {
    if (layouts.some(list=>list.some(o=>o.model.h===key))) return;
    const pending=cache.get(key);
    cache.delete(key);
    pending?.then(base=>{
      const resources=new Set();
      base.traverse(o=>{
        if (!o.isMesh) return;
        resources.add(o.geometry);
        for (const mat of [].concat(o.material)) {
          resources.add(mat);
          for (const value of Object.values(mat)) if (value?.isTexture) resources.add(value);
        }
      });
      resources.forEach(v=>v.dispose());
    },()=>{});
  }
  const panels = new Map();
  function refresh(k) {
    const panel = panels.get(k); if (!panel) return;
    const list = panel.querySelector('.objList');
    list.replaceChildren();
    layouts[k].forEach((item,i) => {
      const line=document.createElement('div'); line.className='row';
      const name=document.createElement('span'); name.textContent=(i+1)+'. '+item.label;
      const move=document.createElement('button'); move.className='btn'; move.textContent='تحريك'; move.disabled=!instances.has(item);
      move.onclick=()=>edit(k,item);
      const del=document.createElement('button'); del.className='btn'; del.textContent='حذف';
      del.onclick=()=>{
        if (!confirm('حذف هذا الغرض من الغرفة؟')) return;
        instances.get(item)?.removeFromParent(); instances.delete(item);
        layouts[k].splice(layouts[k].indexOf(item),1); releaseUnused(item.model.h); save(); refresh(k);
      };
      line.append(name,move,del); list.append(line);
    });
  }
  api.panel=(k,box)=>{
    panels.set(k,box);
    box.innerHTML=`<h5>أغراض الغرفة · Objet 3D</h5>
      <div class="row"><label class="btn file">اختر صورة<input type="file" accept="image/*"></label>
      <button class="btn pri" disabled>تحويل إلى Objet 3D</button></div>
      <div class="note objInfo">التحويل يرفع الصورة إلى مستودع اللعبة العام.</div><div class="objList"></div>`;
    const input=box.querySelector('input'), button=box.querySelector('button'), info=box.querySelector('.objInfo');
    let file;
    input.onchange=e=>{
      e.stopPropagation(); file=input.files[0]; button.disabled=!file;
      info.textContent=file ? file.name+' · ستُنشر الصورة في مستودع اللعبة العام.' : 'اختر صورة الغرض';
    };
    button.onclick=async()=>{
      if (!file) return;
      if (!canBuild()) {info.textContent='اربط GitHub في إعدادات التصوير أولًا.';return;}
      button.disabled=true;
      try {
        const selected=file;
        const ref=await storeMedia(selected,selected.name);
        await build(k,ref);
      } catch {info.textContent='تعذّر فتح الصورة. اخترها من جديد.';}
      finally {button.disabled=false;}
    };
    refresh(k);
  };
  api.add=async(k,model,source,id)=>{
    const existing=layouts[k].find(o=>o.id===id);
    if (existing) {await mount(k,existing);return existing;}
    const r=rooms[k], i=layouts[k].length;
    const item={model,id,label:source.name || 'غرض',x:i%2 ? 1.7 : -1.7,z:-r.d/2-2.5+(Math.floor(i/2)%4)*1.8,size:1.6,angle:0};
    layouts[k].push(item);
    try {await mount(k,item);} catch(e){layouts[k].splice(layouts[k].indexOf(item),1);throw e;}
    save(); refresh(k); return item;
  };
  api.edit=edit;
  return api;
}
