# Vainu

Connect a customer API key from Vainu Settings, under API Keys. The Vainu contract must include API access and the country database you want to query.

Use `vainu_get_companies` with a Nordic country and one exact business ID, domain, or registered company name. Vainu matches company names without regard to case. If a name or domain returns several rows, use the business ID to narrow your next lookup.

Read each statement's currency code before comparing its local values. Equity and liabilities is the combined value from the balance sheet. Missing values depend on the company's filings and your Vainu data license. Vainu reports whether the current employee count and turnover are estimates when those flags are available.
