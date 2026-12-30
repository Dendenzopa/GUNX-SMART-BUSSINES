import type { InterfaceLanguage } from "../services/interfaceLanguage";

/** Persist domain status codes; translate only when presenting them to a person. */
const statusLabels: Record<InterfaceLanguage, Record<string, string>> = {
  sw: {
    paid: "Imelipwa",
    pending: "Inasubiri",
    cancelled: "Imeghairiwa",
    refunded: "Imerejeshwa",
    partially_refunded: "Imerejeshwa kwa sehemu",
    failed: "Imeshindikana",
    synced: "Imesawazishwa",
    sync_failed: "Usawazishaji umeshindikana",
    draft: "Rasimu",
    active: "Hai",
    inactive: "Haifanyi kazi",
    low_stock: "Stock ndogo",
    out_of_stock: "Imeisha",
  },
  en: {
    paid: "Paid",
    pending: "Pending",
    cancelled: "Cancelled",
    refunded: "Refunded",
    partially_refunded: "Partially refunded",
    failed: "Failed",
    synced: "Synced",
    sync_failed: "Sync failed",
    draft: "Draft",
    active: "Active",
    inactive: "Inactive",
    low_stock: "Low stock",
    out_of_stock: "Out of stock",
  },
};

export function localizeStatus(code: string | null | undefined, language: InterfaceLanguage): string {
  if (!code) return "—";
  return statusLabels[language][code] ?? statusLabels.en[code] ?? code;
}
