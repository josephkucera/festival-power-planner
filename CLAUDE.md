# Festival Power Planner

Web app for planning the electrical layout of a coffee festival. The user uploads a floor plan
(image or PDF), calibrates the scale by drawing a segment of known length, places sources,
distribution boards and consumers, and draws branches (cables) between them. The app checks that
current on each branch does not exceed its limit and computes the cables needed (lengths, counts).

The tool is a planning aid only. It does not replace an electrical inspection (revize) or a
qualified professional. This must be stated in the README and in the app.

## Stack

TypeScript (strict), React, Vite, react-konva, pdfjs-dist, Vitest, ESLint + Prettier.
No backend: data lives in JSON (export/import) and localStorage.

## Commands

- `npm run dev` – dev server
- `npm run lint` – ESLint + Prettier check
- `npm run typecheck` – tsc
- `npm test` – Vitest
- `npm run format` – Prettier write

## Project structure

- `src/domain/` – pure logic without any UI dependency (model, calculations, validation)
- `src/catalog/` – connectors, breakers, cables, standard lengths (data, not code)
- `src/ui/` – components and canvas
- `src/state/` – application state
- `tests/` – tests of the domain logic

## Rules

- All electrical logic belongs in `src/domain/` and must have tests.
- Units: W, A, V, m. On the canvas: pixels plus a scale (m per px).
- Never hardcode connector parameters; always read them from the catalog.
- Run lint and tests before every commit.
- One task = one branch (`feature/...`), small commits, descriptive messages.
- UI texts in Czech; code and comments in English.

## Domain model

- **Source (přípojka):** voltage, phase count, max current, connector type.
- **Distribution board (rozvaděč):** input connector, list of outputs (socket type, breaker,
  assigned phase).
- **Consumer (spotřebič):** power (W), cos φ, single- or three-phase, plug type.
- **Branch (kabel):** connects an output to an input; has a route (polyline on the floor plan),
  length, cross-section and connectors at both ends.

## Electrical logic

- 1-phase: `I = P / (U · cosφ)`; 3-phase: `I = P / (√3 · U · cosφ)`.
- Sum of currents on a branch is compared with `limit = min(breaker, cable ampacity)`.
- For three-phase boards, check phase balance.
- Supported connectors (in the catalog, editable): CEE 400 V 5-pin 16/32/63 A,
  CEE 230 V 16/32 A, Schuko 230 V 16 A. Approximate maxima: 63 A/400 V ≈ 43 kVA,
  32 A ≈ 22 kVA, 16 A ≈ 11 kVA, 230 V/16 A ≈ 3.7 kW.
- Cable ampacity per cross-section is in the catalog as approximate values (to be verified).
- Optional: voltage drop on long routes.

## Cable lengths

- Standard lengths are in the catalog per voltage class: 230 V: 5, 10 m; 400 V: 10, 25 m
  (independent of the 16/32/63 A rating).
- Required length = route length (px) × scale × (1 + reserve); default reserve 10 %.
  `requiredLength()` applies the reserve; `selectCables()` takes the already required length.
- Selection: 1) the shortest single piece that suffices; 2) otherwise the combination with the
  fewest pieces, then the smallest surplus.
- A single piece always wins, even with a larger surplus.
- If the surplus is large (configurable ratio, default 2×), show an info about the joined
  alternative, not an error.
- Every branch must allow a manual override of the length or combination.
- Joined branches: connectors at the joint must match (type, voltage, current); max piece count
  is configurable (default 3); joined branches are visually distinguished on the floor plan.
- The cable list (BOM) is grouped by cable type, connectors and length; exportable to CSV.

## Stages (each on its own branch)

1. Project setup, lint, tests, GitHub Actions (lint + tests)
2. Domain model, catalog, current calculation, cable selection, with tests
3. Canvas: floor plan upload, scale calibration
4. Placing sources, boards and consumers
5. Drawing branches and computing lengths
6. Validation: overload, phases, visual warnings
7. Cable list, CSV/PDF export, save/load project
8. Catalog editing, undo/redo, UX polish
