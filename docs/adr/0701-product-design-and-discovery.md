# ADR-0701: Product Design and Discovery

- **Status:** Accepted
- **Date:** 2026-09-19
- **Deciders:** Platform team
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0001](0001-documentation-conventions.md), [ADR-0113](0113-supply-chain-security.md), [ADR-0205](0205-environment-parity.md), [ADR-0304](0304-identity-and-authorization.md), [ADR-0400](0400-frontend.md), [ADR-0601](0601-testing-strategy.md), [ADR-0700](0700-analytics.md)
- **Decides:** Design is authored in this repository against one data seam, and product research is dated evidence that binds nothing until an ADR cites it.

## Context

On any product, two kinds of work come before code: finding what to build, and deciding how it looks. Neither had a home here. The ADR set pinned the frontend stack and the testing gates. It also named an external design tool as the source of truth for the visual design. This platform has no path to receive a hand-off from that tool.

This ADR decides three things:

- where design happens
- what makes a screen designable before its API exists
- where research lives

Out of scope: how a product decides its own roadmap, and the content of any one product's research.

## Decision drivers

1. **One artefact, not two.** A design outside the repository is a second description of the product. The two disagree from the first sprint. This is principle 2: one way to do things.
2. **Design comes back for the life of the product.** The first screen is the cheap case. The expensive case is a redesign two years later, against changed components and a refined brand. So design uses the same path the product is built on, not a separate path that nobody maintains.
3. **A screen is designable before its service is.** Design and backend work at different speeds. If the API must come first, the design waits for it.
4. **Fixtures never reach production.** Invented data that looks real is a failure that a reviewer cannot see.
5. **Scope is per-product, and most of it is optional.** This follows the cost discipline of principle 7 in [ADR-0000](0000-foundations.md). One product needs personas. The next goes straight to screens. A project deletes structure that assumes otherwise.

## Considered options

The question is where design is authored. By exit cost this is Tier 2, per [ADR-0002](0002-tool-adoption.md). Leaving means moving the work, not rewriting the product, so the table is short.

| Option | Cost of the first screen | 2 Cost of the tenth redesign | 1 How a design becomes code | Verdict |
| --- | --- | --- | --- | --- |
| **In this repository, at the screen's final URL** | a route, its fixtures, and the gates that already run | the same as the first: branch, edit, preview | it is already code *(reasoned)* | **Chosen.** Driver 2 is the whole decision. This is the only option where the second year costs the same as the first week |
| An external design tool, handed over | the lowest, with no toolchain at all | low in the tool, then paid again in translation, every time | a person reads the file and writes markup that is close to it | **The runner-up, on the first half of driver 1 only.** Every screen is authored twice, and the copies diverge. The platform also cannot gate what it cannot read |
| A separate prototype repository | the lowest of the three in week one: an empty repo and no gates | **the highest.** The components have diverged and the brand has changed. A new mock of a mature product is a rewrite | a port: markup is translated and tokens are matched again | Loses on driver 2, which describes most of a product's life |
| A prototype app or route group inside this repository | low | low | a file move and new wiring | The closest to the choice. The difference is a permanent exception zone in every gate. The data seam gives the same result without one |

Sources:

