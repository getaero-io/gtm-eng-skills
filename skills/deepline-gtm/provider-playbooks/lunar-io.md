# Lunar.io

Use a Lunar.io API key with the requested service enabled.

- Use `lunar_io_find_work_email` with `data.linkedin_url`, or with `data.website` and either `data.full_name` or both `data.first_name` and `data.last_name`. Read the email and quality rating under the returned `data` object.
- Use `lunar_io_find_mobile_phone` with a LinkedIn person profile URL or username in `data.linkedin_username`. Read `data.response.phone_number`. A null phone number means no match.
