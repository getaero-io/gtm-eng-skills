# Storydoc

Connect a customer API key from Storydoc Automations. Use a key scoped to the stories your workflow needs.

Use `storydoc_list_templates` to find a template and `storydoc_get_template_variables` to inspect its case-sensitive variable names and sample personalization data.

`storydoc_create_version` creates a personalized, trackable deck and consumes the customer's Storydoc automation allowance. Supply the template's story ID, an organization sender email, and `data.title` plus your variable values. It returns at least one recipient viewing link and includes the version ID when Storydoc supplies it. Only use values you intend to place in the shared deck. Optional content toggles affect display, and hidden elements remain in page source. If the request may have reached Storydoc before a failure, verify whether the version exists before retrying.
