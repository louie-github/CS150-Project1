let compose =
  (f: (x: number) => number, g: (x: number) => number): (x: number) => number =>
    (x: number): number => f(g(x));
let double = (x: number): number => x * 2;
let increment = (x: number): number => x + 1;
let result = compose(double, increment)(5);
