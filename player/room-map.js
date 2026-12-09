const SVG_NS = 'http://www.w3.org/2000/svg';

function draw(parent, tag, attrs) {
  const shape = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
  parent.append(shape);
  return shape;
}

export function createRoomMap(svg, rooms, doors) {
  const left = Math.min(...rooms.map(room => room.ox - room.w / 2));
  const right = Math.max(...rooms.map(room => room.ox + room.w / 2));
  const top = Math.min(...rooms.map(room => room.oz - room.d));
  const bottom = Math.max(...rooms.map(room => room.oz));
  svg.setAttribute('viewBox', [left - 1, top - 1, right - left + 2, bottom - top + 2].join(' '));

  const cells = rooms.map(room => draw(svg, 'rect', {
    x: room.ox - room.w / 2, y: room.oz - room.d, width: room.w, height: room.d,
    class: room.k === 0 ? 'map-start' : room.k === 11 ? 'map-exit' : 'map-room'
  }));
  for (const door of doors) {
    const { x, z } = door.p;
    const dx = door.nrm.z * 0.8, dz = door.nrm.x * 0.8;
    draw(svg, 'line', { x1: x - dx, y1: z - dz, x2: x + dx, y2: z + dz, class: 'map-door' });
  }
  const labels = rooms.map(room => draw(svg, 'text', {
    x: room.ox, y: room.oz - room.d * 0.72, class: 'map-name',
    'text-anchor': 'middle', direction: 'rtl'
  }));
  const marker = draw(svg, 'g', { id: 'mapPlayer' });
  draw(marker, 'circle', { r: 0.78, class: 'map-dot' });
  const arrow = draw(marker, 'path', { d: 'M 0 -2.5 L 1.12 -0.75 L 0 -1.02 L -1.12 -0.75 Z', class: 'map-arrow' });
  let active;
  return (position, yaw, roomId, names) => {
    if (active !== undefined) cells[active].classList.remove('map-current');
    cells[roomId].classList.add('map-current');
    active = roomId;
    for (const room of rooms) {
      const label = labels[room.k];
      const words = names[room.k].split(' ');
      if (words.length === 1 && words[0].length <= 9) label.textContent = words[0];
      else {
        const first = words.shift();
        label.replaceChildren();
        const line = draw(label, 'tspan', { x: room.ox });
        line.textContent = first;
        const second = words.join(' ');
        if (second) draw(label, 'tspan', { x: room.ox, dy: 1.55 }).textContent = second;
        // Very long custom names remain legible on a phone.
        for (const part of label.children) {
          if (part.textContent.length > 10) part.setAttribute('textLength', room.w - 0.75);
        }
      }
    }
    marker.setAttribute('transform', `translate(${position.x} ${position.z})`);
    arrow.setAttribute('transform', `rotate(${-yaw * 180 / Math.PI})`);
  };
}
