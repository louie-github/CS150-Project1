let fact = (n: number): number => 0;
// Evaluate the base case or recursive assignment, then return the updated n.
fact = (n: number): number => ((done: boolean): number => n)(
  (n === 0 && (n = 1) === 1) || (n = n * fact(n - 1)) === n
);
let result = fact(5);
