import * as THREE from 'three';

export const START_ROOM_LOOK = 'yellow-office';
const CEILING_HEIGHT = 3.05;
const TILE = 0.6;

// Repeatable textures keep live play and rendered takes visually consistent.
function textureGrain(g, width, height, strength) {
  const img = g.getImageData(0, 0, width, height);
  let seed = 2617;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const shade = ((seed >>> 24) / 255 - 0.5) * strength;
    for (let channel = 0; channel < 3; channel++) img.data[i + channel] += shade;
  }
  g.putImageData(img, 0, 0);
}

function wallpaper(g, w, h) {
  const light = g.createLinearGradient(0, 0, 0, h);
  light.addColorStop(0, '#efdc8d');
  light.addColorStop(0.52, '#e8d17d');
  light.addColorStop(1, '#ccb46b');
  g.fillStyle = light;
  g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 32) {
    g.fillStyle = x % 64 === 0 ? 'rgba(255,244,198,.1)' : 'rgba(126,99,36,.05)';
    g.fillRect(x, 0, 32, h);
    g.strokeStyle = 'rgba(134,104,43,.18)';
    for (let y = -24; y <= h; y += 32) {
      g.beginPath();
      g.moveTo(x + 16, y);
      g.quadraticCurveTo(x + 14, y + 7, x + 7, y + 16);
      g.quadraticCurveTo(x + 14, y + 25, x + 16, y + 32);
      g.quadraticCurveTo(x + 18, y + 25, x + 25, y + 16);
      g.quadraticCurveTo(x + 18, y + 7, x + 16, y);
      g.stroke();
    }
  }
  textureGrain(g, w, h, 9);
}

function carpet(g, w, h) {
  g.fillStyle = '#c4b38e';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 4) {
    g.fillStyle = y % 8 ? 'rgba(90,64,35,.07)' : 'rgba(244,223,183,.12)';
    for (let x = y % 8; x < w; x += 8) g.fillRect(x, y, 4, 2);
  }
  textureGrain(g, w, h, 37);
}

function ceilingTile(g, w, h) {
  g.fillStyle = '#aaa18a';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#e8e1cd';
  g.fillRect(2, 2, w - 4, h - 4);
  textureGrain(g, w, h, 26);
  g.fillStyle = 'rgba(250,246,226,.5)';
  g.fillRect(2, 2, w - 4, 1);
}

function fluorescent(g, w, h) {
  g.fillStyle = '#b6ad98';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#eae5d8';
  g.fillRect(2, 2, w - 4, h - 4);
  const lens = g.createLinearGradient(0, 0, 0, h);
  lens.addColorStop(0, '#e2e4dd');
  lens.addColorStop(0.25, '#fffefa');
  lens.addColorStop(0.75, '#fffefa');
  lens.addColorStop(1, '#d8dcd4');
  g.fillStyle = lens;
  g.fillRect(4, 4, w - 8, h - 8);
  g.fillStyle = 'rgba(144,154,148,.1)';
  for (let x = 7; x < w - 4; x += 4) g.fillRect(x, 5, 1, h - 10);
}

const surface = options => new THREE.MeshBasicMaterial({ toneMapped: false, ...options });

function instances(parent, geo, material, parts, rotationX = 0) {
  const mesh = new THREE.InstancedMesh(geo, material, parts.length);
  const transform = new THREE.Object3D();
  transform.rotation.x = rotationX;
  parts.forEach(({ position, scale = [1, 1, 1], color }, i) => {
    transform.position.set(...position);
    transform.scale.set(...scale);
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    if (color !== undefined) mesh.setColorAt(i, new THREE.Color(color));
  });
  parent.add(mesh);
  return mesh;
}

