/** @mermaid
 * flowchart TD
 *   records["Read records file"] --> summary_ds["Build audit summary"] --> normalized_ds["Build normalized records"] --> issues_ds["Build issues"] --> candidates_ds["Build duplicate candidates"] --> result["Return audit crm snapshot result"]
 */
import { definePlay } from 'deepline';
import { audit } from './shared/audit';
import { readRecords, recordRows, objectJson } from './shared/io';

export default definePlay(
  'crm-audit-snapshot',
  async (
    ctx,
    input: {
      records_file: string;
      as_of: string;
      company_population_complete?: boolean;
      stale_days?: number;
      source_lag_hours?: number;
      required_fields_json?: string;
    },
  ) => {
    // @mermaid-node records type:"dataset" in:"input.records_file" out:"records_file"
    const records_file = await ctx.csv<{ record_json: string }>(
      input.records_file,
    );
    const records = await readRecords(records_file);
    const result = await audit(records, input.as_of, {
      company_population_complete: input.company_population_complete,
      stale_days: input.stale_days,
      source_lag_hours: input.source_lag_hours,
      required_fields: input.required_fields_json
        ? objectJson(input.required_fields_json, 'required_fields_json')
        : undefined,
    });
    // @mermaid-node summary_ds type:"dataset" in:"result.summary" out:"summary_ds"
    const summary_ds = await ctx
      .dataset('audit_summary', recordRows([result.summary], ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node normalized_ds type:"dataset" in:"result.normalized" out:"normalized_ds"
    const normalized_ds = await ctx
      .dataset('normalized_records', recordRows(result.normalized, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node issues_ds type:"dataset" in:"result.issues" out:"issues_ds"
    const issues_ds = await ctx
      .dataset('issues', recordRows(result.issues, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node candidates_ds type:"dataset" in:"result.candidates" out:"candidates_ds"
    const candidates_ds = await ctx
      .dataset(
        'duplicate_candidates',
        recordRows(result.candidates, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node result in:"records.length,summary_ds,normalized_ds,issues_ds,candidates_ds" out:"$output"
    return {
      record_count: records.length,
      summary: summary_ds,
      normalized: normalized_ds,
      issues: issues_ds,
      candidates: candidates_ds,
      crm_mutations: 0,
    };
  },
  {
    description:
      'Audit observed CRM fields, missing values, staleness, associations and duplicate candidates.',
  },
);
