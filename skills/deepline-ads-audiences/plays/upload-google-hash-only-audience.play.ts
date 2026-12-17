/** @mermaid
 * flowchart TD
 *   authorized{"User authorized this upload?"} -->|No| stop_upload["Stop before reading the list"]
 *   authorized -->|Yes| consent_check{"Required Google terms and consent confirmed?"}
 *   consent_check -->|No| stop_consent["Stop and request confirmation"]
 *   consent_check -->|Yes| sourceDataset["Read source CSV"] --> valid_hashes{"Do hash-only rows pass validation?"}
 *   valid_hashes -->|No| invalid_hashes["Reject the payload"]
 *   valid_hashes -->|Yes| create_google["Create or validate the Google audience"]
 *   create_google --> google_id{"Did Google return an audience ID?"}
 *   google_id -->|No| missing_google_id["Stop before uploading members"]
 *   google_id -->|Yes| sync_google["Append or validate Google audience hashes"]
 *   sync_google --> status_google["Read Google audience status"] --> result["Return upload outcome"]
 */
import { definePlay } from 'deepline';
import { prepareHashOnlyUploadRows } from './shared/audience-hash';

type HashOnlyRow = {
  email_sha256?: string;
  email?: string;
};

export default definePlay(
  'ads-audience-upload-google-hash-only',
  async (
    ctx,
    input: {
      file: string;
      account_id: string;
      audience_name: string;
      login_account_id?: string;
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
    // @mermaid-node consent_check in:"terms_of_service_accepted,ad_user_data,ad_personalization"
    if (
      terms_of_service_accepted !== true ||
      ad_user_data !== 'GRANTED' ||
      ad_personalization !== 'GRANTED'
    ) {
      // @mermaid-node stop_consent in:"terms_of_service_accepted,ad_user_data,ad_personalization"
      throw new Error(
        'Confirm Google terms and both consent purposes for every person before upload.',
      );
    }
    // @mermaid-node sourceDataset type:"dataset" in:"input.file" out:"sourceDataset"
    const sourceDataset = await ctx.csv<HashOnlyRow>(input.file);
    const sourceRows = (await sourceDataset.materialize()) as HashOnlyRow[];
    const { rows, audit } = prepareHashOnlyUploadRows(sourceRows);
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

    // @mermaid-node create_google in:"input.account_id,input.login_account_id,input.audience_name,input.validate_only" out:"createResult"
    const createResult = await ctx.tools.execute({
      staleAfterSeconds: 0,
      id: 'create_google_audience',
      tool: 'google_ads_audiences_create_audience',
      input: {
        account_id: input.account_id,
        // Only send login_account_id when the caller supplied one; the tool
        // rejects an explicit undefined, and it is only needed for MCC access.
        ...(input.login_account_id
          ? { login_account_id: input.login_account_id }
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
    // @mermaid-node google_id in:"audienceId"
    if (!audienceId) {
      // @mermaid-node missing_google_id
      throw new Error('Google audience create did not return an audience id.');
    }

    // @mermaid-node sync_google in:"input.account_id,input.login_account_id,audienceId,rows.length,input.terms_of_service_accepted,input.ad_user_data,input.ad_personalization,input.validate_only" out:"syncResult"
    const syncResult = await ctx.tools.execute({
      staleAfterSeconds: 0,
      id: 'sync_google_audience_members',
      tool: 'google_ads_audiences_sync_audience_members',
      input: {
        account_id: input.account_id,
        ...(input.login_account_id
          ? { login_account_id: input.login_account_id }
          : {}),
        audience_id: audienceId,
        mode: 'append',
        rows,
        consent: { ad_user_data, ad_personalization },
        encoding: 'HEX',
        validate_only: input.validate_only === true,
        terms_of_service_accepted,
      },
      description: 'Upload hash-only audience members to Google.',
    });

    // @mermaid-node status_google in:"input.account_id,input.login_account_id,audienceId" out:"statusResult"
    const statusResult = await ctx.tools.execute({
      staleAfterSeconds: 0,
      id: 'get_google_audience_status',
      tool: 'google_ads_audiences_get_audience_status',
      input: {
        account_id: input.account_id,
        ...(input.login_account_id
          ? { login_account_id: input.login_account_id }
          : {}),
        audience_id: audienceId,
      },
      description: 'Read back Google audience status after upload.',
    });

    // @mermaid-node result in:"audienceId,createResult,syncResult,statusResult" out:"$output" show:"audience_id,uploaded_rows"
    return {
      audience_id: audienceId,
      uploaded_rows: rows.length,
      audit,
      create_result: createResult,
      sync_result: syncResult,
      status_result: statusResult,
    };
  },
  {
    compatibility: { authoringContract: 'explicit-freshness' },
    description:
      'Create a Google Customer Match audience, upload hash-only rows, and read the resulting status back.',
  },
);
