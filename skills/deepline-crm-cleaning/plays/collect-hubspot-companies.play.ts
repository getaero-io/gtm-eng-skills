/** @mermaid
 * flowchart TD
 *   companies["Build company inventory"] --> manifest_ds["Build inventory manifest"] --> result["Return collect hubspot companies result"]
 */
import { definePlay } from 'deepline';
import { collectCompanies } from './shared/hubspot';
import { recordRows } from './shared/io';

export default definePlay(
  'crm-collect-hubspot-companies',
  async (ctx, input: { expected_portal_id: string; properties?: string[] }) => {
    const inventory = await collectCompanies(ctx, input);
    // @mermaid-node companies type:"dataset" in:"inventory.rows" out:"companies"
    const companies = await ctx
      .dataset('company_inventory', recordRows(inventory.rows, ctx.run.id))
      .run({ key: 'row_id' });
    const manifest = await inventory.manifest();
    // @mermaid-node manifest_ds type:"dataset" in:"manifest" out:"manifest_ds"
    const manifest_ds = await ctx
      .dataset('inventory_manifest', recordRows([manifest], ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node result in:"companies,manifest_ds" out:"$output"
    return {
      companies,
      manifest: manifest_ds,
      crm_mutations: 0,
    };
  },
  {
    description:
      'Read and reconcile a complete HubSpot company inventory from a verified portal.',
    secrets: ['HUBSPOT_API_KEY'],
  },
);
