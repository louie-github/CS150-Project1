# MiniTS test plan (spec conformance)

Derived from `docs/minits-spec.md` §6 and the rule labels in §3–§5.
Fixtures live in `fixtures/minits/`; every fixture has exactly one row in
`fixtures/minits/manifest.tsv`.

Nothing in this plan depends on the implementation existing yet. It defines
what `tests.kl` has to demonstrate.

---

## 1. Fixture layout

```
fixtures/minits/<id>.mts        MiniTS source, one program per file
fixtures/minits/manifest.tsv    id, stage, expectation
```

`manifest.tsv` columns (tab-separated, `#` comments allowed):

| Column | Meaning |
|---|---|
| `id` | equals the `.mts` basename; also the test name |
| `stage` | `ok` \| `parse` \| `type` \| `runtime` — the stage where the program is expected to *stop* |
| `expectation` | for `ok`: `;`-separated global checks; for errors: human description of the failure |

Expectation grammar used in the manifest (keep it simple; extend only with a
comment at the top of the manifest):

- `name=value` — `getGlobal` returns `Some v` and `v` renders as `value`.
- `a.b=value` — field `b` of global record `a`.
- `!name` — `getGlobal` returns `None` (binding not visible at top level).
- Values use MiniTS literal syntax: `42`, `2.5`, `-3.5`, `true`, `false`,
  `null`, `"text"`, `{}` (rendering rule in §6).

---

## 2. Fixture inventory

### 2a. Successful programs (`stage = ok`)

| Fixture | Expected globals | Spec source |
|---|---|---|
| `ok_while_product` | n=1; result=120 | §1c example 1 |
| `ok_counter_closure` | counter=2; a=1; b=2 | §1c example 2 |
| `ok_make_adder` | result=15 | §1c example 3 |
| `ok_record_student` | name="Alice"; nextYear=2027 | §1c example 4 |
| `ok_escaping_closure` | result=42; !x | §6a |
| `ok_lexical_scope` | x=10; result=10; !y | §6a |
| `ok_apply_twice` | result=12 | §6a |
| `ok_compose_chain` | result=12 | §6a |
| `ok_independent_counters` | a=1; b=2; c=11; d=3; !start | §6a |
| `ok_param_not_caller` | n=5; result=6 | §6a |
| `ok_functions_in_records` | result=16; message="Hello, MiniTS" | §6a |
| `ok_short_circuit` | x=7; a=false; b=true; c=true; d=true | §6a |
| `ok_left_to_right` | p.first=1; p.second=2; r.first=3; r.second=4; x=4 | §6a |
| `ok_false_loop_condition` | x=3 | §6a |
| `ok_empty_program` | — | §6a "empty program" |
| `ok_empty_block` | — | §6a "empty blocks" |
| `ok_empty_record` | r={} | §6a "empty records" |
| `ok_zero_arg_fn` | result=7 | §6a "zero-argument functions" |
| `ok_precedence` | a=7; b=9; c=5; d=26 | §6a precedence, left-assoc `-` |
| `ok_assignment_value` | x=5; y=5; z=5 | §6a right-assoc assignment, E-Assign |
| `ok_string_escapes` | quote="\""; backslash="\\"; mixed="a\tb" | §6a escapes |
| `ok_record_type_reorder` | result=3 | §6a record-type equality |
| `ok_shadowing` | x=1; result=1; !y | §6a/§1b shadowing |
| `ok_postfix_chain` | result=4 | §2c postfix order, T-Record/T-Field |
| `ok_if_else` | x=21 | S-IfTrue + S-IfFalse |
| `ok_if_without_else` | x=1 | omitted `else` ≡ `else {}` |
| `ok_keyword_prefix` | letter=3; result=4 | §2a keyword boundary |
| `ok_comments_whitespace` | x=1; result=2 | §2a skipping rules |
| `ok_recursive_by_assignment` | result=120 | §1a recursive assignment |
| `ok_unreached_div_zero` | x=0; y=false | Error-Propagate: skipped premises |
| `ok_null_and_equality` | n=null; a=true; b=false | T-Null, E-Null, `===`/`!==` on null |
| `ok_unary` | a=-3; b=false; c=true; d=2 | T-Neg, T-Not, E-Unary |
| `ok_division` | half=2.5; neg=-3.5 | §1b numeric (not integer) division |
| `ok_comparisons` | a=true; b=true; c=true; d=false | all four comparison operators |
| `ok_arrow_vs_paren` | result=10 | §2c arrow vs parenthesized backtracking |
| `ok_operator_longest_match` | a=true; b=true; c=true; d=true; f=3 | §2a longest operator match (`x === 1` must not lex as `=`) |
| `ok_loop_closure_capture` | result=5 | S-Block/S-WhileTrue store survival |

### 2b. Parse errors (`stage = parse`)

