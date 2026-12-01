# KLang — `pure-hm` Reference

This document describes **only** the `pure-hm` dialect of KLang, the subset used in
this project. It is derived from the authoritative `klang` Python package
(v12.0.0) and from behaviour verified by running the external `klangb` compiler
on the examples in `examples/klang/`. The compiler itself is not vendored in
this repository; install `klangb` and put it on `PATH`.

Everything below has been tested. When in doubt, copy a pattern from
`examples/klang/` and run it.

---

## 1. What `pure-hm` is

From `klang.dialects`:

| Property   | Value                        |
|------------|------------------------------|
| Capabilities | `Functional` + `IODescriptions` |
| Typing       | `HM` (Hindley–Milner, with let-polymorphism and a value restriction) |
| Evaluation   | `Eager` (call-by-value)      |
| Effects      | `IODescriptions` (IO is a first-class value, never implicit) |
| Runtime      | `sequential`                 |

Consequences that matter when writing code:

- **Static HM types.** No annotations are required; inference fills them in.
  Annotations that are present are checked. Generic functions are inferred
  (`fn x => x` gets type `a -> a`).
- **`main` is mandatory** and must have type `IO Unit`:
  `let main : IO Unit = ...;`. It is type-checked, not merely required to exist.
  (Note: a binding like `main = ...` *without* `let` is parsed as a plain
  expression and will be rejected with `error[entrypoint]`.)
- **IO is explicit.** `outputLnIO`, `inputIO`, `read_file`, `args`, ... are
  *descriptions*; nothing happens until `main` is executed. Compose them with
  `bindIO` / `andThen` / `pureIO`.
- Lexically scoped, unrestricted recursion **only via `letrec`** (or local
  function bindings inside expressions). Plain `let f (x) = ... f ...` does
  not make `f` visible in its own body.
- **Match exhaustiveness is enforced** at type-check time (missing case ⇒
  `error[dialect]`: `non-exhaustive match`).
- No mutation, no classes, no exceptions, no `null` (use `Option`).
- Only `Sequential` capabilities are enabled, so **declarative/search/dataflow/
  state/message syntax is unavailable** (`fresh`, `unify`, `spawn`, `run`,
  `choice`, `===`, `new_cell`, `send`, ... all error out in this dialect).

### Strict subsets automatically rejected

- `do` notation *is* available (it is gated on `IODescriptions`, not on search).
- Type annotations on dynamic-style bindings are required to parse with
  `let` (see §4).

---

## 2. Tooling

The compiler is available as **`klangb`**.

```bash
# Compile + run (compiles to Python, executes in a temp dir, streams stdout)
klangb --dialect pure-hm --run examples/klang/hello.kl

# Compile to Python and run it yourself (so you can pass argv / pipe stdin)
klangb --dialect pure-hm -o /tmp/hello.py examples/klang/hello.kl && python3 /tmp/hello.py

# Compile without running: writes <input-stem>.py next to the source
klangb --dialect pure-hm examples/klang/hello.kl

# Inspect intermediate representation (KIR) — read-only, no execution
klangb --dialect pure-hm --emit-ir examples/klang/hello.kl          # default
klangb --dialect pure-hm --emit-ir=typed examples/klang/hello.kl    # with types
klangb --dialect pure-hm --emit-ir=spans examples/klang/hello.kl    # with spans

# Type-check only (compile, discard artifact, don't run)
klangb --dialect pure-hm -o /tmp/check.py examples/klang/hello.kl
```

Notes:

- `--emit-ir` / `--emit-ir=typed` / `--emit-ir=spans` **print KIR and skip
type checking**: a program with an unbound name or a type error still prints IR
and exits `0`. Never use `--emit-ir` as a correctness gate — use `--run` or
`-o` (or `scripts/klang-test.sh`) for that. `=typed` shows whatever types
were inferred/lowered, which is still useful for debugging.

- `--dialect` / `-d` is **required**; there is no default dialect.
- `--emit-ir` cannot be combined with `--run` or `-o`.
- `--run` compiles to a temporary directory; the *generated Python's* argv is
  therefore just `[<tempfile>]`, so `args` is `[]` under `--run`. To test
  argv-sensitive programs, use `-o file.py` then `python3 file.py a b`.
