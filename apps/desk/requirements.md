# desk requirements

- **Prefix:** DSK
- **Data:** the Forgejo API, as the signed-in person, per [ADR-0402](../../docs/adr/0402-desk.md)

What desk must do, per [ADR-0602](../../docs/adr/0602-behaviour-requirements.md). Desk stores no task, label, milestone, or time entry. Each requirement below reads or writes the forge.

## Sign-in and session

| ID | Requirement |
| --- | --- |
| DSK-001 | When a person with no session opens a page, desk sends them to the forge sign-in with a state value and a PKCE challenge. |
| DSK-002 | When the forge returns a code with the right state value, desk exchanges the code, starts a session, and returns the person to their page. |
| DSK-003 | If the state value of a callback does not match the value that desk sent, desk refuses the sign-in and starts no session. |
| DSK-004 | If a return address does not start with one slash, desk returns the person to the home page instead. |
| DSK-005 | The session cookie holds the forge tokens sealed with the session key. A changed cookie, or one from another key, reads as no session. |
| DSK-006 | When the access token ends within one minute, desk renews it with the refresh token before it reads the forge. |
| DSK-007 | If the forge refuses the refresh token, desk ends the session and sends the person to sign in again. |
| DSK-008 | When a person signs out, desk deletes the session cookie. |
| DSK-009 | If a sign-in fails, desk shows which step failed: the state check, the forge's consent, or the code exchange. It logs the step and the error, with no token or code. |

## Calls to the forge

| ID | Requirement |
| --- | --- |
| DSK-010 | If a call to the forge is not on the allow-list, desk refuses it and sends nothing to the forge. |
| DSK-011 | If a path names another organization, or holds `..` or an empty segment, desk refuses the call. |
| DSK-012 | When desk calls the forge, it sends the person's access token and no other credential. |
| DSK-013 | When a list from the forge has more pages, desk reads them up to its limit, and it marks a list that the limit cut. |
| DSK-014 | If the forge does not answer or returns an error, desk shows that the forge is unavailable and shows no older data as current. |

## Fields

| ID | Requirement |
| --- | --- |
| DSK-020 | When a task has a label in a field scope of ADR-0115, desk shows the part after the slash as the value of that field. |
| DSK-021 | If a task has two labels in one scope, desk shows the first by name and marks the field as in conflict. |
| DSK-022 | The task lists of desk hold only issues, and never a pull request. |

## Views

| ID | Requirement |
| --- | --- |
| DSK-030 | When a person opens my work, desk shows the open tasks assigned to them across the organization, ordered by priority and then by due date. |
| DSK-031 | When a person opens triage, desk shows the open tasks with the `status/triage` label, oldest first. |
| DSK-032 | When a person filters the table by field, assignee, milestone, state, or text, desk shows only the matching tasks and their count. |
| DSK-033 | When a person sorts the table by a column, desk orders every matching task by that column, and an empty value sorts last. |
| DSK-034 | When a person groups the table by a field, desk shows one section for each value with its count, and the empty value last. |
| DSK-035 | The URL holds the filters, sort, and grouping of a view, and the same URL opens the same view for anyone. |
| DSK-036 | When a person opens the board, desk shows a column for each `status/` label in the `DESK_STATUS_ORDER` order, then the rest, then no status. |
| DSK-037 | When a person moves a task to another column, that column's label becomes its only `status/` label, and its other labels stay. |
| DSK-038 | When a person closes or reopens a task, desk sets the state of the issue in the forge. |
| DSK-039 | While a task is open and past its due date, desk marks it as overdue in every view. |

## Sprints and roadmap

| ID | Requirement |
| --- | --- |
| DSK-040 | When a milestone is named `Sprint <year>-W<week>`, desk treats it as a sprint from the Monday of that ISO week to the Sunday 13 days later. |
| DSK-041 | When a person opens sprints with no sprint chosen, desk shows the sprint that holds today, else the next sprint, else the last one. |
| DSK-042 | The sprint view shows the tasks by status, the dates, the days left, the share of tasks closed, and the time logged. |
| DSK-043 | When a person opens the roadmap, desk shows each milestone name once at its due date, with its open and closed tasks in every repository. |

## Time

| ID | Requirement |
| --- | --- |
| DSK-050 | When a person starts the timer on a task, desk starts their forge stopwatch on that issue, and the page shows the running timer. |
| DSK-051 | When a person stops the timer, desk stops the forge stopwatch, and the forge records the time. |
| DSK-052 | When a person adds time to a task as hours and minutes, desk adds a tracked time entry of that length to the issue. |
| DSK-053 | If a time entry is not a positive length of at most 24 hours, desk refuses it and keeps the person's input on the screen. |
| DSK-054 | When a person opens my week, desk shows their entries from Monday to Sunday of the chosen week, with a total for each day. |
| DSK-055 | When a person opens the time report for a period, desk sums the entries that the forge returns by person, client, team, and task. |
| DSK-056 | When a person exports the report, desk returns the same entries as CSV, one row for each entry. |
| DSK-057 | The time report counts an entry on a task with no `client/` label as having no client. |

## Tasks

| ID | Requirement |
| --- | --- |
| DSK-060 | When a person creates a task, desk opens an issue in the `work` repository with the title, the description, and the chosen labels. |
| DSK-061 | If a new task has an empty title, desk refuses it and keeps the person's input on the screen. |
| DSK-062 | When a person opens a task, desk shows its description, its comments, its time entries, and a link to the issue in the forge. |
| DSK-063 | When a person adds a comment, the comment appears on the issue under that person's name. |
| DSK-064 | If a write to the forge fails, desk keeps the person's input on the screen and shows the reason. |

## Health

| ID | Requirement |
| --- | --- |
| DSK-070 | The health route answers 200 without a session and without a call to the forge. |
