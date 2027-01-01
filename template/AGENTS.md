# Agent guide for the template scope

This folder exists only in the template. A project made from it has no `template/` folder. Read [TPL-0000](adr/0000-template-contract.md) before you change anything.

- Write every file outside this folder in the voice of the project. It must stay true after the copy.
- A file outside this folder never links here, and never names another repo. `just lint-scope` checks the docs.
- A template-only fact, check, or output lives in this folder.
- A dependency added here reaches every project made from this template. Add one only when the template itself needs it.
- A change to a shared project ADR goes to every template of the same size in one pass.
- To update a project to a newer version of this template, follow [UPDATE.md](UPDATE.md).

## Periodic review

The guide of the periodic review reads only the project scope, so it never reaches this folder. Each review of the template also runs these steps, and records the findings in the same files:

1. Check that the table of step 2 of [UPDATE.md](UPDATE.md) lists each template value that a project replaces.
2. Check that each path in [shared.txt](shared.txt) and in `exclude` of [scope.nix](scope.nix) exists.
3. Check that each dependency serves the template itself, and not only a sample that a project deletes, per [TPL-0000](adr/0000-template-contract.md).
4. Check that the fixtures of `test/fixtures/` cover each question and each mode of `just init`.