- Exit code is `0` on success; `1` on any compile error or non-zero program exit.
- Errors are printed to **stderr** in a compiler-diagnostic layout with a source
  span, excerpt, and a `help:` line. Parse errors are reported before type
  errors; an unparseable file never reaches type checking.
- `--version` must be used alone (it is not, in fact, accepted with an input).

---

## 3. Lexical syntax

- **Comments:** `#` to end of line, or `//` to end of line.
- **Identifiers:** start with ASCII letter, `_`, or any non-ASCII codepoint;
  continue with letters/digits/underscore (again non-ASCII counts).
  *Convention:* lowercase-initial = value variable / type parameter;
  uppercase-initial = type name or data constructor.
- **Keywords:** `let letrec type fn if then else match in true false unit`
  (plus `let!` inside `do` blocks).
- **Integers:** `42`, `-7` (unary minus on a literal is folded into the literal).
- **Floats:** `1.5`, `2.0`, `1e9`, `1.5e-3`. Float operators are suffixed
  with a dot: `+.  -.  *.  /.  <.  <=.  >.  >=.`.
  (`1 .` with a space is a malformed number; `1.foo` is an int followed by a
  projection.)
- **Strings:** `"..."` with escapes `\n \t \r \" \\`. Multi-line strings are
  not supported; use `str_join`/`str_concat`.
