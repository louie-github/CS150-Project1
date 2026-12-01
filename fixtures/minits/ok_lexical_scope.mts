let x = 10;
let f = (): number => x;
{
  let x = 20;
  x = x + 1;
}
let result = f();
