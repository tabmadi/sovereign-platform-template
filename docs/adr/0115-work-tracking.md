# ADR-0115: Work Tracking

- **Status:** Accepted
- **Date:** 2026-12-13
- **Deciders:** Platform team
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0001](0001-documentation-conventions.md), [ADR-0002](0002-tool-adoption.md), [ADR-0101](0101-source-control-and-ci.md), [ADR-0110](0110-language-and-runtime.md), [ADR-0111](0111-monorepo.md), [ADR-0116](0116-forge-and-pipelines.md), [ADR-0117](0117-updates-and-setup-modes.md), [ADR-0201](0201-gitops.md), [ADR-0202](0202-secrets.md), [ADR-0206](0206-cluster-networking.md), [ADR-0300](0300-data.md), [ADR-0300](0300-data.md#data-lifecycle-and-privacy), [ADR-0306](0306-trust-tiers-and-urls.md), [ADR-0400](0400-frontend.md), [ADR-0401](0401-internal-admin.md), [ADR-0500](0500-observability.md#error-tracking), [ADR-0602](0602-behaviour-requirements.md)
- **Decides:** The forge's own issues are the task manager, every hour sits on its task, and desk is an opt-in view over them.

## Context

Every task is a forge issue. Three ADRs rest on that fact:

- [ADR-0001](0001-documentation-conventions.md) puts planned work there.
- [ADR-0500](0500-observability.md#error-tracking) puts error triage there.
- [ADR-0116](0116-forge-and-pipelines.md) counts issues in the review record that a forge move must carry.

The forge was compared as a forge, not as a task manager. Principle 7 of [ADR-0000](0000-foundations.md) calls a tool with no recorded comparison an assumption. This ADR records the comparison.

Two groups use the tool, and they do different work:

| Group | Work | Touches a repository |
| --- | --- | --- |
| Engineers | open, link, and close work from commits and pull requests | yes |
| Teams that do not write code: product, design, support, sales, and operations | file requests, plan, and follow progress | no |

A project runs one of two forges, per the `forge` mode of [ADR-0117](0117-updates-and-setup-modes.md): `github` or `forgejo`. The answer can differ by mode, so this ADR decides for each mode.

**Sovereignty binds weakly here.** The task manager helps build the product and is not part of it. It is not on the product, deploy, or signing path. Development needs the internet in any case. So self-hosting is a differentiator in this ADR, not a gate. A managed tracker in the `forgejo` mode is still a dependency that principle 3 requires [ADR-0000](0000-foundations.md) to record.

**A tracker is Tier 2**, per [ADR-0002](0002-tool-adoption.md). It holds tasks, comments, and links. Leaving it is an export and an import through two APIs. That takes weeks and touches no customer data.

Out of scope: incident records, per [the incident guide](../guide/incident-management.md), and what a service must do, per [ADR-0602](0602-behaviour-requirements.md). Support tickets from customers are a product concern.

## Decision drivers

The drivers come in two groups. An option that fails a gate is out. The options that pass every gate are compared on the differentiators, in rank order.

### Gates

1. **The product is viable for the life of the decision.** A vendor sells it, a maintainer fixes it, and no end date is announced. A tool that fails this loses every other strength with it.
2. **No new credential for each person.** Sign-in goes through an identity that the person already has: the forge, Kratos over OIDC, or a company mail domain. A separate password for each person is the cost this gate refuses.
3. **A person who does not use git can do the whole job.** They create a task, find it again, and follow it on a board or a list. No repository concept stands in the way.
4. **Every task leaves through an API.** Tasks, comments, and attachments export with no help from the vendor, per principle 4.

### Differentiators, in rank order

1. **Operating cost to this team**, per principle 2. A new component brings its runtime, its datastores, and its upgrades, and the floor is heavy already. A second database engine also contradicts [ADR-0300](0300-data.md).
2. **Price at the size of the team, with sign-in included.** A free tier often ends at a user or issue limit. Single sign-on is often in a higher plan.
3. **Access for agents and automation.** Coding agents in this repository read and update tasks. The platform also opens tasks itself: the quarterly upstream check and error triage both write issues.
4. **A merge closes its task.** A pull request that names a task closes it, with no step by hand and no bridge to maintain.
5. **Confidential work.** A security report is visible only to the people who handle it.
6. **Planning features beyond the gate.** Table views, timelines, custom fields, intake forms, and cycles.
7. **Self-hosted.** The tracker runs on infrastructure that we control.
8. **Configuration in the repository**, per principle 1. Forms, labels, and fields are committed files.

## Considered options

### Gates

| Option | 1: viable | 2: no new credential | 3: usable without git | 4: API export | Result |
| --- | --- | --- | --- | --- | --- |
| Forgejo issues and projects | yes | yes. The forge account, per [ADR-0306](0306-trust-tiers-and-urls.md) | yes. [Issue forms](https://forgejo.org/docs/latest/user/issue-pull-request-templates/), a filtered issue list across the organization, and [boards](https://forgejo.org/docs/latest/user/project/) | yes | passes |
| GitHub Issues and Projects | yes | yes. The GitHub account | yes. Forms, tables, boards, and roadmaps | yes | passes |
| Linear | yes | yes. Google sign-in on every plan, per its [pricing page](https://linear.app/pricing). SAML is in Enterprise | yes | yes | passes |
| Jira Cloud | yes | yes. Google and Microsoft sign-in. SAML needs the Atlassian Guard add-on | yes | yes | passes |
| Plane, cloud or Community Edition | yes | yes. Google and GitHub sign-in. SAML and OIDC are in paid plans, per its [pricing page](https://plane.so/pricing) | yes | yes | passes |
| OpenProject | yes | **only on a paid plan.** OIDC is in the Professional plan, per its [pricing page](https://www.openproject.org/pricing/) *(documented)* | yes | yes | passes with the Professional plan, so it is compared at that price |
| YouTrack, cloud or Server | yes | yes, through its OAuth 2.0 auth modules | yes | yes | passes |
| Vikunja | yes | yes, with Forgejo or Kratos as its OIDC provider | yes. List, board, Gantt, and table views | yes | passes |
| Asana, ClickUp, Notion, Trello, and Monday | yes | yes, through Google sign-in. SAML is in Business or Enterprise plans | yes | yes | passes. They share one row because no differentiator separates them from Linear |
| Huly, Leantime, Tuleap, and WeKan | yes | yes | yes | yes | passes, and each loses on the first differentiator below |
| Jira Data Center, self-hosted | **no.** New sales ended on 2026-03-30. Every Data Center product turns read-only after 2029-03-28, per [Atlassian](https://www.atlassian.com/licensing/data-center-end-of-life) *(documented)* | | | | out |
| Taiga | **no.** Its makers left it, and its successor Tenzu had its first stable release in September 2025, per [the Taiga forum](https://community.taiga.io/t/launching-tenzu-taiganext-new-identity/3940) *(documented)* | | | | out |
| Focalboard | **no.** It has no maintainer, per [its repository](https://github.com/mattermost-community/focalboard/issues/5038) *(documented)* | | | | out |
| Redmine | yes | only through a third-party plugin | **no.** The interface and the board plugins assume a technical user *(reasoned)* | yes | out |
| Planka and Kanboard | yes | varies | **no.** Boards only, with no list across projects *(reasoned)* | yes | out |
| GitLab CE issues | yes | yes | yes | yes | out on a decision, not a gate. It is a second forge, which [ADR-0116](0116-forge-and-pipelines.md) rejects on principle 2 |
| GitHub Enterprise Server | yes | **no.** Built-in accounts, CAS, LDAP, and SAML only, per [its docs](https://docs.github.com/en/enterprise-server@3.18/admin/concepts/identity-and-access-management/identity-and-access-management-fundamentals) *(documented)* | yes | yes | out. It is also a second forge |

### Differentiators

The table holds the options that passed. A cell shows the facts, and the verdict names the rank that decided the row.

| Option | 1: operating cost | 2: price | 3: agents and automation | 4: a merge closes its task | 5: confidential work | 6: planning features | 7: self-hosted | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Forgejo issues and projects** | none. It is Core already | free, with no limit | a full REST API. MCP servers come from the community | yes, in the `forgejo` mode | a private repository | forms, scoped labels, milestones, dependencies, and boards. No table, timeline, or custom field | yes | **Chosen for the `forgejo` mode.** It ties for first on ranks 1 and 2 and leads on rank 4 *(reasoned)*. Rank 6 is its weak point, and the deferral below watches it |
| **GitHub Issues and Projects** | none | free, with no limit | REST, GraphQL, and an official MCP server | yes in the `github` mode. **No** in the `forgejo` mode, where the issues live apart from the code | a private repository and private security advisories | tables, boards, roadmaps, custom fields, and iterations | no | **Chosen for the `github` mode**, where it leads or ties on every rank but 7 *(reasoned)*. In the `forgejo` mode it is the runner-up: the gap on rank 3 is who maintains the MCP server, and the gap on rank 4 is whether a merge closes the task *(reasoned)* |
| Linear | none | free up to 250 issues and two teams, then a per-user plan, per its [pricing page](https://linear.app/pricing) *(documented)* | an API, webhooks, and an official MCP server on every plan | no. Its integrations name GitHub and GitLab, not Forgejo | private teams | the deepest in the table: cycles, projects, roadmaps, and triage | no | Loses on rank 2. The free tier ends at 250 issues, so a working team pays for each user *(documented)*. It leads on rank 6, so it is the first managed option that the trigger reopens |
| Jira Cloud | none | free up to 10 users. Single sign-on needs Atlassian Guard on top | a REST API | no. Its integrations name GitHub, GitLab, and Bitbucket | issue security levels | timelines, custom fields, and configurable workflows | no | Loses on rank 2 for the same reason as Linear, and its workflows need an administrator to keep them *(reasoned)* |
| Plane cloud | none | free up to 12 users, then a per-user plan | an API and an official MCP server | no. Its GitHub and GitLab integrations are paid | private projects | cycles, modules, pages, and views | no | Loses on rank 2 at more than 12 users *(documented)*. Below that size it is the closest managed rival to Linear |
| Plane Community Edition | several app services, Postgres, Redis, RabbitMQ, and an S3 store | free | an API and an official MCP server | no | private projects | the same as Plane cloud | yes | Loses on rank 1. It is the heaviest stack that passed the gates, after Huly *(reasoned)* |
| OpenProject Professional | one Rails app, a Postgres tenant on CNPG, and a cache | a per-user plan, because the free edition fails gate 2 | an API. Its MCP server is a paid add-on | no. It integrates with GitHub and GitLab | project permissions | Gantt, boards, a wiki, time tracking, and custom fields | yes | Loses on ranks 1 and 2 *(documented)*. It is the strongest self-hosted option, so it is the choice for a project where sovereignty binds for the tracker |
| YouTrack | none on cloud. One JVM app with an embedded database when self-hosted, so its backups are outside CNPG | free up to 10 users, then user packs, per [JetBrains](https://sales.jetbrains.com/hc/en-gb/articles/28382529526162-Changes-to-YouTrack-Server-subscriptions-prices) *(documented)* | an API and a built-in MCP server | not confirmed for Forgejo | issue visibility groups | boards, Gantt, a helpdesk, and a knowledge base | either | Loses on rank 2 above 10 users, and on rank 1 when self-hosted |
| Vikunja | one Go binary and a Postgres tenant | free | a REST API | no | shared projects with permissions | list, board, Gantt, and table views. No intake form | yes | Loses on rank 1 against Forgejo, which costs nothing new, and on rank 6 against the managed options *(reasoned)* |
| Asana, ClickUp, Notion, Trello, and Monday | none | free tiers end at a user or feature limit. Single sign-on is in Business or Enterprise plans | APIs | no | varies | strong | no | Each matches Linear on ranks 1 to 5 and does not pass it on rank 6 *(reasoned)* |
| Huly, Leantime, Tuleap, and WeKan | Huly needs CockroachDB, Elasticsearch, and Redpanda, per [huly-selfhost](https://github.com/hcengineering/huly-selfhost). Leantime and Tuleap need MySQL, per [Tuleap's requirements](https://docs.tuleap.com/installation-guide/step-by-step/requirements.html). WeKan needs MongoDB *(documented)* | free | APIs | no | varies | varies | yes | Each loses on rank 1. A second database engine is the cost that [ADR-0300](0300-data.md) rejects |
| A view layer over the forge's issues | one stateless app | free, plus the work to build it | the forge's API | yes | the forge's | the views that the app builds: tables, boards by any label scope, and timelines | yes | Not the default, because a project runs and keeps it. Desk is this option, as an opt-in, per [ADR-0115](#desk) *(reasoned)* |
| Two tools: the forge for engineers, a second tracker for the other teams | the second tool | the second tool | the second tool | **no.** Work that crosses teams lives in two places, or a sync keeps two copies | varies | the second tool's | varies | Loses on rank 4 for every task that crosses teams, and adds a sync mechanism to rank 1 *(reasoned)* |
| The forge's issues with no conventions, the do-nothing baseline | none | free | the forge's API | yes | no rule for it | no forms, no team boards, and no home for work with no code | the forge's answer | The tool of the chosen rows without their Decision. The other teams keep work in chat and documents, so a second backlog grows anyway |

**Ranks 1 and 2 decide the table.** The forge's own issues cost nothing to run and nothing to buy, at any team size. Every managed tracker also costs nothing to run, so price separates them. A team that ranks planning features above price picks Linear, or Plane below 12 users.

## Decision

The task manager of a project is the issues and projects of its own forge. We do not run a second tracker.

| Forge mode | Task manager | Sign-in |
| --- | --- | --- |
| `github` | GitHub Issues and Projects | the GitHub account |
| `forgejo` | Forgejo issues and projects | the forge account. It moves to Kratos over OIDC when Hydra runs, per [ADR-0306](0306-trust-tiers-and-urls.md) |

The model has few concepts on purpose. A concept that a team does not use every week costs every reader, and it drifts.

### Where a task lives

A task is an issue in the main repository, because the project is one monorepo, per [ADR-0111](0111-monorepo.md). Work with no code change lives there too, such as a meeting, a hire, or a server move.

| Concern | Decision |
| --- | --- |
| A project with more repositories | a task lives in the repository where its change lands. Work with no code change lives in the main repository |
| A person who does not write code | in the `forgejo` mode, a member of a forge team with the issues and projects units and no code unit. GitHub has no role with issues and no code, so the `github` mode grants the lowest role that can triage |
| Confidential work | a private repository that only its handlers can read. A security report lives there. A project whose code is public also keeps its private tasks there |
| How a request enters | an issue form, which sets the `kind/` label and `status/triage` |
| How work is done | a pull request closes the issue that it resolves with a closing keyword. A task with no code change is closed by hand |

Forgejo cannot move an issue to another repository. So a task starts in the repository where it stays.

### Labels

The label set has two scopes for planning and one scope for CI. `.github/labels.yml` holds the planning scopes, and `.github/labels.extra.yml` holds the `run/` scope, per [ADR-0101](0101-source-control-and-ci.md).

`just labels` reads the `forge` mode from `infra/project.yaml`. In the `github` mode it writes the labels of the repository. In the `forgejo` mode it writes the labels of the organization. A label marked `exclusive` is exclusive there, so an issue holds one kind and one status.

| Scope | Labels | Says |
| --- | --- | --- |
| `kind/` | `feature`, `bug`, `chore` | what the work is |
| `status/` | `triage`, `todo`, `doing`, `review`, `blocked` | where an open issue stands |
| `run/` | `preview`, `design-preview`, `e2e-smoke`, `perf-smoke` | which costly job CI runs on a pull request |

| Kind | Holds |
| --- | --- |
| `feature` | a new capability, or a change to one |
| `bug` | behaviour that does not match what was decided |
| `chore` | work that changes no product behaviour: infra, CI, docs, dependencies, and meetings |

| State of an issue | How it shows |
| --- | --- |
| New, nobody decided on it | `status/triage` |
| Backlog | an open issue with no milestone |
| Planned | an open issue in a sprint or a release milestone |
| Done | a closed issue. No `status/done` label exists |

The model has no `team/` label. The team of a task is the forge team of its assignee. A forge team is both a permission group and a group of people, such as Engineering, Product, or Sales.

The model has no `priority/` label. The milestone says when, and issue dependencies give the order.

A person asks for review by moving the issue to `status/review` and assigning or mentioning the reviewer. This works for a task with no pull request as well.

### Time

Time tracking is opt-in. A project that tracks time logs it on forge issues, and no second tool holds time.

| Forge mode | Where time is logged | How a project turns it on |
| --- | --- | --- |
| `forgejo` | the tracked time and the stopwatch of Forgejo issues | the time tracking setting of each repository. It is off unless the project turns it on |
| `github` | nowhere by default. GitHub stores no time on an issue | a tracker that the project compares on the drivers of this ADR. A managed one is recorded in principle 3 of [ADR-0000](0000-foundations.md) first |

**Every hour sits on the task of the work.** No issue stays open to collect time, and no kind of work is an exception.

| Work | Where its time goes |
| --- | --- |
| A fix that belongs to a feature | the task of that feature. Find the task before you create one |
| New work | a new task, opened before the work starts |
| A meeting about one subject | the task of that subject |
| The rituals of a sprint: planning, standups, review, and retro | one meeting task for the sprint, with `kind/chore`, in that sprint. It closes with the sprint |
| The rituals of a project with release milestones | one meeting task for each release milestone |

Every person at a ritual logs their own time on the meeting task. A scrum master works on that task like any other person. Its title names the work, such as `Sprint 2026-W50 planning, standups, and review`.

| Concern | Decision |
| --- | --- |
| What time is for | checks of estimates and of where the team spends its time. A record of working hours for payroll or for the law is an HR concern, and it is out of scope |
| Reports | desk, per [ADR-0115](#desk). It sums entries by person, kind, and period, and it stores no time of its own |
| Who reads time | every person who can read the issue. Time for each person is personal data, per [ADR-0300](0300-data.md#data-lifecycle-and-privacy) |
| Who logs time | in the `forgejo` mode, a person with write access to issues, the poster of the issue, or an assignee |
| The date of an entry | the forge stores the time of the insert, per [forgejo#13437](https://codeberg.org/forgejo/forgejo/issues/13437) *(documented)*. A backfill sets the date with SQL on the forge host |

### How work is planned

| Concern | Decision |
| --- | --- |
| A board | in the `github` mode, one organization project for each team. In the `forgejo` mode, the `status/` labels, which desk shows as a board when a project turns it on, per [ADR-0115](#desk). Forgejo project boards have no API, so desk does not read them |
| Dates | the milestones of a repository, in one style, per *Milestone styles* below. A due date on an issue is for a hard deadline from outside the team |
| Sprints | in the `github` mode, the iteration field of the team's project. In the `forgejo` mode, a milestone named `Sprint <year>-W<week>`, per *Sprints in the forgejo mode* below |

### Sprints in the forgejo mode

Forgejo has no sprint object and no iteration field. A milestone with a fixed name is the sprint, so every forge view reads it with no new field.

| Concern | Decision |
| --- | --- |
| Length | two weeks, from a Monday to the Sunday 13 days later |
| Name | `Sprint <year>-W<week>`, with the ISO week of its first Monday, as in `Sprint 2026-W46`. The name holds the start, because a milestone has only a due date |
| Due date | the last Sunday of the sprint |
| Scope | every repository of the organization carries the milestone with the same name. Forgejo keeps milestones for each repository |
| Start | `just forge-sprint` creates the sprint that holds today in every repository. It moves no issue, closes no sprint, and never refuses |
| An ended sprint with open issues | each open issue stays in the ended sprint and shows as overdue. Desk offers the open issues of the last sprint in one click, and the team moves them with the bulk move of the table. A sprint is never extended |
| Back to the backlog | the issue loses its milestone |
| Due date of a task | a task with no due date of its own shows the last day of its sprint |

### Milestone styles

An issue holds one milestone. So a repository uses its milestones for one purpose only.

| Style | Milestones | When |
| --- | --- | --- |
| Sprint | `Sprint <year>-W<week>`, per *Sprints in the forgejo mode* above | a team that plans in two-week cycles |
| Flow | one milestone for each release or dated goal | a team that ships when the work is done |

### Where a tracker sits on the adoption path

| Tracker | Place | Why |
| --- | --- | --- |
| The forge's issues | moves with the forge, Band 2 rank 7 of [`adoption-path.md`](../adoption-path.md) | it is the forge, so it adds no row |
| A managed tracker in the `forgejo` mode | a recorded dependency in principle 3 of [ADR-0000](0000-foundations.md) | it is a component that we do not run |
| A self-hosted tracker beside the forge | Opt-in, per [`operational-surface.md`](../operational-surface.md) | the forge covers the concern in part, so it cannot join Core |

### A view layer is the first answer to a gap in views

The forge holds the data that a planning view needs: labels, milestones, due dates, dependencies, teams, and tracked time. A small app over the forge's API can show that data as a table, a board, or a report. The tasks stay in the forge, so ranks 2 to 5 still hold. Leaving the app deletes code, not data.

Desk is that app for the `forgejo` mode, per [ADR-0115](#desk). A project turns it on when the gap appears.

### The forge's planning features are watched

| Field | Value |
| --- | --- |
| **Trigger** | the team names a planning need that the forge cannot hold. Examples are a timeline across tasks, a custom field, or a locked timesheet |
| **What fires** | a view layer over the forge's API is weighed first, when the gap is views and not data. Otherwise the differentiator table is read again at the team size of that day. Linear, Plane, and GitHub Projects are its first rows. OpenProject replaces them when sovereignty binds for the tracker |
| **Seam** | ✗ none. No importer reads Forgejo, so a move is a script between two APIs. This is a **bet** |
| **Cost if adopted late** | the issue body to migrate grows for as long as the decision waits. Commit and pull request links stay in the forge and do not migrate. A managed tracker also loses rank 4: a merge no longer closes its task |

## Consequences

### Positive

- No component joins the floor, and no tracker bill starts.
- No person gets a new credential. Offboarding the forge account ends access to the tracker.
- A pull request closes its task. No sync mechanism exists to fail.
- Agents and platform automation use one API for code, review, and tasks.
- Eight planning labels and one time rule are the whole model. A new person learns it in one reading.
- A report by task shows all the work. No overhead issue hides the time of meetings or support.

### Negative and Risks

- **People who do not write code work in a developer tool.** The forms, the forge team units, and desk hide most repository concepts. This cost is accepted for ranks 1 and 2.
- **`kind/chore` is broad.** It holds infra, docs, dependencies, and meetings. A report that must show meetings apart is the reason to add `kind/meeting`, and no other reason is.
- **A project whose code is public needs a second repository for its private tasks.** Desk reads every repository of the organization, so its views still show the private tasks to the people who can read them.
- **A person logs time only on issues that they can write, post, or are assigned to.** A person outside the forge team of the main repository is assigned to the task first.
- **The `forgejo` mode has no table, timeline, or custom field.** Milestones and labels cover dates and classes. The trigger above watches the remaining gap.
- **The two modes differ in planning features.** A project that moves from `github` to `forgejo` loses tables, roadmaps, and custom fields. Its migration also carries every issue, as [ADR-0116](0116-forge-and-pipelines.md) already states.
- **A forge outage stops planning as well as delivery and review.** Running workloads are not touched, per [`operational-surface.md`](../operational-surface.md).
- **In the `github` mode, a person who does not write code can read the code.** GitHub has no role with issues and no code. Repository visibility is the only control.
- **A move to another tracker is a bet.** A late move costs a migration script, and old commit links stay in the forge.

## Desk

### Context

[ADR-0115](0115-work-tracking.md) makes the forge's issues the task manager. It names a view layer over the forge's API as the first answer to a gap in views. In the `forgejo` mode the gap is real:

| Need | What Forgejo gives |
| --- | --- |
| A list of tasks across every repository, with filters and grouping | an issue search across the organization, with no grouping and no saved view |
| A board by status | project boards with no API. A pull request that added one closed without a merge, per [forgejo#11761](https://codeberg.org/forgejo/forgejo/pulls/11761) *(documented)* |
| A sprint | milestones for each repository, with no view across repositories |
| Time per person and per sprint | tracked time on each issue, with no report |

A person who does not write code feels this gap first. Engineers can keep working in the forge.

**The view layer stays small, or it becomes a tracker.** Tools that sit over forge issues show the risk. ZenHub survived by storing estimates, epics, and its own issue type outside GitHub, per its [help center](https://help.zenhub.com/support/solutions/articles/43000458338-github-vs-native-zenhub-features) *(documented)*. Waffle and GitKraken Boards stored nothing and closed when GitHub Projects caught up, per [the ROS forum](https://discourse.ros.org/t/replacement-for-waffle-io/8355) and [GitKraken](https://help.gitkraken.com/gitkraken-desktop/boards/) *(documented)*. For this repo the second outcome is the safe one: if Forgejo catches up, a project deletes code and loses no data.

**A Forgejo OAuth2 token carries every right of its person.** Forgejo implements no OAuth2 scopes, per its [OAuth2 provider page](https://forgejo.org/docs/latest/user/oauth2-provider/) *(documented)*. So the app must limit itself.

**Forgejo decides who reads time.** A person with write access to the issues of a repository reads every entry in it. Any other person reads only their own entries, per [the tracked time API](https://codeberg.org/forgejo/forgejo/src/branch/forgejo/routers/api/v1/repo/issue_tracked_time.go) *(documented)*.

### Decision drivers

1. **No second store.** Every task, label, milestone, and time entry stays in the forge, per principle 5 of [ADR-0000](0000-foundations.md).
2. **No new credential and no new permission model.** A person signs in with the forge account, and the forge decides what they see.
3. **A person who does not write code does the whole job.** They find their work, plan it, move it, and log time.
4. **Small enough for one engineer to keep.** No database, no queue, no cache, and no background job.
5. **Off until a project asks.** It adds no operational surface to a project that does not use it, per principle 2.

### Considered options

| Option | 1 No second store | 2 No new credential | 3 Usable without git | 4 Small | Verdict |
| --- | --- | --- | --- | --- | --- |
| The forge alone | yes | yes | in part. No board, no report, no view across repositories | yes | The default. Desk does not replace it, and a project that is content with it never turns desk on |
| A tracker beside the forge | no | depends on the tool | yes | no | Rejected by [ADR-0115](0115-work-tracking.md) |
| A view layer with its own store for estimates, epics, and views | no | yes | yes | no | Rejected on driver 1. The store is what turns a view into a tracker |
| **Desk: a stateless app over the forge's API** | yes | yes | yes | yes | **Chosen** |

### Decision

Desk is a Next.js app in `apps/desk/`, on the stack of [ADR-0400](0400-frontend.md) and the runtime of [ADR-0110](0110-language-and-runtime.md). Its behaviour is in `apps/desk/requirements.md`, per [ADR-0602](0602-behaviour-requirements.md).

| Concern | Decision |
| --- | --- |
| What it shows | Me, with the tasks and the time of the signed-in person, a table, a board, sprints, and a time report. New work waits in the table under `status/triage`, so desk has no separate triage view. Nothing else |
| Data | the Forgejo API, as the signed-in person. Desk calls only the API paths on its allow-list |
| Sign-in | the forge account, through the OAuth2 provider of Forgejo, with PKCE. Desk has no account of its own |
| State | one sealed session cookie that holds the tokens. No database, cache, or file. No token reaches the browser |
| Fields | the `status/` and `kind/` labels of [ADR-0115](0115-work-tracking.md). Desk adds no field |
| Planning | the assignees and the milestone of an issue. Desk edits only these two fields of an issue, besides its labels, its state, its comments, and its time |
| Text | the Markdown of descriptions and comments, rendered by the forge's own Markdown API. Desk adds no Markdown library |
| History | the issue timeline of the forge, shown as short lines |
| Board columns | the `status/` labels of the organization, in the order of the `DESK_STATUS_ORDER` setting and then by name. Forgejo project boards are not read |
| Sprints | the milestones named `Sprint <year>-W<week>`, per [ADR-0115](0115-work-tracking.md) |
| Time | the tracked time and the stopwatch of Forgejo. A report shows the entries that Forgejo returns to that person. An entry counts in the period and the sprint that hold its date |
| New tasks | issues in the main repository, which the `DESK_TASK_REPO` setting names, per [ADR-0115](0115-work-tracking.md) |
| Saved views | the URL. A view is a link that a person shares or bookmarks |
| Text | English, in one file, like the admin console of [ADR-0401](0401-internal-admin.md) |
| Look | plain CSS in the app. Desk is a team tool, outside the design contract of the product, per [ADR-0400](0400-frontend.md) |
| Origin | `desk.<host>`, the team tier of [ADR-0306](0306-trust-tiers-and-urls.md) |
| Deploy | the shared service chart, from the values file `infra/gitops/services/<env>/values/desk.yaml`. Argo CD deploys desk where that file exists, per [ADR-0201](0201-gitops.md) |
| Secrets | the OAuth2 client and the session key, from a SOPS file, per [ADR-0202](0202-secrets.md) |
| Egress | HTTPS to any address outside the cluster, through the `desk` rule of the network-policies chart, per [ADR-0116](0116-forge-and-pipelines.md) and [ADR-0206](0206-cluster-networking.md). Site DNS can give the forge a private address, and the chart's `egressPublicHTTPS` rule excepts every private range. Desk sends requests only to `FORGE_URL` |

#### Desk is opt-in

Desk is off until a project adds `desk.yaml` to an environment. With no such file, Argo CD deploys no desk, and the code costs nothing to run. A project turns desk on in one environment by the steps in `apps/desk/README.md`, from `apps/desk/values.example.yaml`. It is listed in the Opt-in tier of [`operational-surface.md`](../operational-surface.md).

#### What desk never does

| Request | Answer in the forge |
| --- | --- |
| An estimate or a story point | a label in `.github/labels.extra.yml` |
| An epic | a parent issue with dependencies, or a milestone |
| A custom field | a label in `.github/labels.extra.yml` |
| A workflow rule | a label that a person sets |
| Its own permission or team | a forge team and its units |
| Its own notification | the forge's notifications |
| An approved or locked timesheet | the trigger of [ADR-0115](0115-work-tracking.md) |

### Consequences

#### Positive

- Removing desk deletes code and one values file. No data moves.
- People who do not write code get a board, a table, sprints, and time without a second tracker.
- Forgejo permissions apply unchanged. A person sees in desk what they see in the forge.

#### Negative and Risks

- **Desk is only as fast as the forge's API.** Each page reads the forge at request time. A large organization pays for that in page time.
- **The board uses labels, not Forgejo boards.** A person who moves a card on a Forgejo board does not move it in desk.
- **A token carries the person's full rights.** The allow-list is the only limit on what desk can call. A mistake in it is a security defect, so a test covers it.
- **The `github` mode gets no desk.** GitHub Projects already covers the need there, per [ADR-0115](0115-work-tracking.md).

## Rules

- The task manager of a project is the issues and projects of its forge, per the `forge` mode of [ADR-0117](0117-updates-and-setup-modes.md). No second tracker holds the state of a task, per principle 5 of [ADR-0000](0000-foundations.md).
- A tracker gives no person a new credential. Sign-in goes through an identity that the person already has.
- A task is an issue in the main repository, or in the repository where its change lands. Work with no code change lives in the main repository.
- A request enters through an issue form and follows [ADR-0101](0101-source-control-and-ci.md). The forms and the label set are committed files, per principle 1 of [ADR-0000](0000-foundations.md).
- The planning labels are `kind/feature`, `kind/bug`, `kind/chore`, and `status/triage`, `status/todo`, `status/doing`, `status/review`, `status/blocked`. No other `kind/` or `status/` label exists.
- No label names a team or a priority. The team of a task is the forge team of its assignee.
- `just labels` is the one command that writes labels to the forge, in each forge mode.
- An open issue with no milestone is in the backlog. A closed issue is done.
- Every hour of tracked time sits on the task of the work. No issue stays open to collect time.
- Each sprint has one meeting task with `kind/chore` in that sprint, and every person at a ritual logs their time on it. A project with release milestones has one for each release.
- In the `github` mode, each team plans on one organization project. In the `forgejo` mode, a team plans with the `status/` labels and milestones, and desk does not read Forgejo project boards.
- A pull request closes the issue that it resolves with a closing keyword.
- In the `github` mode, a sprint is the iteration field of the team's project.
- In the `forgejo` mode, a sprint is a two-week milestone named `Sprint <year>-W<week>`, due on its last Sunday, in every repository. `just forge-sprint` starts it.
- `just forge-sprint` only creates the sprint. It moves no issue, closes no sprint, and never refuses.
- An open issue of an ended sprint stays in it until the team decides. The team moves it to the next sprint, sends it back to the backlog, or closes it. A sprint is never extended.
- A repository uses its milestones either as sprints or as releases and dated goals, never both.
- The due date of an issue is set only for a hard deadline from outside the team.
- A security report lives in a private repository that only its handlers can read. A project whose code is public keeps its private tasks in a private repository.
- In the `forgejo` mode, a forge team whose members do not write code has the issues and projects units only, never the code unit.
- A managed tracker in the `forgejo` mode is recorded in principle 3 of [ADR-0000](0000-foundations.md) before it is adopted.
- Time tracking is opt-in. In the `forgejo` mode, time is logged on Forgejo issues, and no second tool holds time.
- A time report sums the forge's entries and stores no time of its own.
- `apps/desk/` reads and writes only through the Forgejo API, as the signed-in person. It has no database, cache, queue, or file store.
- Desk calls only the Forgejo API paths on its allow-list. A test covers each entry. `(CI: test-ts)`
- Desk keeps the forge tokens in a sealed, `HttpOnly` session cookie. No response body carries a token.
- Desk edits an issue's assignees, milestone, labels, and state, and nothing else of the issue. A test covers the fields that it sends. `(CI: test-ts)`
- Desk adds no field, state, team, or permission that the forge does not hold. A need that the forge cannot hold is the trigger of [ADR-0115](0115-work-tracking.md).
- Desk creates an issue only in the repository that `DESK_TASK_REPO` names. A test covers it. `(CI: test-ts)`
- Desk is deployed only where `infra/gitops/services/<env>/values/desk.yaml` exists. A new project has no such file.
- Desk is served on `desk.<host>` with no forward-auth. It signs people in through the forge.
- Desk sends requests only to `FORGE_URL`. Its network policy allows HTTPS outside the cluster and no service in the cluster.
