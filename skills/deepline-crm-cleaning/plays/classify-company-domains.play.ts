/** @mermaid
 * flowchart TD
 *   records["Read records file"] --> classifications_ds["Build classifications"] --> result["Return classify company domains result"]
 */
import { definePlay } from 'deepline';
import { classify_company_url } from './shared/domain-policy';
import { readRecords, recordRows } from './shared/io';

export default definePlay(
  'crm-classify-company-domains',
  async (ctx, input: { records_file: string }) => {
    // @mermaid-node records type:"dataset" in:"input.records_file" out:"records_file"
    const records_file = await ctx.csv<{ record_json: string }>(
      input.records_file,
    );
    const records = await readRecords(records_file);
    const results = records.map((row) => ({
      ...row,
      classification: classify_company_url(row.url, row.context),
    }));
    // @mermaid-node classifications_ds type:"dataset" in:"results" out:"classifications_ds"
    const classifications_ds = await ctx
      .dataset('classifications', recordRows(results, ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node result in:"records.length,classifications_ds" out:"$output"
    return {
      record_count: records.length,
      classifications: classifications_ds,
      crm_mutations: 0,
    };
  },
  {
    description:
      'Classify company URLs and separate official-domain candidates from social, map, directory and service URLs.',
  },
);