- [Figma Dev Mode](https://www.figma.com/dev-mode/), [Storybook](https://storybook.js.org/docs), [Penpot](https://penpot.app/).

**The chosen option's cost is not zero.** Sketching happens under strict TypeScript, Biome, and an axe scan. A throwaway sketch has none of these. This cost is accepted. The accessibility gates change layout decisions at the point where the change is still free. A hand-off lets exactly this class of defect through.

## Decision

### Design is authored here

No external design tool is a source of truth, and there is no design hand-off. A screen is built in `apps/frontend/` at the URL it ships on. It uses the real shell, the real tokens, and the real primitives, per [ADR-0400](0400-frontend.md).

Three artefacts hold the design system, and they do not overlap:

| Artefact | Holds | Form |
| --- | --- | --- |
| `apps/frontend/src/styles/theme.css` | every colour, radius, and font **value** | the only source, with no JS mirror |
| [docs/brand.md](../brand.md) | what each role is **for**, the voice, and what the brand refuses to do | prose, with no values |
| the kitchen-sink route | the brand and every primitive, **rendered**, in both palettes | a page, gated by the devportal session |

### Design mode is a data mode

A screen under design differs from a finished screen only in where its data comes from. Its location, its stack, and its gates are the same.

| Concern | Decision |
| --- | --- |
| The seam | `src/lib/data/<domain>.ts`. A screen calls it, and it resolves to the generated SDK or to a fixture |
| Fixtures | `src/fixtures/<domain>.ts`, committed and deterministic. No `Math.random()`, and no `new Date()` at render. Each export ends with `satisfies` and a generated type, so a spec change breaks the fixture and not the design |
| The switch | `NEXT_PUBLIC_FIXTURES=1`, read in `src/lib/data/mode.ts` and nowhere else |
| The production guard | that module throws when the switch is set in a production build. This fails the build during prerender. The one exception is the design build below, which also sets `NEXT_PUBLIC_DESIGN_BUILD=1` |
| Enforcement | `noRestrictedImports` in `biome.jsonc`. Nothing under `app/` or `components/` imports `server-fetch`, a generated SDK, or a fixture |

To promote a designed screen:

1. Point the seam at the service.
2. Key its copy in every message catalogue.
3. Add the journey to the axe suite.
4. Take a visual baseline.

The markup does not change, because it was never a translation.

### From an accepted design to production

An accepted design merges. The design PR does not wait for its backend, because a long-lived PR drifts and blocks the designer.

| Case | What merges |
| --- | --- |
| The page's endpoints exist | the design PR is also the promotion PR |
| An endpoint does not exist yet | the page merges as design-only. Its fixture carries `// no-spec: <METHOD> <path>`, and its seam calls `designOnly()`, so the page answers 404 outside fixture mode |
| The data comes from outside every OpenAPI spec, such as Kratos | the fixture carries `// external: <source> <METHOD> <path>` and keeps a local type |

The backend PR that adds the endpoint also types the fixture from the generated SDK and removes the marker, per [ADR-0303](0303-api-contracts-and-lifecycle.md). A fixture is one more caller. When the shapes differ, that PR fixes the fixture data, as it fixes any other caller.

The frontend then promotes the page and removes the `designOnly()` call. The code holds the state, not the tracker. `lint-fixtures` lists every design-only page, and `just release` prints that list before it tags. A design-only page answers 404 in production, so the list never blocks a release.

**Two designs are compared as two design previews** of the real application. There is no menu of mock screens, and no prototype route to delete before launch.

**Two designs are compared as two design previews** of the real application. There is no menu of mock screens, and no prototype route to delete before launch.

### The design preview

A reviewer opens a pull request's design at its own URL and clicks through it before it merges. A design has no backend yet, so the preview is the frontend alone, in fixture mode.

| Concern | Decision |
| --- | --- |
| What runs | the frontend only, built with `NEXT_PUBLIC_FIXTURES=1`. No service, Kratos, or database |
| Trigger | a maintainer adds the `run/design-preview` label after reading the code. A fork's code reaches the cluster only after that |
| Source | `refs/pull/<n>/head` in this repository. It exists for a fork's pull request too. Only the image comes from the pull request. The manifests come from `master` |
| Image | the design build, pushed as `design/frontend:pr-<n>-<sha>` under the first-party prefix and signed like every first-party image. The publish workflow never builds it |
| The design build | `NEXT_PUBLIC_FIXTURES=1` together with `NEXT_PUBLIC_DESIGN_BUILD=1`. `src/lib/data/mode.ts` admits fixtures in a production build only with both switches |
| Where | one namespace for each pull request, `design-pr-<n>`, in the dev cluster, per [ADR-0205](0205-environment-parity.md) |
| Lifetime | an Argo CD ApplicationSet with the pull request generator creates it, and deletes it when the pull request closes or the label goes |
| URL | `design-pr-<n>.ops.<host>`, behind a forge sign-in that passes only members of the forge organization, per [ADR-0304](0304-identity-and-authorization.md). It is never public |
| Notice | CI posts the URL as a comment on the pull request, and edits that one comment on each new build |

A fork's code runs here, so the namespace is a sandbox. Its pods reach nothing but DNS. The edge strips the session cookie before the request reaches the pod. It also replaces the page's Content Security Policy with one that allows no other origin. Admission keeps a `design/` image out of every other namespace, per [ADR-0113](0113-supply-chain-security.md). A push after the label rebuilds the preview with no second review. The sandbox bounds that code, and the maintainer removes the label to stop it.

Screenshots attached to the pull request were rejected. A picture cannot be clicked, and the artifact upload of the forge refuses them, per `infra/helm/platform/forgejo/values.yaml`. The full-platform preview of [ADR-0205](0205-environment-parity.md) stays for smoke tests. It is too large to keep for the life of a pull request.

### Product research is evidence

Research lives in `docs/research/`, and it is a genre of its own: dated observations of the outside world, with sources. It is not a decision, and it has no authority. A research document is never the reason for a change. A finding becomes binding when an ADR cites it in its Context. From then on, the decision is the law, not the evidence, per [ADR-0001](0001-documentation-conventions.md).

The repo holds only that directory's README and a starting file. A product adds the files it needs, and no file is required. Examples are:

- landscape
- terminology
- personas
- market
- flows
- surfaces

Research that nobody needed is not a gap.

**Competitor evidence is internal.** Screenshots and copy from another product are that product's marks. They are kept for research and are never reachable from a public surface.

### What the product is to be is an ADR

Who the product serves, the problem, the outcome, the scope, the positioning, and the price are decisions. So each one is an ADR in the Product block, numbered `17xx` in a project, and it cites the research behind it. Research, product decisions, requirements, and architecture then form one chain: each layer cites the one before it.

| Layer | Holds | Standard |
| --- | --- | --- |
| Research | dated, sourced observations in `docs/research/` | the discovery cadence of Teresa Torres, *Continuous Discovery Habits* |
| Source | a document from a client, a regulator, or a provider, word for word in `docs/research/sources/` | none. The original wins over its translation |
| Product decision | an ADR in `17xx`. `1700-product.md` says what the product is now | [ISO/IEC/IEEE 29148](https://www.iso.org/standard/72089.html) clause 9.3 for the content of `1700-product.md`, and [MADR](https://adr.github.io/madr/), which records any decision, not only an architectural one |
| Glossary | the words the product adopts, in `docs/reference/glossary.md` | the preferred and deprecated terms of ISO 10241-1 |
| Requirement | an EARS row in `requirements.md`, per [ADR-0602](0602-behaviour-requirements.md) | EARS |

**`1700-product.md` says what the product is now:** who it serves, the problem, the scope, and the main flow. It holds the content of a business requirements specification, [ISO/IEC/IEEE 29148](https://www.iso.org/standard/72089.html) clause 9.3. A later product ADR that changes one of these updates it in the same change, so one page stays current.

| Option | Verdict |
| --- | --- |
| A product overview in `docs/` that binds outside the ADRs | Rejected. It binds without the drivers and the options of an ADR, and a reader then has two kinds of law *(reasoned)* |
| The `17xx` ADRs alone, with no current page | Rejected. A reader puts the product together from many ADRs *(reasoned)* |
| **`1700-product.md`, updated by each later product ADR** | **Chosen.** One current page, and each change still has its own ADR *(reasoned)* |

**A document from a client, a regulator, or a provider lives in `docs/research/sources/`, word for word.** Each original sits beside its translation, and the original wins when they differ. A change corrects only a translation error or removes a credential. The linters skip this folder and no other. A summary in `docs/research/` gives each requirement of a source an ID and the section it came from, so an ADR can cite it.

| Option | Verdict |
| --- | --- |
| Rewrite each translation in Simple English | Rejected. The rewrite changes the words of the source, and a reader cannot trust it as a copy *(reasoned)* |
| Keep only the originals | Rejected. Coding agents and most readers need a translation of a source in another language *(reasoned)* |
| Keep the sources outside the repo | Rejected. [ADR-0001](0001-documentation-conventions.md) bans a link to an untracked file *(reasoned)* |
| **Keep each original and its translation word for word, and the linters skip the folder** | **Chosen.** ADR-0001 exempts a text adopted word for word from a third party *(reasoned)* |

**The words the product adopts live in `docs/reference/glossary.md`.** Each row holds a term, its meaning, and the words not to use for it, like the preferred and deprecated terms of ISO 10241-1. Research records the words of a domain as it finds them. Only the glossary adopts one.

| Option | Verdict |
| --- | --- |
| `terminology.md` in research adopts the words | Rejected. Research binds nothing, so a word adopted there binds nothing *(reasoned)* |
| **`docs/reference/glossary.md`, with the words not to use** | **Chosen.** A reference states the current fact, and the column of words not to use catches a synonym in review *(reasoned)* |

## Consequences

### Positive

- There is one description of the product: the code that ships.
- A redesign in year two is the same work as the design in week one.
- A screen can be built, reviewed on a real URL, and shown to a customer before its service exists.
- The clickable hi-fi demo is not a separate artefact. It is this application, with the switch on, on a design preview.
- The accessibility and contrast gates apply while a layout is still cheap to change.

### Negative and Risks

- **Sketching is slower than in a throwaway.** Strict types, Biome, and the axe scan all apply. This is accepted, and the options table states the trade: the port step disappears completely.
- **The seam decays as soon as a screen bypasses it.** A screen wired straight to the SDK can never be designed against a fixture again. The import restriction mitigates this: it fails `lint-ts`, so review does not have to catch it.
- **`1700-product.md` changes after it is accepted,** unlike other ADRs in the MADR practice. The gain is one current page of the product. Git keeps each earlier version.
- **The linters do not check a source,** so a style fault in a translation stays.
- **A fixture looks exactly like real data.** That makes it useful, and it also makes a shipped fixture invisible. The build-time guard mitigates this, not discipline.
- **A design preview runs a fork's code under the parent host.** The sandbox removes its network, the session cookie, and its calls to other origins. Its script can still set a cookie for the parent host. The maintainer's reading of the code before the label is the control for that, and for every push after it.
- **Research goes stale without a signal.** A competitor's UI changes without notice. The only mitigation is the `as-of` line on every research document. This is a convention, and nothing enforces it.
- **`docs/research/` can stay empty for the life of a project.** This is accepted. An empty optional directory costs one line in an index. The alternative is six files about someone else's product.

## Rules

- Design is authored in this repository. No external design tool is a source of truth, and no file outside the repository specifies a screen.
- The design system's values live only in `apps/frontend/src/styles/theme.css`. What the roles are for lives only in [docs/brand.md](../brand.md). `(CI: lint-contrast)`
- A screen reads and writes through `src/lib/data/`. It does not import `src/lib/server-fetch/`, a generated SDK, or `src/fixtures/` directly. `(CI: lint-ts)`
- Fixtures are deterministic: no `Math.random()`, and no `new Date()` evaluated at render.
- Every value exported from `src/fixtures/*.ts` ends with `satisfies <T>`, and `T` is imported from `@sdks/*`. `(CI: lint-fixtures)`
- A fixture for an endpoint that no spec has keeps a local type under a `// no-spec: <METHOD> <path>` marker. The marker fails once an SDK has that endpoint. `(CI: lint-fixtures)`
- The backend PR that adds an endpoint also types its fixture from the SDK and removes the no-spec marker.
- A fixture for data outside every OpenAPI spec carries `// external: <source> <METHOD> <path>` and keeps a local type. `(CI: lint-fixtures)`
- Every seam that reads a fixture with a no-spec marker calls `designOnly()`, so its page answers 404 outside fixture mode. `(CI: lint-fixtures)`
- An accepted design merges. A page that waits for an endpoint merges as design-only, and its promotion PR removes the `designOnly()` call.
- `just release` prints the design-only pages before it tags. The list does not block a release.
- Fixture mode is `NEXT_PUBLIC_FIXTURES`, resolved in `src/lib/data/mode.ts`. A production build with it set fails, unless `NEXT_PUBLIC_DESIGN_BUILD=1` is also set. `(CI: test)`
- Only the design-preview workflow sets `NEXT_PUBLIC_DESIGN_BUILD`, and it pushes the result only as `design/frontend:pr-<n>-<sha>`.
- A screen is promoted in one PR. The PR points its seam at the service and keys its copy in every message catalogue. It also adds its journey to the axe suite and takes a visual baseline.
- Two candidate designs are compared as two design previews, not as a committed menu of alternatives.
- A design preview is the frontend alone in fixture mode, in the namespace `design-pr-<n>` of the dev cluster, built from `refs/pull/<n>/head`. It exists only while the pull request is open and carries the `run/design-preview` label.
- A design-preview pod reaches nothing but DNS. `(enforced: NetworkPolicy design-preview)`
- Product research lives in `docs/research/` and carries an `as-of` date and its sources. It binds nothing until an ADR cites it.
- A product decision is an ADR in the `17xx` block: who the product serves, the problem, the outcome, the scope, and the price. It cites the research behind it.
- `1700-product.md` states who the product serves, the problem, the scope, and the main flow. A product ADR that changes one of them updates it in the same change.
- A document from a client, a regulator, or a provider lives word for word in `docs/research/sources/`, beside its translation, and the original wins. The linters skip that folder and no other.
- The words the product adopts live in `docs/reference/glossary.md`, each with its meaning and the words not to use.
- No research document is mandatory, and none is generated into a repo that did not ask for it.
- Third-party screenshots and copy kept as research are not reachable from any public surface.
