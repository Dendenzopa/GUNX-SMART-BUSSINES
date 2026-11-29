import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import type { Expense, Sale } from "../domain/types";
import type { RefundRecord } from "../domain/money";
import { countSales, formatTZS, isCountableSale, netProfit, totalSales } from "../domain/money";

export interface BusinessReportInput {
  businessName: string;
  periodLabel: string;
  sales: Sale[];
  expenses: Expense[];
  refundTotal: number;
  refunds?: RefundRecord[];
  generatedAt?: Date;
  language: "sw" | "en";
}

const htmlEntities: Record<string,string> = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","\'":"&#39;"};
const escapeHtml = (value: string) => value.replace(/[&<>"\']/g, char => htmlEntities[char] ?? char);
const csvCell = (value: string | number) => {
  let text = String(value);
  if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};
const safeFileName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "gunx";

export async function exportBusinessReportPdf(input: BusinessReportInput): Promise<void> {
  const generated = input.generatedAt ?? new Date();
  const t = (sw: string, en: string) => input.language === "en" ? en : sw;
  const locale = input.language === "en" ? "en-TZ" : "sw-TZ";
  const statusLabel = (status: string) => ({ completed: t("Imekamilika", "Completed"), refunded: t("Imerejeshwa", "Refunded"), partially_paid: t("Imelipwa sehemu", "Partially paid"), voided: t("Imebatilishwa", "Voided") }[status] ?? status);
  const sales = input.sales.filter(isCountableSale);
  const revenue = totalSales(sales, input.refundTotal);
  const expenses = input.expenses.reduce((sum, item) => sum + item.amount, 0);
  const profit = netProfit(sales, input.expenses, input.refunds ?? []);
  const saleRows = sales.map(sale => `<tr><td>${escapeHtml(sale.receiptNumber)}</td><td>${escapeHtml(new Date(sale.createdAt).toLocaleString(locale))}</td><td>${sale.lines.reduce((sum,line)=>sum+line.quantity,0)}</td><td>${escapeHtml(formatTZS(sale.total))}</td><td>${escapeHtml(statusLabel(sale.status))}</td></tr>`).join("");
  const expenseRows = input.expenses.map(item => `<tr><td>${escapeHtml(item.description)}</td><td>${escapeHtml(item.category)}</td><td>${escapeHtml(new Date((item.expenseDate ?? item.createdAt).slice(0,10)+"T00:00:00").toLocaleDateString(locale))}</td><td>${escapeHtml(formatTZS(item.amount))}</td></tr>`).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{font-family:Arial,sans-serif;color:#132333;padding:28px}header{background:#081522;color:#fff;padding:22px;border-radius:12px}header h1{margin:0;color:#e5bd58}header p{color:#9ddfc4;margin:7px 0 0}.brand{font-size:12px;letter-spacing:3px;color:#43c99a}h2{font-size:16px;margin-top:26px;color:#102438}.metrics{display:flex;gap:10px;margin-top:16px}.metric{flex:1;background:#eef5f2;padding:12px;border-radius:8px}.metric small{display:block;color:#526779;font-size:9px}.metric strong{display:block;margin-top:8px;font-size:15px}table{width:100%;border-collapse:collapse;font-size:10px;margin-top:10px}th{background:#102438;color:#fff;text-align:left}td,th{padding:8px;border-bottom:1px solid #dce5e9}footer{margin-top:28px;font-size:9px;color:#687b89} .gold{color:#e5bd58}</style></head><body>
  <header><div class="brand">GUNX SMART BUSINESS</div><h1>${escapeHtml(input.businessName || t("Ripoti ya biashara", "Business Report"))}</h1><p>${t("Ripoti ya biashara", "Business report")} · ${escapeHtml(input.periodLabel)}</p></header>
  <div class="metrics"><div class="metric"><small>${t("MAUZO BAADA YA REFUNDS", "NET SALES AFTER REFUNDS")}</small><strong>${escapeHtml(formatTZS(revenue))}</strong></div><div class="metric"><small>${t("GHARAMA", "EXPENSES")}</small><strong>${escapeHtml(formatTZS(expenses))}</strong></div><div class="metric"><small>${t("FAIDA HALISI (MAKADIRIO)", "ESTIMATED NET PROFIT")}</small><strong>${escapeHtml(profit===null?t("Haijapatikana","Unavailable"):formatTZS(profit))}</strong></div></div>
  <h2>${t("Mauzo", "Sales")} (${countSales(sales)})</h2><table><thead><tr><th>${t("Risiti","Receipt")}</th><th>${t("Tarehe","Date")}</th><th>${t("Bidhaa","Products")}</th><th>${t("Jumla","Total")}</th><th>${t("Hali","Status")}</th></tr></thead><tbody>${saleRows || `<tr><td colspan="5">${t("Hakuna mauzo katika kipindi hiki","No sales in this period")}</td></tr>`}</tbody></table>
  <h2>${t("Gharama", "Expenses")} (${input.expenses.length})</h2><table><thead><tr><th>${t("Maelezo","Description")}</th><th>${t("Kategoria","Category")}</th><th>${t("Tarehe","Date")}</th><th>${t("Kiasi","Amount")}</th></tr></thead><tbody>${expenseRows || `<tr><td colspan="4">${t("Hakuna gharama katika kipindi hiki","No expenses in this period")}</td></tr>`}</tbody></table>
  <footer>${t("Refunds za kipindi kilichochaguliwa","Refunds for the selected period")}: ${escapeHtml(formatTZS(input.refundTotal))}. ${t("Takwimu za faida ni makadirio; hakiki hesabu na miamala kabla ya maamuzi ya fedha.","Profit figures are estimates; verify calculations and transactions before making financial decisions.")} ${t("Imetengenezwa","Generated")} ${escapeHtml(generated.toLocaleString(locale))}.</footer></body></html>`;
  const file = await Print.printToFileAsync({ html, base64: false });
  if (!(await Sharing.isAvailableAsync())) throw new Error(input.language === "en" ? "File sharing is not available on this device." : "Kushiriki faili hakupatikani kwenye kifaa hiki.");
  await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", dialogTitle: t("Shiriki ripoti ya GUNX","Share GUNX report"), UTI: "com.adobe.pdf" });
}

export async function exportBusinessReportCsv(input: BusinessReportInput): Promise<void> {
  const t = (sw: string, en: string) => input.language === "en" ? en : sw;
  const sales = input.sales.filter(isCountableSale);
  const rows: (string | number)[][] = [
    ["GUNX SMART BUSINESS", input.businessName],
    [t("Kipindi","Period"), input.periodLabel],
    [t("Tarehe ya kutengeneza","Generated at"), (input.generatedAt ?? new Date()).toISOString()],
    [],
    [t("MUHTASARI","SUMMARY"), "TZS"],
    [t("Mauzo baada ya refunds","Net sales after refunds"), totalSales(sales, input.refundTotal)],
    [t("Gharama","Expenses"), input.expenses.reduce((sum,item)=>sum+item.amount,0)],
    [t("Faida halisi (makadirio)","Estimated net profit"), netProfit(sales,input.expenses,input.refunds ?? []) ?? t("Haijapatikana","Unavailable")],
    [t("Refunds za kipindi","Refunds for period"), input.refundTotal],
    [],
    [t("MAUZO","SALES"), t("Risiti","Receipt"), t("Tarehe","Date"), t("Idadi ya bidhaa","Item count"), t("Jumla TZS","Total TZS"), t("Hali","Status")],
    ...sales.map(sale => [t("Mauzo","Sale"),sale.receiptNumber,sale.createdAt,sale.lines.reduce((sum,line)=>sum+line.quantity,0),sale.total,({completed:t("Imekamilika","Completed"),refunded:t("Imerejeshwa","Refunded"),partially_paid:t("Imelipwa sehemu","Partially paid"),voided:t("Imebatilishwa","Voided")} as Record<string,string>)[sale.status] ?? sale.status]),
    [],
    [t("GHARAMA","EXPENSES"), t("Maelezo","Description"), t("Kategoria","Category"), t("Tarehe","Date"), t("Kiasi TZS","Amount TZS")],
    ...input.expenses.map(item=>[t("Gharama","Expense"),item.description,item.category,item.expenseDate ?? item.createdAt,item.amount])
  ];
  const csv = "\uFEFF" + rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
  const directory = FileSystem.documentDirectory;
  if (!directory) throw new Error(input.language === "en" ? "Document storage is not available on this device." : "Hifadhi ya nyaraka haipatikani kwenye kifaa hiki.");
  const uri = directory + safeFileName(input.businessName) + (input.language === "en" ? "-report-" : "-ripoti-") + Date.now() + ".csv";
  await FileSystem.writeAsStringAsync(uri,csv,{encoding:FileSystem.EncodingType.UTF8});
  if (!(await Sharing.isAvailableAsync())) throw new Error(input.language === "en" ? "File sharing is not available on this device." : "Kushiriki faili hakupatikani kwenye kifaa hiki.");
  await Sharing.shareAsync(uri,{mimeType:"text/csv",dialogTitle: input.language === "en" ? "Share GUNX report" : "Shiriki ripoti ya GUNX",UTI:"public.comma-separated-values-text"});
}
