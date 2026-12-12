# Framework packs

A framework pack is data: JSON or YAML validated by the Zod schema in `@kestrel/framework-packs`, or CSV imported in
the UI. Packs describe a framework's hierarchy of nodes (clauses, sections, controls), tags and optional guidance.

```yaml
urn: urn:kestrel:framework:example:2025
name: Example framework
version: "2025"
publisher: Example body
contentPolicy: structure-only # or paraphrased, full-text
copyright: Structure only. Full text available from the publisher.
license: proprietary
nodes:
  - refId: "5"
    title: Leadership
    kind: clause
    children:
      - { refId: "5.1", title: Leadership and commitment, kind: requirement, tags: [governance] }
```

Bundled packs: ISO/IEC 27001:2022 (clauses 4–10 and Annex A, with ISO/IEC 27002 attribute tags), NIST CSF 2.0,
NIS2 (Article 21 outline), IEC 81001-5-1 (outline) and ISO 13485 shared management processes, plus crosswalks between
them used by the framework mapping module.

CSV import columns: `ref_id, parent_ref, title, kind, tags` (tags separated by `;`). Imported CSV packs are treated as
organisation-provided content.

## Licensing policy (mandatory)

ISO and IEC standards are copyrighted. Bundled ISO/IEC packs contain **only** identifiers, hierarchy and short
paraphrased titles of **at most 8 words**, with `contentPolicy: structure-only` and the copyright notice
"Structure only. Full text available from the publisher (iso.org / iec.ch)."

Licensees can attach their own licensed wording to requirements as **user text** (Frameworks → Import user text, CSV
or XLSX with columns `ref_id, text`). User text lives only in their own database. It must never be committed to this
repository, test fixtures or the demo seed.

`pnpm run lint:packs` (run in CI) fails if a structure-only pack has a title longer than 8 words, guidance or
description text, a missing copyright notice, or if user text appears in repository packs or the demo seed.
