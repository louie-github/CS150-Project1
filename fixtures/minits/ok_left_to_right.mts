let x = 0;
let pair = (a: number, b: number): { first: number; second: number; } =>
  ({ first: a, second: b });
let p = pair(x = x + 1, x = x + 1);
let r = { first: (x = x + 1), second: (x = x + 1) };
