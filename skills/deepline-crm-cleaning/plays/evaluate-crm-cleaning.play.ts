/** @mermaid
 * flowchart TD
 *   predictions["Read predictions"] --> artifacts_supplied{"Artifact file supplied?"}
 *   artifacts_supplied -->|Yes| rows["Read artifact evidence"]
 *   artifacts_supplied -->|No| mode{"Validate receipts only?"}
 *   rows --> mode
 *   mode -->|Yes| validate["Validate receipts"]
 *   mode -->|No| inputs["Read evaluation inputs"] --> labels["Read expected outcomes"] --> evaluate["Compare predictions with expected outcomes"]
 *   validate --> summary_ds["Build evaluation summary"]
 *   evaluate --> summary_ds
 *   summary_ds --> cases_ds["Build evaluation cases"] --> failures_ds["Build evaluation failures"] --> result["Return evaluation datasets"]
 */
import { definePlay } from 'deepline';
import {
  evaluate,
  validate_receipts,
  type ArtifactEvidence,
} from './shared/evaluate';
import { readRecords, recordRows } from './shared/io';
import schema from './schemas/receipt.schema.json';
import { Buffer } from './shared/native';
import type { JsonObject } from './shared/json';

export default definePlay(
  'crm-evaluate-cleaning',
  async (
    ctx,
    input: {
      mode: 'evaluate' | 'validate_receipts';
      predictions_file: string;
      inputs_file?: string;
      labels_file?: string;
      artifacts_file?: string;
    },
  ) => {
    if (!['evaluate', 'validate_receipts'].includes(input.mode))
      throw new Error('Unsupported evaluation mode');
    if (input.mode === 'evaluate' && (!input.inputs_file || !input.labels_file))
      throw new Error('Evaluation requires inputs_file and labels_file');
    if (
      input.mode === 'validate_receipts' &&
      (input.inputs_file || input.labels_file)
    )
      throw new Error(
        'Receipt validation does not accept labels or case inputs',
      );
    // @mermaid-node predictions type:"dataset" in:"input.predictions_file" out:"predictions_file"
    const predictions_file = await ctx.csv<{ record_json: string }>(
      input.predictions_file,
    );
    const predictions = await readRecords(predictions_file);
    let artifacts: ArtifactEvidence | undefined;
    // @mermaid-node artifacts_supplied in:"input.artifacts_file"
    if (input.artifacts_file) {
      artifacts = Object.create(null) as ArtifactEvidence;
      // @mermaid-node rows type:"dataset" in:"input.artifacts_file" out:"rows_file"
      const rows_file = await ctx.csv<{ record_json: string }>(
        input.artifacts_file,
      );
      const rows = await readRecords(rows_file);
      for (const row of rows) {
        if (
          typeof row.ref !== 'string' ||
          typeof row.content_base64 !== 'string' ||
          Object.hasOwn(artifacts, row.ref)
        )
          throw new Error(
            'Artifacts require unique ref and content_base64 strings',
          );
        const bytes = Buffer.from(row.content_base64, 'base64');
        if (bytes.toString('base64') !== row.content_base64)
          throw new Error('Artifact content requires canonical base64');
        artifacts[row.ref] = bytes;
      }
    }
    let report;
    // @mermaid-node mode in:"input.mode"
    if (input.mode === 'validate_receipts') {
      // @mermaid-node validate in:"predictions,artifacts" out:"report"
      report = validate_receipts(predictions, schema, artifacts);
    } else {
      // @mermaid-node inputs type:"dataset" in:"input.inputs_file" out:"inputs_file"
      const inputs_file = await ctx.csv<{ record_json: string }>(
        input.inputs_file!,
      );
      const inputs = await readRecords(inputs_file);
      // @mermaid-node labels type:"dataset" in:"input.labels_file" out:"labels_file"
      const labels_file = await ctx.csv<{ record_json: string }>(
        input.labels_file!,
      );
      const labels = await readRecords(labels_file);
      // @mermaid-node evaluate in:"inputs,labels,predictions,artifacts" out:"report"
      report = evaluate(inputs, labels, predictions, schema, artifacts);
    }
    const { case_results, results, failures, ...summary } = report;
    // @mermaid-node summary_ds type:"dataset" in:"summary" out:"summary_ds"
    const summary_ds = await ctx
      .dataset('evaluation_summary', recordRows([summary], ctx.run.id))
      .run({ key: 'row_id' });
    // @mermaid-node cases_ds type:"dataset" in:"case_results,results" out:"cases_ds"
    const cases_ds = await ctx
      .dataset(
        'evaluation_cases',
        recordRows(case_results ?? results, ctx.run.id),
      )
      .run({ key: 'row_id' });
    // @mermaid-node failures_ds type:"dataset" in:"failures,results" out:"failures_ds"
    const failures_ds = await ctx
      .dataset(
        'evaluation_failures',
        recordRows(
          failures ??
            results.flatMap((result: JsonObject) =>
              result.errors.map((error: JsonObject) => ({
                case_id: result.case_id,
                ...error,
              })),
            ),
          ctx.run.id,
        ),
      )
      .run({ key: 'row_id' });
    // @mermaid-node result in:"report.passed,report.artifact_validation_mode,summary_ds,cases_ds,failures_ds" out:"$output"
    return {
      passed: report.passed,
      artifact_validation_mode: report.artifact_validation_mode,
      summary: summary_ds,
      cases: cases_ds,
      failures: failures_ds,
      live_crm_verified: false,
      crm_mutations: 0,
    };
  },
  {
    description:
      'Grade frozen CRM receipts or validate receipt contracts, retaining failures and missing-prediction coverage.',
  },
);
