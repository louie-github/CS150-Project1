let applyTwice = (f: (x: number) => number, x: number): number => f(f(x));
let increment = (n: number): number => n + 1;
let result = applyTwice(increment, 10);
