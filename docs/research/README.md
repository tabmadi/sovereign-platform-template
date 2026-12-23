# Research

This directory holds dated observations of the outside world: what else exists, what the words mean, and who the product is for. **It is evidence, not law**, per [ADR-0701](../adr/0701-product-design-and-discovery.md).

The whole convention is three rules:

1. **Every file has an `as-of` date and its sources.** Start from [`_template.md`](_template.md). A claim about another product is true on one date, and not after it.
2. **Nothing here binds anything.** A research file cannot be the stated reason for a change. A finding binds only when an ADR cites it. Then the ADR is the law.
3. **Add only what this product needs.** No file here is required. An empty directory is a normal state.

**What the product is to be lives in ADRs, not here.** Who it serves, the problem, the outcome, the scope, the positioning, and the price are product decisions. A project numbers them in the Product block, `17xx`, per [ADR-0701](../adr/0701-product-design-and-discovery.md). Each one cites the research behind it.

**Standards:** the chain from research to decision follows Teresa Torres, *Continuous Discovery Habits*. `1700-product.md` holds the content of a business requirements specification, [ISO/IEC/IEEE 29148](https://www.iso.org/standard/72089.html) clause 9.3. A product ADR uses the same [MADR](https://adr.github.io/madr/) form as every decision. The glossary follows the preferred and deprecated terms of ISO 10241-1.

## Files a product may add

These names exist so that a second author picks the same filename. No file is expected.

| File | Answers |
| --- | --- |
| `landscape.md` | what else exists, and what each product optimises for |
| `terminology.md` | the words this domain uses, as found. The words we adopt go in `docs/reference/glossary.md` |
| `personas.md` | who the product is for, what their job is, and what they use today |
| `market.md` | how other products position themselves, and what they claim |
| `flows.md` | the journeys, in words, before they become screens |
| `surfaces.md` | the screens, who each screen is for, and what each must prove |
| `sources/` | documents from a client, a regulator, or a provider, word for word, each beside its translation |

## Competitor evidence

Screenshots and copy from another product go in `evidence/`. Each item has a line that says where and when it came from. They are the marks of that company, and we keep them for internal research. **Nothing here is reachable from a public surface.** This covers:

- the marketing site
- a deck that leaves the company
- a published artifact