| Fixture | Rejected construct |
|---|---|
| `err_parse_unterminated_string` | string not closed before EOF |
| `err_parse_unescaped_newline` | raw newline inside a string |
| `err_parse_unknown_escape` | `\q` |
| `err_parse_split_operator` | `= = =` instead of `===` |
| `err_parse_trailing_text` | `]` after the program |
| `err_parse_reserved_identifier` | `let number = 1;` |
| `err_parse_missing_initializer` | `let x: number;` |
| `err_parse_unclosed_block` | block never closed |
| `err_parse_bad_assign_target` | `(x + 1) = 2;` |

### 2c. Type errors (`stage = type`)

| Fixture | Failed requirement |
|---|---|
| `err_type_assign_mismatch` | T-Assign: RHS type ≠ variable type |
| `err_type_fn_return` | T-Fun: body ≠ declared return type |
| `err_type_nonbool_condition` | T-If: condition not `boolean` |
| `err_type_dup_local` | T-Let: `x` already in `local(Γ)` |
| `err_type_bad_arg` | T-App: argument type ≠ parameter type |
| `err_type_record_extra_field` | record value has extra field (T-Record/T-LetAnn) |
| `err_type_unbound_initializer` | T-Let: `let x = x + 1;` with no outer `x` |
| `err_type_arity` | T-App: 2 args for 1 parameter |
| `err_type_dup_field_value` | T-Record: duplicate field in a record value |
| `err_type_dup_field_type` | §3a: duplicate field in a record type |
| `err_type_dup_param_type` | §3a: duplicate parameter name in a function type |
| `err_type_missing_field` | record annotation requires a missing field |
| `err_type_nonfunction_call` | T-App: callee is `number` |
| `err_type_eq_mixed` | T-Equal: different primitive types |
| `err_type_null_arith` | T-Arith/T-Concat: `null + 1` |
| `err_type_let_ann_mismatch` | T-LetAnn: initializer ≠ annotation |
| `err_type_unbound_var` | T-Var: unbound name in an initializer |

### 2d. Runtime errors (`stage = runtime`)

| Fixture | Rule |
|---|---|
| `err_rt_div_zero` | E-DivZero |

---

## 3. Rule coverage matrix

"Primary" = fixture(s) that exercise the rule; "gap" = needs a direct API test
(AST-level) or is only observable through implementation internals.

### Typing

| Rule | Primary fixtures | Notes |
|---|---|---|
| T-Number | all numeric cases | |
| T-String | `ok_string_escapes`, `ok_functions_in_records` | |
| T-Bool | `ok_short_circuit`, `ok_unary` | |
| T-Null | `ok_null_and_equality` | |
| T-Var | every program; `err_type_unbound_var` | |
| T-Assign | `ok_assignment_value`, `ok_short_circuit`, `err_type_assign_mismatch` | |
| T-Neg / T-Not | `ok_unary` | |
| T-Arith | `ok_precedence`, `ok_division`, `ok_while_product` | |
| T-Concat | `ok_functions_in_records` | |
| T-Compare | `ok_comparisons` | |
| T-Equal | `ok_null_and_equality`, `ok_short_circuit`, `err_type_eq_mixed` | |
| T-Logic | `ok_short_circuit` | |
| T-Fun | every arrow; zero-param in `ok_zero_arg_fn`; duplicate param in `err_type_dup_param_type` | |
| T-App | `ok_apply_twice`, `ok_compose_chain`; arity in `err_type_arity`; non-function in `err_type_nonfunction_call` | |
| T-Record | `ok_record_student`, `ok_functions_in_records`, `ok_empty_record`; duplicates in `err_type_dup_field_value` | |
| T-Field | `ok_record_student`, `ok_postfix_chain`; missing field in `err_type_missing_field` | |
| T-Let | `ok_escaping_closure`, `err_type_unbound_initializer`, `err_type_dup_local` | |
| T-LetAnn | `ok_while_product`, `err_type_let_ann_mismatch` | |
| T-ExprStmt | `ok_if_else`, `ok_empty_record` | |
| T-SeqEmpty / T-SeqCons | all multi-statement programs | gap: unit-test `checkStmt` on `[]`/`[]` sequence |
| T-Block | `ok_shadowing`, `ok_escaping_closure` | |
| T-If | `ok_if_else`, `ok_if_without_else` | both branches checked |
| T-While | `ok_while_product`, `ok_false_loop_condition` | |
| T-Program | all | |

### Expression evaluation