- **Booleans:** `true`, `false`. **Unit value:** `unit`.
- **Symbols:** `( ) { } [ ] ; , = | : .` and backtick `` ` ``.
- **Operators** (by precedence, low → high):

  | Prec | Operators |
  |------|-----------|
  | 1 | `\|\|` |
  | 2 | `&&` |
  | 3 | `==` `!=` (and `===`, rejected in this dialect) |
  | 4 | `<` `<=` `>` `>=` `<.` `<=.` `>.` `>=.` |
  | 5 | `::` (right-associative) |
  | 6 | `+` `-` `+.` `-.` |
  | 7 | `*` `/` `%` `*.` `/.` |

  `=` is **not** an operator: it is unification only (relational dialects) and
  is a syntax error as a general expression operator.
  Function application binds tighter than every binary operator.

> **There is no string concatenation operator.** `++` is a parse error.
> Use `str_concat a b`.

---

## 4. Declarations and statement termination — read this first

Programs are a sequence of **items**, each ended by `;`.

There are four item forms:

```
let     <binding> ;          -- also: letrec <binding> ;
type    <Name> <params> = <Constructor> <types> ( | <Constructor> <types> )* ;
type alias <Name> <params> = <type> ;
<expression> ;               -- a bare expression item (rarely needed)
```

### The `let` prefix is required

A top-level definition is written

```
let <name> <parameters> : <result-type>? = <expression> ;
```

without the `let`, `name = expr;` is parsed as an **expression** (a
`ModelExpression`/application), not a definition. A consequence: **there is no
standalone type-signature item.** Writing

```
factorial : Int -> Int;          -- PARSE ERROR: "expected ';' after this construct"
factorial n = ...;               -- (and this line is an expression too)
```

is invalid. Put the annotation on the binding itself:

```
let factorial (n : Int) : Int = if n <= 1 then 1 else n * factorial (n - 1);
```

### Annotation rules for function sugar

```
let f (a : Int) (b : Int) : Int = a + b;
```

- Parenthesised parameter patterns **may** carry a `: Type`.
- If you write a **result type** (`: Int` after the parameter list), then
  **every** parameter must also be annotated. Mixing `let f x (y : Int) : Int`
  is rejected: `function sugar parameter needs a type annotation when a return
  type is given`.
- You may omit *all* annotations:
  `let add a b = a + b;` (HM infers `Int -> Int -> Int` because `+` is
  monomorphic over `Int`).
- A lowercase name followed by a pattern is treated as a *parameter*, not as a
  constructor application.

### Recursion requires `letrec`

```
letrec fact (n : Int) : Int = if n <= 1 then 1 else n * fact (n - 1);
```

- Plain `let` functions are **not** recursive. Writing `let fact (n) = ... fact ...`
  gives `type error: unbound name fact`.
- `letrec` requires the right-hand side to be a **function**. `letrec main = pureIO unit;`
  fails with `type error: letrec requires a function definition`.
- Inside `do` blocks and `{ ... }` blocks, function bindings introduced with
  `let` *are* recursive (local recursive bindings are allowed syntactically);
  `letrec` is still the explicit, portable form.

### Constructors are not auto-curried exceptions

`type Shape = Circle Int | Rect Int Int;` declares constructor identifiers
`Circle` and `Rect` usable as values/patterns. Constructors do not need
`Some`-style namespacing.

### `type alias` for record/named types

```
type alias Point = { x : Int, y : Int };
type alias Pair a b = { first : a, second : b };   -- params lowercase
type alias IntList = [Int];                        -- list alias
type alias Thunk a = Unit -> a;                    -- function alias
```

Type-alias names must be Uppercase-initial; parameters must be
lowercase-initial. Aliases are transparent.

---

## 5. Types

Type syntax:

| Form | Meaning |
|------|---------|
| `Int`, `Float`, `Bool`, `String`, `Unit` | primitives |
| `IO a` | action producing `a` |
| `[T]` | list of `T` |
| `{ f : T, g : U }` | record with named fields (closed, no row syntax in source) |
| `T -> U` | function (right-associative) |
| `a`, `b`, ... (lowercase) | type variable (polymorphic) |
| `Option a`, `Dict k v` | built-in named type applications |
| `Maybe T` etc. | user-declared types `type Maybe a = ...` applied to args |

- `->` is right-associative: `Int -> Int -> Int` = `Int -> (Int -> Int)`.
- Type application is by juxtaposition: `Option Int`, `Dict String Int`.
- Annotations attach to parameters and to bindings/binding results.
- Polymorphism is let-generalised, subject to the **value restriction**:
  a binding whose RHS is "expansive" (an application, a projection of a
  non-trivial expression, an `if`, a `match`, ...) is **not** generalised.
  Only literals, variables, lambdas, operator values, and list/record literals of
  non-expansive elements are generalised. So `let id2 = id id;` will be
  monomorphic — annotate or use a lambda.

Built-in types: `Int`, `Float`, `Bool`, `String`, `Unit`, `IO a`,
`[a]`, `{...}`, plus predeclared

```
type Option a = None | Some a;
```

`Dict k v`, `Cell a`, `Port a`, `Token`, `TokenVec`, `SourceFragment`,
`Token`, ... appear in signatures but the state/message ones are **unavailable**
in `pure-hm`.

---

## 6. Expressions

### Application and lambdas

```
f a b c                  # application is left-associative, by juxtaposition
(fn x => x + 1) 3        # lambda: fn <param>+ => <expr>
fn p => p.x + p.y        # single parameter, record pattern
fn ⟨x : Int⟩ => x * 2    # (annotations are also allowed in fn params)
```

`fn` needs **at least one** parameter. There are no zero-arg lambdas; use a
pattern that discards: `fn _ => ...` (this is how `bindIO`/`andThen`
continuations are written).

### Operator sections and infix named functions

```
(+) 1           # left section: partially applied builtin operator
(-) 2           # note: `-` is both prefix negate and binary subtract
(`add` 10)      # left section of a *named* function
(3 `add` 4)     # infix form of a named function
(2 `add`)       # right section: `add 2`
```

Only binary operators in the precedence table can be sections. `(-)` gives
the subtraction function. There is **no** `negate` binding in `pure-hm`
(`unbound name negate`); write `fn x => -x` when you need negation as a value.

### `if then else`

```
if c then a else b
```

`c` must be `Bool` and both branches must have the same type.
`if` is an expression; nest it for multi-way branches:

```
if x < 0 then "neg" else if x == 0 then "zero" else "pos"
```

### `match`

Match is a **block-style** expression with `;`-terminated arms. This is the
most error-prone part of the surface syntax:

```
match subject {
  Pattern1 => expr1;
  Pattern2 => expr2;
};
```

Exact requirements (verified):

1. **Every arm ends with `;`**, including the **last** one.
2. After the closing `}`, a match used as part of a declaration/item still
   needs its own trailing `;` — so the final `};` is normal.
3. **No leading `|` between arms.** `| ` before the second arm is a parse
   error (`match arm expects 1 patterns`). Arms are separated purely by `;`.
4. A `match` is an expression, so it can appear anywhere an expression can —
   but as a *binding RHS* it must be followed by the item `;`
   (`let f (x : X) : T = match x { ... ; };`).
5. Arms may be written on one line only if the `;`s are present; still, the
   multi-line style is recommended for readability and to avoid miscounting.
6. Multi-subject match separates subjects with `,` and arm patterns with `,`:

```
match a, b {
  x, y => if x < y then "lt" else if x == y then "eq" else "gt";
};
```

7. All alternatives within one arm must bind the **same variable names**
   (`A => f x; | A => f y` is rejected). Group multi-pattern arms with
   parentheses when needed: `(P1 | P2) => ...` in multi-subject form uses
   `( row | row )` syntax.
8. Match **must be exhaustive**; the checker reports the missing case, e.g.
   `non-exhaustive match; missing case: Some _`.
9. A `match` block cannot be the final expression of a `do` block *without*
   its trailing `;` before `}`; see §7.

### Patterns

| Pattern | Example |
|---------|---------|
| variable | `x`, `n`, `acc` (binds) |
| wildcard | `_` |
| literal | `0`, `-1`, `2.5`, `"s"`, `true`, `unit` |
| nil list | `[]` |
| cons | `h :: t` (also `a :: b :: rest`) |
| constructor | `None`, `Some v`, `Circle r`, `Rect w h` |
| record | `{ x = a, y = b }`, shorthand `{ x, y }` |
| parenthesised | `(Circle r)` |
| or-pattern | `P1 \| P2` (same binders in both) |

Constructor patterns apply by juxtaposition and may be nested arbitrarily:
`Some (Rect w h)`. Lowercase-initial patterns are always **variable binders**,
never constructors; uppercase-initial names are constructors.

### Local bindings and blocks

```
let x = 1 in x + 1                  # let-in (an expression)
let f (n : Int) : Int = n * 2 in f 3

