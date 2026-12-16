# Tracerfy

Tracerfy finds phones and emails for US people from an address. It runs on Deepline's key, or on the workspace's own Tracerfy key if one is connected.

Use `tracerfy_trace_lookup` first. To find a known person, such as a business owner from a state filing, send `first_name`, `last_name`, their address and `find_owner: false`. It cannot search by company name, so find the officer first. Use a home or mailing address. An office, hotel or registered agent's address usually finds nobody.

Without a name it looks for the property owner. On a commercial address it can return several people linked to the address who do not own it, so check `property_owner`.

A match is not proof. Tracerfy can return, and charge for, someone other than the person you asked for. Compare the returned name with your input before you use a phone.

Use `tracerfy_enhanced_trace_lookup` only when you need past addresses or relatives. It costs three times as much. A relative's phone is not the person's phone.

Add a ZIP code whenever you have one. Without it, a similar address in the same city can match. `tracerfy_address_autocomplete` is free and fixes messy addresses: pass its `street_address`, `city`, `state` and `zip` to a lookup. Check a parcel number the same way, because `tracerfy_parcel_lookup` can return a person for a parcel number that is wrong.

`tracerfy_phone_verify` names the people linked to a phone, which helps confirm a phone from another source.

Every returned phone has `dnc` and `tcpa` flags, and each person has `litigator`. Do not hand over a flagged phone as callable. The extracted `phone` is the top-ranked number whatever its flags, so read the flags too. `tracerfy_dnc_lookup` checks a phone from another source. These flags are not legal advice.

A dropped connection may already have been charged, so Deepline does not resend a lookup.