| Rule | Primary fixtures | Notes |
|---|---|---|
| E-Number / E-String / E-Bool / E-Null | all | |
| E-Var / E-Assign | `ok_short_circuit`, `ok_left_to_right` | |
| E-Unary | `ok_unary` | |
| E-Binary | `ok_precedence`, `ok_comparisons`, `ok_division` | |
| E-AndFalse / E-AndTrue | `ok_short_circuit` | |
| E-OrTrue / E-OrFalse | `ok_short_circuit` | |
| E-ListEmpty | `ok_zero_arg_fn`, `ok_empty_record` | |
| E-ListCons | `ok_left_to_right`, `ok_functions_in_records` | |
| E-Fun | every arrow | |
| E-App | `ok_apply_twice`, `ok_independent_counters`, `ok_param_not_caller` | |
| E-Record | `ok_record_student`, `ok_empty_record` | |
| E-Field | `ok_postfix_chain`, `ok_record_student` | |
| E-DivZero | `err_rt_div_zero` | |
| Error-Propagate | `ok_unreached_div_zero`, `err_rt_div_zero` | gap: unit test that a reached error stops later effects |
| Runtime-Invalid | — | gap: direct `evalExpr` tests (§7) |

### Statement evaluation

| Rule | Primary fixtures | Notes |
|---|---|---|
| S-SeqEmpty | `ok_empty_program`, `ok_empty_block` | |
| S-SeqCons | all multi-statement programs | |
| S-Let / S-LetAnn | `ok_while_product`, `ok_escaping_closure` | |
| S-ExprStmt | `ok_if_else`, `ok_comments_whitespace` | |
| S-Block | `ok_shadowing`, `ok_escaping_closure`, `ok_loop_closure_capture` | |
| S-IfTrue / S-IfFalse | `ok_if_else` | |
| S-WhileFalse | `ok_false_loop_condition` | condition effects still happen |
| S-WhileTrue | `ok_while_product` | |
| S-Program | all `ok` fixtures | final env/store inspected by `getGlobal` |

Fresh locations per loop iteration are not observable through `run` (they are
not exposed). Cover them with an AST-level unit test of `execStmt` if desired;
the spec-visible consequence (closures keep working after block exit) is
covered by `ok_loop_closure_capture`.

---

## 4. Parser-specific checklist (beyond fixtures)

- [ ] Leading/trailing whitespace and `//` comments around the whole program.
      (`ok_comments_whitespace`)
- [ ] Comments between grammar elements, including between `let` and the name
      and before `;`.
- [ ] Keyword-prefix identifier `letter` is one identifier, not `let`+`ter`.
      (`ok_keyword_prefix`)
- [ ] Adjacent multi-character operators: `===`, `!==`, `=>`, `<=`, `>=`, `&&`,
      `||` are single tokens. (`ok_comparisons`, `ok_short_circuit`)
- [ ] Assignment `=` does not consume the start of `===` or `=>`.
      (`err_parse_split_operator`, `ok_operator_longest_match`)
- [ ] Arrow attempt backtracks for a parenthesized expression.
      (`ok_arrow_vs_paren`)
- [ ] Assignment attempt backtracks for `(x + 1)`.
- [ ] Repetition terminates (no infinite loop on an empty-success parser).
- [ ] Trailing non-comment text rejected. (`err_parse_trailing_text`)
- [ ] Parse error positions: assert `Err.pos` equals a known offset for at least
      three fixtures; render line/column.
- [ ] Strings: all five escapes decoded (`\"`, `\\`, `\n`, `\r`, `\t`);
      unknown escape / raw newline / EOF rejected. (`ok_string_escapes`,
      `err_parse_*`)
- [ ] Numbers: `5`, `5.5`; leading zeros; huge literal handled per design D6.
- [ ] Reserved words rejected as identifiers, parameters, and field names.
      (`err_parse_reserved_identifier`)
- [ ] Record **type** fields separated by `;` (trailing `;` allowed); record
      **value** fields separated by `,`. Add a fixture for a trailing `;` in a
      record type.
- [ ] `else` omitted. (`ok_if_without_else`)
- [ ] Empty `Parameters` and `TypeParameters` (`() => number`), empty `{}` type
      and value. (`ok_zero_arg_fn`, `ok_empty_record`)
- [ ] Postfix chain `f(1).x` and record-returning arrow bodies need parens.
      (`ok_postfix_chain`)

---

## 5. Required rejected programs from the spec §6b

These six are already present and must each be a **separate** program:
`err_type_assign_mismatch`, `err_type_fn_return`,
`err_type_nonbool_condition`, `err_type_dup_local`, `err_type_bad_arg`,
`err_type_record_extra_field`.

---

## 6. `tests.kl` harness design

### 6a. Data model

```klang
type alias Case = {
  name   : String,
  stage  : String,      # "ok" | "parse" | "type" | "runtime"
  source : String,
  expect : String
};
```

`tests.kl` includes `minits.kl` and embeds every fixture as a `Case` record.
The manifest stays authoritative for authoring; the KLang source is the
deliverable (do not depend on file IO, see §8).

### 6b. Runner

```
let main : IO Unit = do (bindIO) { ... }
```

For each case:

