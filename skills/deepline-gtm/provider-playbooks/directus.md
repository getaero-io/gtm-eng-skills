# Directus

Connect your own publicly reachable HTTPS Directus project URL and a static access token for a user with the required collection permissions. Use the exact project origin on port 443. HTTP, private networks and installations under a URL subpath are unsupported. Tokens and project URLs are saved integration credentials; tool inputs cannot replace the destination.

Use list_items with a collection, optional filter object, fields array, sorting and pagination. Related item details use relational field paths such as company.name. The same collection endpoint can return a singleton object. get_item reads a collection item by ID. Collection reads expose the metadata visible to your token.

Create and update accept a required body object containing the raw JSON record to send. Put business fields inside body, including fields named collection, id, fields or meta. The outer collection/id select the destination; outer fields selects returned fields. Updating changes only supplied fields. These writes change customer data and should not be repeated after an ambiguous response without checking the item.

Bulk create/update/delete, singleton writes, schema changes, authentication management, files and flows are unavailable. File export is unsupported; omit export and retrieve JSON items instead. No automatic token refresh or background jobs are provided. Instance owners configure their own limits; reduce concurrency if the project throttles requests.

Deepline charges nothing for these actions. Your Directus subscription, hosting and permissions remain with your own project.
