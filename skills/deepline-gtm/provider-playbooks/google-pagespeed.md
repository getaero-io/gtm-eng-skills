# Google PageSpeed

Connect a Google API key from your own Google Cloud project with PageSpeed Insights API enabled. The key and quota belong to your account.

Pass one full public website URL as `url`. The API analyzes desktop by default; use `strategy: "MOBILE"` for mobile. Omit `category` for the performance category, or pass an array such as `["PERFORMANCE", "SEO"]`. Each category is sent as a repeated query parameter.

The response preserves `lighthouseResult` audits and category scores, along with `loadingExperience` and `originLoadingExperience` when Google provides field data. Field data requires sufficient real-user samples. Google plans to discontinue including CrUX field data in this API; this integration does not query the separate CrUX APIs.

This is one synchronous analysis request, with no polling or invented summary fields. Google may return a Lighthouse `runtimeError` within an otherwise successful response. Inspect that report before using its scores. Analyses can take time and consume your project's quota; no automatic quota increase is attempted.
