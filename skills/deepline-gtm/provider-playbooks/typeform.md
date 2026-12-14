Connect a Typeform personal access token with `responses:read` access to your form in Typeform’s default API region.

- Use `typeform_list_responses` with the form ID to read one page of completed responses.
- Supply `query` to find an exact phrase in answers, hidden fields, or variables. Use `included_response_ids` for specific response IDs.
- To fetch older responses, pass the last item’s `token` as `before` with the same filters. `after` uses the opposite exclusive boundary. Use one cursor direction per request.
- File answers return URLs. This action does not download file contents.
