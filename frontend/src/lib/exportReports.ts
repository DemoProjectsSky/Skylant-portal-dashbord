import { apiRequest } from "./api";

export const exportOptions = ["All Leads", "Filtered Leads", "Sales Performance", "Daily Reports", "Follow-ups", "College Report", "Program Report"] as const;
export type ExportOption = (typeof exportOptions)[number];
export type ExportFilters = { status: string; source: string; dateFrom: string; dateTo: string };

type Row = Record<string, unknown>;
type Column = [title: string, key: string];

/** /api/leads is paginated ({ data, pagination }), so read every page. */
async function fetchLeads(params: Record<string, string> = {}) {
  const all: Row[] = [];
  let pages = 1;
  for (let page = 1; page <= pages; page += 1) {
    const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)), limit: "200", page: String(page) });
    const result = await apiRequest<{ data: Row[]; pagination: { pages: number } }>(`/api/leads?${query}`);
    all.push(...result.data);
    pages = result.pagination.pages;
  }
  return all;
}

/** One summary row per college / program / executive. */
function summarise(leads: Row[], key: string, fallback: string) {
  const groups = new Map<string, Row>();
  for (const lead of leads) {
    const name = String(lead[key] || fallback);
    const row = groups.get(name) ?? { name, total: 0, interested: 0, followUp: 0, converted: 0 };
    row.total = Number(row.total) + 1;
    const field = { INTERESTED: "interested", "FOLLOW-UP": "followUp", CONVERTED: "converted" }[String(lead.status)];
    if (field) row[field] = Number(row[field]) + 1;
    groups.set(name, row);
  }
  return [...groups.values()].sort((a, b) => Number(b.total) - Number(a.total));
}

const summaryColumns = (label: string): Column[] => [[label, "name"], ["Total Leads", "total"], ["Interested", "interested"], ["Follow-ups", "followUp"], ["Converted", "converted"]];
const leadColumns: Column[] = [["Name", "name"], ["Email", "email"], ["Phone", "mobile"], ["WhatsApp", "whatsapp"], ["College", "collegeName"], ["Program", "programName"], ["Year of Study", "yearOfStudy"], ["Graduation Year", "graduationYear"], ["City", "city"], ["Source", "source"], ["Campus Ambassador", "campusAmbassador"], ["Referral Code", "referralCode"], ["Assigned To", "assignedToName"], ["Status", "status"], ["Next Follow-up", "nextFollowUp"], ["Created At", "createdAt"], ["Remarks", "remarks"]];

export async function buildExport(option: ExportOption, filters: ExportFilters): Promise<{ columns: Column[]; rows: Row[] }> {
  switch (option) {
    case "All Leads": return { columns: leadColumns, rows: await fetchLeads() };
    case "Filtered Leads": return { columns: leadColumns, rows: await fetchLeads(filters) };
    case "Sales Performance": return { columns: summaryColumns("Sales Executive"), rows: summarise(await fetchLeads(), "assignedToName", "Unassigned") };
    case "College Report": return { columns: summaryColumns("College"), rows: summarise(await fetchLeads(), "collegeName", "No college") };
    case "Program Report": return { columns: summaryColumns("Program"), rows: summarise(await fetchLeads(), "programName", "No program") };
    case "Daily Reports": return {
      columns: [["Sales Executive", "salesExecutiveName"], ["Date", "date"], ["Leads Assigned", "leadsAssigned"], ["Calls Made", "callsMade"], ["Connected", "connected"], ["Interested", "interested"], ["Follow-ups", "followUps"], ["Converted", "converted"], ["Status", "status"], ["Remarks", "remarks"]],
      rows: (await apiRequest<{ reports: Row[] }>("/api/daily-reports")).reports,
    };
    case "Follow-ups": return {
      columns: [["Lead", "leadName"], ["College", "collegeName"], ["Sales Executive", "salesExecutiveName"], ["Follow-up Date", "date"], ["Outcome", "outcome"], ["Notes", "notes"], ["Next Follow-up", "nextFollowUp"]],
      rows: await apiRequest<Row[]>("/api/leads/follow-ups"),
    };
  }
}

export function toCsv(columns: Column[], rows: Row[]) {
  // A leading =, +, - or @ would run as a formula in Excel.
  const cell = (value: unknown) => { const text = String(value ?? ""); const safe = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text; return `"${safe.replaceAll('"', '""')}"`; };
  return "\uFEFF" + [columns.map(([title]) => title), ...rows.map((row) => columns.map(([, key]) => row[key]))].map((line) => line.map(cell).join(",")).join("\n");
}
