# Project 1 — MiniTS interpreter: specification digest

Synthesis of <https://cs150.upd-dcs.work/docs/project1/> for this repository.
**Chosen dialect: `pure-hm` (100% scaled HOPE 1 score).** Everything here is
phrased for a `pure-hm` implementation; see `docs/minits-in-klang.md` for how
each spec concept is encoded in KLang and `docs/minits-test-plan.md` for the
fixture/coverage matrix.

When wording matters (e.g. "must", "reject"), this file follows the
specification. Rule labels (`T-…`, `E-…`, `S-…`) are the ones used by the spec,
so they can be cited in code comments and commit messages.

> Status note: `fixtures/minits/manifest.tsv` is the canonical list of
> spec-derived test cases. The implementation files (`syntax.kl`,
> `parser.kl`, `checker.kl`, `eval.kl`, `minits.kl`, `tests.kl`) do not exist
> yet.

---

## 0. Submission contract

Implement **MiniTS** in KLang. Required layout (all at the repository root):

| Path | Contents |
|---|---|
| `dialect.txt` | one line: `pure-hm` |
| `syntax.kl` | AST definitions |
| `parser.kl` | parser combinators + grammar parsers (text only) |
| `checker.kl` | static type checker |
| `eval.kl` | expression/statement evaluation |
| `minits.kl` | public interface (`run`, `getGlobal`) |
| `tests.kl` | tests |
| `README.md` | how to execute the tests |
| extra files | allowed ("You may add helper files") |

Phase 1 = parser + checker (+ their tests). Phase 2 = evaluation + the complete
`run` interface.

MiniTS variables are mutable, but the interpreter may represent their updates
with immutable KLang data structures.

---

## 1. Language specification

### 1a. Supported constructs

- Numbers, Booleans, strings, `null`
- Initialized `let` declarations, with optional type annotations
- Variable assignment **as an expression**
- Arithmetic, comparisons, primitive equality, Boolean operations
- Lexically scoped blocks, `if` statements, `while` loops
- Expression-bodied arrow functions, closures, higher-order functions
- Immutable records and field access

Every function parameter and return type requires an annotation. Variable
types may be synthesized from initializers.

> **Binding visibility.** A declaration's new binding becomes visible **after**
> its initializer has been checked and evaluated. Assignment to an
> already-declared function variable can create recursive behavior.

### 1b. Semantic requirements

| Construct | Required behavior | Conditions |
|---|---|---|
| condition of `if` / `while` | type `boolean` | |
| `+` | numeric addition **or** string concatenation | both numbers, or both strings |
| other arithmetic (`- * /`) | numbers only | |
| `/` | numeric (floating) division; **zero divisor is a runtime error** | |
| equality (`===`, `!==`) | two values of the **same primitive type** | no functions/records |
| `&&`, `||` | short-circuit; yield Booleans | |
| assignment | yields the assigned value; only an identifier may be assigned | |
| evaluation order | left to right, including record fields and call arguments | |
| function application | exact arity | |
| record types | exact field-name and field-type matching; field order irrelevant | |
| record values | immutable; a variable holding a record may still be reassigned | |
| shadowing | allowed in nested scopes; duplicate declarations in one scope are errors | |
| initialization | mandatory; evaluate the initializer before introducing the binding | |
| block exit | discard local bindings, retain the updated store | |

- Use KLang `Float` for `number`, including ordinary IEEE rounding behavior.
- A numeric literal must denote a **finite** value.
- Equality of numbers uses numeric equality.
- No implicit conversion among numbers, Booleans, strings, and `null`.
- `{ let x = x + 1; }` refers to an **outer** `x` if one exists; otherwise it is
  an unbound-variable type error.

### 1c. Specification examples (all in `fixtures/minits/`)

```klang
// ok_while_product.mts — final globals n = 1, result = 120
let n: number = 5;
let result = 1;
while (n > 1) { result = result * n; n = n - 1; }
```

```klang
// ok_counter_closure.mts — counter = 2, a = 1, b = 2
let counter = 0;
let next = (): number => (counter = counter + 1);
let a = next();
let b = next();
```

Closures capture **locations**, not copies of values.

```klang
// ok_make_adder.mts — result = 15
let makeAdder =
  (n: number): (x: number) => number =>
    (x: number): number => x + n;
let addFive = makeAdder(5);
let result = addFive(10);
```

```klang
// ok_record_student.mts — type of student is { name: string; year: number; }
let student = { name: "Alice", year: 2026 };
let name = student.name;
let nextYear = student.year + 1;
```

