# AI Core

Provider-independent script orchestration is implemented in `src/`: validated input/output schemas, structured prompts, timing/quality checks, and a single correction attempt. The workflow accepts an injected provider contract and performs no network or database work itself. This phase does not include web research, LangGraph, media generation, or rendering.
