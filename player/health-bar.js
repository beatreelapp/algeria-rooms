const WIDTH = 150;
const HEIGHT = 20;
const FRAME = new Path2D('M5 0.5H145L149.5 5V15L145 19.5H5L0.5 15V5Z');
const ICONS = [
  new Path2D('M13 3a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 1 1 2.8 0M3 9l2.5-2.8L10 6l3 3 3-1M10 6l-2.7 4 3.2 2-1 4M7.3 10l-2.5 3.5H2'),
  new Path2D('M9 5C7 3.7 4.5 3.4 2 4v10c2.5-.6 5-.3 7 1 2-1.3 4.5-1.6 7-1V4c-2.5-.6-5-.3-7 1v10'),
  new Path2D('M10 3c-4-.7-7.5 1.8-7.5 5.7s3.2 6.5 7 5.8c1-.2 1.3-1 .9-1.8s0-1.4.9-1.4M8 5.5h.2M5.5 8h.2M7 10.8h.2M10.7 10.8l1-2.4 4.1-4.1c.7-.7 1.6.2.9.9l-4.1 4.1-1.9 1.5Z'),
  new Path2D('M6.5 12V5l8-2v7M6.5 12c0 1.8-3.5 2.7-3.5 1s3.5-2.7 3.5-1ZM14.5 10c0 1.8-3.5 2.7-3.5 1s3.5-2.7 3.5-1Z'),
  new Path2D('M6.5 3h5M7 3v4l-3.6 6.2a1 1 0 0 0 .9 1.5h9.4a1 1 0 0 0 .9-1.5L11 7V3M5.3 10h7.4M8 12.3h.2M10.7 13h.2'),
];

export function drawHealthBar(canvas, health) {
  const g = canvas.getContext('2d');
  g.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  g.clearRect(0, 0, WIDTH, HEIGHT);
  g.save();
  g.clip(FRAME);
  g.fillStyle = 'rgba(20,19,23,.9)';
  g.fillRect(0, 0, WIDTH, HEIGHT);
  const fill = g.createLinearGradient(0, 0, 0, HEIGHT);
  fill.addColorStop(0, '#d63b4b');
  fill.addColorStop(0.25, '#a91e33');
  fill.addColorStop(1, '#59101d');
  g.fillStyle = fill;
  g.fillRect(0, 0, WIDTH * health / 100, HEIGHT);
  g.lineWidth = 0.8;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const segment = WIDTH / ICONS.length;
  for (let i = 0; i < ICONS.length; i++) {
    g.save();
    g.translate(i * segment, 0);
    if (i > 0) {
      g.strokeStyle = 'rgba(0,0,0,.7)';
      g.beginPath();
      g.moveTo(0, 1);
      g.lineTo(0, HEIGHT - 1);
      g.stroke();
    }
    g.translate((segment - 18 * 0.82) / 2, (HEIGHT - 18 * 0.82) / 2);
    g.scale(0.82, 0.82);
    g.strokeStyle = health > i * 20 ? '#fff1ed' : 'rgba(230,225,230,.46)';
    g.lineWidth = 1.35;
    g.stroke(ICONS[i]);
    g.restore();
  }
  g.restore();
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(225,213,218,.56)';
  g.stroke(FRAME);
}
