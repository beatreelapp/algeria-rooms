import * as T from 'three';
export const gear={Sword_Golden:'سيف ذهبي',Shield_Celtic_Golden:'درع',Hammer_Double:'مطرقة',LightningGun:'قاذف البرق',RayGun:'مسدّس فضائي',Rifle:'رشّاش',none:'بلا معدّات'};
export const effects={Burst:'شرارة',Flame:'لهب',Thunder:'برق',Cloud:'غبار',none:'بلا مؤثر'};
export const moves={arc:'رمية مقوّسة',spin:'دوران وعودة',pulse:'نبضة ثابتة'};
export const tones={wind:'اندفاع',zap:'طاقة',none:'صامت'};
const geometries=new Map(), maps=new Map();
let pack;
function geometry(key,models){
  if(geometries.has(key))return geometries.get(key);
  const [v,f]=models[key],xyz=[],rgb=[],color=new T.Color();
  for(let i=0;i<f.length;i+=4){
    color.setHex(f[i+3]);
    for(let j=0;j<3;j++){
      const n=f[i+j]*3,x=v[n]/1000,y=v[n+1]/1000,z=v[n+2]/1000;
      if(['Rifle','RayGun','LightningGun'].includes(key))xyz.push(y,z,x);
      else xyz.push(x,z,-y);
      rgb.push(color.r,color.g,color.b);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.computeVertexNormals();geometries.set(key,g);return g;
}
function texture(k,url){
  if(!maps.has(k))maps.set(k,new T.TextureLoader().loadAsync(url).then(t=>{
    t.colorSpace=T.SRGBColorSpace;return t;
  }).catch(e=>{maps.delete(k);throw e;}));
  return maps.get(k);
}
export function clearPower(owner){
  const rig=owner.powerRig;
  if(!rig)return;
  owner.powerRig=null;rig.group.removeFromParent();
  for(const node of rig.group.children){
    if(node.userData.ownMap)node.material.map.dispose();
    node.material.dispose();
  }
}
export function bindPower(owner,p,parent,picOf){
  if(owner.powerRig?.p===p)return owner.powerRig?.ready;
  clearPower(owner);
  if(!p)return;
  const group=new T.Group();group.name='Character power';group.visible=false;
  const rig=owner.powerRig={p,group};parent.add(group);
  rig.ready=(async()=>{
    const {models,textures}=await (pack??=import('./power-pack.js?v=1'));
    const [map,img]=await Promise.all([
      Object.hasOwn(textures,p.fx)?texture(p.fx,textures[p.fx]):null,
      p.item==='photo'&&p.photo?picOf(p.photo,null,256):null
    ]);
    if(owner.powerRig!==rig)return false;
    if(p.item==='photo'&&!img)throw Error('photo');
    if(img){
      const t=new T.CanvasTexture(img.c);t.colorSpace=T.SRGBColorSpace;
      const item=rig.item=new T.Sprite(new T.SpriteMaterial({map:t,depthWrite:false}));
      item.userData.ownMap=true;
      const r=img.c.width/img.c.height;item.scale.set(Math.min(r,1),Math.min(1/r,1),1);group.add(item);
    }else if(Object.hasOwn(models,p.item)){
      rig.item=new T.Mesh(geometry(p.item,models),new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.65,emissive:0x28221e}));
      group.add(rig.item);
    }
    if(map){
      rig.fx=new T.Sprite(new T.SpriteMaterial({map,blending:T.AdditiveBlending,depthWrite:false,
        color:({Burst:0xffae51,Thunder:0x6bbaff,Cloud:0xeccba2,Flame:0xffa248})[p.fx]}));
      group.add(rig.fx);
    }
    return true;
  })().catch(()=>{if(owner.powerRig===rig)rig.failed=true;return false;});
  return rig.ready;
}
// A cosmetic cast uses the same timeline on stage, in the city and in a recorded take.
export function animatePower(owner,cam,base,size,age,reduced,preview=false){
  const rig=owner.powerRig;if(!rig)return;
  const {group,item,fx,p}=rig;
  group.visible=true;
  const u=Math.min(1,Math.max(0,age/1.05)),wave=Math.sin(Math.PI*u);
  const dx=cam.position.x-base.x,dz=cam.position.z-base.z,d=Math.max(.01,Math.hypot(dx,dz));
  const spin=p.move==='spin',arc=p.move==='arc';
  const reach=reduced||(!arc&&!spin)?0:wave*(preview ? .29:Math.min(.5,Math.max(0,1-1.75/d)));
  const side=preview&&owner.solo?0:size*(.325*(1-wave)+(spin ? .27*Math.sin(2*Math.PI*u):0));
  const forward=Math.min(.18*size,d*.38)+reach*d;
  group.position.set(base.x+(dx*forward+dz*side)/d,base.y+size*(.56+(arc&&!reduced ? .18*wave:0)),base.z+(dz*forward-dx*side)/d);
  group.rotation.y=Math.atan2(dx,dz);
  const scale=preview?(owner.solo?1.18:size*.38):Math.min(size*(.32+.045*wave),.37*(d-forward));
  group.scale.setScalar(scale);
  if(item){
    const roll=(spin&&!reduced?Math.PI*2*u:0)+(p.item.startsWith('Sword')||p.item==='Hammer_Double'?-.48:0);
    if(item.isSprite)item.material.rotation=roll;
    else item.rotation.set(0,.15+wave*.3,roll);
  }
  if(fx){
    const s=(item?1.42:1.04)*(1+wave*.52);
    fx.scale.set(s*(p.fx==='Thunder' ? .45:1),s*(p.fx==='Cloud' ? .52:1),1);
    fx.position.z=-.12;
    fx.material.opacity=(item ? .24:.68)+(reduced ? .14:.54)*wave;
    fx.material.rotation=p.fx==='Burst'?u*1.57:0;
  }
}
