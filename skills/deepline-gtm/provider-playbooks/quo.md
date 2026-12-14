Use the API key created in your Quo (formerly OpenPhone) workspace settings. Quo charges SMS credits to that workspace.

- Create a contact with `quo_create_contact`. Send `defaultFields.firstName` and any available company, email or phone details.
- Find a sender with `quo_list_phone_numbers`. Use its ID or E.164 number as `from`.
- Send an SMS with `quo_send_message`. Provide the text and explicit opted-in E.164 recipients. Quo requires US carrier registration for US messaging. The call sends a real SMS and Quo charges per segment.
- Use `quo_get_message` with the returned message ID to check delivery. A 202 send response means accepted. Check Quo before repeating a write whose outcome is uncertain.
