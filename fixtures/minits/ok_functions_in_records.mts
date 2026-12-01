let operations = {
  square: (x: number): number => x * x,
  greet: (name: string): string => "Hello, " + name
};
let result = operations.square(4);
let message = operations.greet("MiniTS");