{                                   # block expression: items then a result
  let y = 1;
  let z = y + 2;
  z
}                                   # the final item omits its `;`
```

Block items follow the same `let`/`letrec`/expression rules as top level, and
each is `;`-terminated; the **last** expression before `}` has no `;`.

`{ ... }` is disambiguated from a record literal by lookahead: it is a record
literal iff it is empty (`{}`) or begins with `name =`. Otherwise it is a block.
Hence `{ x = 1, y = 2 }` is a record, and `{ let a = 1; a }` is a block.
Records use `,` between fields and must **not** end with a trailing `,`.

### Record literals and projection

```
{ x = 1, y = 2 }       # record literal
p.x                    # projection (also `r.f.g`)
{ x = 1, y = 2 }.x     # (parenthesise for clarity: ({ x = 1, y = 2 }).x )
```

Record types are closed: projecting a field the record type does not have is a
type error. Duplicate fields are rejected.

### Lists

```
[]                     # empty
[1, 2, 3]              # elements separated by commas, no trailing comma
1 :: 2 :: []           # cons; `::` is right-associative
```

Lists are homogeneous: `[1, "a"]` is a type error.

### Unary minus

```
-x                     # requires x : Int or x : Float
-5                     # folded into a negative literal
```

---

## 7. IO: the effects model

Nothing in a `pure-hm` program performs IO directly. Instead you build a
value of type `IO a` ("a *description* of an action that yields `a`"), and the
top-level `main : IO Unit` is executed once.

### The three core operations

```
pureIO   : a -> IO a                                      # lift a value
bindIO   : IO a -> (a -> IO b) -> IO b                    # sequence, using the result
andThen  : IO a -> IO b -> IO b                           # sequence, discarding first result
```

### `do` notation (preferred)

```
let main : IO Unit = do (bindIO) {
  let! line = inputIO;                 # run an IO action, bind its result
  let! name = pureIO "world";          # same, for a non-IO value
  let doubled = str_concat line line;  # ordinary let (not IO) is allowed too
  outputLnIO (str_concat "hello, " name)
};
```

Rules (verified):

- The header is exactly `do (<binder>) { ... }` where `<binder>` is an
  expression of type `IO b -> (b -> IO c) -> IO c` — use `bindIO`.
  The parentheses are required.
- Statements are separated by `;`. `let! p = action;` runs an action and binds
  its result to a pattern. Ordinary `let p = expr;`/`letrec ...;` statements are
  also allowed.
- The **final** statement is an expression **without** a trailing `;` and it must
  itself have type `IO a`. This is the block's result.
- `let!` is legal **only** as a statement inside `do`; elsewhere you get
  `let! is only allowed as a statement in a do block`.
- A `do` block whose body ends with a bare statement (or `}` immediately after a
  `;`) is rejected: `do block needs a final expression without a trailing ';'`.

Equivalent explicit form:

```
let main = bindIO (outputLnIO "a") (fn _ => outputLnIO "b");
let main = andThen (outputLnIO "a") (outputLnIO "b");
```

### Console and process actions

All of these are **IO descriptions** (i.e. `IO String`, `String -> IO Unit`,
...); you cannot call them for their value outside an action context.

| Source name | Type | Meaning |
|-------------|------|---------|
| `outputIO : String -> IO Unit` | writes to stdout, no newline |
| `outputLnIO : String -> IO Unit` | writes to stdout + newline |
| `inputIO : IO String` | reads one line of stdin. Interactive input was verified to include the trailing `\n`. With redirected stdin under the browser-backed `klangb --run`, lines arrived without the delimiter. EOF yields `""`. |
| `eprint : String -> IO Unit` | writes to stderr (no newline unless you supply one) |
| `args : IO [String]` | program argv (list of strings) |
| `time_ms : IO Int` | milliseconds since some epoch |
| `exit : Int -> IO Unit` | exit the process with a status |
| `run_process : String -> IO Int` | run a shell command, return exit code — **disabled**: fails at runtime with `External process execution is disabled in the browser.` |
| `read_file : String -> IO String` | read a UTF-8 file **(relative path only)** |
| `write_file : String -> String -> IO Unit` | `write_file path content` **(relative path only)** |
| `temp_file : String -> IO String` | create a temp file with the given content |
| `delete_file : String -> IO Bool` | delete a path **(relative path only)**; returns `Bool`, so don't end a `do` block with it |

**Filesystem sandbox:** the runtime rejects host-absolute paths
(`"/tmp/x.txt"` ⇒ `Host-absolute paths are not allowed in a Workspace.`).
Use paths relative to the working directory, e.g. `write_file "out.txt" "..."`.
These are IO actions, so they must be bound: `let! s = read_file "f";`.
| `native_expand_includes : String -> String -> IO String` | include expansion helper |
| `native_expand_include_fragments : String -> String -> IO [SourceFragment]` | |

Because `args` is `IO [String]` — **not** a plain `[String]` — it must be
bound: `let! argv = args;`. Writing `show args` prints the action itself
(`<io>`); that is a common mistake.

Direct console forms `output`, `outputLn`, `input` belong to the
`IODescriptions` dialects' *direct* counterparts and are **removed** from
`pure-hm`'s environment — using them yields `unbound name`. Always use the
`IO`-suffixed versions in this dialect.

---

## 8. Built-in functions (pure)

Available in the environment in addition to `pureIO`/`bindIO`/`andThen`.

### Conversion & string

| Signature | |
|-----------|---|
| `int_compare : Int -> Int -> Int` | -1/0/1 |
| `str_compare : String -> String -> Int` | |
| `show : a -> String` | generic rendering (`[1, 2, 3]`, `{x = 1}`, `Some 3`, constructors) |
| `str_len : String -> Int` | |
| `str_at : String -> Int -> String` | char at index |
| `str_slice : String -> Int -> Int -> String` | `str_slice s start end` |
| `str_concat : String -> String -> String` | **the only string concatenation** |
| `str_join : [String] -> String` | concatenate the pieces with **no** separator (`str_join ["a","b"] == "ab"`) |
| `str_ord : String -> Int` | codepoint |
| `str_contains : String -> String -> Bool` | |
| `str_replace : String -> String -> String -> String` | `str_replace s old new` (subject **first**) |
| `str_prefix_lines : String -> String -> String` | |
| `int_to_string : Int -> String` | |
| `string_to_int : String -> Option Int` | |
| `int_to_float : Int -> Float` | |
| `float_to_int : Float -> Int` | |
| `float_to_string : Float -> String` | |
| `string_to_float : String -> Float` | |

### Lists

| Signature | |
|-----------|---|
| `list_length : [a] -> Int` | |
| `list_reverse : [a] -> [a]` | |
| `list_append : [a] -> [a] -> [a]` | |
| `list_nth : [a] -> Int -> a` | out-of-range is a runtime error |
| `list_contains_string : [String] -> String -> Bool` | |

There are **no** `map`/`fold`/`filter` builtins for lists (and no `min`/`max`
for numbers) — write them with `letrec` + pattern matching (see
`examples/klang/lists.kl`).

### Dictionaries (implemented as a sorted-association structure)

All take an explicit comparison function.

| Signature |
|-----------|
| `dict_empty : (k -> k -> Int) -> Dict k v` |
| `dict_singleton : (k -> k -> Int) -> k -> v -> Dict k v` |
| `dict_get : k -> Dict k v -> Option v` |
| `dict_contains : k -> Dict k v -> Bool` |
| `dict_size : Dict k v -> Int` |
| `dict_insert : k -> v -> Dict k v -> Dict k v` |
| `dict_remove : k -> Dict k v -> Dict k v` |
| `dict_entries : Dict k v -> [{ key : k, value : v }]` |
| `dict_from_list : (k -> k -> Int) -> [{ key : k, value : v }] -> Dict k v` |
| `dict_keys : Dict k v -> [k]` |
| `dict_values : Dict k v -> [v]` |
| `dict_update : k -> (Option v -> Option v) -> Dict k v -> Dict k v` |
| `dict_map : (k -> v -> w) -> Dict k v -> Dict k w` |
| `dict_fold : (acc -> k -> v -> acc) -> acc -> Dict k v -> acc` |

Example:
```
let d = dict_insert "a" 1 (dict_insert "b" 2 (dict_empty str_compare));
let main = outputLnIO (show (dict_entries d));
```

### Operators as functions/values

`+ - * / % +. -. *. /. == != < <= > >= <. <=. >. >=. && || ::` can be used
as sectioned functions (see §6).

**`%` (modulo) is implemented** (`7 % 3 == 1`, `-7 % 3 == -2`). Integer
division `/` truncates toward zero (`7 / 2 == 3`, `-7 / 2 == -3`).

---

## 9. Source inclusion

Multiple files can be combined with a line directive:

```
include "lib.kl";
```

- The path is relative to the including file.
- The include line is processed lexically, before parsing; the included file's
  items are spliced in. Included files must be UTF-8 and cannot form cycles.
- Non-recursive: the included file's definitions appear before the rest
  (so they're in scope). This is convenient for splitting a large program
  without any module system.
- All items in all files are still `;`-terminated top-level items.

---

## 10. Diagnostics you will meet (and their fixes)

| Message | Cause / fix |
|---------|-------------|
| `expected ';' after this construct` | An item wasn't terminated, **or** you wrote a bare `name : T;` signature, **or** a `match` arm is missing its `;`, **or** a `let` binding wasn't prefixed with `let`. |
| `pure programs require a top-level main binding` | No `let main ...` item (this check runs even before parse errors in some files — fix the parse error / add `let main`). |
| `expected IO Unit, found ...` | `main`'s type isn't `IO Unit`; wrap or sequence correctly (e.g. `pureIO unit` at the end). Also reported when `main` is defined with a parameter (it then has a function type). |
| `letrec requires a function definition` | You used `letrec` on a non-function; use plain `let`. |
| `function sugar parameter needs a type annotation when a return type is given` | Annotate all parameters or none. |
| `unbound name X` | Typo, definition not `letrec`, defined *after* use at top level in a non-forward position, or a direct-console name (`output`) in a pure dialect. |
| `type error: expected T, found U` | Annotation/argument mismatch; `if` branches disagree; list elements disagree. |
| `non-exhaustive match; missing case: ...` | Add the arm (or `_`). |
| `let! is only allowed as a statement in a do block` | Move it into `do`. |
| `do block needs a final expression without a trailing ';'` | End the block with an `IO` expression and no `;`. |
| `match arm expects N patterns` | Arity mismatch in a multi-subject match, or a stray leading `|` before an arm. |
| `duplicate pattern binder name 'x'` | Same name bound twice in one pattern/row. |
| `match alternatives must bind the same variable names` | Align binders across or-alternatives. |
| `malformed numeric literal` | `1.` with no fraction digits, `.5`, `1.5.3`, `1abc`. |
| `unknown escape \x` | Only `\n \t \r \" \\` are valid in strings. |

