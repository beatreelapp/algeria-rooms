import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { animateDoors, canMove, createLevel, ROOM_STEP } from './level.js';
import { connectRecording } from './recording.js';

const byId = id => document.getElementById(id);
const canvas = byId('game'), start = byId('start'), open = byId('open'), setup = byId('setup');
const status = byId('status'), roomLabel = byId('room'), controls = byId('controls');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd0a47b);
scene.fog = new THREE.FogExp2(0xd0a47b, 0.035);
scene.add(new THREE.HemisphereLight(0xffdfbd, 0xb59167, 2.0));
const sun = new THREE.DirectionalLight(0xffe6c6, 1.65);
sun.position.set(-5, 10, 4);
scene.add(sun);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch {
  start.textContent = 'الرسم ثلاثي الأبعاد غير متاح على هذا الجهاز';
  throw new Error('WebGL unavailable');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
const camera = new THREE.PerspectiveCamera(59, 1, 0.08, 80);
const forwardCamera = new THREE.PerspectiveCamera(72, 1, 0.06, 55);
const worldSize = new THREE.Vector2();
addEventListener('resize', resize);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 68 : 59;
  camera.updateProjectionMatrix();
}
resize();

const player = new THREE.Vector3(), chaser = new THREE.Group();
scene.add(chaser);
const trails = [], bags = [], bagTextures = [];
let rooms, finish, mixer, jog, idle, hand, throwingArm;
let playing = false, won = false, time = 0, throwAt = 0, releaseAt = null;
let doorNear, hintUntil = 0, flashUntil = 0;
const held = new Set();
const moveKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
const position = new THREE.Vector3(), aim = new THREE.Vector3();
const sightline = new THREE.Raycaster();
const obstructions = [];
const stopRecording = connectRecording(canvas, byId('record'), byId('download'), say);

function say(message) {
  status.hidden = !message;
  status.textContent = message;
  hintUntil = time + 2.1;
}

function interact() {
  if (!playing || !doorNear || doorNear.open) return;
  doorNear.open = true;
  say(doorNear.connects ? 'هذا هو الباب الصحيح!' : 'هذه الغرفة فارغة. ارجع وجرّب بابًا آخر!');
}
open.addEventListener('click', interact);

