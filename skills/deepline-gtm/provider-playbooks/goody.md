# Goody

Use your own Goody for Business production API key. The key acts as the Goody user who created it: orders it sends are charged to that account and appear on its Track page. Sandbox keys do not work.

Find a gift first. Browse `goody_list_products` with `brand_id`, `category_id`, `country_code`, or `min_price` and `max_price` in cents, then get one with `goody_get_product`. Lists return one page; pass `page` (from 1) and `per_page` (up to 100). Cards come from `goody_list_cards`; a gift `message` needs a `card_id`.

Price before sending. `goody_price_order_batch` takes the same recipients, cart and send_method and charges nothing.

`goody_create_order_batch` sends gifts and charges your Goody payment method (`payment_method_id`, or the account's first one). Choose the send method on purpose:

- `email_and_link`: Goody emails each recipient (email required).
- `link_multiple_custom_list`: no email; read each order's `individual_gift_link` and share it yourself.
- `direct_send`: ships straight to each recipient's `mailing_address`.

Every send needs a unique `customer_reference_id`. Goody rejects a second batch with the same value, so a repeat cannot send twice. A Play may resend a send later after a Goody server error; the reference id is what turns that resend into a rejection instead of a second charge. If the outcome is unclear, list order batches before trying again with a new reference id.

Track with `goody_get_order_batch`, `goody_list_order_batch_orders`, `goody_get_order` or `goody_list_order_activities`. Cancel with `goody_cancel_order` only while an order is `created`, `notified` or `opened`.

Deepline does not bill for these tools.
