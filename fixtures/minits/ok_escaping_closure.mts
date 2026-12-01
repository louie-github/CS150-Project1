let f = (): number => 0;
{
  let x = 41;
  f = (): number => x + 1;
}
let result = f();
