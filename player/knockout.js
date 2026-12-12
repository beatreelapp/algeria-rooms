import * as THREE from 'three';

const bars = new Map();
function barTexture(hp) {
  if (bars.has(hp)) return bars.get(hp);
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 24;
  const g = canvas.getContext('2d');
  g.fillStyle = '#211b1c'; g.fillRect(0, 0, 256, 24);
  g.fillStyle = '#674447'; g.fillRect(4, 4, 248, 16);
  g.fillStyle = hp > 50 ? '#6ce397' : hp > 25 ? '#ffc557' : '#ff5454';
  g.fillRect(4, 4, 248 * hp / 100, 16);
  g.fillStyle = '#211b1c';
  for (let i = 1; i < 4; i++) g.fillRect(3 + 62 * i, 4, 2, 16);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  bars.set(hp, map);
  return map;
}

export function paintEnemyHealth(c, world, camera, size, scare) {
  const player = camera.position;
  const d = Math.hypot(player.x - c.pos.x, player.z - c.pos.z);
  const visible = !scare && c.active && c.hp > 0 && d < 5;
  if (!visible) {
    if (c.bar) c.bar.visible = false;
    return;
  }
  if (!c.bar) {
    c.bar = new THREE.Sprite(new THREE.SpriteMaterial({
      map: barTexture(c.hp), depthWrite: false, toneMapped: false, fog: false
    }));
    world.add(c.bar);
  }
  c.bar.visible = true;
  c.bar.material.map = barTexture(c.hp);
  const w = Math.min(0.82, d * 0.26);
  // Keep the bar clear of the head and the top controls at close range.
  const height = Math.min(size + 0.17, player.y + d *
    Math.tan(camera.rotation.x + THREE.MathUtils.degToRad(camera.fov * 0.33)));
  c.bar.position.set(c.pos.x, height, c.pos.z).lerp(player, 0.32);
  c.bar.scale.set(w * 0.68, w * 0.68 * 24 / 256, 1);
}

const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const axis = new THREE.Vector3(1, 0, 0);
const q = new THREE.Quaternion(), p = new THREE.Vector3();
export function restorePose(m) {
  if (!m?.fallPose) return;
  for (const [bone, rest] of m.fallPose) bone.quaternion.copy(rest);
  m.fallPose = null;
  m.grounded.rotation.y = 0;
  m.pivot.rotation.set(0, 0, 0);
  m.pivot.position.y = 0;
  m.shadow.position.z = 0;
  m.shadow.scale.y = 1;
}

// Tilt around the feet, folding the knees first. Keep the shadow horizontal.
export function fall(c, size) {
  const t = c.fallAge;
  const drop = smooth(t, 0.08, 0.72);
  const bounce = Math.sin(Math.PI * smooth(t, 0.72, 0.95));
  const lift = Math.sin(Math.PI * smooth(t, 0.04, 0.72));
  const angle = -Math.PI / 2 * drop + 0.17 * bounce;
  if (!c.model) {
    c.mesh.rotation.set(angle, c.facing, 0, 'YXZ');
    c.mesh.position.set(c.pos.x, 0.016 + size * 0.15 * lift, c.pos.z);
    c.mesh.translateY(size / 2);
    return;
  }
  const m = c.model;
  m.holder.position.set(c.pos.x, 0, c.pos.z);
  m.grounded.rotation.y = m.holder.rotation.y - c.facing;
  m.holder.rotation.set(0, c.facing, 0);
  const bend = smooth(t, 0, 0.32) * (1 - 0.86 * smooth(t, 0.37, 0.84));
  m.fallPose = [];
  function flex(name, radians) {
    const bone = m.joints[name];
    if (!bone) return;
    m.fallPose.push([bone, bone.quaternion.clone()]);
    // Convert the guest's right axis to the bone parent's coordinates.
    p.copy(axis).applyQuaternion(m.holder.quaternion)
      .applyQuaternion(bone.parent.getWorldQuaternion(q).invert());
    bone.quaternion.premultiply(q.setFromAxisAngle(p, radians));
  }
  flex('spine_01', 0.38 * bend);
  flex('neck_01', -0.21 * Math.sin(Math.PI * drop));
  for (const side of ['l', 'r']) {
    flex('upperarm_' + side, -1.05 * lift);
    flex('thigh_' + side, -0.78 * bend);
    flex('calf_' + side, 1.24 * bend);
  }
  m.pivot.rotation.x = angle;
  m.pivot.rotation.z = 0.16 * lift;
  m.shadow.position.z = -m.h * 0.45 * drop;
  m.shadow.scale.y = 1 + 1.9 * drop;
  // A sparse sample keeps the back above the floor as the contact point changes.
  m.holder.updateMatrixWorld(true);
  let minY = Infinity;
  for (const mesh of m.contactMeshes) {
    const n = mesh.geometry.attributes.position.count;
    for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 350))) {
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
      minY = Math.min(minY, p.y);
    }
  }
  if (Number.isFinite(minY)) m.pivot.position.y = (0.008 + size * (0.15 * lift + 0.035 * bounce) - minY) / m.holder.scale.y;
}
