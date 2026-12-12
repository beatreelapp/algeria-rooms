import * as THREE from 'three';

export const ROOM_LENGTH = 24;
export const ROOM_WIDTH = 14;
export const ALCOVE_DEPTH = 5;
export const ROOM_STEP = ROOM_LENGTH + ALCOVE_DEPTH;
const DOOR_SPACING = 3.25;
const DOOR_WIDTH = 1.55;
const DOOR_HEIGHT = 2.8;
const WALL_HEIGHT = 4;
const PLAYER_RADIUS = 0.26;

export function createLevel(scene, textures) {
  const doorMaterial = new THREE.MeshLambertMaterial({ map: textures.door });
  const floor = new THREE.MeshLambertMaterial({ map: textures.floor });
  const wallColors = [0xc59d76, 0xba947d];
  const walls = wallColors.map(color => new THREE.MeshLambertMaterial({ color }));
  const mural = new THREE.MeshLambertMaterial({ map: textures.mural });
  const frame = new THREE.MeshLambertMaterial({ color: 0x59402a });
  const rooms = [1, 3].map((exit, index) => {
    const start = index * ROOM_STEP;
    const end = start + ROOM_LENGTH;
    const doors = Array.from({ length: 4 }, (_, i) => ({
      x: (i - 1.5) * DOOR_SPACING, z: end, number: i + 1,
      connects: i === exit, open: false, angle: 0
    }));
    return { start, end, doors };
  });

  function box(width, height, depth, x, y, z, material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  }

  box(ROOM_WIDTH, WALL_HEIGHT, 0.22, 0, WALL_HEIGHT / 2, 0, walls[0]);
  rooms.forEach(({ start, end, doors }, index) => {
    const wall = walls[index];
    box(ROOM_WIDTH, 0.12, ROOM_STEP, 0, -0.07, start + ROOM_STEP / 2, floor);
    for (const side of [-1, 1]) {
      box(0.25, WALL_HEIGHT, ROOM_LENGTH, side * ROOM_WIDTH / 2, WALL_HEIGHT / 2, start + ROOM_LENGTH / 2, wall);
      const picture = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_LENGTH - 0.3, 3.2), mural);
      picture.rotation.y = -side * Math.PI / 2;
      picture.position.set(side * (ROOM_WIDTH / 2 - 0.14), 1.75, start + ROOM_LENGTH / 2);
      scene.add(picture);
    }
    let left = -ROOM_WIDTH / 2;
    for (const door of doors) {
      const doorLeft = door.x - DOOR_WIDTH / 2;
      const doorRight = door.x + DOOR_WIDTH / 2;
      box(doorLeft - left, WALL_HEIGHT, 0.22, (left + doorLeft) / 2, WALL_HEIGHT / 2, end, wall);
      box(DOOR_WIDTH, WALL_HEIGHT - DOOR_HEIGHT, 0.22, door.x, (DOOR_HEIGHT + WALL_HEIGHT) / 2, end, wall);
      for (const x of [doorLeft, doorRight]) {
        box(0.19, WALL_HEIGHT, ALCOVE_DEPTH, x, WALL_HEIGHT / 2, end + ALCOVE_DEPTH / 2, wall);
        box(0.13, DOOR_HEIGHT, 0.28, x, DOOR_HEIGHT / 2, end - 0.04, frame);
      }
      if (!door.connects) box(DOOR_WIDTH, WALL_HEIGHT, 0.22, door.x, WALL_HEIGHT / 2, end + ALCOVE_DEPTH, wall);
      door.hinge = new THREE.Group();
      door.hinge.position.set(doorLeft, 0, end);
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_WIDTH, DOOR_HEIGHT), doorMaterial);
      leaf.material.side = THREE.DoubleSide;
      leaf.position.set(DOOR_WIDTH / 2, DOOR_HEIGHT / 2, 0);
      door.hinge.add(leaf);
      scene.add(door.hinge);
      left = doorRight;
    }
    box(ROOM_WIDTH / 2 - left, WALL_HEIGHT, 0.22, (left + ROOM_WIDTH / 2) / 2, WALL_HEIGHT / 2, end, wall);
  });

  const finish = rooms.at(-1).end + ALCOVE_DEPTH;
  return { rooms, finish };
}

export function canMove(rooms, x, z, radius = PLAYER_RADIUS) {
  if (Math.abs(x) > ROOM_WIDTH / 2 - radius || z < radius) return false;
  const room = rooms[Math.min(rooms.length - 1, Math.floor(z / ROOM_STEP))];
  if (z < room.end - radius) {
    // At room entrances, the actor must clear the passage before moving sideways.
    if (!room.start || z >= room.start + radius) return true;
    const entrance = rooms[rooms.indexOf(room) - 1].doors.find(door => door.connects);
    return Math.abs(x - entrance.x) < DOOR_WIDTH / 2 - radius;
  }
  return room.doors.some(door => door.open && Math.abs(door.x - x) < DOOR_WIDTH / 2 - radius
    && z < room.end + ALCOVE_DEPTH + (door.connects ? radius : -radius));
}

export function animateDoors(rooms, dt) {
  for (const { doors } of rooms) {
    for (const door of doors) {
      door.angle = THREE.MathUtils.damp(door.angle, door.open ? -Math.PI * 0.53 : 0, 14, dt);
      door.hinge.rotation.y = door.angle;
    }
  }
}
