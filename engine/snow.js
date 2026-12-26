// Falling snow, worked out from the frame number so it needs no memory.
export function snowfall(g, frame, w, h, flakes = 34) {
  for (let i = 0; i < flakes; i++) {
    const near = i % 3 === 0, fall = near ? 0.55 : 0.3;
    const y = (i * 61 + frame * fall) % (h + 4) - 2;
    const x = (i * 97 + Math.sin(frame / 50 + i) * 7 + frame * 0.12) % w;
    g.rect(Math.floor((x + w) % w), Math.floor(y), near ? 2 : 1, near ? 2 : 1, 0x20);
  }
}
