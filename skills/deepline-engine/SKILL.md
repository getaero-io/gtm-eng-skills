---
name: deepline-engine
description: 'Build a Deepline Play as a durable state machine over Customer DB tables, with optional publication and a bounded synthetic pilot. Invoke this skill explicitly when the user asks to build an engine.'
disable-model-invocation: true
---

# Deepline Engine

## Quick Start

```bash
npm install -g deepline
deepline -h
```

## CLI resolution

Run `deepline` when it is available. If the shell reports that command is missing, use `<workspace-root>/.deepline/runtime/bin/deepline` (or the npm-created `.cmd` shim on Windows). If neither exists, follow `https://code.deepline.com/INSTALL.md` to set up Deepline.

Build an engine from the state machine the user defines. When the user already has an engine that does not declare its machine, follow [convert an existing engine](references/convert-existing-engine.md) instead of the workflow below.

An engine is an orchestrator Deepline Play that accepts an input, determines its state, calls the transition Play for that state, and produces a new state. The durable data plane lives in Customer DB: every state has an input table and an output table. The output of one transition can become the input to the next state.

The user owns the states, transition rules, transformations, and terminal behavior. This skill owns the reusable structure for turning those decisions into a replay-safe Play. Infer routine names, schemas, advancement behavior, and implementation details from the request and repository conventions. Ask only when missing information would force the engine to invent substantive business policy or create an unsafe side effect. Do not import an outbound workflow, GTM recipes, provider choices, or domain-specific policy unless the user asks for them.

## Core model

For each state, define:

| Part            | Meaning                                                                             |
| --------------- | ----------------------------------------------------------------------------------- |
| Input table     | Rows waiting to be handled in this state                                            |
| State decision  | The user-defined rule that establishes the row's current state                      |
| Transition Play | The child Play that performs the transformation for this state                      |
| Output table    | The input, result, transition status, and next state                                |
| Next input      | The row admitted to the next state's input table, unless the transition is terminal |

Keep the state decision explicit. Inferring state from incidental fields creates transitions the user did not define and makes replay behavior hard to explain.

## Workflow

1. **Capture the state machine.** Extract the states, initial state, terminal states, allowed transitions, state-decision rules, and transformation for each state from the request and available project context. Resolve routine omissions with explicit, reported assumptions. Ask only when competing interpretations would materially change business behavior.
2. **Define row identity.** Choose the stable business key and a transition idempotency key. A retry must address the same row and transition instead of creating a second result.
3. **Define the tables.** Give every state an input table and an output table in Customer DB. Infer clear names and domain columns from the state machine and repository conventions. Record the structural fields needed to connect an input, its result, and the next state.
4. **Choose a durable source directory.** Generate the engine under a maintained project directory inferred from repository conventions. Keep the orchestrator at the engine directory's top level and new child Plays in descriptive subfolders, alongside shared types, README, and Mermaid diagram as project source. Do not use an ignored `tmp/` scaffold; temporary paths hide work from version control and make the engine disposable.
5. **Resolve every transition Play before authoring one.** Search callable Plays visible to the user's workspace with `deepline search "<transition input -> transition outcome>"`. Inspect owned and prebuilt candidates with `deepline describe <name>`. Reuse an exact contract match; names are only hints, so verify input, output, and inline-composition compatibility. If no candidate fits, author one new Play for that transition instead of embedding its transformation in the orchestrator.
6. **Author the orchestrator Play.** In a `.play.ts` file, import `definePlay` from `deepline` and default-export `definePlay(name, async (ctx, input: EngineInput) => { ... }, options)`. Determine the state, select the matching transition Play, and call it through `ctx.runPlay(...)` with a stable key. The orchestrator owns state routing and Customer DB persistence. Transition Plays own transformations. Declare the machine in its options as `engine: { ledger: 'storage.<engine>_outputs', states: [{ id, label, entity, terminal }], edges: [{ from, to, label, play }], records: { <entity>: 'storage.<table>' } }`, with `from: 'start'` where records enter. Name on each edge the transition `play` that makes the move, and in `records` each entity's own table, whose `id` is the ledger's `entity_id`; the engine's page links and lists from them. Keep that one declaration in a shared `const` and have the runtime transition guard read the same `const`, so the drawn machine and the enforced one cannot differ. Create the ledger table before checking: check and publish refuse an incomplete machine or a ledger missing a required column.
7. **Persist the transition.** Materialize the accepted input, the child Play result, `from_state`, `to_state`, status, error or miss information, timestamps, workflow version, transition Play identity/version, and idempotency key. If the transition continues, write the next state's input idempotently. Write one `completed` ledger row for every arrival in a state, including a record's creation; the engine's page counts records from these rows alone.
8. **Choose the advancement model.** Infer one transition per invocation or multiple transitions per invocation from the workflow. Default to multiple transitions through terminal completion when no external event must occur between states. Record the choice and its retry and observability implications instead of pausing for confirmation.
9. **Validate every edge.** Run provider-free checks for every child and the orchestrator. Use the [state-machine contract](references/state-machine-contract.md) for the test matrix.
10. **Publish when authorized.** Confirm the target workspace and the publication scope from the user’s instructions. Follow the dependency order below, then verify the resulting live versions and folder layout.
11. **Run an authorized pilot.** Use an approved test workspace or isolated test tables in the approved workspace. Run one representative synthetic record, expand only for useful branch coverage, and replay one completed record within the approved budget.

