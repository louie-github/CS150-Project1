# MiniTS in KLang `pure-hm` — design & dialect notes

Companion to `docs/minits-spec.md` (the spec digest) and
`docs/minits-test-plan.md` (fixtures/coverage). This file is the place to
record **how** MiniTS is encoded in KLang and **what already breaks** when you
try the obvious translation.

Verification status: every item marked **[verified]** was checked by compiling
and running a program with `klangb --dialect pure-hm` while this file was
written. Unmarked items are design decisions, not yet validated by an
implementation.

---

## 1. File layout and include graph

Submission files are at the repository root. KLang has no modules; use
`include` (lexical splice, relative to the including file).

```
syntax.kl    shared Result type, AST types, error types, small type helpers
parser.kl    include "syntax.kl";
checker.kl   include "syntax.kl";
eval.kl      include "syntax.kl";
minits.kl    include "syntax.kl"; include "parser.kl";
             include "checker.kl"; include "eval.kl";
             run / getGlobal / Error / Execution
tests.kl     include "minits.kl";  let main : IO Unit = ...;
```

Rules that follow from the harness:

- Only `tests.kl` defines `main`. A library file (no `main`) **cannot be
  compiled at all**, not even with `-o`: the entrypoint check fires with "pure
  programs require a top-level main binding". **[verified]** Including such a
  file into a program that does define `main` works. **[verified]** Therefore
  `syntax.kl`/`parser.kl`/`checker.kl`/`eval.kl`/`minits.kl` are only validated
  through `tests.kl` (or a temporary harness with `main`).
- Items from an included file are available to the rest of the program; the
  include line is a lexical splice, so order matters (`letrec` cannot see names
  defined later — see §3).
- **Diamond includes are harmless**: including `syntax.kl` directly *and*
  through `parser.kl` does not duplicate definitions — the graph above works.
  **[verified]**
- `scripts/klang-test.sh` runs from a scratch directory and only globs
  `examples/klang/*.kl`. It will **not** run `tests.kl`. Provide a dedicated
  command in `README.md` (see `docs/minits-test-plan.md` §8).

---

## 2. Representation choices (MiniTS concept → KLang)

| MiniTS | Encoding | Notes |
|---|---|---|
| `number` | `Float` | `Int` only for locations/counters/positions |
| `boolean` | `Bool` | |
| `string` | `String` | characters are 1-char strings |
| `null` | `TyNull` type + `VNull` value | used only for `null` |
| record type/value | KLang closed record type / record literal | field order preserved in `[ { name, ty } ]` lists |
| list of args/fields | `[T]` | source order required by the spec |
| `Result a e` | `type Result a e = Ok a \| Err e;` | **[verified]** works; `show` prints `Ok(…)` / `Err(…)` |
| tuples `(a, b)` | record `{ fst : a, snd : b }` (or domain-named fields) | KLang has **no tuple type** |
| function type with param names | `[{ name : String, ty : Ty }]` held in the AST | names are needed to reject duplicate parameters; type equality ignores them |
| type environment | `[Dict String Ty]` (head = innermost) | persistent stack; `push` = `dict_empty str_compare :: env` |
| runtime environment | `[Dict String Loc]` | `type alias Loc = Int` |
| store | `Dict Loc Value` | sorted-assoc structure; `int_compare` |
| closure | `VClosure [String] Expr Env` | captures locations, never the store |
| parser input | `{ src : String, pos : Int }` cursor | backtracking = reusing a saved record |
| parse result | `Result { value : a, st : St } PErr` | unconsumed suffix = `str_slice src st.pos len` |
| error | `{ pos : Int, msg : String }` | line/col computed when rendering |

Naming: use `type Ty = TyNumber | TyBoolean | …` for the MiniTS type ADT.
`type Type = …` may collide with builtin names; `Ty` is safer. `Result`,
`Expr`, `Stmt`, `Value`, `Env`, `Store`, `Loc` were fine. Constructors must be
globally unique across the program (one flat namespace).

### 2.1 Numeric literals

- `string_to_float` **rejects plain integer text**: `string_to_float "5"` is a
  hard runtime error, while `"5.0"` is fine. **[verified]**
