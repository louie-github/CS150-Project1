# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project summary

This project is written in **KLang**, specifically the **`pure-hm` dialect**
(see below). The repository currently contains:

```
docs/klang-pure-hm.md     Language reference for the dialect used here.
                          READ THIS before writing or changing KLang code.
examples/klang/*.kl       Working, verified KLang programs. Use as templates.
scripts/klang-test.sh     Compiles + runs every example. Use to validate work.

dialect.txt               `pure-hm` (submission requirement)
README.md                 How to build/run the MiniTS implementation + tests
docs/minits-spec.md       Digest of the CS 150 Project 1 spec (MiniTS)
docs/minits-in-klang.md   MiniTS design + verified KLang encoding constraints
docs/minits-test-plan.md  Fixture inventory, rule coverage, harness plan
fixtures/minits/*.mts     MiniTS conformance programs
fixtures/minits/manifest.tsv   id / stage / expected globals per fixture

syntax.kl parser.kl checker.kl eval.kl minits.kl tests.kl
                          MiniTS implementation (NOT written yet; see
                          docs/minits-in-klang.md §9 for milestones)
```

The only external dependency is the **`klangb`** compiler CLI on `PATH`. It is
installed separately and is intentionally **not vendored** in this repository.
There are no build manifests and no test framework other than
`scripts/klang-test.sh` (plus `tests.kl` for MiniTS). Do not introduce another
one unless explicitly asked.

## Project 1: MiniTS (the actual assignment)

The assignment is to implement **MiniTS**, a statically typed imperative
language, in KLang. `dialect.txt` selects `pure-hm` (100% scaled score).

**Read `docs/minits-spec.md` before touching implementation files.** It is a
traceable digest of <https://cs150.upd-dcs.work/docs/project1/>; the rule labels
(`T-…`, `E-…`, `S-…`) there are the contract. `docs/minits-in-klang.md` is the
design note (representations, parser architecture, decisions log).
`docs/minits-test-plan.md` + `fixtures/minits/manifest.tsv` are the
conformance checklist.

Submission layout (all at repo root): `syntax.kl`, `parser.kl`, `checker.kl`,
`eval.kl`, `minits.kl`, `tests.kl`, `dialect.txt`, `README.md`. Extra helper
files are allowed. Only `tests.kl` defines `main`; `minits.kl` is a library.

Hard constraints that shape the implementation:

- **No mutual recursion in KLang.** A `letrec` body sees earlier top-level
  names and itself only; there is no `let … and …`. Collapse each
  mutually-recursive nonterminal set into **one** function (precedence level
  argument, or an `Nt` tag ADT) and use local `letrec` helpers for loops
  (verified patterns: `docs/minits-in-klang.md` §3).
- **`&&` and `||` are strict in KLang** — both operands are evaluated, so
  `str_len c == 1 && str_ord c > 47` can raise on `c = ""`. Guard with `if`.
  MiniTS short-circuiting must be implemented explicitly in `eval.kl`.
- **A file without `let main : IO Unit` cannot be compiled at all**
  (`pure programs require a top-level main binding`), even with `-o`. Validate
  library files through a harness that includes them and defines `main`
  (i.e. `tests.kl`).
- `str_slice` raises when `end > str_len s`; `str_at` raises on an out-of-range
  index; `str_ord ""` raises. Clamp and guard every peek.
- `string_to_float` rejects integer text (`"5"`); it also raises for
  non-finite/out-of-range values. MiniTS numeric lexing must normalize to a
  decimal form and guard magnitude.
- `read_file`/`write_file` are non-functional under `klangb --run` (they echo
  the path and abort the rest of the `do` block). They work only when compiled
  with `-o` and run as `python3 out.py`. Keep `tests.kl` self-contained.

## What KLang `pure-hm` is

- **Statically typed with Hindley–Milner inference.** Annotations are optional
  but checked. Annotate freely — it makes errors clearer and costs nothing.
- **Pure with explicit IO descriptions.** No statement performs IO. You build
  `IO a` values with `bindIO` / `andThen` / `pureIO` (usually via `do` notation)
  and the single top-level `main : IO Unit` is executed.
- **Eager, lexically scoped, sequential.**
- **Recursion only via `letrec`.** A plain `let f (x) = ... f ...` cannot see `f`.
- Only the Functional + IODescriptions capabilities are enabled: relational/
  declarative/dataflow/state/message syntax is a **hard error** in this dialect
  (`fresh`, `unify`, `spawn`, `run`, `choice`, `===`, `new_cell`, `send`, ...).

## Commands

`klangb` must be installed and on `PATH` (check with `klangb --help`).

```bash
# Run a program
klangb --dialect pure-hm --run examples/klang/hello.kl

# Compile to Python, then run it yourself (needed to pass argv / pipe stdin)
klangb --dialect pure-hm -o /tmp/hello.py examples/klang/hello.kl
python3 /tmp/hello.py arg1 arg2 < input.txt

# Type-check without running (compile only, discard the artifact)
klangb --dialect pure-hm -o /tmp/check.py examples/klang/hello.kl

# Validate the whole example suite (the project's only test command)
./scripts/klang-test.sh
```

`--dialect`/`-d` is always **required**. Diagnostics go to stderr with source
spans and a `help:` line; exit status is `1` on any error.
`--emit-ir` cannot be combined with `--run` or `-o`.

> **`--emit-ir` does not type-check.** All three `--emit-ir*` modes print KIR
> and exit `0` even for programs with unbound names or type errors. Use `--run`
> or `-o` (or `scripts/klang-test.sh`) as the correctness gate; use `--emit-ir=typed`
> only to *inspect* inferred types.

