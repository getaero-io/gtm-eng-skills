# State machine contract

Use this contract to turn a user-defined workflow into a composable set of Plays: one durable orchestrator plus one child Play for each transformation. The names below describe roles, not required table or field names.

## Transition matrix

Write the matrix before the Play:

| Current state | How state is determined                                        | Input table | Transition Play        | Allowed next states | Output table | Terminal?  |
| ------------- | -------------------------------------------------------------- | ----------- | ---------------------- | ------------------- | ------------ | ---------- |
| `<state>`     | `<explicit field, durable lookup, or user-defined classifier>` | `<table>`   | `<owned/prebuilt/new>` | `<states>`          | `<table>`    | `<yes/no>` |

Infer routine structural details from the request and project conventions, and record those assumptions. Do not invent missing business policy. Ask only when competing interpretations would materially change a state decision, allowed transition, transformation, or terminal outcome.

## Table roles

Each state's input table needs enough information to identify and process one item:

- stable business row key
- current state or the inputs required by the state-decision rule
- payload or a stable reference to it
- received timestamp
- transition idempotency key
- source or prior-transition reference when relevant

Each state's output table needs enough information to audit the transition:

- stable business row key
- reference to the accepted input
- `from_state` and `to_state`
- transformation result
- `completed`, `failed`, `invalid`, or another user-defined status
- typed error or miss reason
- processed timestamp
- Play/workflow version
- transition Play reference and version
- transition idempotency key

One ledger table holds every transition. State output tables can be its partitions. It must have `entity`, `entity_id`, `from_state`, `to_state`, `status` and `processed_at`. A record's current state is the `to_state` of its latest `completed` row, so:

- write a `completed` row when a record is created, from `start` or from the state that produced it
- write failed and invalid attempts with their own status; they never move a record
- give every row a `processed_at` later than the record's previous one: two moves in one transaction share `now()`, so use `clock_timestamp()`
- use only the edges the `engine` declaration lists

When a transition is nonterminal, its output supplies the next state's input. Use the same stable business key and a deterministic handoff key so replay repairs a missing handoff without creating another one.

## Resolve transition Plays

Treat each state transformation as a callable Play, not a helper function hidden inside the engine. Before writing one:

```bash
deepline search "<transition input -> transition outcome>"
deepline describe <owned-or-prebuilt-candidate>
```

Search results include Plays created in the user's workspace as well as prebuilts. Search by the transformation's outcome and input contract, not a guessed name. Prefer an exact owned or prebuilt contract over new code. Record why each candidate fits or fails; a similar title is not enough.

The orchestrator composes the selected Play with `ctx.runPlay`. That boundary accepts scalar child Plays only. A child that uses `ctx.dataset()`, `ctx.csv()`, a Runtime Sheet, an event wait, or an explicit timeout owns a separate lifecycle and cannot be used as an inline transition. When no compatible Play exists, author a scalar transition Play and include it in the engine’s dependency-ordered check and publication plan.

## Maintained source tree

Generate the engine in a durable project directory that follows the repository's source conventions. Keep these artifacts together:

- orchestrator Play
- newly authored child transition Plays
- shared state and transition types
- README describing the contract, local validation, and automatic publication and synthetic-test boundaries
- Mermaid `stateDiagram-v2` source for the complete machine

Do not put these artifacts in an ignored `tmp/` directory. Before handoff, confirm the chosen directory is durable and visible to the project's source-control workflow.

## Orchestrator shape

Keep the state machine visible in code:

```ts
import { definePlay } from 'deepline';
// Pass ctx to the helpers that implement the user's table contract.

type EngineInput = {
  itemKey: string;
  payload: Record<string, unknown>;
  state?: string;
};

type TransitionResult = {
  nextState: string;
  output: Record<string, unknown>;
};

export default definePlay(
  'state-machine',
  async (ctx, input: EngineInput) => {
    const state = await determineState(ctx, input); // implement the user's rule
    let transition: TransitionResult;

    try {
      switch (state) {
        case 'user-defined-state-a':
          transition = await ctx.runPlay<TransitionResult>(
            'transition-from-state-a',
            'user-owned-or-prebuilt-transition-play-a',
            { itemKey: input.itemKey, payload: input.payload },
            { description: 'Apply the user-defined transition from state A.' },
          );
          break;
        case 'user-defined-state-b':
          transition = await ctx.runPlay<TransitionResult>(
            'transition-from-state-b',
            'user-owned-or-prebuilt-transition-play-b',
            { itemKey: input.itemKey, payload: input.payload },
            { description: 'Apply the user-defined transition from state B.' },
          );
          break;
        default:
          throw new UnknownEngineStateError(state);
      }
    } catch (error) {
      await persistTransitionFailure(ctx, input, state, {
        status: isUnknownStateError(error) ? 'invalid' : 'failed',
        error: toTypedTransitionError(error),
      });
      throw error;
    }

    try {
      assertAllowedTransition(state, transition.nextState);
    } catch (error) {
      await persistInvalidTransition(ctx, input, state, transition, {
        error: toTypedTransitionError(error),
      });
      throw error;
    }

    await persistTransitionAndHandoff(ctx, input, state, transition);
    return transition;
  },
  { description: 'Advance one item through the user-defined state machine.' },
);
```

Replace every placeholder with the user's contract. Do not copy the example state names into a real engine.

The example shows dispatch and outcome ordering. Implement the error and persistence helpers for the user's table contract with `ctx.customerDb.query(...)`. Use schema-qualified Customer DB `INSERT ... ON CONFLICT` mutations keyed by the transition idempotency key for state outputs and deterministic handoff keys for next-state inputs. Persist a typed `failed` output when the child Play rejects and a typed `invalid` output when the state or proposed next state is forbidden, without writing a next-state handoff. After a valid child result, write the completed output first, then the next-state input. Replay must repair a missing handoff without duplicating either row. Use Customer DB tables for durable engine state. `ctx.dataset(...)` can expose an optional run-scoped view. Keep Customer DB reads bounded and provider calls or other transformation work inside the transition Play. Call the child through `ctx.runPlay(...)` so retries reuse durable work.

## Advancement choice

Choose one model explicitly:

- **One transition per invocation:** easiest to observe and repair. Choose an explicit supported caller, such as an API/CLI submission, webhook, schedule, or another user-approved dispatch path, to start the next run from the next-state input. Writing an arbitrary Customer DB table does not itself trigger a Play; SQL listeners bind only to supported monitor tool streams.
- **Multiple transitions per invocation:** lower handoff latency, but one run owns more control flow. Persist every state boundary before continuing so a resume does not repeat completed work.

Infer the model from the workflow. When no external event must occur between states, default to multiple transitions through terminal completion. Record the choice and its retry and observability implications. The same state and table contracts apply to both.

## Test matrix

Before publication, prove with static checks and provider-free fixtures:

- every declared state dispatches to the intended transition Play
- every transition reuses a described compatible owned/prebuilt Play or has a checked new transition Play
- every allowed transition writes the correct output and next-state input
- terminal transitions do not enqueue another state
- unknown states and forbidden transitions fail loudly
- transition Play failures retain the input and a typed failure result
- a child result proposing a forbidden next state fails before handoff
- replaying the same transition idempotency key does not duplicate output or handoff rows
- two different business keys remain independent
- the Play passes `deepline plays check <file.play.ts>`

Use synthetic records and provider-free fixtures for the matrix. Test provider-backed edges during the bounded pilot described in the “Publication and pilot verification” section of this skill once the workspace, publication, writes, and budget are authorized.
