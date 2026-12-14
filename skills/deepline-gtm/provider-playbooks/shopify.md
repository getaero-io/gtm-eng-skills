# Shopify customer and order reads

Use a customer-owned Admin API access token and the full HTTPS `myshopify.com` store URL. This connector uses REST Admin API **2026-07** and refuses successful responses that do not confirm that version. It reads customers and orders; it does not change store data.

REST is a legacy API. Eligible custom apps and existing legacy admin-created custom apps can supply their own token. New public apps must use GraphQL and cannot use this connector. New admin-created custom apps have been unavailable since January 2026; existing ones continue. Dev Dashboard custom-app tokens come from the customer's authentication flow. Tokens can expire, and this connector does not refresh them.

Grant `read_customers` and `read_orders` as needed. Customer and order resources require protected customer data access. Public apps require review; custom apps have different access rules, and legacy admin-created apps' access to identifying information depends on the store plan. Shopify can omit or redact fields or deny requests. Do not assume names, addresses, phone numbers or emails are always returned.

Order access normally covers the last 60 days. Older orders require the separately granted `read_all_orders` scope alongside `read_orders`. Store permissions and approved access still apply. A missing or denied record is an upstream error, not a guessed empty result.

List actions expose only the filters shown in their input schemas. Where exposed, `limit` bounds a response and `since_id` requests later IDs. CSV strings select IDs or fields; this connector does not follow Link headers automatically or expose cursor pagination. Search supports Shopify's documented customer query expressions; unsupported search terms can return all customers. Customer count has no exposed date filters. Order count supports `open`, `closed` or `any` status, not `cancelled`.

No Product, Storefront, Ajax, GraphQL, payment, fulfillment, refund or write actions are included. These tools use only your own saved credentials, with no shared platform credential fallback.
