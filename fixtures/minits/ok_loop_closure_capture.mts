let saved = (): number => 0;
let i = 0;
while (i < 1) {
  let x = 5;
  saved = (): number => x;
  i = i + 1;
}
let result = saved();
