/** @mermaid
 * flowchart TD
 *   recordsFile["Read records file"] --> inventory_ds["Build company inventory"] --> pair_groups_ds["Build company candidate groups"] --> metadata_ds["Build company candidate metadata"] --> identity_judgments_ds["Build company identity judgments"] --> result["Return score crm company candidates result"]
 */
import { definePlay } from 'deepline';
import { COMPANY_MAX_RECORDS } from './shared/company-candidates';
import { score_companies_with_jev } from './shared/identity-evaluation';
import { recordStream, recordRows } from './shared/io';
import type { JsonObject } from './shared/json';

export default definePlay(
  'crm-score-company-candidates',
  async (
    ctx,
    input: {
      records_file: string;
      name_similarity_threshold?: number;
      max_evaluations?: number;
    },
  ) => {
    const records: JsonObject[] = [];
    // @mermaid-node recordsFile type:"dataset" in:"input.records_file" out:"recordsFile"
    const recordsFile = await ctx.csv<{ record_json: string }>(
      input.records_file,
    );
    for await (const record of recordStream(recordsFile)) {
      if (records.length === COMPANY_MAX_RECORDS)
        throw new Error(
          `Company candidate scoring accepts at most ${COMPANY_MAX_RECORDS} records; no rows were silently dropped`,
        );
      records.push(record);
    }
    const result = await score_companies_with_jev(
      ctx,
      records,
      input.name_similarity_threshold,
      input.max_evaluations,
    );
    // @mermaid-node inventory_ds type:"dataset" in:"result.inventory" out:"inventory_ds"
    const inventory_ds = await ctx
      .dataset('company_inventory', recordRows(result.inventory, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node pair_groups_ds type:"dataset" in:"result.pair_groups" out:"pair_groups_ds"
    const pair_groups_ds = await ctx
      .dataset(
        'company_candidate_groups',
        recordRows(result.pair_groups, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node metadata_ds type:"dataset" in:"result.metadata" out:"metadata_ds"
    const metadata_ds = await ctx
      .dataset(
        'company_candidate_metadata',
        recordRows([result.metadata], ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node identity_judgments_ds type:"dataset" in:"result.judgments" out:"identity_judgments_ds"
    const identity_judgments_ds = await ctx
      .dataset(
        'company_identity_judgments',
        recordRows(result.judgments, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node result in:"result.metadata.record_count,result.metadata.pair_space,result.metadata.generated_pair_count,result.metadata.candidate_group_count,result.metadata.unassessed_pair_count,inventory_ds,pair_groups_ds,metadata_ds,identity_judgments_ds" out:"$output"
    return {
      record_count: result.metadata.record_count,
      pair_space: result.metadata.pair_space,
      generated_pair_count: result.metadata.generated_pair_count,
      candidate_group_count: result.metadata.candidate_group_count,
      unassessed_pair_count: result.metadata.unassessed_pair_count,
      inventory: inventory_ds,
      pair_groups: pair_groups_ds,
      metadata: metadata_ds,
      crm_mutations: 0,
      identity_judgments: identity_judgments_ds,
      auto_merge_allowed: false,
    };
  },
  {
    description:
      'Retrieve company review candidates with Jev name-variant judgments and eligible domains. Preserve diagnostic name scores without merging or inferring hierarchy.',
  },
);
