# AI Core

Provider-independent script orchestration is implemented in `src/`: validated input/output schemas, structured prompts, timing/quality checks, and a single correction attempt. The workflow accepts an injected provider contract and performs no network or database work itself. This phase does not include web research, LangGraph, media generation, or rendering.

## Visual composition planning (Phase 3A / 3A.1)

The visual planner is provider-independent and returns scene-scoped structured JSON. Schema 1.1 treats `templateConfig` as the source of truth for each registered template's core content and layout. `buildTemplateElements()` compiles those values to positioned and styled elements; model-supplied `elements` are supplemental visuals. Registry tests cover every config property on all 12 built-in templates.

Schema 1.1 includes solid, gradient, texture, pattern, layered, illustrative, and image backgrounds; foreground/midground/background element layers; timed animations with duration, easing, and optional delay; directional camera paths; and explicit unresolved/provider/stored asset references. Scene validation checks bounds, approximate text-fit risk, animation/camera timing, camera direction, diagram connections, template-owned elements, and explicit asset state. Overlap remains allowed for intentional layering. Schema 1.0 compositions remain supported.

These are composition instructions only. There is no animation renderer, image provider, actual stored asset lookup, or media generation in this package.