---

## 2. Text-based parser

AST definitions live in `syntax.kl`; combinators and grammar parsers live in
`parser.kl`. **All parsers operate directly on source text — no lexing or
tokenization step.**

### 2a. Text conventions

**Identifiers**: `[A-Za-z_][A-Za-z0-9_]*`.

**Reserved words** (may not be identifiers, parameter names, or field names):

```
let  if  else  while  true  false  null  number  boolean  string
```

**Numbers**: `[0-9]+(\.[0-9]+)?`. A leading minus is a separate unary operator.

**Strings**: double quotes; escapes `\"`, `\\`, `\n`, `\r`, `\t`. Reject unknown
escapes, unescaped newlines, and unterminated strings.

**Whitespace/comments**: reusable text parsers skip spaces, tabs, line breaks,
and `//` comments to end of line (or end of input) **between grammar elements**,
including before and after the whole program. Do **not** skip whitespace or
comments inside identifiers, numbers, strings, or multi-character operators.

**Keyword boundary**: require an identifier boundary after each keyword, so
`letter` is not `let` + `ter`.

**Longest operator spelling**: `===`, `!==`, `=>`, `<=`, `>=`, `&&`, `||` must
not be split into shorter operators. In particular assignment `=` must not match
the start of `===` or `=>`.

### 2b. Concrete grammar (verbatim)

`*` = zero or more, `?` = optional, `|` = alternative. `EOF` is end of text after
skipping trailing whitespace/comments. Quoted text is literal source text,
subject to the boundary and spacing rules above.

```
Program        ::= Statement* EOF ;

Statement      ::= LetStmt | IfStmt | WhileStmt | Block | ExprStmt ;
LetStmt        ::= "let" Identifier TypeAnn? "=" Expr ";" ;
TypeAnn        ::= ":" Type ;
IfStmt         ::= "if" "(" Expr ")" Block ("else" Block)? ;
WhileStmt      ::= "while" "(" Expr ")" Block ;
Block          ::= "{" Statement* "}" ;
ExprStmt       ::= Expr ";" ;

Expr           ::= Assignment ;
Assignment     ::= Identifier "=" Assignment | LogicalOr ;
LogicalOr      ::= LogicalAnd ("||" LogicalAnd)* ;
LogicalAnd     ::= Equality ("&&" Equality)* ;
Equality       ::= Comparison (("===" | "!==") Comparison)* ;
Comparison     ::= Addition (("<" | "<=" | ">" | ">=") Addition)* ;
Addition       ::= Multiplication (("+" | "-") Multiplication)* ;
Multiplication ::= Unary (("*" | "/") Unary)* ;
Unary          ::= ("!" | "-") Unary | Postfix ;
Postfix        ::= Primary (CallSuffix | FieldSuffix)*;
CallSuffix     ::= "(" Arguments? ")" ;
FieldSuffix    ::= "." Identifier ;
Arguments      ::= Expr ("," Expr)* ;

Primary        ::= ArrowFunction | Number | String
                 | "true" | "false" | "null" | Identifier
                 | "(" Expr ")" | Record ;
ArrowFunction  ::= "(" Parameters? ")" ":" Type "=>" Expr ;
Parameters     ::= Parameter ("," Parameter)* ;
Parameter      ::= Identifier ":" Type ;
Record         ::= "{" (RecordField ("," RecordField)*)? "}" ;
RecordField    ::= Identifier ":" Expr ;

Type           ::= PrimitiveType | FunctionType | RecordType ;
PrimitiveType  ::= "number" | "boolean" | "string" | "null" ;
FunctionType   ::= "(" TypeParameters? ")" "=>" Type ;
TypeParameters ::= TypeParameter ("," TypeParameter)* ;
TypeParameter  ::= Identifier ":" Type ;
RecordType     ::= "{" (TypeField (";" TypeField)* ";"?)? "}" ;
TypeField      ::= Identifier ":" Type ;
```

Corner cases fixed by the grammar/prose:

- Arrow body returning a record literal must parenthesize it:
  `(): { x: number; } => ({ x: 1 })`.
- At **statement position**, a leading `{` starts a **block**. To use a record
  literal as an expression statement, parenthesize it: `({ x: 1 });`.
- An omitted `else` is equivalent to `else {}`.
- Record `Type` fields are separated by `;` (trailing `;` allowed);
  record **values** and `Arguments` use `,` (no trailing comma).

