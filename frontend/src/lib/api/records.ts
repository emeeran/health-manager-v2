import { apiRequest } from "../api-client";
import type {
  FilenameMatch,
  HealthRecord,
  RecordCreate,
  RecordListParams,
} from "../types/record";

export function listRecords(
  memberId: string,
  params: RecordListParams = {},
): Promise<HealthRecord[]> {
  const search = new URLSearchParams();
  if (params.record_type) search.set("record_type", params.record_type);
  if (params.limit !== undefined) search.set("limit", String(params.limit));
  if (params.offset !== undefined) search.set("offset", String(params.offset));
  const query = search.toString();
  return apiRequest<HealthRecord[]>(
    `/members/${encodeURIComponent(memberId)}/records${query ? `?${query}` : ""}`,
  );
}

export function createRecord(
  memberId: string,
  input: RecordCreate,
): Promise<HealthRecord> {
  return apiRequest<HealthRecord>(
    `/members/${encodeURIComponent(memberId)}/records`,
    { method: "POST", body: input },
  );
}

export function deleteRecord(
  memberId: string,
  recordId: string,
): Promise<void> {
  return apiRequest<void>(
    `/members/${encodeURIComponent(memberId)}/records/${encodeURIComponent(recordId)}`,
    { method: "DELETE" },
  );
}

export interface BulkDeleteResult {
  deleted: number;
  not_found: string[];
}

/** Soft-delete several records of one member in a single call. */
export function deleteRecords(
  memberId: string,
  recordIds: string[],
): Promise<BulkDeleteResult> {
  return apiRequest<BulkDeleteResult>(
    `/members/${encodeURIComponent(memberId)}/records/delete-many`,
    { method: "POST", body: { record_ids: recordIds } },
  );
}

/**
 * Look up existing records whose attachments share these filenames, so the UI
 * can warn before a likely-duplicate upload.
 */
export function checkFilenames(
  memberId: string,
  filenames: string[],
): Promise<{ matches: FilenameMatch[] }> {
  return apiRequest<{ matches: FilenameMatch[] }>(
    `/members/${encodeURIComponent(memberId)}/records/check-filenames`,
    { method: "POST", body: { filenames } },
  );
}
