# Non-Gemini Multi-Model Workflow (GPT-OSS + Claude Opus + Claude Sonnet)

Follow this execution pipeline for every non-trivial task:
1. **EXPLORE (GPT-OSS)**: Scan repository, map relevant files/symbols, and write a concise summary to `.agents/non-gemini-workflow/runtime/context.md`.
2. **PLAN (Opus)**: Read `context.md` and task requirements, then write an actionable blueprint to `.agents/non-gemini-workflow/runtime/plan.md`. Tag tasks as `[SONNET]` or `[GPT-OSS]`.
3. **EXECUTE (Sonnet + GPT-OSS)**:
   - **Sonnet**: Implement core logic, multi-file edits, integrations, and tests.
   - **GPT-OSS**: Generate boilerplate, DTOs/entities/schemas, mocks, formatting/linting, and docs in parallel when independent.
4. **VERIFY & ESCALATE (Sonnet -> Opus)**:
   - **Sonnet** runs build/lint/test commands and fixes errors.
   - **Escalation rule**: If the same build/test/runtime failure persists after **2 fix attempts**, stop and write details to `.agents/non-gemini-workflow/runtime/escalation.md`, then hand off to **Opus** for root-cause debugging.

## Model Boundaries
- **GPT-OSS**: Fast, low-cost/local, atomic tasks (1–3 tool calls). Avoid deep multi-file reasoning or complex debugging.
- **Claude Opus**: Highest reasoning & cross-file synthesis. Use only for architecture/planning, large cross-service refactors, final review, and escalated debugging.
- **Claude Sonnet**: Primary daily builder. Strong tool use, clean code, multi-file edits, and test execution.