export function createStartRoomLook(room, makeTex, doorWidth, doorHeight) {
  const wall = surface({ map: makeTex(128, 512, wallpaper, 1 / 0.6, 1 / CEILING_HEIGHT) });
  const floor = surface({ map: makeTex(256, 256, carpet, 1.6, 1.6) });
  const ceiling = surface({ map: makeTex(128, 128, ceilingTile, 1 / TILE, 1 / TILE) });
  const lamp = surface({ map: makeTex(128, 64, fluorescent) });
  const solid = surface({ color: 0xffffff });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const old = { wall: room.plaster, floor: room.floor.material, ceiling: room.ceiling.material, bulbs: room.bulbs };
  const features = new THREE.Group();
  features.name = 'Start room fluorescent ceiling and skirting';
  room.g.add(features);

  const lights = [];
  for (let depth = TILE * 2.5; depth < room.d; depth += TILE * 5) {
    for (const x of [-4 * TILE, 0, 4 * TILE]) lights.push({ position: [x, CEILING_HEIGHT - 0.008, -depth] });
  }
  room.ceilingLights = [instances(features, new THREE.PlaneGeometry(1.18, 0.58), lamp, lights, Math.PI / 2)];

  const baseboards = [];
  const gap = doorWidth / 2 + 0.07;
  for (const sign of [-1, 1]) {
    const endLength = room.w / 2 - gap, sideLength = room.d / 2 - gap;
    for (const offset of [-1, 1]) {
      baseboards.push({
        position: [offset * (endLength / 2 + gap), 0.044, sign < 0 ? -room.d + 0.01 : -0.01],
        scale: [endLength, 0.088, 0.02], color: 0x9a7d48,
      }, {
        position: [sign * (room.w / 2 - 0.01), 0.044, -room.d / 2 + offset * (sideLength / 2 + gap)],
        scale: [0.02, 0.088, sideLength], color: 0x967848,
      });
    }
  }
  instances(features, box, solid, baseboards);
  const doorDetails = [];
  const setEnabled = enabled => {
    features.visible = enabled;
    for (const details of doorDetails) details.visible = enabled;
    for (const mesh of Object.values(room.walls)) mesh.material = enabled ? wall : old.wall;
    room.floor.material = enabled ? floor : old.floor;
    room.ceiling.material = enabled ? ceiling : old.ceiling;
    room.ceiling.position.y = enabled ? CEILING_HEIGHT : room.h;
    room.bulbs = enabled ? [] : old.bulbs;
    for (const mesh of old.bulbs) mesh.visible = !enabled;
  };

  function addDoorDetails(door, face) {
    const trim = 0.075, outside = doorWidth / 2 + trim / 2;
    const frame = [];
    for (const x of [-outside, outside]) {
      frame.push({
        position: [x, (doorHeight + trim) / 2, face * 0.049],
        scale: [trim, doorHeight + trim, 0.058], color: 0xbc8f3d,
      }, {
        position: [x, (doorHeight + trim) / 2, face * 0.081],
        scale: [trim * 0.64, doorHeight + trim, 0.008], color: 0xe7bd65,
      });
    }
    frame.push({
      position: [0, doorHeight + trim / 2, face * 0.05],
      scale: [doorWidth + trim * 2, trim, 0.06], color: 0xc39a49,
    }, {
      position: [0, doorHeight + trim * 0.64, face * 0.082],
      scale: [doorWidth + trim * 2, trim * 0.55, 0.008], color: 0xefd081,
    });
    const surround = instances(door.g, box, solid, frame);
    surround.name = 'Raised yellow door trim';
    const handle = instances(door.pivot, box, solid, [
      { position: [doorWidth - 0.14, 1.04, face * 0.025], scale: [0.044, 0.078, 0.013], color: 0x8c867b },
      { position: [doorWidth - 0.14, 1.05, face * 0.054], scale: [0.025, 0.024, 0.058], color: 0xb8b5a8 },
      { position: [doorWidth - 0.187, 1.05, face * 0.083], scale: [0.116, 0.024, 0.034], color: 0xc9c5b7 },
    ]);
    handle.name = 'Door lever on start room side';
    doorDetails.push(surround, handle);
  }

  return { setEnabled, addDoorDetails };
}
