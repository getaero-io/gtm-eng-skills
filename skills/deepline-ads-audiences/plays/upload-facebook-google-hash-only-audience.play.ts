/** @mermaid
 * flowchart TD
 *   authorized{"User authorized this upload?"} -->|No| stop_upload["Stop before reading the list"]
 *   authorized -->|Yes| consent_check{"Required Google terms and consent confirmed?"}
 *   consent_check -->|No| stop_consent["Stop and request confirmation"]
 *   consent_check -->|Yes or Meta only| sourceDataset["Read source CSV"] --> valid_hashes{"Do hash-only rows pass validation?"}
 *   valid_hashes -->|No| invalid_hashes["Reject the payload"]
 *   valid_hashes -->|Yes| any_destination{"Any non-empty destination account?"}
 *   any_destination -->|No| missing_destination["Require a destination account"]
 *   any_destination -->|Yes| google_destination{"Google account argument present?"}
 *   subgraph google_flow["Google Customer Match"]
 *   create_google["Create or validate the Google audience"]
 *   create_google --> google_id{"Did Google return an audience ID?"}
 *   google_id -->|No| missing_google_id["Stop before uploading members"]
 *   google_id -->|Yes| sync_google["Append or validate Google audience hashes"]
 *   sync_google --> status_google["Read Google audience status"]
 *   end
 *   google_destination -->|Yes| create_google
 *   google_destination -->|No| meta_destination{"Meta account argument present?"}
 *   status_google --> meta_destination
 *   meta_destination -->|Yes| meta_id{"Existing Meta audience ID supplied?"}
 *   meta_destination -->|No| result["Return destination outcomes"]
 *   meta_id -->|No| missing_meta_id["Require an existing Meta audience ID"]
 *   meta_id -->|Yes| sync_meta["Replace members in the existing Meta audience"]
 *   sync_meta --> result
 */
import { definePlay } from 'deepline';
import { prepareHashOnlyUploadRows } from './shared/audience-hash';

type HashOnlyRow = {
  email_sha256?: string;
  email?: string;
};

