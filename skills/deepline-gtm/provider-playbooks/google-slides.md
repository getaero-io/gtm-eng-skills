# Google Slides

Save an OAuth access token from your own Google OAuth app and enable the Slides API in that app's Google Cloud project. Use the presentations scope for create/edit, presentations.readonly for reads, or drive.file for files explicitly authorized to the app. File access still follows the token user's permissions. This connector accepts a pasted token; it does not start Google sign-in, refresh tokens or expand an existing Google Sheets connection. Replace expired tokens manually.

Create Presentation makes a blank deck using title and optional presentationId. Other initial slide content is not supported on create. Use Batch Update Presentation next to create slides/shapes and insert or replace text. Batch updates apply together atomically. Use existing object IDs or assign valid object IDs, and optionally pass writeControl.requiredRevisionId from a recent editable presentation read. Check the result before retrying an ambiguous write; creates, insertions and deletions can be repeated.

Read a presentation to find slide/page and element IDs. Get Page reads one page. Get Page Thumbnail returns dimensions and a temporary requester-authorized image URL; its default lifetime is 30 minutes, and anyone with that URL can access the image as the requesting user. Sharing changes can revoke it. No image download is performed. Thumbnail generation uses Google's expensive-read quota.

Root-level global API controls, partial-response masks, JSONP and token/query overrides are unavailable. Nested batch field masks remain supported. Only the 44 existing batch request kinds in the input schema are exposed; newer comment-write requests are unavailable. This does not copy or share Drive files, upload/export PowerPoint/PDF, or generate slide content with AI.

Deepline charges no credits for these actions. Your Google project quotas and any Google account charges remain yours.
