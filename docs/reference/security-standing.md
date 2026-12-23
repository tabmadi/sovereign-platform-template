# Security standing

This table shows where the repo stands on each area of security. It has a row for every area, so an area that does not apply says why, and a gap shows here. When the repo adopts more security, it changes the row of that area.

A decision lives in its ADR. This table records the decision and its check, per [ADR-0203](../adr/0203-policy-enforcement.md).

| Column | Holds |
| --- | --- |
| Applies | `yes`, or `no.` and the reason |
| Target | the level that an ADR claims, or `not claimed` |
| Status | `met`, `met with a stated exception`, `gap`, `not checked`, or `does not apply` |
| Evidence | where the area is decided and checked, or `none` |
| Checked | the date of the last check, `continuous` for a check on every change, or `never` |

The first 17 rows are the chapters of [OWASP ASVS 5.0](https://owasp.org/www-project-application-security-verification-standard/). `tabkit check` holds the rows and the values to this shape.

| Area | Applies | Target | Status | Evidence | Checked |
| --- | --- | --- | --- | --- | --- |
| V1 Encoding and Sanitization | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0303](../adr/0303-api-contracts-and-lifecycle.md), [ADR-0400](../adr/0400-frontend.md) | never |
| V2 Validation and Business Logic | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0303](../adr/0303-api-contracts-and-lifecycle.md) | never |
| V3 Web Frontend Security | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0400](../adr/0400-frontend.md), [ADR-0306](../adr/0306-trust-tiers-and-urls.md) | never |
| V4 API and Web Service | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0303](../adr/0303-api-contracts-and-lifecycle.md), [ADR-0305](../adr/0305-edge-auth-and-traffic-policy.md) | never |
| V5 File Handling | no. No first-party surface takes a file. A project that adds an upload sets this row | not claimed | does not apply | none | never |
| V6 Authentication | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0304](../adr/0304-identity-and-authorization.md) | never |
| V7 Session Management | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0304](../adr/0304-identity-and-authorization.md), [ADR-0306](../adr/0306-trust-tiers-and-urls.md) | never |
| V8 Authorization | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0304](../adr/0304-identity-and-authorization.md) | never |
| V9 Self-contained Tokens | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0304](../adr/0304-identity-and-authorization.md), and [the JWT validation](jwt-validation.md) | never |
| V10 OAuth and OIDC | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0304](../adr/0304-identity-and-authorization.md), [ADR-0306](../adr/0306-trust-tiers-and-urls.md) | never |
| V11 Cryptography | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0304](../adr/0304-identity-and-authorization.md), [ADR-0202](../adr/0202-secrets.md) | never |
| V12 Secure Communication | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0206](../adr/0206-cluster-networking.md), [ADR-0205](../adr/0205-environment-parity.md) | never |
| V13 Configuration | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0202](../adr/0202-secrets.md), [ADR-0201](../adr/0201-gitops.md) | never |
| V14 Data Protection | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0300](../adr/0300-data.md#data-lifecycle-and-privacy) | never |
| V15 Secure Coding and Architecture | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0113](../adr/0113-supply-chain-security.md), [ADR-0110](../adr/0110-language-and-runtime.md) | never |
| V16 Security Logging and Error Handling | yes | ASVS 5.0 L2, per [ADR-0304](../adr/0304-identity-and-authorization.md) | not checked | [ADR-0303](../adr/0303-api-contracts-and-lifecycle.md), [ADR-0500](../adr/0500-observability.md) | never |
| V17 WebRTC | no. The platform has no WebRTC | not claimed | does not apply | none | never |
| Supply chain | yes | scanned and signed images with an SBOM and SLSA provenance, per [ADR-0113](../adr/0113-supply-chain-security.md) | met | the required `scan` check, `ci-sign` in CI, and the Kyverno signature and attestation checks at admission | continuous |
| Repository secrets | yes | the rules of [ADR-0202](../adr/0202-secrets.md) | met with a stated exception | `lint-secrets` in CI. The scan can miss a secret in an unknown format, per ADR-0202 | continuous |
| Platform and runtime hardening | yes | the `restricted` Pod Security Standards, per [ADR-0200](../adr/0200-cluster-topology.md) | met with a stated exception | Pod Security Admission on every namespace. A namespace at a lower level records its reason in its manifest | continuous |
| Threat model | yes | not claimed | not checked | [the threat model](threat-model.md) | never |
| Detection and response | yes | not claimed | not checked | [ADR-0500](../adr/0500-observability.md), and [the incident guide](../guide/incident-management.md) | never |
| Agent actions outside the repo | no. The repo runs no agent of its own | not claimed | does not apply | none | never |
| Outside assessment | yes | not claimed | not checked | [the per-instance hardening](per-instance-hardening.md) | never |
