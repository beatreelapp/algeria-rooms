import * as THREE from 'three';

const ease = THREE.MathUtils.smoothstep;
export const replayStart = 1.02, finishEnd = 3.18;
export const tauntLength = 1.65;
export function danceWeight(age) {
  return ease(age, 0.28, 0.49) * (1 - ease(age, 1.42, tauntLength));
}

// The lean starts on the wind-up. Blend back to the character's own dance.
export function react(c, size) {
  const age = c.taunt || 0, m = c.model;
  if (m) m.pivot.rotation.z = 0;
  if (!age) return;
  const slip = ease(age, 0, 0.095) * (1 - ease(age, 0.16, 0.37));
  const beat = (age - 0.3) * Math.PI * 4;
  const rock = Math.sin(beat) * danceWeight(age);
  const nod = Math.abs(Math.sin(beat)) * danceWeight(age);
  const lean = c.slip * slip;
  if (m) {
    m.pivot.rotation.z = lean * 0.29 + rock * (m.hasDance ? 0.035 : 0.12);
    if (!m.hasDance) m.holder.position.y += size * nod * 0.065;
  } else {
    c.mesh.rotation.set(0, c.mesh.rotation.y, lean * 0.28 + rock * 0.13, 'YXZ');
    c.mesh.translateX(size * (-lean * 0.14 + rock * 0.07));
    c.mesh.position.y += size * nod * 0.065;
  }
}

// The same playhead drives the live cutaway and out-of-order export frames.
export function finishShot(camera, c, age, size) {
  const replay = age >= replayStart;
  const clock = age - replayStart;
  const impact = clock - 0.32;
  const fall = replay ? Math.max(0, impact * 0.5) : age;
  const drop = ease(fall, 0.12, 0.76);
  const dx = c.pos.x - camera.position.x, dz = c.pos.z - camera.position.z;
  const dist = Math.max(0.1, Math.hypot(dx, dz));
  const targetY = size * (0.73 - 0.57 * drop);
  const pitch = Math.atan2(targetY - camera.position.y, dist + drop * size * 0.48);
  const yaw = Math.atan2(-dx, -dz);
  const blend = ease(age, 0, 0.23) * (1 - ease(age, finishEnd - 0.25, finishEnd));
  const zoom = replay ? 0.21 : 0.06;
  const kick = fall < 0.16 ? Math.sin(fall * 39) * (1 - fall / 0.16) : 0;
  camera.rotation.y += blend * Math.atan2(Math.sin(yaw - camera.rotation.y), Math.cos(yaw - camera.rotation.y));
  camera.rotation.x += (pitch - camera.rotation.x) * blend + 0.025 * kick;
  camera.rotation.z = -0.02 * kick;
  camera.zoom = 1 + blend * zoom + 0.04 * kick;
  camera.updateProjectionMatrix();
  c.fallAge = fall;
  if (!replay) return null;
  return {
    punch: ease(clock, 0, 0.32) * (1 - ease(clock, 0.43, 0.86)),
    guard: 1 - ease(clock, 0.67, 1.25),
    light: impact < 0 ? 0 : 1 - ease(impact, 0, 0.32)
  };
}

export function paintReplay(g, age) {
  const t = age - replayStart;
  if (t < 0 || age >= finishEnd) return;
  const {width:w, height:h} = g.canvas;
  const unit = Math.min(w, h) / 390;
  g.save();
  g.globalAlpha = 1 - ease(age, finishEnd - 0.24, finishEnd);
  g.translate(w > h ? w - 80 * unit : w / 2, h > w * 1.5 ? h * 0.105 : h * 0.15);
  g.scale(unit, unit);
  g.fillStyle = 'rgba(20,14,18,.84)';
  g.fillRect(-53,-12,106,24);
  g.textAlign = 'center'; g.direction = 'ltr'; g.textBaseline = 'middle';
  g.fillStyle = '#ffcb56'; g.font = 'bold 12px sans-serif';
  g.fillText('↻  REPLAY   ×½', 0, 1);
  if (t > 0.32) {
    const pop = ease(t, 0.32, 0.42) + 0.18 * Math.sin(Math.PI * ease(t, 0.42, 0.58));
    g.translate(0, 40); g.rotate(-0.09); g.scale(pop, pop);
    g.font = 'italic 1000 48px sans-serif'; g.lineJoin = 'round';
    g.lineWidth = 9; g.strokeStyle = '#25151b'; g.strokeText('K.O!',0,3);
    g.fillStyle = '#ed4133'; g.fillText('K.O!',0,4);
    g.fillStyle = '#ffe27b'; g.fillText('K.O!',0,0);
  }
  g.restore();
}