- `int_to_float` raises a runtime error when the integer is outside `Float`
  range. **[verified]**
- `string_to_float` also raises (not `None`) on non-finite text such as a
  400-digit literal. **[verified]**
- `/.` by `0.0` yields `Infinity`; it is **not** an error. **[verified]**
  MiniTS division by zero must be detected explicitly.

Recommended literal pipeline in `parser.kl`:

1. Scan `[0-9]+` then optional `"."` + `[0-9]+` as text (grammar-exact).
2. Build `text = if hasDot then digits else str_concat digits ".0"`, and let
   `intpart` be the text before `"."` with leading zeros stripped.
3. If `str_len intpart > 308`, reject: a literal with ≤ 308 integer digits is
   provably `< 1e308 < FLOAT_MAX`, so this guard keeps `string_to_float` from
   raising. (A 309-digit literal can still be finite; the spec only says a
   literal must denote a finite value, so a conservative rejection is a
   documented limitation, not a soundness hole for representable tests.)
4. `string_to_float text` → `Float`.

`show`/`float_to_string` render `5.0` as `"5.0"`, `0.1 +. 0.2` as
`"0.30000000000000004"`. **[verified]**

### 2.2 Strings, chars, and slicing

- `str_at : String -> Int -> String` returns a 1-character string and
  **raises when the index is out of range** (`str_at "abc" 3`). **[verified]**
  `str_ord ""` also raises. Guard every character peek with
  `if pos >= str_len src then "" else str_at src pos`.
- `str_slice s start end` **raises when `end > str_len s`** (e.g. peeking 2
  characters at EOF while testing `//`). **[verified]** `str_slice s len len`
  is the empty string and is fine. Always clamp (there is **no `min`
  builtin**):
  `str_slice s p (if p + n > str_len s then str_len s else p + n)`.
- Only escapes `\n \t \r \" \\` exist in KLang source too; embedding MiniTS
  source with escapes in `tests.kl` needs care (see test plan).
- `str_concat a b`, `str_join : [String] -> String` (no separator) —
  there is no `++`.

### 2.3 Booleans: **`&&` / `||` are strict in KLang** **[verified]**

KLang does **not** short-circuit at runtime: `str_len c == 1 && str_ord c >= 48`
raises on `c = ""`. Always guard with `if`:

```klang
let isDigit (c : String) : Bool =
  if str_len c == 1 then str_ord c >= 48 && str_ord c <= 57 else false;
```

MiniTS `&&`/`||` short-circuiting must therefore be implemented with explicit
`if`/`match` in `eval.kl`, never by delegating to KLang `&&`/`||`.

### 2.4 Float operators

`==`/`!=` work on `Float`, but ordered comparisons must be dotted:
`<.  <=.  >.  >=.`; arithmetic `+.  -.  *.  /.`. **[verified]**
`<` on floats is a type error ("expected Float, found Int").

### 2.5 Dictionaries

`dict_get : k -> Dict k v -> Option v`, `dict_insert : k -> v -> Dict k v ->
Dict k v`, `dict_empty : (k -> k -> Int) -> Dict k v`. `Dict` is persistent.
Use `int_compare` for stores (`Dict Loc Value`) and `str_compare` for scopes.

**Value restriction:** only non-expansive RHS forms are generalised. A binding
like `let emptyScope = dict_empty str_compare;` is an *application*, so it is
monomorphic; using it at two different value types fails. Mitigations: annotate
concretely, or make it a function (`let emptyScope () : Scope = …`).

---

## 3. The hard constraint: **no mutual recursion, no `and`** **[verified]**

```klang
letrec isEven (n : Int) : Bool = … isOdd …;   # unbound name isOdd
letrec isOdd  (n : Int) : Bool = … isEven …;  # (even inside a block)
```

- A `letrec` body can refer to **earlier** top-level/local bindings and to
  **itself only**.
- Two local `letrec`s in one block also cannot see each other if the first
  refers to the second. Order helpers so each only calls earlier ones.
- There is no `let … and …`.

Consequences: every mutually recursive group must become **one function**.
Two shapes work; pick per component.

### 3.1 Parser: one function per SCC