### 2c. Parser requirements

- Repeated binary operators via a **left fold** (`chainl1`); assignment is
  **right-associative**.
- Postfix suffixes apply in source order, so `f(1).x` = field of the call result.
- Arrow functions and parenthesized expressions share a prefix: use lookahead or
  backtracking to distinguish. Try the assignment prefix without committing
  unless **both** the identifier and `=` match. A failed arrow alternative must
  not consume input needed by a parenthesized expression.
- Implement reusable combinators for sequencing, alternatives, repetition,
  optional input, separated lists, and end-of-input checking, plus primitive
  parsers for characters and literal text.
- Repetition must not loop on a parser that succeeds without consuming text.
- Conceptual representation (schematic):
  `Parser a = String -> Result (a, String) ParseError`, or an input state with
  the original source and a cursor, with offset or line/column for diagnostics.
  Backtracking must restore **both** input and position.
- `Result a e` = success type first, error type second. Tuples/type parameters in
  the spec are schematic; translate to valid KLang types (records are fine).
- Reject remaining non-whitespace, non-comment text.
- Keep record fields and arguments in **source order** in the AST.
- Parentheses need no AST constructor.
- Preserve annotations for the checker.
- Parse errors should carry source positions (the spec's tests check them).

Required interface (schematic):

```
parse : String -> Result Program ParseError
```

---

## 3. Static type checking

Type checker in `checker.kl`.

### 3a. Types, scopes, judgments

```
τ ::= number | boolean | string | null
    | (τ1, …, τn) → τ
    | { f1: τ1, …, fn: τn }
```

- Function-type **parameter names are documentation only**:
  `(x: number) => number` and `(y: number) => number` are the same type.
  Compare parameter types in order and the return type exactly.
- Record types compare field **sets** and corresponding types, independent of
  order.
- `null` has only type `null`.
- Every annotation must be **well formed**. Reject duplicate field names in
  record types and duplicate parameter names in function-type syntax.
- Empty records and zero-parameter function types are valid.

Environment `Γ` = stack of finite scope maps; lookup searches innermost first.

| Operation | Meaning |
|---|---|
| `push(Γ)` | new empty innermost scope |
| `local(Γ)` | domain of the innermost scope |
| `Γ[x ↦ τ]` | add binding to the innermost scope |
| `Γ₀` | one empty global scope |

Maps are **persistent**: extending a scope never changes a previously captured
environment. Parameters occupy a **fresh** scope over the function's definition
environment.

Judgments:

- `Γ ⊢ e : τ` — expression synthesizes a type.
- `Γ ⊢ s ⇒ Γ'` — a statement produces an environment for subsequent statements.
- `Γ ⊢ s⃗ ⇒ Γ'` — sequence.
- A block always restores the incoming environment.

In the rules, `n` = numeric literal, `q` = string literal, `b` = either Boolean
literal. Overlines are ordered lists, possibly empty. All annotations appearing
in a rule must be well formed.

### 3b. Literals, variables, assignment

| Rule | Premises | Conclusion |
|---|---|---|
| T-Number | | `Γ ⊢ n : number` |
| T-String | | `Γ ⊢ q : string` |
| T-Bool | | `Γ ⊢ b : boolean` |
| T-Null | | `Γ ⊢ null : null` |
| T-Var | `Γ(x) = τ` | `Γ ⊢ x : τ` |
| T-Assign | `Γ(x) = τ`, `Γ ⊢ e : τ` | `Γ ⊢ x = e : τ` |

### 3c. Operators

| Rule | Premises | Conclusion |
|---|---|---|
| T-Neg | `Γ ⊢ e : number` | `Γ ⊢ -e : number` |
| T-Not | `Γ ⊢ e : boolean` | `Γ ⊢ !e : boolean` |
| T-Arith | `Γ ⊢ e1 : number`, `Γ ⊢ e2 : number`, `op ∈ {+,-,*,/}` | `Γ ⊢ e1 op e2 : number` |
| T-Concat | `Γ ⊢ e1 : string`, `Γ ⊢ e2 : string` | `Γ ⊢ e1 + e2 : string` |
| T-Compare | both `number`, `op ∈ {<,<=,>,>=}` | result `boolean` |
| T-Equal | `Γ ⊢ e1 : π`, `Γ ⊢ e2 : π`, `π ∈ {number,boolean,string,null}`, `op ∈ {===,!==}` | result `boolean` |
| T-Logic | both `boolean`, `op ∈ {&&,\|\|}` | result `boolean` |

Both operands must type-check even if short-circuit evaluation would skip one.

### 3d. Functions and records

Let `F` abbreviate `(x1: τ1, …, xn: τn): τ => e`.

| Rule | Premises | Conclusion |
|---|---|---|
| T-Fun | `x1…xn` distinct; `push(Γ)[x1↦τ1, …, xn↦τn] ⊢ e : τ` | `Γ ⊢ F : (τ1,…,τn) → τ` |
| T-App | `Γ ⊢ e0 : (τ1,…,τn) → τ`, `(Γ ⊢ ei : τi)` for i=1..n | `Γ ⊢ e0(e1,…,en) : τ` |
| T-Record | `f1…fn` distinct; `(Γ ⊢ ei : τi)` | `Γ ⊢ {f1:e1,…,fn:en} : {f1:τ1,…,fn:τn}` |
| T-Field | `Γ ⊢ e : {f1:τ1,…,fn:τn}`, `f = fj` | `Γ ⊢ e.f : τj` |

The number of arguments must equal the number of parameters, including zero.

### 3e. Statements and programs

Here `b`, `b1`, `b2` are **blocks**, not Boolean literals.

| Rule | Premises | Conclusion |
|---|---|---|
| T-Let | `Γ ⊢ e : τ`, `x ∉ local(Γ)` | `Γ ⊢ let x = e; ⇒ Γ[x↦τ]` |
| T-LetAnn | `Γ ⊢ e : τ`, `x ∉ local(Γ)` | `Γ ⊢ let x : τ = e; ⇒ Γ[x↦τ]` |
| T-ExprStmt | `Γ ⊢ e : τ` | `Γ ⊢ e; ⇒ Γ` |
| T-SeqEmpty | | `Γ ⊢ ε ⇒ Γ` |
| T-SeqCons | `Γ ⊢ s ⇒ Γ1`, `Γ1 ⊢ s⃗ ⇒ Γ2` | `Γ ⊢ s s⃗ ⇒ Γ2` |
| T-Block | `push(Γ) ⊢ s⃗ ⇒ Γb` | `Γ ⊢ {s⃗} ⇒ Γ` |
| T-If | `Γ ⊢ e : boolean`, `Γ ⊢ b1 ⇒ Γ`, `Γ ⊢ b2 ⇒ Γ` | `Γ ⊢ if (e) b1 else b2 ⇒ Γ` |
| T-While | `Γ ⊢ e : boolean`, `Γ ⊢ b ⇒ Γ` | `Γ ⊢ while (e) b ⇒ Γ` |
| T-Program | `Γ₀ ⊢ s⃗ ⇒ Γf` | `⊢ s⃗ ok` |

- Check **both** `if` branches and **every** loop body regardless of reachability.
- Top-level statements form a **sequence**, not an implicit block: their bindings
  persist.
- Ill-typed program = no derivable judgment. Return a `TypeError` identifying
  the failed requirement: unbound variables, duplicate local declarations,
  duplicate fields or parameters, invalid operands, annotation mismatches,
  nonfunction calls, wrong arity, missing fields, non-Boolean conditions.

Required interface (schematic):

```
checkExpr    : Expr -> TypeEnv -> Result Type TypeError
checkStmt    : Stmt -> TypeEnv -> Result TypeEnv TypeError
checkProgram : Program -> Result Unit TypeError
```

---

## 4. Expression evaluation

Evaluation in `eval.kl`. Type annotations have **no runtime effect**.

### 4a. Values, environments, stores

```
v ::= n | b | q | null | { f1:v1, …, fn:vn } | Closure(x1…xn, e, ρc)
```

- `ρ` (environment) = persistent stack of scope maps `Identifier ⇢ Location`.
- `σ` (store) = finite map `Location ⇢ Value`.
- Locations may be integers.
- Allocation must produce a location **outside the current store's domain**.
  Never reuse a location that remains in the store.
- Assignment replaces a store entry **without changing the environment**.
- Judgment: `⟨e, ρ, σ⟩ ⇓ ⟨v, σ'⟩`. Stores in successive premises are threaded
  in the indicated order.

### 4b. Literals, variables, assignment

| Rule | Premises | Result |
|---|---|---|
| E-Number | | `⟨n,ρ,σ⟩ ⇓ ⟨n,σ⟩` |
| E-String | | `⟨q,ρ,σ⟩ ⇓ ⟨q,σ⟩` |
| E-Bool | | `⟨b,ρ,σ⟩ ⇓ ⟨b,σ⟩` |
| E-Null | | `⟨null,ρ,σ⟩ ⇓ ⟨null,σ⟩` |
| E-Var | `ρ(x)=ℓ`, `σ(ℓ)=v` | `⟨x,ρ,σ⟩ ⇓ ⟨v,σ⟩` |
| E-Assign | `ρ(x)=ℓ`, `⟨e,ρ,σ⟩ ⇓ ⟨v,σ1⟩` | `⟨x=e,ρ,σ⟩ ⇓ ⟨v, σ1[ℓ↦v]⟩` |

### 4c. Strict operators

`δ1`/`δ2` return a **value**, not a store.

| Operation | Operand values | Result |
|---|---|---|
| `δ1(-, n)` | number | numeric negation |
| `δ1(!, b)` | boolean | boolean negation |
| `δ2(+, n1, n2)` | numbers | numeric sum |
| `δ2(+, q1, q2)` | strings | concatenation |
| `δ2(-, n1, n2)` | numbers | difference |
| `δ2(*, n1, n2)` | numbers | product |
| `δ2(/, n1, n2)` | numbers, `n2 ≠ 0` | quotient |
| `δ2(op, n1, n2)`, op ∈ {<,<=,>,>=} | numbers | Boolean comparison |
| `δ2(===, v1, v2)` | same primitive type | primitive equality |
| `δ2(!==, v1, v2)` | same primitive type | negated primitive equality |

- String equality compares decoded contents; Boolean equality compares truth
  values; `null === null` is `true`.
- Neither functions nor records can be compared for equality.

| Rule | Premises | Result |
|---|---|---|
| E-Unary | `⟨e,ρ,σ⟩ ⇓ ⟨v,σ1⟩`, `δ1(op,v)=v'` | `⟨op e,ρ,σ⟩ ⇓ ⟨v',σ1⟩` |
| E-Binary | `⟨e1,…⟩ ⇓ ⟨v1,σ1⟩`, `⟨e2,ρ,σ1⟩ ⇓ ⟨v2,σ2⟩`, `δ2(op,v1,v2)=v` | `⟨e1 op e2,ρ,σ⟩ ⇓ ⟨v,σ2⟩` |

`E-Binary` covers the strict operators only; `&&`/`||` are below.

### 4d. Short-circuit operators

| Rule | Premises | Result |
|---|---|---|
| E-AndFalse | `⟨e1,ρ,σ⟩ ⇓ ⟨false,σ1⟩` | `⟨e1 && e2,ρ,σ⟩ ⇓ ⟨false,σ1⟩` |
| E-AndTrue | `⟨e1,…,⟩ ⇓ ⟨true,σ1⟩`, `⟨e2,ρ,σ1⟩ ⇓ ⟨b,σ2⟩` | `⟨e1 && e2,…⟩ ⇓ ⟨b,σ2⟩` |
| E-OrTrue | `⟨e1,…⟩ ⇓ ⟨true,σ1⟩` | `⟨e1 \|\| e2,ρ,σ⟩ ⇓ ⟨true,σ1⟩` |
| E-OrFalse | `⟨e1,…⟩ ⇓ ⟨false,σ1⟩`, `⟨e2,ρ,σ1⟩ ⇓ ⟨b,σ2⟩` | `⟨e1 \|\| e2,…⟩ ⇓ ⟨b,σ2⟩` |

Here `b` must be a Boolean value. A skipped operand has **no** runtime effects.

### 4e. Lists of expressions

Auxiliary judgment for arguments and record field expressions, in **source
order**:

| Rule | Premises | Result |
|---|---|---|
| E-ListEmpty | | `⟨[],ρ,σ⟩ ⇓L ⟨[],σ⟩` |
| E-ListCons | `⟨e,ρ,σ⟩ ⇓ ⟨v,σ1⟩`, `⟨e⃗,ρ,σ1⟩ ⇓L ⟨v⃗,σ2⟩` | `⟨e::e⃗,ρ,σ⟩ ⇓L ⟨v::v⃗,σ2⟩` |

### 4f. Functions and calls

Let `F = (x1: τ1, …, xn: τn): τ => e`.

| Rule | Result |
|---|---|
| E-Fun | `⟨F,ρ,σ⟩ ⇓ ⟨Closure([x1,…,xn], e, ρ), σ⟩` |

Call procedure (E-App), in this order:

1. Evaluate callee `e0` in caller's `ρ`, `σ`.
2. Evaluate all arguments left to right **in the caller's environment**.
3. Allocate **fresh, pairwise-distinct** parameter locations after argument
   evaluation: `ℓ1…ℓn ∉ dom(σ2)`.
4. `ρb = push(ρc)[x1↦ℓ1, …, xn↦ℓn]`,
   `σb = σ2[ℓ1↦v1, …, ℓn↦vn]`.
5. Evaluate body `e` in `⟨ρb, σb⟩`; result is `⟨v, σ3⟩`.

Consequences:

- The body uses the closure's **captured environment** and the **current store**
  — not the caller's environment, and not a store saved at closure creation.
- Parameter assignment changes the fresh parameter location, not the caller's
  argument variable.

### 4g. Records and field access

| Rule | Premises | Result |
|---|---|---|
| E-Record | `⟨[e1,…,en],ρ,σ⟩ ⇓L ⟨[v1,…,vn],σ1⟩` | `⟨{f1:e1,…,fn:en},ρ,σ⟩ ⇓ ⟨{f1:v1,…,fn:vn},σ1⟩` |
| E-Field | `⟨e,ρ,σ⟩ ⇓ ⟨{f1:v1,…,fn:vn},σ1⟩`, `f = fj` | `⟨e.f,ρ,σ⟩ ⇓ ⟨vj,σ1⟩` |

---

## 5. Statement evaluation, store, closures

### 5a. Judgments and sequencing

`⟨s,ρ,σ⟩ ⇓S ⟨ρ',σ'⟩` and `⟨s⃗,ρ,σ⟩ ⇓S ⟨ρ',σ'⟩`.

| Rule | Premises | Result |
|---|---|---|
| S-SeqEmpty | | `⟨ε,ρ,σ⟩ ⇓S ⟨ρ,σ⟩` |
| S-SeqCons | `⟨s,…⟩ ⇓S ⟨ρ1,σ1⟩`, `⟨s⃗,ρ1,σ1⟩ ⇓S ⟨ρ2,σ2⟩` | `⟨s s⃗,ρ,σ⟩ ⇓S ⟨ρ2,σ2⟩` |

### 5b. Declarations, expression statements, blocks

| Rule | Premises | Result |
|---|---|---|
| S-Let | `⟨e,ρ,σ⟩ ⇓ ⟨v,σ1⟩`, `ℓ ∉ dom(σ1)`, `x ∉ local(ρ)` | `⟨let x=e;,ρ,σ⟩ ⇓S ⟨ρ[x↦ℓ], σ1[ℓ↦v]⟩` |
| S-LetAnn | same as S-Let | same as S-Let |
| S-ExprStmt | `⟨e,ρ,σ⟩ ⇓ ⟨v,σ1⟩` | `⟨e;,ρ,σ⟩ ⇓S ⟨ρ,σ1⟩` |
| S-Block | `⟨s⃗,push(ρ),σ⟩ ⇓S ⟨ρb,σ1⟩` | `⟨{s⃗},ρ,σ⟩ ⇓S ⟨ρ,σ1⟩` |

Store entries remain available after block exit and function return because
escaping closures may still refer to them.

### 5c. Conditionals and loops

`b`, `b1`, `b2` here are **blocks**.

| Rule | Premises | Result |
|---|---|---|
| S-IfTrue | `⟨e,ρ,σ⟩ ⇓ ⟨true,σ1⟩`, `⟨b1,ρ,σ1⟩ ⇓S ⟨ρ,σ2⟩` | `⟨if (e) b1 else b2,ρ,σ⟩ ⇓S ⟨ρ,σ2⟩` |
| S-IfFalse | `⟨e,ρ,σ⟩ ⇓ ⟨false,σ1⟩`, `⟨b2,ρ,σ1⟩ ⇓S ⟨ρ,σ2⟩` | `⟨if (e) b1 else b2,ρ,σ⟩ ⇓S ⟨ρ,σ2⟩` |
| S-WhileFalse | `⟨e,ρ,σ⟩ ⇓ ⟨false,σ1⟩` | `⟨while (e) b,ρ,σ⟩ ⇓S ⟨ρ,σ1⟩` |
| S-WhileTrue | `⟨e,ρ,σ⟩ ⇓ ⟨true,σ1⟩`, `⟨b,ρ,σ1⟩ ⇓S ⟨ρ,σ2⟩`, `⟨while (e) b,ρ,σ2⟩ ⇓S ⟨ρ,σ3⟩` | `⟨while (e) b,ρ,σ⟩ ⇓S ⟨ρ,σ3⟩` |

- Even a false condition may change the store (the condition is evaluated).
- Each loop body execution creates a **fresh block scope** and fresh locations
  for its declarations.
- MiniTS programs need not terminate; the rules describe terminating executions
  only.

### 5d. Program execution

`ρ₀` = one empty global scope; `∅` = empty store.

| Rule | Premises | Result |
|---|---|---|
| S-Program | `⟨s⃗,ρ₀,∅⟩ ⇓S ⟨ρf,σf⟩` | `s⃗ ⇓P Execution(ρf,σf)` |

Final top-level bindings remain available for inspection.

### 5e. Runtime errors and propagation

`⇑ r` = evaluation judgment returning runtime error `r`.

| Rule | Premises | Result |
|---|---|---|
| E-DivZero | `⟨e1,ρ,σ⟩ ⇓ ⟨n1,σ1⟩`, `⟨e2,ρ,σ1⟩ ⇓ ⟨0,σ2⟩` | `⟨e1/e2,ρ,σ⟩ ⇑ DivisionByZero` |

**Error-Propagate** applies to *every* evaluation rule above, including
expression lists, statements, sequences, calls, and programs. If the rule's
recursive evaluation premises in execution order are `J1…Jk`, then for each `i`:

```
J1 ⇓ R1  …  J(i-1) ⇓ R(i-1)   Ji ⇑ r
----------------------------------------
                J ⇑ r
```

- Only premises **reached during execution** participate: an error in a skipped
  Boolean operand or an unselected branch does not propagate.
- Stop at the first error; do not execute later premises.
- Errors do not produce a final `Execution`.

**Runtime-Invalid** (defensive evaluation of an AST without prior checking):
return a `RuntimeError` if a reached operation has an invalid value shape, a
lookup fails, arity is wrong, a field is absent, or a local declaration is
duplicated. More specific error constructors are permitted.

Required defensive-check order:

- callee's closure shape and **arity before** evaluating arguments;
- assignment target **before** the right-hand side;
- duplicate local declaration **before** the initializer;
- other value-shape checks after evaluating the corresponding operand/condition.

These defensive errors cannot arise in a well-typed program executed from the
empty initial state. **Division by zero can.** A diverging program produces
neither a result nor a runtime error.

Required evaluation interface (schematic):

```
evalExpr    : Expr -> Env -> Store -> Result (Value, Store) RuntimeError
execStmt    : Stmt -> Env -> Store -> Result (Env, Store) RuntimeError
execProgram : Program -> Result Execution RuntimeError
```

---

## 6. Public interface and tests

Public interface in `minits.kl`:

```
run       : String -> Result Execution Error
getGlobal : Execution -> String -> Option Value
```

- `Error` must distinguish **parse**, **type**, and **runtime** errors.
- `Execution` contains the final environment and store.
- `getGlobal` looks up a top-level name, then retrieves its **current** store
  value; `None` when the name is absent.

`run` performs these stages **in order**:

1. Parse the source text directly; require end of input after trailing
   whitespace and comments.
2. Type-check the entire program.
3. Execute only if all earlier stages succeeded.

### 6a. Required successful coverage

Test every grammar construct and every typing/evaluation rule, including:
empty program, empty blocks, empty records, zero-argument functions, both
conditional branches, both loop rules; the Item 1 examples; and the following.

**Escaping closure** (`ok_escaping_closure.mts`) — `result = 42`; `x` is not a
global:

```klang
let f = (): number => 0;
{ let x = 41; f = (): number => x + 1; }
let result = f();
```

**Lexical scope and shadowing** (`ok_lexical_scope.mts`) — `x = 10`,
`result = 10`:

```klang
let x = 10;
let f = (): number => x;
{ let x = 20; x = x + 1; }
let result = f();
```

**Passing functions as arguments** (`ok_apply_twice.mts`) — `result = 12`:

```klang
let applyTwice = (f: (x: number) => number, x: number): number => f(f(x));
let increment = (n: number): number => n + 1;
let result = applyTwice(increment, 10);
```

**Composition and chained calls** (`ok_compose_chain.mts`) — `result = 12`:

```klang
let compose =
  (f: (x: number) => number, g: (x: number) => number): (x: number) => number =>
    (x: number): number => f(g(x));
let double = (x: number): number => x * 2;
let increment = (x: number): number => x + 1;
let result = compose(double, increment)(5);
```

**Independent mutable closure state** (`ok_independent_counters.mts`) —
`a = 1`, `b = 2`, `c = 11`, `d = 3`:

```klang
let makeCounter = (start: number): () => number =>
  (): number => (start = start + 1);
let first = makeCounter(0);
let second = makeCounter(10);
let a = first(); let b = first(); let c = second(); let d = first();
```

**Parameter assignment does not reassign the caller's variable**
(`ok_param_not_caller.mts`) — `n = 5`, `result = 6`:

```klang
let bump = (x: number): number => (x = x + 1);
let n = 5;
let result = bump(n);
```

**Functions stored in records** (`ok_functions_in_records.mts`) —
`result = 16`, `message = "Hello, MiniTS"`:

```klang
let operations = {
  square: (x: number): number => x * x,
  greet: (name: string): string => "Hello, " + name
};
let result = operations.square(4);
let message = operations.greet("MiniTS");
```

**Short-circuit effects** (`ok_short_circuit.mts`) — `x = 7`, `a = false`,
`b = c = d = true`:

```klang
let x = 0;
let a = false && ((x = 1) === 1);
let b = true || ((x = 2) === 2);
let c = true && ((x = x + 3) === 3);
let d = false || ((x = x + 4) === 7);
```

**Left-to-right arguments and records** (`ok_left_to_right.mts`) —
`p.first = 1`, `p.second = 2`, `r.first = 3`, `r.second = 4`, `x = 4`:

```klang
let x = 0;
let pair = (a: number, b: number): { first: number; second: number; } =>
  ({ first: a, second: b });
let p = pair(x = x + 1, x = x + 1);
let r = { first: (x = x + 1), second: (x = x + 1) };
```

**Effects in a false loop condition** (`ok_false_loop_condition.mts`) — `x = 3`:

```klang
let x = 0;
while ((x = x + 1) < 3) { }
```

Also test: precedence, left-associative subtraction, right-associative
assignment, chained postfix operations, string escapes and concatenation,
record-type equality with reordered fields, and parameter assignment that does
not reassign the caller's variable.

Parser-specific tests: leading/trailing whitespace and comments, comments between
grammar elements, keyword-prefix identifiers such as `letter`, adjacent
multi-character operators, backtracking between arrow functions and
parenthesized expressions. Reject split operators such as `= = =`, invalid
characters, malformed strings, and trailing non-comment text; check source
positions in parse errors.

### 6b. Required rejected cases (each a separate program)

| Fixture | Program |
|---|---|
| `err_type_assign_mismatch` | `let x = 10; x = "hello";` |
| `err_type_fn_return` | `let f = (x: number): boolean => x + 1;` |
| `err_type_nonbool_condition` | `if (1) {}` |
| `err_type_dup_local` | `let x = 1; let x = 2;` |
| `err_type_bad_arg` | `let f = (x: number): number => x; let result = f(true);` |
| `err_type_record_extra_field` | `let p: { x: number; } = { x: 1, y: 2 };` |

---

## Appendix A — rule index

**Typing:** T-Number, T-String, T-Bool, T-Null, T-Var, T-Assign, T-Neg, T-Not,
T-Arith, T-Concat, T-Compare, T-Equal, T-Logic, T-Fun, T-App, T-Record, T-Field,
T-Let, T-LetAnn, T-ExprStmt, T-SeqEmpty, T-SeqCons, T-Block, T-If, T-While,
T-Program.

**Expression evaluation:** E-Number, E-String, E-Bool, E-Null, E-Var, E-Assign,
E-Unary, E-Binary, E-AndFalse, E-AndTrue, E-OrTrue, E-OrFalse, E-ListEmpty,
E-ListCons, E-Fun, E-App, E-Record, E-Field, E-DivZero, Error-Propagate,
Runtime-Invalid.

**Statement evaluation:** S-SeqEmpty, S-SeqCons, S-Let, S-LetAnn, S-ExprStmt,
S-Block, S-IfTrue, S-IfFalse, S-WhileFalse, S-WhileTrue, S-Program.

## Appendix B — reading order for implementers

1. This digest, §2 (grammar) → `syntax.kl`.
2. §2c + §3 → `parser.kl`, `checker.kl`.
3. §4 + §5 → `eval.kl`.
4. §6 → `minits.kl` + `tests.kl`.
5. `docs/minits-in-klang.md` before writing any KLang: it records dialect
   constraints that make the naive translation fail.
