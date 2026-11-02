# ADR-0002: Structured Visual Composition Plans

- **Status:** Accepted
- **Date:** 2026-11-02
- **Owners:** Project owner

## Context

Phase 3A needs model-guided visual choices while keeping rendering deterministic and safe. Models must not generate executable HTML, CSS, JavaScript, or arbitrary animation code. Plans need to support many subject areas and allow new visual treatments without coupling the planner to Gemini.

## Alternatives considered

- Ask the model for arbitrary web/animation code: flexible, but unsafe, difficult to validate, and difficult to render consistently.
- Hard-code a visual template per topic: predictable, but too narrow for a general-purpose explainer product.
- Ask the model for strict composition JSON referencing a registry of reusable visual templates and supported elements: structured, provider-independent, locally validated, and extensible.

## Decision

Use a versioned strict Zod composition schema and a mutable template/style registry in `packages/ai-core/src/visual/`. The provider-independent planner emits one schema-validated composition per scene. Gemini uses structured JSON output where supported; all provider responses are validated locally. API/worker persistence stores the scene JSON and schema version; animation components and media rendering remain later phases.

## Consequences

- Unsupported templates, element types, fields, animations, and per-template configuration are rejected at the application boundary.
- New categories and templates can be registered centrally without editing planner selection logic.
- Visual continuity and a per-scene rationale are stored with each composition. Consecutive template repetition requires a rationale.
- Composition JSON can evolve by adding a schema version and migration/compatibility handling; no media bytes are stored in the composition table.
