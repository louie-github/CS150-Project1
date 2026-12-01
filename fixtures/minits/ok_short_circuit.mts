let x = 0;
let a = false && ((x = 1) === 1);
let b = true || ((x = 2) === 2);
let c = true && ((x = x + 3) === 3);
let d = false || ((x = x + 4) === 7);
