# Canva

Connect a current, user-authorized Canva OAuth access token in the Canva credential form. Every action uses your own account; there is no Deepline-managed credential or token refresh. Replace expired or revoked tokens. Your OAuth integration must request the operation's scopes and the user must have access to the design or brand template.

OAuth scopes: design list/get and autofill status need `design:meta:read`; design dataset and export launch/status need `design:content:read`; autofill launch needs `design:content:write`; brand-template list/get need `brandtemplate:meta:read`; brand-template dataset needs `brandtemplate:content:read`. An autofill launcher therefore needs both the write scope and the metadata scope used for polling.

List/get designs and brand templates, then inspect the matching dataset before autofilling. List tools return one page; send the returned `continuation` to retrieve the next page. A design ID, brand template ID and job ID are different identifiers.

Autofill requires an explicit `type`: `create_from_brand_template` uses `brand_template_id`, `create_from_design` copies `design_id`, and `update_design` changes the existing design in place. `data` contains named text, image, video, chart or sheet values matching the dataset. Current Canva docs allow autofill on Canva Pro (including Education and Nonprofits), Teams and Enterprise; actual access and allowances depend on the authorized account.

Autofill and export launch asynchronous jobs. The shared runtime polls the declared status tool for `success` or `failed`; `in_progress` is unfinished. The status response already contains the resulting design or export URLs. The standalone status tools can inspect an existing job ID. A failed job reports the provider error. An interrupted or timed-out request can leave a job running in Canva: inspect its ID rather than blindly submitting another write.

Export needs `design_id` and a typed `format`. Download URLs expire after 24 hours. These tools return URLs and do not transfer binary files. Premium design content and export settings can require an eligible plan or licenses. Do not assume a completed export grants permission to redistribute its content.

The connector does not create OAuth integrations, refresh tokens, upload assets, download files, import designs, publish content or manage folders, comments or account settings.
