let make = (n: number): { get: () => number } => ({ get: (): number => n });
let result = make(4).get();
