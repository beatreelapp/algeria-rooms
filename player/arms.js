import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function createPlayerArms() {
  const handsScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 10);
  const handsRig = new THREE.Group();
  const walkingArms = [];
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
  function draw(renderer, aspect, armSwing = swing, armBob = bob) {
    if (!handsRig.children.length) return;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const spread = (aspect - 0.52) * 0.30 / 0.085;
    for (const arm of walkingArms) {
      arm.bone.position.copy(arm.anchor).addScaledVector(arm.outward, spread);
      arm.bone.quaternion.setFromAxisAngle(arm.axis, arm.side * armSwing * 0.34).multiply(arm.rest);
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
