# Skyvern

Connect your own Skyvern API key before calling these tools. Use `skyvern_run_task` for a prompt-driven browser task or `skyvern_run_agent` for an existing saved agent and its parameters. Both can change the target website.

Launchers return the provider's run response immediately. Pass its `run_id` to `skyvern_get_run` until the status is terminal. `completed` is successful; `failed`, `terminated`, `timed_out`, and `canceled` are terminal failures. `created`, `queued`, `running`, and `paused` are nonterminal. A paused run may require action in Skyvern. The same read returns the final `output`, which may be an object, array, string, or null; empty output alone does not prove no match.

Use `skyvern_cancel_run` to request cancellation, then read the run again to confirm its state. Do not replay a launcher automatically after an ambiguous outcome: browser tasks can submit forms or change third-party data. Provider schedules, phone provisioning, credential management, uploads, and hosted scripts are outside this integration.
