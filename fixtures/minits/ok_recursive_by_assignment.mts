let fact = (n: number): number => 0;
fact = (n: number): number => if n === 0 then 1 else n * fact(n - 1);
let result = fact(5);