## Non-negotiable syntax rules

These are the mistakes agents make most often. Each is verified behaviour.

1. **Every top-level item ends with `;`** and **must start with `let`,
   `letrec`, `type`, or `type alias`.**
   - There are **no standalone type-signature declarations.**
     `factorial : Int -> Int;` is a parse error. Put the annotation on the
     binding: `let factorial (n : Int) : Int = ...;`
   - A definition without `let` (`main = ...;`) is parsed as an *expression*,
     so it will fail with `pure programs require a top-level main binding`.
2. **A program must define `let main : IO Unit = ...;`** — with the `let`, and
   with an `IO Unit` type. `main` must not take parameters.
3. **`match` arms each end with `;`, including the last, and there is no leading
   `|` between arms.** After the closing brace, the enclosing item still needs
   its own `;`:
   ```klang
   let f (x : Shape) : Int = match x {
     Circle r => 3 * r * r;
     Rect w h => w * h;
   };
   ```
   A leading `|` yields `match arm expects N patterns`. Matches must be
   exhaustive (the checker reports the missing case).
4. **No string concatenation operator.** `++` is a parse error; use
   `str_concat a b`.
5. **`args` is `IO [String]`, not `[String]`.** Bind it:
   `let! argv = args;`. Writing `show args` prints `<io>`, not the argv.
6. **`inputIO : IO String` includes the trailing newline.**
7. **If a parameter list has a result annotation, every parameter must be
   annotated.** `let f x (y : Int) : Int = ...` is rejected.
8. **`letrec` requires a function.** `letrec main = pureIO unit;` fails.
9. `do` blocks: header is `do (bindIO) { ... }`; `let!` only inside `do`; the
   final statement is an expression with **no** trailing `;` and must be `IO a`.
10. Record literals need `,` between fields and **no trailing comma**;
    `{}` is the empty record; `{ let ...; expr }` is a block.
11. Filesystem IO (`read_file`/`write_file`/`delete_file`) takes
    **workspace-relative paths only**; host-absolute paths are refused at
    runtime.

## Core vocabulary

Types: `Int Float Bool String Unit | IO a | [T] | { f : T } | T -> U | a`
Built-in ADT: `type Option a = None | Some a`
IO: `pureIO a`, `bindIO m k`, `andThen m n`, `outputLnIO`, `outputIO`,
`inputIO`, `eprint`, `args`, `time_ms`, `exit`, `read_file`, `write_file`,
`temp_file`, `delete_file`
(`run_process` exists but is **disabled** at runtime in this build.)
Pure: `int_compare str_compare show str_len str_at str_slice str_concat
str_join str_ord str_contains str_replace int_to_string string_to_int
int_to_float float_to_int float_to_string string_to_float
list_length list_reverse list_append list_nth list_contains_string`
and the `dict_*` family (all take an explicit comparison function).
Note: `str_replace s old new` takes the subject string **first**;
`str_join` concatenates with **no** separator.
Filesystem operations accept **workspace-relative paths only**.
Operators: `+ - * / %` (Int), `+. -. *. /.` (Float), `== != < <= > >=`,
float comparisons `<. <=. >. >=.`, `&& ||`, `::`.
**Not available:** `map`, `fold`, `filter`, `length`, `min`, `max`, `print`,
`output`/`input` (direct-console forms), `negate`, `++` — define helpers with
`letrec` instead.

## Workflow for agents

1. Read `docs/klang-pure-hm.md` for the construct you need; copy a nearby
   pattern from `examples/klang/`. For MiniTS work, read `docs/minits-spec.md`
   (the contract) and `docs/minits-in-klang.md` (encodings + verified traps).
2. Make the change. Keep programs small and annotation-heavy; split deeply
   nested expressions into named helper bindings.
3. Verify, always — `--emit-ir` is **not** a type check:
   - type-check + compile: `klangb --dialect pure-hm -o /tmp/out.py <file>`
   - run: `klangb --dialect pure-hm --run <file>`
   - full suite: `./scripts/klang-test.sh`
   - MiniTS suite (once written): `klangb --dialect pure-hm --run tests.kl`
     or compile to `/tmp` and run with `python3`.
   - Library files have no `main`: check them through `tests.kl`, not alone.
4. When adding an example, add a matching `.kl` file to `examples/klang/` and
   make sure `./scripts/klang-test.sh` passes (it discovers `*.kl` there).
5. When adding a MiniTS fixture, add it to `fixtures/minits/` **and** a row to
   `fixtures/minits/manifest.tsv`, then cover it in `tests.kl`. Keep
   `docs/minits-test-plan.md` §3 (rule coverage) accurate.
6. If you discover KLang behaviour that contradicts `docs/klang-pure-hm.md`,
   fix that document (there is a verified-gotchas section) and say so.

## Rules for this repository

- **Do not vendor the KLang compiler.** The compiler is the external `klangb`
  CLI; it is intentionally not copied into this repo. If the language itself
  needs changing, say so rather than adding or patching compiler sources.
- Do not add `.py` artifacts produced by the compiler to the repo
  (compile with `--run`, or write output to a temp directory).
- Keep `docs/klang-pure-hm.md` accurate: if you discover behaviour that
  contradicts it, fix the document and mention it.
- Keep MiniTS fixtures spec-derived: do not weaken `manifest.tsv` expectations
  to match a buggy implementation; fix the implementation.
- Do not run `tests.kl` from a scratch directory if it ever uses filesystem IO;
  workspace-relative paths resolve against the current directory.
- Comments in KLang use `#` (or `//`). Keep them minimal and explanatory.