addEventListener('keydown', event => {
  if (!playing || event.target instanceof HTMLButtonElement && event.code === 'Space') return;
  if (moveKeys.has(event.code)) {
    event.preventDefault();
    held.add(event.code);
  }
  if (event.code === 'KeyE' && !event.repeat) interact();
});
addEventListener('keyup', event => held.delete(event.code));
addEventListener('blur', () => held.clear());
for (const button of document.querySelectorAll('[data-key]')) {
  const key = button.dataset.key;
  button.addEventListener('pointerdown', event => {
    button.setPointerCapture(event.pointerId);
    held.add(key);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(event, () => held.delete(key));
  }
}

function reset() {
  for (const { doors } of rooms) {
    for (const door of doors) {
      door.open = false;
      door.angle = 0;
      door.hinge.rotation.y = 0;
    }
  }
  for (const { sprite } of bags.splice(0)) {
    scene.remove(sprite);
    sprite.material.dispose();
  }
  player.set(0, 0, 7);
  chaser.position.set(0, 0, 2);
  trails.length = 0;
  trails.push(player.clone());
  aim.copy(chaser.position).y = 1.12;
  time = 0;
  throwAt = 1.5;
  releaseAt = null;
  flashUntil = 0;
  doorNear = null;
  held.clear();
  start.textContent = 'ابدأ';
  say('');
}
start.addEventListener('click', () => {
  reset();
  playing = true;
  won = false;
  setup.hidden = true;
  controls.hidden = false;
  start.blur();
});

function movePlayer(dt) {
  const pressed = (arrow, key) => Number(held.has(arrow) || held.has(key));
  // In the forward view, screen right is world -X.
  const x = pressed('ArrowLeft', 'KeyA') - pressed('ArrowRight', 'KeyD');
  const z = pressed('ArrowUp', 'KeyW') - pressed('ArrowDown', 'KeyS');
  const speed = time < flashUntil ? 2.6 : 5.1;
  const step = speed * dt / (Math.hypot(x, z) || 1);
  if (canMove(rooms, player.x + x * step, player.z)) player.x += x * step;
  if (canMove(rooms, player.x, player.z + z * step)) player.z += z * step;

  if (player.z >= finish) {
    playing = false;
    won = true;
    controls.hidden = true;
    setup.hidden = false;
    start.textContent = 'نجحت! العب من جديد';
    stopRecording?.();
    return;
  }
  const index = Math.floor(player.z / ROOM_STEP);
  roomLabel.textContent = `الغرفة ${index + 1} من ${rooms.length}`;
  doorNear = rooms[index].doors.find(door => Math.abs(door.z - player.z) < 1.85
    && Math.abs(door.x - player.x) < 0.9);
  open.disabled = !doorNear || doorNear.open;
  open.textContent = doorNear && !doorNear.open ? `افتح الباب ${doorNear.number}` : 'افتح الباب';
}

function moveChaser(dt) {
  // Follow the player's route through doors and empty alcoves.
  if (trails.at(-1)?.distanceToSquared(player) > 0.18 ** 2 || !trails.length) trails.push(player.clone());
  while (trails.length > 1 && chaser.position.distanceToSquared(trails[0]) < 0.13 ** 2) trails.shift();
  const target = trails[0];
  const distance = chaser.position.distanceTo(player);
  let speed = distance < 2.4 ? 0 : distance > 7 ? 6.7 : 4.25;
  const delta = position.subVectors(target, chaser.position);
  delta.clampLength(0, speed * dt);
  if (canMove(rooms, chaser.position.x + delta.x, chaser.position.z, 0.12)) chaser.position.x += delta.x;
  if (canMove(rooms, chaser.position.x, chaser.position.z + delta.z, 0.12)) chaser.position.z += delta.z;
  if (delta.lengthSq() < 0.00001) speed = 0;
  const heading = Math.atan2(player.x - chaser.position.x, player.z - chaser.position.z);
  chaser.rotation.y += Math.atan2(Math.sin(heading - chaser.rotation.y), Math.cos(heading - chaser.rotation.y)) * Math.min(1, dt * 13);
  jog.setEffectiveWeight(speed ? 1 : 0);
  jog.timeScale = speed > 5 ? 1.45 : 1.1;
  idle.setEffectiveWeight(speed ? 0 : 1);
  mixer.update(dt);

  if (releaseAt === null && time >= throwAt && distance < 8 && distance > 2.1 && bags.length < 4) {
    releaseAt = time + 0.35;
    throwAt = time + 2.8;
  }
  if (releaseAt !== null) {
    const until = releaseAt - time;
    throwingArm?.rotateX(-1.25 * Math.sin(Math.PI * THREE.MathUtils.clamp((0.42 - until) / 0.66, 0, 1)));
    if (until <= 0) {
      launchBag();
      releaseAt = null;
    }
  }
}

function launchBag() {
  const map = bagTextures[Math.floor(Math.random() * bagTextures.length)];
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  sprite.scale.set(0.55, 0.65, 1);
  if (hand) hand.getWorldPosition(sprite.position);
  else sprite.position.copy(chaser.position).y = 1.3;
  const velocity = new THREE.Vector3(player.x, 1.35, player.z).sub(sprite.position).normalize().multiplyScalar(5.5);
  velocity.y += 1.05;
  scene.add(sprite);
  bags.push({ sprite, velocity, age: 0 });
}

function updateBags(dt) {
  for (let i = bags.length - 1; i >= 0; i--) {
    const { sprite, velocity } = bags[i];
    const p = sprite.position;
    bags[i].age += dt;
    velocity.y -= dt * 2.8;
    p.addScaledVector(velocity, dt);
    p.x += Math.sin(time * 10) * dt * 0.43;
    sprite.material.rotation += dt * 3.2;
    const hit = Math.abs(p.y - 1.25) < 0.8 && Math.hypot(p.x - player.x, p.z - player.z) < 0.42;
    if (hit) {
      flashUntil = time + 0.7;
      say('الكيس جاك! كمّل الهروب 😂');
    }
    if (hit || p.y < 0.1 || !canMove(rooms, p.x, p.z, 0.02) || bags[i].age > 3) {
      scene.remove(sprite);
      sprite.material.dispose();
      bags.splice(i, 1);
    }
  }
}

function draw(dt) {
  renderer.getSize(worldSize);
  const { x: width, y: height } = worldSize;
  camera.position.set(player.x, 1.62, player.z);
  if (dt) aim.lerp(position.copy(chaser.position).setY(1.15), 1 - Math.exp(-14 * dt));
  camera.lookAt(aim);
  renderer.setViewport(0, 0, width, height);
  // Partitions can briefly hide the pursuer as the player returns from an empty room.
  scene.updateMatrixWorld();
  const direction = position.copy(chaser.position).setY(1.15).sub(camera.position);
  sightline.far = direction.length();
  sightline.set(camera.position, direction.normalize());
  const hidden = new Set(sightline.intersectObjects(obstructions).map(hit => hit.object));
  for (const mesh of hidden) mesh.visible = false;
  renderer.render(scene, camera);
  for (const mesh of hidden) mesh.visible = true;
  if (!playing && !won) return;

  // A forward inset shows approaching doors while the main shot keeps facing the pursuer.
  const insetWidth = Math.floor(width * (width < height ? 0.42 : 0.27));
  const insetHeight = Math.floor(insetWidth * 0.68);
  forwardCamera.position.copy(camera.position);
  forwardCamera.lookAt(player.x, 1.28, player.z + 10);
  forwardCamera.aspect = insetWidth / insetHeight;
  forwardCamera.updateProjectionMatrix();
  renderer.setScissorTest(true);
  renderer.setScissor(10, height - insetHeight - 10, insetWidth, insetHeight);
  renderer.setViewport(10, height - insetHeight - 10, insetWidth, insetHeight);
  renderer.render(scene, forwardCamera);
  renderer.setScissorTest(false);
}

async function prepare() {
  const tex = new THREE.TextureLoader();
  const [door, floor, mural, atlas, model] = await Promise.all([
    ...['../door.jpg', '../floors/street.jpg', '../walls/3.webp', '../props/bags.webp'].map(url => tex.loadAsync(url)),
    new GLTFLoader().loadAsync('../guests3d/guest-3-0.glb')
  ]);
  for (const texture of [door, floor, mural]) texture.colorSpace = THREE.SRGBColorSpace;
  floor.wrapS = floor.wrapT = THREE.RepeatWrapping;
  floor.repeat.set(3, 5);
  const atlasImage = atlas.image;
  for (let i = 0; i < 4; i++) {
    const image = document.createElement('canvas');
    image.width = 256;
    image.height = 340;
    const width = atlasImage.width / 4;
    image.getContext('2d').drawImage(atlasImage, width * i, 0, width, atlasImage.height, 0, 0, image.width, image.height);
    const texture = new THREE.CanvasTexture(image);
    texture.colorSpace = THREE.SRGBColorSpace;
    bagTextures.push(texture);
  }
  atlas.dispose();
  ({ rooms, finish } = createLevel(scene, { door, floor, mural }));
  for (const object of scene.children) {
    if (object !== chaser) object.traverse(node => { if (node.isMesh) obstructions.push(node); });
  }

  const root = model.scene;
  const bounds = new THREE.Box3().setFromObject(root, true);
  const scale = 2.18 / (bounds.max.y - bounds.min.y);
  root.scale.multiplyScalar(scale);
  root.position.y -= bounds.min.y * scale;
  root.traverse(node => {
    if (node.isSkinnedMesh) node.frustumCulled = false;
    if (!node.isMesh) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material.map || !material.emissive) continue;
      material.emissive.set(0xffffff);
      material.emissiveMap = material.map;
      material.emissiveIntensity = 0.32;
    }
  });
  chaser.add(root);
  hand = root.getObjectByName('hand_r');
  throwingArm = root.getObjectByName('upperarm_r');
  mixer = new THREE.AnimationMixer(root);
  jog = mixer.clipAction(THREE.AnimationClip.findByName(model.animations, 'Jog_Fwd_Loop')).play();
  idle = mixer.clipAction(THREE.AnimationClip.findByName(model.animations, 'Idle_Loop')).play();
  reset();
  start.disabled = false;
  let last = performance.now();
  renderer.setAnimationLoop(now => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (playing) {
      time += dt;
      movePlayer(dt);
      if (playing) {
        moveChaser(dt);
        updateBags(dt);
        animateDoors(rooms, dt);
      }
      if (time > hintUntil) say('');
    }
    draw(dt);
  });
}

prepare().catch(error => {
  start.textContent = 'تعذّر تحميل المطاردة';
  console.error(error);
});