Exit status `1` accompanies every diagnostic.

---

## 11. Idioms & pitfalls checklist

1. Every top-level definition: `let [rec] name <params> [: T] = expr ;`.
2. Recursion: `letrec`. **Mutual recursion is not available** (there is no
   `let … and …`; a `letrec` body cannot see later definitions, at top level or
   in a block). Define helpers before callers, or collapse a mutually
   recursive group into one function dispatching on a tag. `letrec` supports
   self-recursion only. (Plain local `let` functions inside a block are also
   self-recursive.)
3. `match`: `;` after **every** arm, no leading `|`, and a `;` after `}`.
   Patterns on the left, `=>` body on the right.
4. IO: build with `bindIO`/`andThen` or `do (bindIO) { ... }`; end `main`
   with `... : IO Unit`.
5. `main` itself must be declared with `let main : IO Unit = ...;`.
6. Concatenate strings with `str_concat`, never `++`.
7. `args` is `IO [String]`; bind it with `let!`.
8. Check for a trailing newline before stripping it from `inputIO`. Interactive and redirected input differ in the browser-backed runner.
9. `show` renders any value generically; use it for debugging output.
10. Prefer writing helper functions with explicit annotations: they make
    inference errors far clearer.
11. Use `--emit-ir=typed` when you want to *see* what HM inferred — but remember
    it does **not** type-check; verify with `--run` or `-o`.
