let makeCounter = (start: number): () => number =>
  (): number => (start = start + 1);
let first = makeCounter(0);
let second = makeCounter(10);
let a = first();
let b = first();
let c = second();
let d = first();
