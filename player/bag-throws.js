import * as THREE from 'three';

const WINDUP = 0.32;
const GESTURE = 0.58;
const GRAVITY = 3.2;
const MAX_FLIGHT = 2.4;
const MAX_BAGS = 8;
const HIT_RADIUS_SQ = 0.42 ** 2;
const COLLISION_STEP = 1 / 60;

function pose(age) {
  return age >= 0 && age < GESTURE ? Math.sin(Math.PI * age / GESTURE) : 0;
}

function positionAt(bag, age, position) {
  const [x, y, z, vx, vy, vz] = bag;
  const sway = Math.sin(age * 8) * 0.025;
  position.set(x + vx * age + vz * sway, y + vy * age - GRAVITY * age * age / 2, z + vz * age - vx * sway);
  return position;
}

function upperBound(entries, time) {
  let lo = 0, hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (entries[mid][0] <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function createBagThrows(world, inRoom) {
  const textures = [], sprites = [], active = [], pending = [];
  const point = new THREE.Vector3();
  let time = 0, previousTime = 0, nextBagId = 0, asset, chaserState = new WeakMap();
  let replayBags = [], replayGestures = new Map(), replayResets = [], replayHits = [];
  function load() {
    asset ||= new THREE.ImageLoader().loadAsync(new URL('../props/bags.webp', import.meta.url).href).then(image => {
      const width = image.width / 4;
      for (let i = 0; i < 4; i++) {
        const canvas = document.createElement('canvas');
        canvas.width = 192;
        canvas.height = Math.round(canvas.width * image.height / width);
        canvas.getContext('2d').drawImage(image, width * i, 0, width, image.height, 0, 0, canvas.width, canvas.height);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        textures.push(texture);
      }
    }).catch(error => console.warn('Could not load pursuer bags', error));
    return asset;
  }

  function paint(entries, at) {
    let count = 0;
    for (let i = upperBound(entries, at) - 1; i >= 0 && count < MAX_BAGS; i--) {
      const [start, bag] = entries[i], age = at - start;
      if (age >= MAX_FLIGHT) break;
      if (age >= bag[7] || !textures[bag[6]]) continue;
      let sprite = sprites[count++];
      if (!sprite) {
        sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
        sprites.push(sprite);
        world.add(sprite);
      }
      sprite.material.map = textures[bag[6]];
      sprite.material.rotation = (bag[6] % 2 ? -1 : 1) * (0.25 + 2.8 * age);
      sprite.scale.set(0.53, 0.7, 1);
      positionAt(bag, age, sprite.position);
      sprite.visible = true;
    }
    for (let i = count; i < sprites.length; i++) sprites[i].visible = false;
  }

  function prepare(dt, chasers, room, player, record) {
    previousTime = time;
    time += dt;
    pending.length = 0;
    if (!textures.length) return;
    for (const chaser of chasers) {
      const dx = player.x - chaser.pos.x, dz = player.z - chaser.pos.z;
      const distance = Math.hypot(dx, dz);
      const ready = chaser.active && chaser.wait <= 0 && chaser.room === room.k && distance >= 1.8 && distance <= 8;
      let state = chaserState.get(chaser);
      if (!state && ready) {
        state = { next: time + 0.45 + (chaser.idx % 5) * 0.23 };
        chaserState.set(chaser, state);
      }
      if (!state) continue;
      if (state.release != null && time >= state.release) {
        if (ready) pending.push(chaser);
        state.release = null;
      }
      if (ready && time >= state.next) {
        state.start = time;
        state.release = time + WINDUP;
        state.next = time + 2.8 + (chaser.idx % 3) * 0.35;
        record('bagGesture', chaser.idx);
      }
    }
  }

  function release(room, player, height, record) {
    for (const chaser of pending) {
      // Use the animated hand when it exists. Flat guests can throw from shoulder height.
      const hand = chaser.model?.bagHand;
      if (hand) hand.getWorldPosition(point);
      else point.set(chaser.pos.x, height * 0.65, chaser.pos.z);
      if (!inRoom(room, point.x, point.z)) point.set(chaser.pos.x, height * 0.65, chaser.pos.z);
      const dx = player.x - point.x, dz = player.z - point.z;
      const flight = THREE.MathUtils.clamp(Math.hypot(dx, dz) / 5.8, 0.23, 1.45);
      const vy = (player.y - 0.15 - point.y) / flight + GRAVITY * flight / 2;
      const color = Math.floor(Math.random() * textures.length);
      const bag = [point.x, point.y, point.z, dx / flight, vy, dz / flight, color, MAX_FLIGHT];
      const obstacle = room.prop;
      for (let t = 1 / 30; t <= MAX_FLIGHT; t += 1 / 30) {
        positionAt(bag, t, point);
        if (point.y < 0.12 || !inRoom(room, point.x, point.z) ||
            (obstacle && point.y < 2 && Math.hypot(point.x - obstacle.wx, point.z - obstacle.wz) < obstacle.r)) {
          bag[7] = t;
          break;
        }
      }
      const payload = bag.map(value => Math.round(value * 1000) / 1000);
      payload.push(nextBagId++);
      active.push([time, payload, room.k, chaser]);
      record('bagThrow', payload);
    }
    pending.length = 0;
  }

  function hitsPlayer(bag, from, until, player) {
    const steps = Math.max(1, Math.ceil((until - from) / COLLISION_STEP));
    for (let i = 0; i <= steps; i++) {
      positionAt(bag, from + (until - from) * i / steps, point);
      if (point.y < 0.25 || point.y > player.y + 0.18) continue;
      const dx = point.x - player.x, dz = point.z - player.z;
      if (dx * dx + dz * dz <= HIT_RADIUS_SQ) return true;
    }
    return false;
  }

  function checkHits(room, player, onHit, record) {
    for (let i = active.length - 1; i >= 0; i--) {
      const [start, bag, roomId, chaser] = active[i];
      const age = time - start;
      const from = Math.max(0, previousTime - start);
      const until = Math.min(age, bag[7] - 0.001);
      if (roomId === room.k && from <= until && hitsPlayer(bag, from, until, player)) {
        const damaged = onHit(chaser);
        record('bagImpact', [bag[8], damaged]);
        active.splice(i, 1);
      } else if (age >= bag[7]) active.splice(i, 1);
    }
  }

  function remember(chasers, record) {
    for (const [start, bag] of active) if (time - start < bag[7]) record('bagThrow', bag, start - time);
    for (const chaser of chasers) {
      const start = chaserState.get(chaser)?.start;
      if (start != null && time - start < GESTURE) record('bagGesture', chaser.idx, start - time);
    }
  }

  async function loadReplay(events) {
    replayBags = [];
    replayGestures = new Map();
    replayResets = [];
    replayHits = [];
    const impacts = new Map();
    for (const [at, type, value] of events) {
      if (type === 'bagImpact') {
        impacts.set(value[0], at);
        if (value[1]) replayHits.push([at]);
      }
    }
    for (const [at, type, value] of events) {
      if (type === 'bagThrow') {
        const impact = impacts.get(value[8]);
        const bag = impact === undefined ? value : value.slice();
        if (impact !== undefined) bag[7] = Math.min(bag[7], impact - at);
        replayBags.push([at, bag]);
      }
      if (type === 'bagReset') replayResets.push([at]);
      if (type === 'bagGesture') {
        if (!replayGestures.has(value)) replayGestures.set(value, []);
        replayGestures.get(value).push([at]);
      }
    }
    for (const entries of [replayBags, replayResets, replayHits, ...replayGestures.values()]) entries.sort((a, b) => a[0] - b[0]);
    if (replayBags.length) await load();
  }

  function replayAt(at) {
    const reset = replayResets[upperBound(replayResets, at) - 1]?.[0] ?? -Infinity;
    const start = Math.max(upperBound(replayBags, at - MAX_FLIGHT), upperBound(replayBags, reset));
    paint(replayBags.slice(start, upperBound(replayBags, at)), at);
    return chaser => {
      const events = replayGestures.get(chaser.idx);
      const last = events?.[upperBound(events, at) - 1]?.[0];
      return last > reset ? pose(at - last) : 0;
    };
  }

  function reset() {
    chaserState = new WeakMap();
    pending.length = 0;
    active.length = 0;
    paint(active, time);
  }

  return { load, prepare, release, checkHits, remember, loadReplay, replayAt, reset,
    replayHitAge: at => at - (replayHits[upperBound(replayHits, at) - 1]?.[0] ?? -Infinity),
    livePose: chaser => pose(time - chaserState.get(chaser)?.start),
    paintLive: () => paint(active, time) };
}