12. `run_process` is disabled in this runtime; don't build examples on it.

---

## 12. Verified gotchas for this build (added while setting up Project 1)

Each item below was reproduced with `klangb --dialect pure-hm`. They are
constraints the MiniTS implementation relies on; see
`docs/minits-in-klang.md` for how each is handled.

### Strictness and Float

1. **`&&` and `||` are strict.** Both operands are evaluated; `if str_len c ==
   1 && str_ord c > 47 …` raises when `c = ""`. Guard with `if`.
2. **Float comparisons need dotted operators.** `1.5 == 1.5` works, but
   `2.0 < 3.0` is a type error; write `2.0 <. 3.0`. Arithmetic likewise needs
   `+. -. *. /.`.
3. **`/.` by zero yields `Infinity`**, not an error. (`1.0 /. 0.0` prints
   `Infinity`; `0.0 /. 0.0` prints `NaN`.) Detect zero divisors explicitly.

### Strings

4. **`str_slice s start end` raises when `end > str_len s`.** A 2-character
   lookahead at EOF must clamp the end index.
5. **`str_at` raises when the index is out of range** (`str_at "abc" 3`), and
   **`str_ord ""` raises**. Guard peeks with `pos < str_len src` and test
   `str_len c == 1` (or `c == ""`) before `str_ord`. `str_slice s len len` is
   the empty string and is legal.
