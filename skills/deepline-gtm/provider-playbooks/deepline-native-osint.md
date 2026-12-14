# Deepline OSINT

Deepline-managed; no API key or connection needed. Call deepline_native_osint_list_functions first (free) to get the source slugs you can send, what each checks (email or domain) and whether it takes checks now; a slug outside that list is refused. Submit one email (deepline_native_osint_submit_email_check, $0.10) or one company domain (deepline_native_osint_submit_company_check, $0.15) against 1–20 known source slugs, then poll deepline_native_osint_get_email_check_result with both job_id and job_receipt returned by submission. A source answers either for people (email) or for companies (domain), never both; the upstream names misplaced sources in a 400 so you can move them. Each submitted job is charged once, cached answers included; polling is free.

Submission returns immediately. Save job_id, job_receipt, and poll_after. Uncached jobs can wait until the next working day; schedule retrieval after poll_after rather than holding a Play open. Cached jobs still need one poll to retrieve their answers.

Poll with the same workspace and authenticated identity that submitted the job. Keep the job receipt private until retrieval completes. Losing it prevents retrieval. Use only job IDs and receipts returned by your submission.
