# Upspring AI

Connect your Upspring API key. These tools query Upspring's external advertising corpus.

Use taxonomy tools for valid filter values, list tools to find IDs, and detail tools for creative context. On ad search, `q` and `group_by` are mutually exclusive. Preserve filters while following `meta.next_cursor`.

Advertiser scale grades estimate spend, traffic and sales in coarse bands; they are not exact figures. Peer matching uses the same band as the anchor, while advertiser-list grade filters set a minimum grade.

Domain lookup can start gathering an advertiser. A request by known advertiser ID can also start collection. Both return immediately with `status`. If it is `pending`, wait the returned `refetch_after` seconds, then read the same domain or advertiser ID again. `ready` means metadata is available, while ad-derived fields can populate later. `unavailable` means no result for now. There is no automatic polling or cancellation tool.