The grammar's strongly-connected components are:

| SCC | Nonterminals | Uniform result |
|---|---|---|
| expression | `Expr … Multiplication, Unary, Postfix, Primary, ArrowFunction, Record` | `Expr` |
| type | `Type, PrimitiveType, FunctionType, RecordType` | `Ty` |
| statement | `Statement, LetStmt, IfStmt, WhileStmt, Block, ExprStmt` | `Stmt` |

`Program` = repeated `Stmt` + EOF (not mutually recursive with expressions).
`Arguments`, `Parameters`, `TypeParameters`, `TypeFields`, `RecordFields` only
*call* the expression/type parser and self-recurse, so they become **local
`letrec` helpers**, defined before their use, inside the function that needs
them. A local helper may call the enclosing (already-bound) function.

**Expression SCC — precedence climbing (recommended, verified).** One function
with a numeric level keeps the result type `Expr` without a tag ADT:

```klang
# 0 assignment, 1 ||, 2 &&, 3 ===/!==, 4 < <= > >=,
# 5 + -, 6 * /, 7 unary, 8 postfix, 9 primary
letrec pExprAt (lv : Int) : P Expr = fn (st : St) =>
  if lv == 8 then {
    letrec argList …;                       # calls pExprAt 0
    letrec suffixes (e0 : Expr) (s0 : St) …; # calls argList + pExprAt 9
    match pExprAt 9 st { Err e => Err e; Ok r => suffixes r.value r.st; }
  }
  else if lv == 7 then
    if peek (skipWs st) == "-" then … pExprAt 7 … else pExprAt 8 st
  else if lv == 9 then { …inline primary… }
  else if lv == 0 then {
    # Identifier "=" Assignment | LogicalOr, backtracking on a failed "="
    match pIdentChars (skipWs st) "" {
      Err _ => pExprAt 1 st;
      Ok idr => match pAssignEq idr.st {    # see §6: "=" must not start "==="/"=>"
        Err _ => pExprAt 1 st;
        Ok eq => match pExprAt 0 eq.st { … EAssign … };
      };
    }
  }
  else {
    # left fold over a longest-first operator table for this level
    letrec chain (lh : Expr) (s : St) …;
    match pExprAt (lv + 1) st { Err e => Err e; Ok r => chain r.value r.st; }
  };
```

Verified on a prototype: `1 + 2 * 3` groups correctly, `a.b(1,2).c` applies
suffixes in source order, `-1 + 2` parses as `(-1) + 2`, `x = 1 + 2` is
`EAssign`, `1 +` reports the missing operand at the right offset, `1 2` reports
trailing input.

**Alternative (also verified): tagged dispatcher.** Useful if you want the
grammar levels named explicitly:

```klang
type Nt = NAdd | NPost | NPrim;

letrec pExpr (nt : Nt) : P Expr = fn (st : St) =>
  match nt {
    NAdd => match pExpr NPost st { … pSym "+" … pExpr NAdd … };
    NPost => {
      letrec argList (s0 : St) : Result { value : [Expr], st : St } PErr = …;
      letrec suffixes (e0 : Expr) (s0 : St) : Result { value : Expr, st : St } PErr =
        … argList … suffixes …;
      match pExpr NPrim st { Err e => Err e; Ok r => suffixes r.value r.st; }
    };
    NPrim => { …inline primary… };
  };
```

**Type SCC — one `parseType`.** The three productions are distinguishable by
their first token (`number|boolean|string|null`, `(`, `{`), so a single
self-recursive `letrec parseType : P Ty` with local `letrec` helpers for
`Parameters`/`TypeParameters`/record fields suffices (design, not yet
prototyped).

**Statement SCC — one `parseStmt` + a local `pStmts`.** Start the body with

```klang
letrec parseStmt (st : St) : Result { value : Stmt, st : St } PErr = {
  letrec pStmts (s : St) : Result { value : [Stmt], st : St } PErr =
    … parseStmt … pStmts …;             # both are in scope
  … dispatch on the first token; Block/If/While call pStmts …
}
```

