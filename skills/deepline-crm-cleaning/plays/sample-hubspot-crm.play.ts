/** @mermaid
 * flowchart TD
 *   inventory["Read inventory file"] --> inventory_manifest["Read manifest file"] --> companies_ds["Build sample companies"] --> contacts_ds["Build sample contacts"] --> company_contacts_ds["Build company contacts"] --> contact_companies_ds["Build contact companies"] --> company_hierarchy_ds["Build company hierarchy"] --> hierarchy_labels_ds["Build hierarchy labels"] --> manifest_ds["Build sample manifest"] --> result["Return sample hubspot crm result"]
 */
import { definePlay } from 'deepline';
import { sampleHubspot } from './shared/hubspot';
import { recordStream, readDocument, recordRows } from './shared/io';

export default definePlay(
  'crm-sample-hubspot-crm',
  async (
    ctx,
    input: {
      expected_portal_id: string;
      inventory_file: string;
      manifest_file: string;
      seed: string;
      company_limit?: number;
      contact_limit?: number;
    },
  ) => {
    // @mermaid-node inventory type:"dataset" in:"input.inventory_file" out:"inventory_file"
    const inventory_file = await ctx.csv<{ record_json: string }>(
      input.inventory_file,
    );
    const inventory = recordStream(inventory_file);
    // @mermaid-node inventory_manifest type:"dataset" in:"input.manifest_file" out:"inventory_manifest_file"
    const inventory_manifest_file = await ctx.csv<{ record_json: string }>(
      input.manifest_file,
    );
    const inventory_manifest = await readDocument(inventory_manifest_file);
    const result = await sampleHubspot(ctx, {
      ...input,
      inventory,
      inventory_manifest,
    });
    // @mermaid-node companies_ds type:"dataset" in:"result.companies" out:"companies_ds"
    const companies_ds = await ctx
      .dataset('sample_companies', recordRows(result.companies, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node contacts_ds type:"dataset" in:"result.contacts" out:"contacts_ds"
    const contacts_ds = await ctx
      .dataset('sample_contacts', recordRows(result.contacts, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node company_contacts_ds type:"dataset" in:"result.associations.company_contacts" out:"company_contacts_ds"
    const company_contacts_ds = await ctx
      .dataset(
        'company_contacts',
        recordRows(result.associations.company_contacts, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node contact_companies_ds type:"dataset" in:"result.associations.contact_companies" out:"contact_companies_ds"
    const contact_companies_ds = await ctx
      .dataset(
        'contact_companies',
        recordRows(result.associations.contact_companies, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node company_hierarchy_ds type:"dataset" in:"result.associations.company_hierarchy" out:"company_hierarchy_ds"
    const company_hierarchy_ds = await ctx
      .dataset(
        'company_hierarchy',
        recordRows(result.associations.company_hierarchy, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node hierarchy_labels_ds type:"dataset" in:"result.associations.company_hierarchy_labels.results" out:"hierarchy_labels_ds"
    const hierarchy_labels_ds = await ctx
      .dataset(
        'hierarchy_labels',
        recordRows(
          result.associations.company_hierarchy_labels.results,
          ctx.run.id,
        ),
      )
      .run({ key: 'row_id' });
    // @mermaid-node manifest_ds type:"dataset" in:"result.manifest" out:"manifest_ds"
    const manifest_ds = await ctx
      .dataset('sample_manifest', recordRows([result.manifest], ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node result in:"result.companies.length,result.contacts.length,companies_ds,contacts_ds,company_contacts_ds,contact_companies_ds,company_hierarchy_ds,hierarchy_labels_ds,manifest_ds" out:"$output"
    return {
      company_count: result.companies.length,
      contact_count: result.contacts.length,
      companies: companies_ds,
      contacts: contacts_ds,
      company_contacts: company_contacts_ds,
      contact_companies: contact_companies_ds,
      company_hierarchy: company_hierarchy_ds,
      hierarchy_labels: hierarchy_labels_ds,
      manifest: manifest_ds,
      crm_mutations: 0,
    };
  },
  {
    description:
      'Collect a reproducible HubSpot company cohort with fully paginated associated contacts and portal checks.',
    secrets: ['HUBSPOT_API_KEY'],
  },
);
