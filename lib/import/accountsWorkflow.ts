import {
  FreightForward,
  ImportAccountsBillingStatus,
  ImportAccountsPaymentStatus,
} from "@/types/freightForward";
import { isImportWorklistJob } from "@/lib/import/linerWorkflow";
import {
  getImportTTypeEntries,
  isImportBoeOutDispatched,
} from "@/lib/import/boeOutWorkflow";

export type ImportAccountsCard =
  | "inProcess"
  | "billingPending"
  | "pendingMail"
  // | "paymentPending" (payment removed from Accounts)
  | "completed";

export function getImportAccountsBillingStatus(
  item: FreightForward
): ImportAccountsBillingStatus {
  return item.importAccountsBillingStatus === "completed"
    ? "completed"
    : "pending";
}

export function getImportAccountsPaymentStatus(
  item: FreightForward
): ImportAccountsPaymentStatus {
  return item.importAccountsPaymentStatus === "received"
    ? "received"
    : "pending";
}

export function isImportAccountsCompleted(item: FreightForward) {
  return item.importAccountsCompleted === true;
}

/**
 * True once a T type BE number has been entered in the T type BE → T type
 * section (any T type entry, or the older single-field value).
 */
export function hasImportTTypeBoeNo(item: FreightForward) {
  if (getImportTTypeEntries(item).some((entry) => entry.boeNo?.trim())) return true;
  return !!item.importTTypeBoeNo?.trim();
}

export function matchesImportAccountsCard(
  item: FreightForward,
  card: ImportAccountsCard
) {
  const completed = isImportAccountsCompleted(item);
  const billingDone = getImportAccountsBillingStatus(item) === "completed";
  // Payment removed from Accounts:
  // const paymentReceived =
  //   getImportAccountsPaymentStatus(item) === "received";

  switch (card) {
    case "inProcess":
      return !completed;
    case "billingPending":
      // Only jobs whose T type BE no is entered are ready to bill.
      return !completed && !billingDone && hasImportTTypeBoeNo(item);
    case "pendingMail":
      return !completed && billingDone && !item.importAccountsMailSentAt;
    // case "paymentPending":
    //   return !completed && billingDone && !paymentReceived;
    case "completed":
      return completed;
  }
}

export function computeImportAccountsCounts(records: FreightForward[]) {
  const completed = records.filter(isImportAccountsCompleted).length;
  return {
    inProcess: records.length - completed,
    billingPending: records.filter((item) =>
      matchesImportAccountsCard(item, "billingPending")
    ).length,
    pendingMail: records.filter((item) =>
      matchesImportAccountsCard(item, "pendingMail")
    ).length,
    // paymentPending: records.filter((item) =>
    //   matchesImportAccountsCard(item, "paymentPending")
    // ).length,
    completed,
  };
}

export function canTakeAccountsAction(item: FreightForward) {
  return isImportBoeOutDispatched(item);
}

export function getImportAccountsRecords(records: FreightForward[]) {
  return records.filter(isImportWorklistJob);
}