`pStmts` is defined per call (a closure allocation), which is acceptable; the
alternative is the tag ADT above. (The pattern "local `letrec` calls the
enclosing `letrec`" is verified in the expression prototype; applying it to
statements is design.)

### 3.2 Executor: one `execStmts` (no tag ADT needed)

`execStmt` and sequence execution are mutually recursive, but both produce
`{ env, store }`. Make the sequence function primary:

```klang
letrec execStmts (ss : [Stmt]) (env : Env) (store : Store)
    : Result { env : Env, store : Store } RuntimeError =
  match ss {
    [] => Ok { env = env, store = store };
    s :: rest => … inline each S-rule …
  };

let execStmt (s : Stmt) (env : Env) (store : Store) = execStmts [s] env store;
```

- `SLet`: eval initializer → allocate → extend env → continue with `rest`.
- `SExprStmt`: eval → continue with `rest` and the new store.
- `SBlock`: `execStmts body (push env) store`, then continue `rest` with the
  **outer** env and the resulting store.
- `SIf`: eval condition; `execStmts branch env store`, then `rest`.
- `SWhile`: a local `letrec loop (store)` in the arm evaluates the condition,
  runs `execStmts body (push env)`, and recurses until false; then continue
  `rest`. The local loop may call the enclosing `execStmts`.

This avoids a `StmtJob` ADT entirely. `evalExpr` does not reach statements, so
it is an ordinary self-recursive `letrec`; define it before `execStmts`.

### 3.3 Checker: one `checkStmts`

Same trick: `checkStmts : [Stmt] -> TypeEnv -> Result TypeEnv Diag` threads the
environment through a sequence (`T-SeqCons`), and `checkStmt s env =
checkStmts [s] env` is the required spec wrapper. `T-Block` calls
`checkStmts body (push env)` and returns the incoming `env`;
`checkProgram p = checkStmts p [emptyScope]`. `checkExpr` is defined first
(expressions contain no statements) and is self-recursive.

### 3.4 KLang syntax traps hit while prototyping

- Every `match` arm ends with `;`, **including the last**; `match … with` does
  not exist.
- Inside a `{ … }` block, local bindings are `let`/`letrec` **statements**
  ending in `;`; do not write `let … in` there. `let … in` is the
  expression-level form (only outside blocks).
- A block's final expression has **no** trailing `;`; an `if … then { … }`
  block's value is that final expression.
- A `letrec` inside a block must be terminated by `;` before the next
  statement, even though the last expression after it is not.
- Function application is juxtaposition: `pExprAt 0 st`, never `pExprAt(0, st)`.
- KLang `&&`/`||` are strict (see §2.3), and `<`/`>` on `Float` need the dotted
  operators.

## 4. Draft syntax (to be finalized in `syntax.kl`)

```klang
type Result a e = Ok a | Err e;

type alias Loc = Int;
type alias Diag = { pos : Int, msg : String };

type Ty = TyNumber | TyBoolean | TyString | TyNull
        | TyFun [{ name : String, ty : Ty }] Ty
        | TyRecord [{ name : String, ty : Ty }];

type UnOp  = UNeg | UNot;
type BinOp = BAdd | BSub | BMul | BDiv
           | BLt | BLe | BGt | BGe
           | BEq | BNe | BAnd | BOr;

type Param = { name : String, ty : Ty };

type Expr = ENum Float | EStr String | EBool Bool | ENull
          | EVar String
          | EAssign String Expr
          | EUnary UnOp Expr
          | EBinary BinOp Expr Expr
          | EFun [Param] Ty Expr
          | ECall Expr [Expr]
          | ERecord [{ name : String, value : Expr }]
          | EField Expr String;

type Stmt = SLet String (Option Ty) Expr
          | SIf Expr [Stmt] (Option [Stmt])     # omitted else = Option None
          | SWhile Expr [Stmt]
          | SBlock [Stmt]
          | SExpr Expr;

type alias Program = [Stmt];

type alias TypeEnv = [Dict String Ty];
type alias Env = [Dict String Loc];
type alias Store = Dict Loc Value;

type Value = VNum Float | VBool Bool | VStr String | VNull
           | VRecord [{ name : String, value : Value }]
           | VClosure [String] Expr Env;

type RuntimeError = RDivZero | RInvalid String;
type Error = EParse Diag | EType Diag | ERuntime RuntimeError;
type alias Execution = { env : Env, store : Store };
```