6. `show` and `float_to_string` render `5.0` as `"5.0"`; `show (0.1 +. 0.2)` is
   `"0.30000000000000004"` and `0.1 +. 0.2 == 0.3` is `false` (ordinary IEEE
   behaviour).
7. `show (Ok 2.5)` prints `Ok(2.5)` (constructor application uses parentheses).

### Numbers

8. **`string_to_float` rejects plain integer text**: `string_to_float "5"` is a
   hard runtime error; `"5.0"` works.
9. **`string_to_float` raises (rather than returning `None`) on non-finite or
   out-of-range text**, e.g. a 400-digit literal.
10. **`int_to_float` raises when the integer is outside `Float` range.**
11. `string_to_int` handles arbitrary-size integers (`Some
    123456789012345678901234567890`).

### Recursion and scoping

12. **No mutual recursion and no `and`.** `letrec isEven … isOdd …;
    letrec isOdd … isEven …;` fails with `unbound name`, at top level and in
    blocks. Each `letrec` sees earlier bindings plus itself.
13. **A file with no `let main : IO Unit` cannot be compiled at all**, even
    with `-o`/`--run` ("pure programs require a top-level main binding").
    Validate library files through a wrapper that includes them and defines
    `main`.
14. **`include` is a lexical splice** and works for library files without
    `main` (verified with a two-file program), but the included file must not
    define a second `main`.

### IO in this runtime

15. **Filesystem IO is broken under `klangb --run`.** `read_file "f.txt"`
    prints the path (three times) and aborts the rest of the `do` block;
    `write_file` does not create the file. The same program compiled with `-o`
    and run as `python3 out.py` performs file IO correctly.
16. `run_process` remains disabled (reported in §7), and `--run` cannot pass
    argv; compile with `-o` when you need arguments.
17. Under `klangb --run`, some runtime errors are echoed **three times** on
    stderr (a wrapper artefact). Rely on the exit status, not on a single
    diagnostic line.

### Performance

18. Plain recursion is fine to 100k calls (about 2.8 s including compilation);
    the interpreter, not the host stack, is the practical limit for long
    `while` loops.
