# Convert an existing engine

Use this when a workspace already runs a state machine Play that predates the `engine` declaration. The result is the same Play, republished with its machine declared, so its page and `deepline plays engine` show live counts. The type cannot be set by hand: publishing the declaration sets it.

## 1. Find it

List the workspace's Plays and look for one that calls several others and writes to a table with a next state and a status:

```bash
deepline plays list --json
deepline plays get <name> --source --live
```

When it records its moves in a table, this shows the machine read from that history:

```bash
deepline plays engine <name> --infer
```

It is a starting point only. It leaves out moves nobody has made yet and any state change that wrote no row, so do not copy it as the declaration.

Treat a match as a candidate. Confirm with the user that it is an engine and which Play is its orchestrator before changing anything. Work from the live source: a local copy may be older.

## 2. List every move from the code

Read every statement that writes the state, in every Play that writes it, not only the orchestrator. Manual controls, imports and webhooks move records too. A diagram or README is a starting point and is often incomplete: compare it with the code and report each difference.

Then find where the engine reads a record's current state. Some engines work it out from several tables (a hold list, a scores table, a contacts table) and use the output table only as a log. The page reads the ledger alone, so in such an engine every write to any of those tables is a move and needs a ledger row. List each table with the state it implies, in the order the code checks them, and every Play that inserts into, updates or deletes from it. Sweeps and forced runs are easy to miss.

Declare what the code does. A state is `terminal` only when no Play can move a record out of it. Give each edge a label of two or three words, and reuse the same label for moves with the same cause so the page can draw it once.

## 3. Make the output table a ledger

The ledger needs `entity`, `entity_id`, `from_state`, `to_state`, `status` and `processed_at`. When the table has these values under other names, add the missing names as columns that Postgres fills in. The running Plays keep writing as before:

```sql
ALTER TABLE storage.<engine>_outputs
  ADD COLUMN IF NOT EXISTS entity text NOT NULL DEFAULT '<entity>',
  ADD COLUMN IF NOT EXISTS entity_id text GENERATED ALWAYS AS (<record_id>) STORED,
  ADD COLUMN IF NOT EXISTS from_state text GENERATED ALWAYS AS (state) STORED;
```

This rewrites the table and blocks its readers and writers while it runs, so check the row count first and pick a quiet time for a large one. Do not rename columns that running Plays use. Customer DB does not accept `CREATE VIEW`, so an engine with a separate table per state needs its Plays to write one shared ledger as well.

If `processed_at` defaults to `now()`, change the default to `clock_timestamp()`.

Then check the table's unique keys. A key made only of the record and the move, such as `<record_id>:<from>-><to>`, keeps one row per move forever: when a record makes the same move again, the insert is skipped or updates nothing, and its latest row stays an old one. Look for this wherever the states form a loop, such as a retry after a cooldown. Add the run id or the record's version to the key, so a second visit gets its own row and a retry of the same run still adds nothing. Change the key in every Play that writes it, and check first that no Play looks up rows by the old key.

## 4. Record every arrival

Counts come from the ledger alone, so each write of the state needs a `completed` row in the same statement. These are the ones most often missing:

- a record's creation, from `start`
- an import or upsert that changes the state of an existing record
- a write to another table that implies a state, such as adding a hold or deleting one to requeue a record
- an error path that parks a record: keep the `failed` row for the attempt and add a `completed` row for the arrival

A row whose `from_state` and `to_state` are equal is not a move. Leave it.

Then backfill the history once, after the changed Plays are live: a `start` row for each record, and one catch-up row for each record whose latest `to_state` is not its current state. Give the rows deterministic ids and mark them as backfilled in their result, so a rerun adds nothing and nobody mistakes them for observed moves.

## 5. Prove it

`deepline plays check` finds a missing column, an unlisted state or an unreachable one. It cannot find missing history. Before publishing, run each path against test tables and confirm that every record's latest `to_state` is its current state. Include one record that goes round a loop twice. After the backfill, compare:

```bash
deepline plays engine <orchestrator-name>
deepline db query --sql "SELECT state, count(*) FROM storage.<engine>_records GROUP BY 1"
```

When the engine works out state from several tables, write the second query with the same tables in the same order as its code.

The two must agree for every state. Compare again after the engine has run for a few days: a backfill hides a missing write until the next record passes through it. A difference means a write that is not recorded; find it instead of running the backfill again. `Undeclared` lines name moves the code makes that the declaration does not list.

Older source can also fail newer diagram checks. Fix the annotations the check names, without changing what the steps do.

## Order and approval

Ask before any change to a live workspace. Apply the table changes first, publish the Plays that write the ledger, then the orchestrator, then run the backfill. The table changes only add, so the earlier versions keep running if you stop part way.