Interface (spec signatures adapted — records instead of tuples, KLang arrows):

```klang
parse        : String -> Result Program Diag
checkExpr    : Expr -> TypeEnv -> Result Ty Diag
checkStmt    : Stmt -> TypeEnv -> Result TypeEnv Diag
checkProgram : Program -> Result Unit Diag
evalExpr     : Expr -> Env -> Store -> Result { value : Value, store : Store } RuntimeError
execStmt     : Stmt -> Env -> Store -> Result { env : Env, store : Store } RuntimeError
execProgram  : Program -> Result Execution RuntimeError
run          : String -> Result Execution Error
getGlobal    : Execution -> String -> Option Value
```

Keep `minits.kl` free of `main`; never print inside `run`.

---

## 5. Implementation invariants (spec details that are easy to get wrong)

1. **Bindings appear after the initializer.** In the checker, check the
   initializer under the *old* environment before extending the innermost scope
   (T-Let/T-LetAnn). In the evaluator, evaluate the initializer, allocate the
   location, *then* extend the env (S-Let/S-LetAnn).
   `{ let x = x + 1; }` therefore refers to the outer `x` or is unbound.
2. **Closures capture locations.** `VClosure` stores the env (scope stack), not
   values. Reassigning a captured global/location is visible to closures that
   already exist. This is what makes
   `fact = (n) => … fact(n-1) …` recursive after the fact (see
   `ok_recursive_by_assignment.mts`).
3. **Call protocol.** Evaluate callee → arguments left-to-right in the caller's
   env → allocate *fresh distinct* parameter locations → body runs in
   `push(capturedEnv)` with the *current* store. Parameter assignment must not
   touch the caller's location (E-App, S-Let).
4. **Fresh locations.** `freshLoc store = 1 + max(keys)` (0 when empty), or a
   running counter kept outside the store — but the spec's `Store` map is the
   only state, so `max + 1` is the simplest compliant allocator. Never delete
   store entries (blocks/functions must not pop the store).
5. **Blocks restore env, keep store.** `S-Block` returns the incoming `ρ` with
   the updated `σ`. Every loop iteration pushes a fresh scope.
6. **Both branches/loop bodies are checked** even if unreachable. In eval, only
   reached premises matter (`ok_unreached_div_zero.mts`).
7. **Assignment is an expression** yielding the assigned value; LHS is an
   identifier only; `=` is not an operator and must not lex as `===`/`=>`.
8. **Equality types.** `===`/`!==` require the same primitive type; numbers,
   Booleans, strings, and `null` only. No record/closure equality.
9. **`+` is overloaded only for number+number and string+string.**
10. **Both `&&`/`||` operands are type-checked** even though eval
    short-circuits.
11. **Exact arity** everywhere, including zero-arg calls `f()`.
12. **Record type equality** ignores field order; **record values** are
    immutable but the variable holding one may be reassigned.
13. **Duplicate names** are local-scope errors; shadowing in a *nested* scope is
    legal. Duplicate parameter names (arrow or function type) and duplicate
    record fields (type or value) are errors.
14. **Runtime defensive checks** happen before the corresponding work (callee
    shape/arity before args, assignment target before RHS, duplicate local
    declaration before initializer).
15. **`null` has type `null`**; there are no implicit conversions.
16. **Statement position `{` is a block**, so a record-literal statement needs
    parentheses: `({ x: 1 });`. The same parenthesization is required for an
    arrow body returning a record literal.
17. **Top-level statements are a sequence**, not a block; top-level bindings
    persist in the final execution environment.
18. **`run` stages** are strictly parse → check → execute; a parse error must
    not reach the checker.

---

## 6. Parser notes (cursor model)

- Whitespace/comment skipping belongs to token parsers
  (`pSym`, `pKeyword`, `pIdent`, number/string literals), not to the character
  primitives. A `pTok` wrapper that skips *before* and *after* each token keeps
  the grammar readable.
- Comments inside strings/identifiers/operators must not be recognized: parse
  strings and multi-character operators atomically, and skip only at token
  boundaries.
