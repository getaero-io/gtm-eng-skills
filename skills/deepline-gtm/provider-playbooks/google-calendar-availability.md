# Google Calendar Availability

Personal calls use the connected Google account. A team call selects a named
Google Workspace approval with `connection: 'example.com'` and supplies 1–50
primary work emails from that domain in `calendarIds`. Use
`get_workspace_free_busy` for per-person results and verify known availability
before publishing a Play that books meetings. The legacy `get_free_busy`
tool reads combined intervals for `primary` and shared secondary calendar IDs
ending in `@group.calendar.google.com`. Both take a window of up to 14 days.

A known result with no busy intervals is free. Unknown means access or the
provider check failed; never treat it as free. Teams and email lists are Play
inputs, supplied directly or retrieved from a CRM.

`list_workspace_calendars` uses the named Workspace approval and `userEmail`
to list calendars visible to that account within its Google Workspace. Enable
the separate List calendars scope in the connection first. Read `items` for
calendar names and IDs, and pass `nextPageToken` back as `pageToken` for the
next page. Workspace free/busy checks take primary work emails.

For booking, the admin must also approve Calendar events owned access and
verify it in the connection's Enable booking flow. Use
`book_workspace_meeting` with the same domain connection, `organizerEmail`,
a stable Google event `id`, `attendeeEmails`, title, description, and time
window. The meeting belongs to the organizer's primary calendar; invitations
are sent to attendees. The handler checks the organizer's availability again
and persists the booking identity before dispatch.

Reuse the same event ID and inputs after an uncertain result. The handler
recovers an existing matching event instead of sending another invitation.
`get_workspace_meeting` retrieves a Deepline-created meeting by organizer
email and event ID. Concurrent external calendar edits can still race Google's
separate availability and event-insert APIs.

The older booking tools remain an internal OAuth test flow. Workspace booking
uses the explicit Workspace tools above. This provider remains internally gated.
