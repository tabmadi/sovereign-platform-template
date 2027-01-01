# Updating a project to a newer template

A coding agent follows these steps to bring a project made from this template to a newer release, per [TPL-0000](adr/0000-template-contract.md). The project is the authority over its own files. The update brings the changes of the template and keeps every choice that the project made.

The update starts and ends with `tabkit template-drift`. It compares every file of the project with every version in the history of the template. So it finds a change that an earlier update missed. A diff from `OLD` to `NEW` alone never shows such a change.

## Before you start

- Work in a clean checkout of the project, on a new branch.
- Read the commit of the input `template` in `flake.lock`. Call it `OLD`.
- Choose the release or commit to update to. Call it `NEW`.
- Read the `AGENTS.md` of the project, and ADR-0001 for the house style.

## Steps

1. Clone the template next to the project, with its full history.

   ```bash
   git clone "$(tabkit-template source-url)" template-src
   ```

2. Write down the names of the project as arguments of the check. `just init` replaced these values of the template:

   | Template value | Where the project's value is | Argument |
   | --- | --- | --- |
   | `https://github.com/tabmadi/sovereign-platform-template.git` | The Argo CD source in `infra/gitops/` | `--name https://github.com/tabmadi/sovereign-platform-template.git=<forge URL>` |
   | `github.com/tabmadi/sovereign-platform-template` | The `module` line of `go.mod` | `--name github.com/tabmadi/sovereign-platform-template=<module>` |
   | `ghcr.io/tabmadi/sovereign-platform-template` | The image registry in `infra/gitops/` | `--name ghcr.io/tabmadi/sovereign-platform-template=<registry>` |
   | `example.com` | The apex host in `infra/gitops/` | `--name example.com=<apex>` |
   | `example-` | The node names in `infra/talos/inventory/` | `--name example-=<slug>-` |

   - A forgejo project keeps its workflows in `.forgejo/workflows/`. Add `--path .github/workflows/=.forgejo/workflows/`.
   - Add `--keep <folder>/` for each setup mode that the project did not choose: `infra/runner`, `infra/forge-host`, and `infra/hypervisor`. `docs/reference/modes.md` lists the modes.
   - Add `--keep` for each lock file: `flake.lock`, `go.sum`, `bun.lock`, and `bun.nix`. Step 7 updates them with their tools.
   - Add `--keep CHANGELOG.md`. The release of the project writes it from the commits of the project.
   - Add `--keep <path>` for each other template file that the project left out or changed on purpose. Ask the owner when you cannot tell.

   Below, `ARGS` stands for all of these arguments, and the check reads the clone with `--source template-src`.

3. Check that the project is on `OLD`: `tabkit template-drift --source template-src ARGS`. Each file that it reports is a change that an earlier update missed. It joins this update.
4. List the work of the update: `tabkit template-drift --source template-src --to NEW ARGS`.
5. Pin `NEW`, unless a Renovate pull request already did: `just template-pin NEW`. Then copy the shared files: `just template-sync`. It skips the files of `.config/template-keep.txt`. Merge the change of a kept file by hand, as in step 6.
6. Apply each file of the list of step 4.

   | State | What to do |
   | --- | --- |
   | At the pin, behind the pin, or ahead of the pin | The project never changed the file. Copy the version of `NEW`, and replace each template value with the value of the project |
   | Changed | Read `git -C template-src diff <closest> NEW -- <path>`, with the closest commit of the report. Keep the intent of the project and add the intent of the template |
   | Changed, with removed lines | As changed. Then delete each removed line, unless the project keeps it on purpose |
   | Missing | Add the file with the names of the project. A file that the project deleted stays deleted, unless the template adds a feature that the project needs |
   | Deleted or renamed | Delete or move the file, unless the project keeps it on purpose |

   - When the project and the template conflict, stop and ask the owner.
   - `docs/reference/security-standing.md` describes the template. Set each row that a feature of the project changed, with its evidence, and keep those rows in the merge.
   - A path that the project keeps on purpose gets a `--keep` argument, and the pull request gives the reason.
   - A forgejo project has no `permissions` blocks in its workflows. It also keeps `.forgejo/default_merge_message/SQUASH_TEMPLATE.md`, which the template has only after `just init`. Do not delete it.
   - The custom rules and generators are not files of the project. They arrive with the tabkit tag in `flake.nix`. Merge a change to `.config/tabkit.toml` like any other config.

7. Apply the changes of the lock files by running the tools, never by a text merge.
   - `flake.lock`: run `nix flake lock` after you change an input in `flake.nix`.
   - `go.sum`: run `go mod tidy`.
   - `bun.lock` and `bun.nix`: run `bun install`, then `just bun-nix`.

8. Run `tabkit template-drift --source template-src ARGS` again. It compares with the new pin, and it must report no file that needs a look. Repeat step 6 until it passes.
9. Run `just gen`, `just format`, and `just ci`. Fix each failure in the project, and repeat until `just ci` passes.
10. Commit with the title `chore: update to template NEW`, and open a pull request. Its description lists each conflict and how you resolved it, each `--keep` path with its reason, and the command of step 8.
11. Remove `template-src`.

## Rules

- An update never overwrites a change that the project made on purpose.
- The update is one pull request, and `just ci` passes on it.
- After the update, the input `template` in `flake.lock` names `NEW`, and `tabkit template-drift` with the arguments of the pull request passes.