- Operator lexing: match the longest spelling first and reject prefixes of
  longer operators. For `=` require the next char is neither `=` nor `>`;
  for `!` require the next char is not `=`; for `<`/`>` prefer `<=`/`>=` when
  present. A helpful strategy is one `pOperator : [String] -> P String` that
  receives candidate spellings longest-first and compares with a clamped
  prefix.

  **This is a correctness requirement, not cosmetics.** A prototype that
  parsed assignment with plain `pSym "="` **mis-parsed the valid program
  `x === 1`**: it consumed the first `=` of `===`, then failed on the rest.
  **[verified]** Add `let b = x === 1;` as a positive test.
- Keyword boundary: after matching `let|if|else|while|true|false|null|number|
  boolean|string`, require the following character is not an identifier char.
  The identifier parser itself must reject reserved words (including the four
  primitive type names).
- Arrow vs parenthesized expression: parse `(` then **attempt** the arrow form
  (optional params, `)`, `:`, `Type`, `=>`, `Expr`). On failure, restore the
  saved cursor and parse `"(" Expr ")"`. Never let a failed arrow attempt
  consume input.
- Assignment: save the cursor, parse an identifier, then require a real `=`;
  otherwise restore and parse `LogicalOr`. This gives the grammar's
  `Identifier "=" Assignment | LogicalOr` precedence for free.
- Left folds: parse an operand, then loop while the operator matches, building
  the left-associated node. Right-associative assignment is naturally produced
  by the recursive descent above.
- Repetition safety: every loop iteration must consume input; use the cursor's
  `pos` to assert progress in debug builds (compare before/after).
- Error positions: `PErr` stores `pos`; render line/column by scanning
  `src[0..pos]` for `\n`. Report the furthest position reached on backtracking
  failures (keep a "best error" in the state or thread it through the result).
- Number lexing must not swallow `.` field access: `"1.5"` is a number, `"p.x"`
  is a field, `"1.x"` parses as number then field suffix (a type error later);
  decide whether to reject a number immediately followed by an identifier char
  (`1abc`) as malformed — recommended for diagnostics.
- `str_slice`/`str_ord` hazards from §2.2 apply to every peek; use the clamped
  `take`/`peek` helpers.

---

## 7. Checker notes

- `push(Γ)` must be explicit: never mutate the caller's scope. With
  `[Dict …]`, `push g = dict_empty str_compare :: g`; `extend g x t` inserts
  into the head map (`dict_insert x t (head g)`).
- A block's extension must be discarded when it returns, but the extension
  inside the block must be visible to later statements in that block. Keep
  `checkStmt` returning the new environment; `T-Block` returns the incoming
  `Γ`.
- `local(Γ) = dict_keys (head Γ)`. Duplicate checks use membership in the
  **innermost** scope only (shadowing is legal).
- Arrow checking (T-Fun): duplicate parameter names must be rejected; the
  parameter scope is `push(Γ)` over the *definition* environment, not the
  caller's.
- Annotation validation: check function-type parameter duplicates and
  record-type field duplicates whenever a `Ty` is produced from source (every
  annotation, including nested ones). Decide whether this lives in
  `parser.kl` or `checker.kl`; the spec places it under §3 (checker), so prefer
  `checker.kl` and keep `parser.kl` grammar-only.
- Type equality (`tyEq`): structural; record fields compared as sets
  (order-independent); function parameters compared in order; parameter names
  ignored.
- Record value checking: field names distinct, then compare the *set* of
  fields and types with the annotation. Missing and extra fields are both
  errors.
- Error messages must name the failed requirement (unbound name, expected vs
  found type, arity, duplicate name, missing/extra field, non-Boolean
  condition). Positions are optional for type errors because the AST is
  span-free (decision); parse errors do carry positions.
- `checkExpr` must not consult the runtime env — `TypeEnv` and `Env` are
  separate aliases (both list-of-dict stacks, different value types).

---

## 8. Evaluator notes

- Thread `(env, store)` through every sub-evaluation in the order the premises
  specify; return `Err` immediately on the first failure.