export default definePlay(
  'ads-audience-upload-facebook-google-hash-only',
  async (
    ctx,
    input: {
      file: string;
      audience_name: string;
      google_account_id?: string;
      google_login_account_id?: string;
      meta_ad_account_id?: string;
      meta_audience_id?: string;
      description?: string;
      validate_only?: boolean;
      upload_authorized?: boolean;
      terms_of_service_accepted?: boolean;
      ad_user_data?: 'GRANTED' | 'DENIED';
      ad_personalization?: 'GRANTED' | 'DENIED';
    },
  ) => {
    // @mermaid-node authorized in:"input.upload_authorized"
    if (input.upload_authorized !== true) {
      // @mermaid-node stop_upload in:"input.upload_authorized"
      throw new Error(
        'Ask the user to authorize this list and each destination before upload.',
      );
    }
    const { terms_of_service_accepted, ad_user_data, ad_personalization } =
      input;
    // @mermaid-node consent_check in:"terms_of_service_accepted,ad_user_data,ad_personalization" out:"googleApproval"
    const googleApproval =
      terms_of_service_accepted === true &&
      ad_user_data === 'GRANTED' &&
      ad_personalization === 'GRANTED'
        ? ({
            terms_of_service_accepted,
            consent: { ad_user_data, ad_personalization },
          } as const)
        : undefined;
    if (input.google_account_id !== undefined && !googleApproval) {
      // @mermaid-node stop_consent in:"terms_of_service_accepted,ad_user_data,ad_personalization"
      throw new Error(
        'Confirm Google terms and both consent purposes for every person before upload.',
      );
    }
    // @mermaid-node sourceDataset type:"dataset" in:"input.file" out:"sourceDataset"
    const sourceDataset = await ctx.csv<HashOnlyRow>(input.file);
    const sourceRows = (await sourceDataset.materialize()) as HashOnlyRow[];
    const { rows, audit } = prepareHashOnlyUploadRows(sourceRows);
    // Narrow the optional ids once. Each platform branch only runs when its id
    // is present, but the tool payloads require a string, not string|undefined.
    const googleAccountId = input.google_account_id ?? '';
    const metaAdAccountId = input.meta_ad_account_id ?? '';
    const metaAudienceId = input.meta_audience_id ?? '';

    // @mermaid-node valid_hashes in:"rows.length,audit"
    if (
      rows.length === 0 ||
      audit.malformedHashes > 0 ||
      audit.duplicateHashes > 0 ||
      audit.rawEmailFieldsPresent
    ) {
      // @mermaid-node invalid_hashes in:"audit"
      throw new Error(
        JSON.stringify({
          message: 'Hash-only audience payload did not pass validation.',
          audit,
        }),
      );
    }

    // @mermaid-node any_destination in:"input.google_account_id,input.meta_ad_account_id"
    if (!input.google_account_id && !input.meta_ad_account_id) {
      // @mermaid-node missing_destination
      throw new Error(
        'Provide google_account_id, meta_ad_account_id, or both for upload.',
      );
    }

    // @mermaid-node google_destination in:"input.google_account_id" out:"google"
    const google =
      input.google_account_id !== undefined && googleApproval
        ? await (async () => {
            // @mermaid-node create_google in:"googleAccountId,input.google_login_account_id,input.audience_name,input.validate_only" out:"createResult"
            const createResult = await ctx.tools.execute({
              staleAfterSeconds: 0,
              id: 'create_google_audience',
              tool: 'google_ads_audiences_create_audience',
              input: {
                account_id: googleAccountId,
                ...(input.google_login_account_id
                  ? { login_account_id: input.google_login_account_id }
                  : {}),
                name: input.audience_name,
                membership_life_span_days: 540,
                membership_status: 'OPEN',
                upload_key_types: ['CONTACT_ID'],
                validate_only: input.validate_only === true,
              },
              description: 'Create a Google Customer Match audience.',
            });
            const audienceId = String(
              (createResult as { data?: { audience?: { id?: unknown } } }).data
                ?.audience?.id ?? '',
            );
            // @mermaid-node google_id in:"audienceId" out:""
            if (!audienceId) {
              // @mermaid-node missing_google_id out:""
              throw new Error(
                'Google audience create did not return an audience id.',
              );
            }
            // @mermaid-node sync_google in:"googleAccountId,input.google_login_account_id,audienceId,rows.length,input.terms_of_service_accepted,input.ad_user_data,input.ad_personalization,input.validate_only" out:"syncResult"
            const syncResult = await ctx.tools.execute({
              staleAfterSeconds: 0,
              id: 'sync_google_audience_members',
              tool: 'google_ads_audiences_sync_audience_members',
              input: {
                account_id: googleAccountId,
                ...(input.google_login_account_id
                  ? { login_account_id: input.google_login_account_id }
                  : {}),
                audience_id: audienceId,
                mode: 'append',
                rows,
                consent: googleApproval.consent,
                encoding: 'HEX',
                validate_only: input.validate_only === true,
                terms_of_service_accepted:
                  googleApproval.terms_of_service_accepted,
              },
              description: 'Upload hash-only audience members to Google.',
            });
            // @mermaid-node status_google in:"googleAccountId,input.google_login_account_id,audienceId" out:"statusResult"
            const statusResult = await ctx.tools.execute({
              staleAfterSeconds: 0,
              id: 'get_google_audience_status',
              tool: 'google_ads_audiences_get_audience_status',
              input: {
                account_id: googleAccountId,
                ...(input.google_login_account_id
                  ? { login_account_id: input.google_login_account_id }
                  : {}),
                audience_id: audienceId,
              },
              description: 'Read back Google audience status after upload.',
            });
            return {
              audience_id: audienceId,
              create_result: createResult,
              sync_result: syncResult,
              status_result: statusResult,
            };
          })()
        : null;

    // @mermaid-node meta_destination in:"input.meta_ad_account_id" out:"meta"
    const meta =
      input.meta_ad_account_id !== undefined
        ? await (async () => {
            // @mermaid-node meta_id in:"input.meta_audience_id"
            if (!input.meta_audience_id) {
              // @mermaid-node missing_meta_id
              throw new Error(
                'Meta upload requires meta_audience_id for an existing Custom Audience.',
              );
            }
            // @mermaid-node sync_meta in:"metaAdAccountId,metaAudienceId,rows.length" out:"syncResult"
            const syncResult = await ctx.tools.execute({
              staleAfterSeconds: 0,
              id: 'sync_meta_audience_members',
              tool: 'meta_audiences_sync_audience_members',
              input: {
                ad_account_id: metaAdAccountId,
                audience_id: metaAudienceId,
                mode: 'replace',
                rows,
              },
              description:
                'Upload hash-only audience members to an existing Meta Custom Audience.',
            });
            return {
              audience_id: metaAudienceId,
              sync_result: syncResult,
            };
          })()
        : null;

    // @mermaid-node result in:"google,meta" out:"$output" show:"uploaded_rows,google,meta"
    return {
      uploaded_rows: rows.length,
      audit,
      google,
      meta,
    };
  },
  {
    compatibility: { authoringContract: 'explicit-freshness' },
    description:
      'Upload the same validated hash-only rows to a Google Customer Match audience and an existing Meta Custom Audience.',
  },
);
