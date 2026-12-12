import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function createPlayerArms() {
  const handsScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 10);
  const handsRig = new THREE.Group();
  const walkingArms = [];
  // Compute local rotations once, working from shoulder to knuckles.
  function aim(bone, child, direction) {
    const from = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(from, direction.normalize());
    const basis = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.premultiply(basis.clone().invert().multiply(turn).multiply(basis));
  }
  handsScene.add(handsRig, new THREE.HemisphereLight(0xffefd9, 0x9a8674, 1.15));
  const light = new THREE.DirectionalLight(0xffe6c1, 0.8);
  light.position.set(-2, 4, 1);
  handsScene.add(light);
  const ready = new GLTFLoader().loadAsync(new URL('./arms.glb', import.meta.url).href).then(({scene: arms}) => {
    arms.updateMatrixWorld(true);
    arms.traverse(node => {
        if (node.isSkinnedMesh) node.frustumCulled = false;
        if (!node.isBone || !/^bicep[._]?[rl]$/.test(node.name)) return;
        const side = node.name.endsWith('r') ? 1 : -1;
        const turn = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(0.02, side * 0.73, 0, 'XYZ'));
        const parentRotation = node.parent.getWorldQuaternion(new THREE.Quaternion());
        node.quaternion.premultiply(parentRotation.clone().invert().multiply(turn).multiply(parentRotation));
        walkingArms.push({
            bone: node, rest: node.quaternion.clone(), side,
            anchor: node.position.clone(),
            outward: new THREE.Vector3(side, 0, 0).applyQuaternion(parentRotation.clone().invert()),
            axis: new THREE.Vector3(1, 0, 0).applyQuaternion(parentRotation.clone().invert())
        });
    });
    // Lift the relaxed hands slightly so the knuckles follow the forearms.
    for (const side of ['r', 'l']) {
        const wrist = arms.getObjectByName('wrist' + side);
        const lift = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.32);
        const basis = wrist.parent.getWorldQuaternion(new THREE.Quaternion());
        wrist.quaternion.premultiply(basis.clone().invert().multiply(lift).multiply(basis));
    }
    // Local Z flexes each finger toward the palm, mirrored for the left hand.
    // Increase flexion gradually from the index to the little finger.
    const relaxedCurl = {
        index:  [0.09, 0.26, 0.10],
        middle: [0.15, 0.37, 0.16],
        ring:   [0.22, 0.47, 0.20],
        pinky:  [0.26, 0.54, 0.24],
        thumb:  [0.02, 0.12, 0.06]
    };
    for (const [finger, joints] of Object.entries(relaxedCurl)) {
        for (const side of ['r', 'l']) {
            joints.forEach((angle, joint) => {
                const bone = arms.getObjectByName('finger_' + finger + (joint + 1) + side);
                if (!bone) return;
                bone.rotateZ(side === 'r' ? angle : -angle);
                if (joint === 0 && finger === 'pinky') bone.rotateX(0.10);
                if (joint === 0 && finger === 'index') bone.rotateX(-0.06);
            });
        }
    }
    arms.scale.setScalar(0.085);
    arms.position.set(0, -0.19, -0.065);
    handsRig.add(arms);
    for (const arm of walkingArms) {
      const suffix = arm.side > 0 ? 'r' : 'l';
      const get = name => arms.getObjectByName(name + suffix);
      const elbow = get('forearm'), wrist = get('wrist'), knuckle = get('finger_middle1');
      if (!elbow || !wrist || !knuckle) continue;
      const joints = [arm.bone, elbow, wrist];
      const rest = joints.map(b => b.quaternion.clone());
      // Bend the elbow under the fist, keeping the upper arm anchored.
      aim(arm.bone, elbow, new THREE.Vector3(0.06 * arm.side, -0.85, -1));
      aim(elbow, wrist, new THREE.Vector3(-0.50 * arm.side, 1.14, -1));
      aim(wrist, knuckle, new THREE.Vector3(-0.16 * arm.side, 1.15, -1));
      const guard = joints.map(b => b.quaternion.clone());
      arm.guard = guard[0];
      joints.forEach((b, i) => b.quaternion.copy(rest[i]));
      aim(arm.bone, elbow, new THREE.Vector3(-0.12 * arm.side, 0.20, -1));
      aim(elbow, wrist, new THREE.Vector3(-0.48 * arm.side, 0.60, -1));
      aim(wrist, knuckle, new THREE.Vector3(-0.46 * arm.side, 0.52, -1));
      arm.strike = arm.bone.quaternion.clone();
      arm.curl = [];
      joints.forEach((bone, i) => {
        if (i) arm.curl.push({ bone, open: rest[i], guard: guard[i], closed: bone.quaternion.clone() });
        bone.quaternion.copy(rest[i]);
      });
      // Fold the thumb across the curled fingers.
      const thumb = [1, 2, 3].map(i => get('finger_thumb' + i));
      if (thumb.every(Boolean)) {
        const open = thumb.map(b => b.quaternion.clone());
        aim(thumb[0], thumb[1], new THREE.Vector3(-0.64 * arm.side, -0.86, -0.64));
        aim(thumb[1], thumb[2], new THREE.Vector3(arm.side, -0.32, -0.65));
        thumb[2].rotateZ(0.68 * arm.side);
        thumb.forEach((bone, i) => {
          arm.curl.push({ bone, open: open[i], closed: bone.quaternion.clone(), finger: true });
          bone.quaternion.copy(open[i]);
        });
      }
      for (const [finger, angles] of Object.entries(relaxedCurl)) {
        if (finger === 'thumb') continue;
        const fist = [1.14, 1.32, 0.9];
        angles.forEach((angle, i) => {
          const bone = get('finger_' + finger + (i + 1));
          if (!bone) return;
          const open = bone.quaternion.clone();
          bone.rotateZ(arm.side * (fist[i] - angle));
          arm.curl.push({ bone, open, closed: bone.quaternion.clone(), finger: true });
          bone.quaternion.copy(open);
        });
      }
    }
  }).catch(error => console.warn('Player arms could not load', error));

  let phase = 0, weight = 0;
  let swing = 0, bob = 0;
  function advance(distance, maxStep, dt) {
    phase = (phase + distance * 2 * Math.PI / 2.6) % (2 * Math.PI);
    const speed = maxStep > 0 ? Math.min(distance / maxStep, 1) : 0;
    weight += (speed - weight) * (1 - Math.exp(-12 * dt));
    if (!speed && weight < 0.001) weight = 0;
    swing = Math.sin(phase) * Math.sqrt(weight);
    bob = -0.006 * (1 - Math.cos(2 * phase)) * weight;
  }
  function draw(renderer, aspect, armSwing = swing, armBob = bob, punch = 0, guard = Math.abs(punch)) {
    if (!handsRig.children.length) return;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const spread = (aspect - 0.52) * 0.30 / 0.085;
    for (const arm of walkingArms) {
      const reach = arm.strike ? Math.max(0, arm.side * punch) : 0;
      const raised = arm.guard ? guard : 0;
      const offset = THREE.MathUtils.lerp(spread, THREE.MathUtils.clamp(spread * 0.55, -0.55, 1.5), raised);
      arm.bone.position.copy(arm.anchor).addScaledVector(arm.outward, offset * (1 - reach));
      arm.bone.quaternion.setFromAxisAngle(arm.axis, arm.side * armSwing * 0.34).multiply(arm.rest);
      if (raised) arm.bone.quaternion.slerp(arm.guard, raised);
      if (reach) arm.bone.quaternion.slerp(arm.strike, reach);
      if (raised || reach || arm.wasPunching) {
        for (const joint of arm.curl) {
          const rotation = joint.bone.quaternion.copy(joint.open);
          if (joint.finger) rotation.slerp(joint.closed, Math.min(1, raised * 1.65 + reach));
          else rotation.slerp(joint.guard, raised).slerp(joint.closed, reach);
        }
      }
      arm.wasPunching = !!(raised || reach);
    }
    handsRig.position.y = armBob;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.clearDepth();
      renderer.render(handsScene, camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  }
  return { ready, advance, draw, get swing() { return swing; }, get bob() { return bob; } };
}
