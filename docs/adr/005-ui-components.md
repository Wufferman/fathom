# ADR-005: Own Tailwind components; no shadcn/ui or react-hook-form

Status: accepted (2026-12)

The UI kit (`packages/ui`) is a small set of hand-written, accessible Tailwind v4 components (buttons, inputs,
dialogs using `<dialog>`, tabs, tables, badges) plus schema-driven entity forms. shadcn/ui's CLI copy-in workflow and
Radix dependencies added weight for little gain, and entity forms are generated from field definitions, so
react-hook-form was unnecessary; forms use controlled state with server-side Zod validation errors mapped to fields.
