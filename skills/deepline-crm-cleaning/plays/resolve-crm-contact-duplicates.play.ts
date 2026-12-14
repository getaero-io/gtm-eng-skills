/** @mermaid
 * flowchart TD
 *   records["Read records file"] --> record_inventory_ds["Build record inventory"] --> pairs_ds["Build pairs"] --> clusters_ds["Build clusters"] --> metadata_ds["Build duplicate metadata"] --> result["Return resolve crm contact duplicates result"]
 */
import { definePlay } from 'deepline';
import { resolve_contacts_with_jev } from './shared/identity-evaluation';
import { readRecords, recordRows, objectJson } from './shared/io';

export default definePlay(
  'crm-resolve-contact-duplicates',
  async (
    ctx,
    input: {
      records_file: string;
      policy_json?: string;
      max_evaluations?: number;
    },
  ) => {
    // @mermaid-node records type:"dataset" in:"input.records_file" out:"records_file"
    const records_file = await ctx.csv<{ record_json: string }>(
      input.records_file,
    );
    const records = await readRecords(records_file);
    const result = await resolve_contacts_with_jev(
      ctx,
      records,
      input.policy_json
        ? objectJson(input.policy_json, 'policy_json')
        : undefined,
      input.max_evaluations,
    );
    const { pairs, pair_count, clusters, record_ids, ...metadata } = result;
    // @mermaid-node record_inventory_ds type:"dataset" in:"" out:"record_inventory_ds"
    const record_inventory_ds = await ctx
      .dataset(
        'record_inventory',
        recordRows(
          record_ids.map((record_id: string) => ({ record_id })),
          ctx.run.id,
        ),
      )
      .run({ key: 'row_id' });
    // @mermaid-node pairs_ds type:"dataset" in:"" out:"pairs_ds"
    const pairs_ds = await ctx
      .dataset('pairs', recordRows(pairs, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node clusters_ds type:"dataset" in:"" out:"clusters_ds"
    const clusters_ds = await ctx
      .dataset(
        'clusters',
        recordRows(
          clusters.map((ids: string[], index: number) => ({
            cluster_id: String(index),
            record_ids: ids,
          })),
          ctx.run.id,
        ),
      )
      .run({ key: 'row_id' });
    // @mermaid-node metadata_ds type:"dataset" in:"" out:"metadata_ds"
    const metadata_ds = await ctx
      .dataset('duplicate_metadata', recordRows([metadata], ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node result in:"records.length,record_inventory_ds,pairs_ds,clusters_ds,metadata_ds" out:"$output"
    return {
      record_count: records.length,
      pair_count,
      cluster_count: clusters.length,
      record_inventory: record_inventory_ds,
      pairs: pairs_ds,
      clusters: clusters_ds,
      metadata: metadata_ds,
      crm_mutations: 0,
    };
  },
  {
    description:
      'Use Jev to compare contact identities, including name variants and shared inboxes, and quarantine conflicting groups. Return proposals without CRM mutations.',
  },
);
