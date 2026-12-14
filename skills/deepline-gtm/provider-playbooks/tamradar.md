# Deepline Agent Guidance

Use `deepline monitors` to manage monitors. Discover a monitor type such as `deepline_native.company_radar`, `deepline_native.contact_radar`, or `deepline_native.industry_radar` and read its live contract before configuring it.

<!-- skill-tool-compat: deepline_native_get_funding_updates -- Hidden while it is retired (KAR-120); existing exact-ID calls and Plays remain supported, and this guide does not select it for new workflows. -->

**Retiring: `deepline_native_get_funding_updates`.** This standalone funding-rounds feed is hidden from tool search and is being retired. Existing exact-ID calls and Plays keep working: it returns funding-round updates as JSON from one Deepline-managed feed, at a flat $0.10 per call for up to 100 updates, filtered by `since` and paged with `cursor`/`limit`. Do not choose it for new workflows.

Use `deepline monitors preview` where available for a sample. It bills each returned update at the monitor finding price.