1. `run c.source`.
2. If `stage == "ok"`: expect `Ok exec`; for each `;`-separated expectation
   check `getGlobal exec name` as described in §1; `!name` must be `None`.
3. Otherwise expect the matching error constructor:
   `EParse _` / `EType _` / `ERuntime _`.
4. Record pass/fail and keep going (one failure must not abort the suite).
5. Print `<name>: ok` or `<name>: FAIL <reason>`; finish with
   `passed X/Y`; call `exit 1` when `failures > 0` so CI/scripts catch it.

Run every `ok` case twice and compare `getGlobal` renderings — `run` must be
pure from the caller's perspective (no mutable global state in the
interpreter).

### 6c. Value rendering for assertions

Implement a test-local `renderValue : Value -> String` (or export one from
`minits.kl` if useful) with a **single canonical rule** shared with this
manifest:

- `VNum f`: if `f == int_to_float (float_to_int f)` print `int_to_string
  (float_to_int f)`, else `float_to_string f` (so `120`, `2.5`, `-3.5`).
- `VBool` → `true` / `false`; `VStr s` → quoted with MiniTS escapes;
  `VNull` → `null`.
- `VRecord fields`: `{ a = 1, b = 2 }` with fields **sorted by name**
  (deterministic; independent of source order).
- `VClosure …` → `<function>` (never compared in fixtures).

If the manifest's rendering ever disagrees with this rule, fix the manifest
(and note it here); fixtures are spec-derived, formatting is ours.

### 6d. Additional direct-API tests (not expressible via `run`)

- `evalExpr` on a malformed AST reaches `Runtime-Invalid`: e.g. `EAdd (EStr
  "a") (ENum 1.0)`, `EVar "missing"`, `EField (ENum 1.0) "x"`, call of a
  non-closure, wrong arity for a closure — each must return `Err RInvalid`
  before side effects (check the store is unchanged).
- `evalExpr` on `EBinary BDiv (ENum 1.0) (ENum 0.0)` → `Err RDivZero`.
- `checkExpr`/`checkStmt` unit tests for T-SeqEmpty/T-SeqCons and for
  annotation well-formedness (duplicate type fields/parameters).
- `parse` offsets: `Err d` with a known `d.pos`.

These live in the same `tests.kl`, grouped after the fixture loop.

### 6e. Assertion helper shape

```klang
# returns Ok passCount or Err (name, reason)
let checkCase (c : Case) : Result Bool String = ...;

let main : IO Unit = do (bindIO) {
  let! results = pureIO (foldCases cases);   # helper over the embedded list
  let! _ = pureIO (report results);
  let! failed = pureIO (countFailures results);
  if failed == 0 then pureIO unit else exit 1
};
```

(`foldCases`/`report` are local `letrec` helpers; KLang has no `map`/`fold`.)

---

## 7. Execution commands (target state)

Run from the repository root:

```bash
# compile the harness (also type-checks all includes)
klangb --dialect pure-hm -o /tmp/minits-tests.py tests.kl

# run it
python3 /tmp/minits-tests.py

# or, equivalently, for quick iteration
klangb --dialect pure-hm --run tests.kl
```

`--emit-ir` is **not** a type check; never use it as a gate.
`scripts/klang-test.sh` only covers `examples/klang/*.kl`, not MiniTS.

Add this to `README.md` when `tests.kl` exists. A small
`scripts/minits-test.sh` wrapper is optional; if added it must not rely on
`tests.kl` existing for `scripts/klang-test.sh` to pass.

---

## 8. Why fixtures are embedded (and the `--run` file-IO trap)

Verified while writing this plan:

- `klangb --dialect pure-hm --run prog.kl` has **non-functional filesystem
  IO**: `read_file` echoes the path and aborts the rest of the `do` block;
  `write_file` does not create the file. **[verified]**
- The same program compiled with `-o` and executed as `python3 prog.py` reads
  and writes files correctly. **[verified]**

Therefore `tests.kl` must be self-contained (embedded sources). If fixtures are
ever loaded from disk, tests must run via the compile-then-`python3` path, and
the README must say so. The current plan avoids the dependency entirely: keep
`fixtures/minits/` as the authoring source and the manifest as the checklist.

Escaping reminder when embedding: MiniTS source uses `"` for strings, so a KLang
string literal containing MiniTS string literals needs `\"`; MiniTS escape
sequences need `\\` in KLang, e.g. MiniTS `"a\tb"` becomes KLang
`"let mixed = \"a\\tb\";"`.

---

## 9. Definition of done for tests

- Every manifest row is a case in `tests.kl`.
- All cases pass on the final implementation.
- Removing any one of the six spec-rejected programs makes the suite fail
  (spot-check that error cases assert the right **stage**, not just "some
  error").
- `tests.kl` exits non-zero on any failure.
- `README.md` documents the exact command.
