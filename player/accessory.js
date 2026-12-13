import * as T from 'three';
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));

// A front-facing T pose has a narrow wrist followed by a wider silhouette.
// Trim only background connected to the outside, retaining white clothes.
export function separate(input){
  const w=input.width,h=input.height,n=w*h,src=input.getContext('2d').getImageData(0,0,w,h),a=src.data;
  const queue=new Int32Array(n);let head=0,end=0;
  const transparent=[0,w-1,n-w,n-1].some(i=>a[4*i+3]<32);
  if(!transparent){
    const same=i=>Math.max(Math.abs(a[4*i]-a[0]),Math.abs(a[4*i+1]-a[1]),Math.abs(a[4*i+2]-a[2]))<38;
    const visited=new Uint8Array(n);
    function seed(i){if(!visited[i]){visited[i]=1;if(same(i))queue[end++]=i;}}
    for(let i=0;i<w;i++){seed(i);seed(n-w+i);}
    for(let i=0;i<n;i+=w){seed(i);seed(i+w-1);}
    while(head<end){
      const i=queue[head++];a[i*4+3]=0;
      if(i%w)seed(i-1);if(i%w<w-1)seed(i+1);if(i>=w)seed(i-w);if(i<n-w)seed(i+w);
    }
  }
  const counts=new Int32Array(w);let l=w,r=0,top=h,bottom=0;
  for(let i=0;i<n;i++)if(a[4*i+3]>60){
    const x=i%w,y=Math.floor(i/w);counts[x]++;
    l=Math.min(x,l);r=Math.max(x,r);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  if(r-l<32||bottom-top<32)throw Error('اختر صورة أوضح بخلفية شفافة أو موحّدة.');
  const span=r-l,H=bottom-top;
  let weighted=0,mass=0;
  for(let i=l;i<=r;i++){
    const weight=counts[i]**3;weighted+=weight*i;mass+=weight;
  }
  let legs=0,legMass=0;
  for(let y=Math.floor(top+.66*H);y<=bottom;y++)for(let x=l;x<=r;x++){
    if(a[(y*w+x)*4+3]>64){legs+=x;legMass++;}
  }
  const centre=Math.round(legMass?legs/legMass:weighted/mass),cuts={};
  let best=-Infinity,cut=0,sign=1;
  for(const s of [-1,1]){
    const edge=s<0?l:r;
    let peak=0,sideBest=-Infinity;
    for(let d=0;d<span*.38;d++){
      const x=edge-s*d;
      peak=Math.max(peak,counts[x]);
      if(d<.045*span||Math.abs(x-centre)<span*.17)continue;
      let edgeWeight=0,overlap=0;
      for(let y=top;y<=bottom;y++){
        const i=(y*w+x)*4,j=i-s*4;
        if(a[i+3]<60||a[j+3]<60)continue;
        overlap++;edgeWeight+=Math.min(1,(Math.abs(a[i]-a[j])+Math.abs(a[i+1]-a[j+1])+Math.abs(a[i+2]-a[j+2]))/200);
      }
      const border=overlap>H*.009?edgeWeight/overlap:0;
      const score=(peak-1.6*counts[x])/H-.92*Math.abs(Math.abs(x-centre)/H-.49)-.1*d/span+.063*border;
      if(score>sideBest){sideBest=score;cuts[s]=x+(s<0?1:0);}
      if(score>best){best=score;sign=s;cut=cuts[s];}
    }
    cuts[s]??=Math.round(edge-s*span*.16);
  }
  cut=cuts[sign];
  const mask=canvas(w,h),ctx=mask.getContext('2d',{willReadFrequently:true});ctx.putImageData(src,0,0);
  const mark=canvas(w,h),pen=mark.getContext('2d',{willReadFrequently:true});
  function reset(){
    pen.clearRect(0,0,w,h);pen.fillStyle='#ffae26';
    pen.fillRect(sign>0?cut:0,0,sign>0?w-cut:cut,h);
  }
  reset();
  function paint(x0,y0,x,y,size,remove){
    pen.globalCompositeOperation=remove?'destination-out':'source-over';
    pen.strokeStyle='#ffae26';pen.lineCap='round';pen.lineWidth=size;pen.beginPath();
    pen.moveTo(x0,y0);pen.lineTo(x+.001,y);pen.stroke();pen.globalCompositeOperation='source-over';
  }
  function preview(c){
    const g=c.getContext('2d');g.clearRect(0,0,c.width,c.height);
    g.drawImage(mask,0,0,c.width,c.height);g.globalCompositeOperation='source-atop';
    g.globalAlpha=.6;g.drawImage(mark,0,0,c.width,c.height);g.globalAlpha=1;g.globalCompositeOperation='source-over';
  }
  function split(){
    const m=pen.getImageData(0,0,w,h).data;
    const parts=[0,1].map(()=>({l:w,r:0,t:h,b:0,count:0}));
    for(let i=0;i<n;i++)if(a[4*i+3]>32){
      const b=parts[+(m[4*i+3]>127)],x=i%w,y=Math.floor(i/w);
      b.l=Math.min(b.l,x);b.r=Math.max(b.r,x);b.t=Math.min(b.t,y);b.b=Math.max(b.b,y);b.count++;
    }
    const [body,obj]=parts;
    if(obj.count<40||body.count<120)throw Error('حدّد الإكسسوار باللون الذهبي واترك الجسم دون تلوين.');
    function crop(b,which){
      const c=canvas(b.r-b.l+1,b.b-b.t+1),g=c.getContext('2d'),im=g.createImageData(c.width,c.height);
      for(let y=b.t;y<=b.b;y++)for(let x=b.l;x<=b.r;x++){
        const i=4*(y*w+x);if(+(m[i+3]>127)!==which)continue;
        const j=4*((y-b.t)*c.width+x-b.l);
        for(let k=0;k<4;k++)im.data[j+k]=a[i+k];
      }
      g.putImageData(im,0,0);return c;
    }
    const photo=crop(obj,1),person=crop(body,0);
    const hand=obj.r+obj.l>body.l+body.r?'l':'r';
    const width=Math.max(photo.width,photo.height);
    let sx=0,sy=0,num=0;
    for(let y=obj.t;y<=obj.b;y++)for(let x=obj.l;x<=obj.r;x++){
      const i=y*w+x;
      if(!a[4*i+3]||m[4*i+3]<128)continue;
      for(const q of [i-w,i+w,i-1,i+1])if(q>=0&&q<n&&a[4*q+3]>60&&m[4*q+3]<128){sx+=x;sy+=y;num++;break;}
    }
    const position=[((num?sx/num:(obj.l+obj.r)/2)-body.l)/person.width,((num?sy/num:(obj.t+obj.b)/2)-body.t)/person.height];
    return {photo,person,hand,position,size:clamp(width/person.height,.08,.54),
      anchor:num?[(sx/num-obj.l)/photo.width,(sy/num-obj.t)/photo.height]:[.5,.65]};
  }
  return {preview,paint,split,reset,flip(){sign*=-1;cut=cuts[sign];reset();}};
}

// Photo fallback: rounded, textured volume from a small alpha grid, including side walls.
function relief(image){
  const ratio=image.width/image.height,w=Math.max(3,Math.round(42*Math.min(1,ratio))),h=Math.max(3,Math.round(42*Math.min(1,1/ratio)));
  const g=canvas(w,h).getContext('2d');g.drawImage(image,0,0,w,h);
  const alpha=g.getImageData(0,0,w,h).data;
  const inside=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&alpha[(y*w+x)*4+3]>=48;
  const pts=[],uv=[],idx=[],factor=Math.max(w,h);
  for(let y=0;y<=h;y++)for(let x=0;x<=w;x++){
    let rad=0;
    while(rad<6&&inside(x-1-rad,y)&&inside(x+rad,y)&&inside(x,y-1-rad)&&inside(x,y+rad))rad++;
    for(const z of [1,-1]){
      pts.push((x-w/2)/factor,(h/2-y)/factor,z*(.023+.011*rad));
      uv.push(x/w,1-y/h);
    }
  }
  const quad=(a,b,c,d)=>idx.push(a,b,c,a,c,d);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(inside(x,y)){
    const a=2*(y*(w+1)+x),b=a+2,c=b+2*(w+1),d=c-2;
    quad(a,d,c,b);quad(a+1,b+1,c+1,d+1);
    if(!inside(x-1,y))quad(a,a+1,d+1,d);
    if(!inside(x+1,y))quad(c,c+1,b+1,b);
    if(!inside(x,y-1))quad(b,b+1,a+1,a);
    if(!inside(x,y+1))quad(d,d+1,c+1,c);
  }
  const geo=new T.BufferGeometry();geo.setIndex(idx);
  geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
  const map=new T.CanvasTexture(image);map.colorSpace=T.SRGBColorSpace;
  return new T.Mesh(geo,new T.MeshBasicMaterial({map,side:T.DoubleSide,alphaTest:.1}));
}
export function disposeCharm(o){
  const a=o.charm;if(!a)return;
  a.node.removeFromParent();o.charm=null;
  if(a.flat){a.flat.material.map.dispose();a.flat.material.dispose();a.flat.geometry.dispose();}
}
export function loadCharm(o,p,parent,picOf,load){
  if(o.charm?.p===p)return o.charm?.ready;
  disposeCharm(o);if(!p?.photo)return;
  const node=new T.Group();node.name='Hand accessory';node.visible=false;parent.add(node);
  const a=o.charm={p,node};
  a.ready=(async()=>{
    const img=await picOf(p.photo,null,384);if(!img||o.charm!==a)return;
    const r=img.c.width/img.c.height;
    const [x,y]=p.anchor||[.5,.5];
    const off=new T.Vector3((.5-x)*Math.min(1,r),(y-.5)*Math.min(1,1/r),0);
    if(p.model){
      try{
        const model=(await load(p.model)).scene.clone(true);
        if(o.charm!==a)return;
        const box=new T.Box3().setFromObject(model),s=box.getSize(new T.Vector3()),d=Math.max(s.x,s.y,s.z);
        if(!(d>0&&Number.isFinite(d)))throw Error();
        const holder=new T.Group();holder.add(model);holder.scale.setScalar(1/d);
        holder.position.copy(off).addScaledVector(box.getCenter(new T.Vector3()),-1/d);
        node.add(holder);return;
      }catch{ /* A texture remains usable if the optional GLB is unavailable. */ }
    }
    if(o.charm!==a)return;
    a.flat=relief(img.c);a.flat.position.copy(off);node.add(a.flat);
  })().catch(()=>{a.failed=true;});
  return a.ready;
}
const finger=new T.Vector3(),rot=new T.Quaternion(),m=new T.Matrix4();
function findHand(root,side){
  let hand=null,index=null;
  const word=side==='l'?'left':'right';
  root.traverse(b=>{
    if(!b.isBone)return;
    const name=b.name.toLowerCase().replace(/[^a-z0-9]/g,'');
    if(name==='hand'+side||name.endsWith(word+'hand')||name===side+'hand'||name==='wrist'+side)hand=b;
    if(name==='middle01'+side||name.endsWith(word+'handmiddle1'))index=b;
  });
  return {hand,index};
}
export function drawCharm(o,t,size){
  const a=o.charm;if(!a)return;
  const {p,node}=a;node.visible=false;
  if(!node.children.length)return;
  const root=o.root||o.model?.holder,side=p.hand==='l'?'l':'r';
  if(root){
    if(root!==a.root||side!==a.side){a.root=root;a.side=side;a.joint=findHand(root,side);}
    const {hand,index}=a.joint;
    if(!hand){a.missing=true;return;}
    hand.getWorldPosition(node.position);
    if(index)node.position.lerp(index.getWorldPosition(finger),.82);
    a.missing=false;
    // Derive orientation from the current pose only, so seeking a take is deterministic.
    (o.pivot||root).getWorldQuaternion(node.quaternion);
    if(index){
      finger.sub(node.position).applyQuaternion(rot.copy(node.quaternion).invert()).normalize();
      node.rotateZ(.32*finger.x);
    }
  }else if(o.bot&&o.bot.visible){
    o.bot.updateWorldMatrix(true,false);o.bot.getMatrixAt(o.bot.userData.glove[side],m);
    node.position.setFromMatrixPosition(m).applyMatrix4(o.bot.matrixWorld);
    o.bot.getWorldQuaternion(node.quaternion);
  }else if(o.mesh&&o.custom){
    const [u,v]=p.position||[.5,.25];
    node.position.set((side==='l'?1:-1)*Math.abs(u-.5),.5-v,.035);
    o.mesh.localToWorld(node.position);o.mesh.getWorldQuaternion(node.quaternion);
  }else return;
  node.scale.setScalar(size*clamp(+p.size||.22,.04,.65));
  node.rotateZ((p.angle||0)*Math.PI/180);
  if(p.motion==='sway')node.rotateZ(.24*Math.sin(t*4));
  if(p.motion==='twirl')node.rotateZ(t*2.5);
  node.visible=true;
}
