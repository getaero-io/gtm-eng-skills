/** @mermaid
 * flowchart TD
 *   records["Read records file"] --> candidates["Read candidates file"] --> contexts["Read contexts file"] --> before_after_ds["Build before after"] --> proposed_records_ds["Build proposed records"] --> metrics_ds["Build repair metrics"] --> result["Return plan crm domain repairs result"]
 */
import { definePlay } from 'deepline';
import { plan_records } from './shared/domain-repairs';
import { readRecords, recordRows } from './shared/io';

export default definePlay(
  'crm-plan-domain-repairs',
  async (
    ctx,
    input: {
      records_file: string;
      candidates_file: string;
      contexts_file?: string;
    },
  ) => {
    // @mermaid-node records type:"dataset" in:"input.records_file" out:"records_file"
    const records_file = await ctx.csv<{ record_json: string }>(
      input.records_file,
    );
    const records = await readRecords(records_file);
    // @mermaid-node candidates type:"dataset" in:"input.candidates_file" out:"candidates_file"
    const candidates_file = await ctx.csv<{ record_json: string }>(
      input.candidates_file,
    );
    const candidates = await readRecords(candidates_file);
    // @mermaid-node contexts type:"dataset" in:"input.contexts_file" out:"contexts"
    const contexts = input.contexts_file
      ? await readRecords(
          await ctx.csv<{ record_json: string }>(input.contexts_file),
        )
      : [];
    const result = plan_records(records, candidates, contexts);
    // @mermaid-node before_after_ds type:"dataset" in:"result.before_after" out:"before_after_ds"
    const before_after_ds = await ctx
      .dataset('before_after', recordRows(result.before_after, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node proposed_records_ds type:"dataset" in:"result.proposed_records" out:"proposed_records_ds"
    const proposed_records_ds = await ctx
      .dataset(
        'proposed_records',
        recordRows(result.proposed_records, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node metrics_ds type:"dataset" in:"result.metrics" out:"metrics_ds"
    const metrics_ds = await ctx
      .dataset('repair_metrics', recordRows([result.metrics], ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node result in:"records.length,before_after_ds,proposed_records_ds,metrics_ds" out:"$output"
    return {
      record_count: records.length,
      before_after: before_after_ds,
      proposed_records: proposed_records_ds,
      metrics: metrics_ds,
      crm_mutations: 0,
    };
  },
  {
    description:
      'Propose evidence-supported website replacements and show before and after without changing the CRM.',
  },
);