- `evalExpr` cases: literals, var (env lookup → store lookup; missing either is
  `RInvalid`), assignment (lookup location, eval RHS, replace store entry),
  unary/binary (strict `δ`), `&&`/`||` (explicit short-circuit), function
  (capture current env), call (callee → args → fresh locs → body), record
  (fields in source order), field (lookup).
- `E-Record` and calls use the `E-ListCons` helper: evaluate left-to-right,
  threading the store, returning a list of values plus the final store.
- Divisions: after both operands evaluate, if the divisor is `0.0` return
  `Err RDivZero` (KLang `/` would yield `Infinity`).
- `RInvalid` covers defensive failures; include a short reason string.
- `getGlobal`: global env is the *last* scope of the final `Execution.env`
  (with `[Dict …]` and push-at-head, that is the end of the list). Look up the
  name there, then `dict_get loc store`.
- `run` must not print; all output belongs to `tests.kl`.

---

## 9. Milestones and gates

| M | Deliverable | Gate |
|---|---|---|
| M0 | `dialect.txt`, `syntax.kl`, `minits.kl` skeleton | library files cannot compile alone; validate through a harness with `main` (`tests.kl`) |
| M1 | `parser.kl` covering the full grammar | parse-only tests for all `ok_*`/`err_parse_*` fixtures |
| M2 | `checker.kl` | `err_type_*` fixtures rejected; all `ok_*` accepted |
| M3 | `eval.kl` | `run` on all `ok_*` fixtures matches `manifest.tsv`; `err_rt_*` reproduces |
| M4 | `minits.kl` pipeline + `tests.kl` | one command, non-zero exit on failure |
| M5 | hardening (comments, keywords, backtracking, positions, both loop/branch rules) | test-plan coverage matrix has no gaps |

Always verify with compile/run, never with `--emit-ir` (it does not
type-check). Use `--emit-ir=typed` only to inspect inferred types.

---

## 10. Decisions log / open items

| # | Decision | Rationale |
|---|---|---|
| D1 | Cursor parser (`{src,pos}`) with clamped `take`/`peek` | backtracking is just reusing a record; positions for free |
| D2 | One tagged dispatcher per grammar SCC + local `letrec` helpers | no mutual recursion in KLang |
| D3 | AST keeps function-type parameter names | needed to reject duplicate parameter names |
| D4 | Type errors are span-free (`pos = -1`) | AST stays simple; spec only requires positions for parse errors |
| D5 | Annotation well-formedness checked in `checker.kl` | spec places duplicate-field/parameter rejection under §3 |
| D6 | Numeric literal guard: ≤ 308 integer digits | prevents `string_to_float`/`int_to_float` from raising; conservative at the 309-digit edge |
| D7 | `else` absent ⇒ `SIf cond then []` | spec: omitted `else` ≡ `else {}` |
| D8 | Fresh location = `1 + max(store keys)` | store is the only eval state; keys are never removed |
| D9 | `Type` ADT named `Ty` | avoid builtin-name collisions |
| D10 | `tests.kl` embeds case sources (see test plan §8) | `read_file` is unusable under `klangb --run`; keep tests self-contained |
| D11 | Expression parser = one precedence-climbing function (`pExprAt : Int`) | avoids a tag ADT; verified prototype; grammar levels map to integers |
| D12 | Sequence processing = `execStmts` / `checkStmts`, with `execStmt` / `checkStmt` as wrappers | one function per SCC; satisfies the spec's required interfaces |
| D13 | Assignment `=` parser requires the next char not be `=` or `>` | plain `pSym "="` mis-parses `x === 1` (verified) |

Open questions to settle during implementation:

- Where to record the "furthest failure" for good parse-error positions when
  alternatives backtrack (state field vs. an extra result component).
- Whether to reject `1abc` at lex time (recommended) or leave it to the parser.
- Whether record-type duplicate-field rejection also belongs in the parser for
  earlier diagnostics (still must be reported as a type error per spec).
- Runtime performance of `Dict`-backed stores on long loops; measure early with
  a 10k-iteration `while` program (KLang handles 100k plain recursive calls, so
  the interpreter, not the host, is the limit). **[verified: 100k recursion]**