## Organize Plays for UI navigation

Put the orchestrator in an engine folder and newly authored sub-plays in descriptive subfolders beneath it. For example, keep the orchestrator at `team/<engine>` and transition Plays at `team/<engine>/Transitions/<state>`. Group helpers under `team/<engine>/Helpers` when needed. This keeps the engine's entry point easy to find and lets users browse its supporting Plays by purpose.

Local source subfolders do not set the UI location. After publication, set each Play's `path` setting with the CLI, then read it back:

```bash
deepline plays settings set --play <orchestrator-name> --name path --value "team/<engine>"
deepline plays settings set --play <transition-name> --name path --value "team/<engine>/Transitions/<state>"
deepline plays settings get --play <orchestrator-name> --name path
deepline plays settings get --play <transition-name> --name path
```

The orchestrator is already marked as the engine: publishing its `engine` declaration does that. Read the machine and its live counts back, and mark newly authored shared helpers as utilities. Leave transition Plays unmarked: the orchestrator's calls identify them.

```bash
deepline plays engine <orchestrator-name>
deepline plays settings set --play <helper-name> --name type --value utility
deepline plays list --type engine
```

Choose folder names from the user's engine and state names, following existing workspace conventions. Use `deepline plays settings describe --name path` and `deepline plays settings set --help` to confirm the current path contract. Keep stable Play names and `ctx.runPlay` references; folders organize navigation without renaming callable identities. Leave reused workspace and prebuilt Plays in their existing locations, since moving a shared dependency would disrupt other workflows.

## Invariants

