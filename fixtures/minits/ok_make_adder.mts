let makeAdder =
  (n: number): (x: number) => number =>
    (x: number): number => x + n;
let addFive = makeAdder(5);
let result = addFive(10);
