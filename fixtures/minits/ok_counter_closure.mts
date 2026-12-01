let counter = 0;
let next = (): number => (counter = counter + 1);
let a = next();
let b = next();
