# Serpstat traffic

Connect your Serpstat API token from your profile. Your account must have API access.

Use domain traffic with a domains array and the search database `se` (for example `g_us`). Use traffic by country with one domain to retrieve the country-keyed map. These are organic search traffic estimates. They read Serpstat database data and do not crawl the website.

Supply the exact documented JSON-RPC method and an id. Each action validates its method to prevent accidentally invoking another operation. Country traffic is returned as a map; countries with no keywords are omitted.
