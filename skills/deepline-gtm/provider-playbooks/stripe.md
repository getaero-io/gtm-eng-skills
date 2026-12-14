# Stripe

Connect a Stripe restricted API key with Subscriptions read permission, or your account's secret API key. Retrieve a subscription with its `subscription_exposed_id` (`sub_123`). The result preserves Stripe's subscription status, customer ID, recurring items, metadata, currency amounts and other documented subscription fields. Deepline supplies no shared Stripe credentials and charges nothing for this BYOK action. Stripe's product fees are separate from this connector.

Every request pins `Stripe-Version: 2026-10-28.endive`. Expanded resources and account, host or API-version overrides are unsupported. Documented expandable references return their string IDs (or null where documented). The subscription's inline items and price objects remain objects. Nested item lists can be truncated by Stripe: inspect their `has_more` field. This connector exposes neither a follow-up item-list action nor customer, subscription, payment, refund or other mutations.

References: [Subscription retrieval](https://docs.stripe.com/api/subscriptions/retrieve), [Subscription object](https://docs.stripe.com/api/subscriptions/object), [Expansion semantics](https://docs.stripe.com/expand), [API keys](https://docs.stripe.com/keys), [Versioning](https://docs.stripe.com/api/versioning), [Pricing](https://stripe.com/pricing).
