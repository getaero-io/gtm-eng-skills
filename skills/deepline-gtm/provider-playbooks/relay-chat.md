# Relay

Unverified, docs-derived connector. Relay publishes no response schemas, so every result is the server's JSON returned unchanged. Inspect the first result before relying on any field.

Connect the public HTTPS origin of your own Relay server and a bot token or API key. Use the exact origin on port 443. HTTP, private networks and subpath installations are unsupported. The server URL and token are saved integration credentials; tool inputs cannot change the destination.

Use list_channels to find a channel name. send_channel_message posts as the connected bot or user to that channel; put the raw message JSON in body. Relay does not document that body. Relay channels can be end-to-end encrypted, and a plain REST message may be rejected or unreadable there.

execute_webhook posts through a channel webhook with its ID and token, using content text and optional embeds (title, description, color). Relay documents this as the plain-text path into a channel. The webhook token is a secret that grants posting to that channel and is sent in the tool input, so prefer a webhook created for this purpose.

Both send actions post a visible message. Do not repeat them after an ambiguous response without checking the channel. Server owners set their own limits; the API body limit is 1 MB.

Deepline charges nothing for these actions. Hosting stays with your own Relay server.
