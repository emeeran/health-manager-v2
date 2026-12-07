import { apiRequest } from "../api-client";
import type { HouseholdInfo, HouseholdUpdate } from "../types/household";

export function getHousehold(): Promise<HouseholdInfo> {
  return apiRequest<HouseholdInfo>("/household");
}

export function renameHousehold(
  input: HouseholdUpdate,
): Promise<HouseholdInfo> {
  return apiRequest<HouseholdInfo>("/household", {
    method: "PATCH",
    body: input,
  });
}