- Keep the engine as an orchestrator Play and every transformation as a transition Play. A switch statement full of embedded business transformations hides reusable work and is not the engine architecture.
- Keep generated engine artifacts in a durable, maintained project directory. The orchestrator, child Plays, types, README, and Mermaid diagram are source, not an ignored `tmp/` scaffold.
- Search the user's callable Plays and Deepline prebuilts before creating a transition Play. Reimplementing an existing contract creates duplicate behavior that will drift.
- Accept a reused Play only when its described input/output contract and composition shape fit the transition. A child that owns `ctx.dataset()`, `ctx.csv()`, event waits, or another lifecycle boundary cannot be composed with `ctx.runPlay`; create or adapt a scalar transition Play instead.
- Let the user's state machine drive the implementation. Do not ship a canned business workflow under generic names.
- Give each state distinct input and output table roles. Combine them only when existing project conventions clearly require it and the transition history remains unambiguous; report that assumption.
- Persist engine state with idempotent, schema-qualified Customer DB mutations. `ctx.dataset(...)` creates a run-scoped Runtime Sheet and cannot replace the durable state input and output tables.
- Persist the original input alongside or by stable reference from the output. A result without its input cannot be audited or replayed safely.
- Persist a typed failed or invalid output before rethrowing a child failure, unknown state, or forbidden child result. Failure outcomes use the same transition idempotency key and never create a next-state handoff.
- Make state transitions idempotent. A retry may repair an incomplete handoff, but it must not duplicate a completed output or next-state input.
- Treat unknown states and forbidden transitions as loud failures. Falling through to a default process silently corrupts the machine.
- Use Customer DB for workflow rows and state-transition history. Use workspace connections and secrets for credentials.
- Use stable Play names, dataset names, row keys, step ids, and tool ids. Renaming durable identities can make completed work look new.

## Publication and pilot verification

A build request covers source and provider-free validation. Confirm the target workspace and what the user has authorized before creating tables, publishing the orchestrator and any new transition Plays, or setting their folder paths. Before running a pilot, confirm authorization for the workspace, synthetic inputs, permitted writes, and maximum total Deepline spend. Use authorization already provided in the request. If it is missing, complete the local work and present the proposed publication and pilot together. Run `deepline auth status` before publishing or running to verify that the selected workspace matches the authorization.

1. For paid Plays, check current pricing and the workspace’s funded balance. Set a literal `billing.maxUsdPerRun` on the orchestrator and on every newly authored provider-backed child before checking or publishing. A child is independently callable, so cap it at or below the orchestrator limit.
2. Plan one to three synthetic records and one replay attempt. Disclose the maximum as `(pilot runs + one replay attempt) × billing.maxUsdPerRun` because each top-level run has its own cap. If funding or costs cannot be verified, report the blocker before dispatching any paid run. For a provider-free engine, use the same synthetic test plan with zero expected provider spend.
3. Check and publish authorized new children in dependency order. Check and publish the orchestrator against their live contracts. Stop on a failed check or publication and report which changes succeeded.
4. Verify each live version and cap with `deepline plays get <name>`. If the CLI omits the cap, inspect `deepline plays get <name> --source --live`. Reconcile the live version with the publication result and `deepline plays versions --name <name>`.
5. Run the selected synthetic records with `deepline run <orchestrator-name> --input '{...}'`. Preserve run IDs and receipt costs. Stop if a run fails, returns an unexpected result, or exceeds the authorized scope.
6. Replay one completed record with the same command and idempotency key, without `--fresh`. Verify that no duplicate charge, output, or handoff was created. Compare its persisted state, output, and actual spend with the pilot plan.

Keep the pilot isolated from live rows and destinations. Treat trigger installation, external writes outside the authorized test scope, real data, and scaling as separate user decisions. Before scaling, present observed spend, the proposed run scope, and any new caps for approval.

## Deliverable

Return:

- the resolved state and transition table, including inferred assumptions
- a Mermaid `stateDiagram-v2` diagram showing the complete state machine, including initial, terminal, and unresolved transitions
- the input/output table contract for every state
- the transition-Play reuse inventory, including owned and prebuilt candidates considered
- the maintained project source directory and source tree
- the implemented orchestrator `.play.ts` file and any newly required transition `.play.ts` files
- shared type source, a project README, and the Mermaid diagram as a maintained project file
- the state-decision and `ctx.runPlay` dispatch logic
- the idempotency and replay strategy
- the checks run and their actual results
- pilot inputs and outputs, run IDs, observed Deepline spend, published caps, aggregate bound, and replay result when a pilot ran
- unresolved decisions or actions still requiring approval

Include a trace or its location so the user can inspect state decisions, child Play calls, persistence, handoffs, replay, and charges. Redact credentials and unrelated records from any trace excerpt. Surface any failure or discrepancy in the summary.
