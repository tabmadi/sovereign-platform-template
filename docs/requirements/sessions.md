# Session requirements

- **Prefix:** SES
- **Proven by:** the browser acceptance suite in `test/e2e/platform/`, per [ADR-0601](../adr/0601-testing-strategy.md)

How a session of a person ends, per [ADR-0304](../adr/0304-identity-and-authorization.md) and [ADR-0602](../adr/0602-behaviour-requirements.md).

| ID | Requirement |
| --- | --- |
| SES-001 | When a signed-in person chooses Sign out, the platform ends the session, and a page that needs a session asks for sign-in again. |
| SES-002 | When a person changes their password, the platform ends every other session of that person. |
| SES-003 | When a signed-in person opens the sessions page, the platform lists their other sessions, and ends one or all of them on request. |
