let f = (p: { x: number; y: number; }): number => p.x + p.y;
let q: { y: number; x: number; } = { x: 1, y: 2 };
let result = f(q);
