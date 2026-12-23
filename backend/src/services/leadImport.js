const path = require("path");
const { parse } = require("csv-parse/sync");
const { readSheet } = require("read-excel-file/node");
const Lead = require("../models/Lead");
const { normalizeMobile, isEmail, cleanText, httpError } = require("../utils/helpers");

// Accepted column headings (compared lower-case, without spaces or punctuation). The portal's own export works too.
const COLUMNS = {
  name: ["name", "fullname", "studentname", "leadname"],
  phone: ["phone", "mobile", "mobilenumber", "phonenumber", "contact", "contactnumber"],
  whatsapp: ["whatsapp", "whatsappnumber"],
  email: ["email", "emailid", "emailaddress"],
  collegeName: ["college", "collegename"],
  course: ["program", "course", "programname"],
  yearOfStudy: ["yearofstudy", "year"],
  city: ["city"],
};

async function readRows(buffer, fileName) {
  const extension = path.extname(fileName).toLowerCase();
  try {
    if (extension === ".csv") return parse(buffer, { bom: true, skip_empty_lines: true, relax_column_count: true, trim: true });
    if (extension === ".xlsx") return await readSheet(buffer);
  } catch {
    throw httpError(400, "Could not read this file. Save it again as .xlsx or .csv and retry.", "UNSUPPORTED_FILE");
  }
  throw httpError(400, "Old .xls files cannot be imported. Save the file as .xlsx or .csv.", "UNSUPPORTED_FILE");
}

/** Creates a lead for every new, valid row. Existing numbers and emails are never overwritten. */
async function importLeads(buffer, fileName, user) {
  const [header = [], ...rows] = await readRows(buffer, fileName);
  const keys = header.map((title) => String(title ?? "").toLowerCase().replace(/[^a-z]/g, ""));
  const index = Object.fromEntries(Object.entries(COLUMNS).map(([field, names]) => [field, keys.findIndex((key) => names.includes(key))]));
  if (index.name < 0 || index.phone < 0) throw httpError(400, "The first row must have 'Name' and 'Phone' column headings.", "VALIDATION_ERROR");

  let invalid = 0;
  const candidates = [];
  for (const row of rows) {
    const value = (field) => cleanText(row[index[field]], 150).replace(/^'(?=[=+\-@])/, "");
    if (!row.some((cell) => String(cell ?? "").trim())) continue;
    const name = value("name");
    const phone = normalizeMobile(value("phone"));
    if (!name || !phone) { invalid += 1; continue; }
    const email = value("email").toLowerCase();
    candidates.push({
      name, phone,
      email: isEmail(email) ? email : undefined,
      whatsapp: normalizeMobile(value("whatsapp")) || undefined,
      collegeName: value("collegeName") || undefined,
      course: value("course") || undefined,
      yearOfStudy: value("yearOfStudy") || undefined,
      city: value("city") || undefined,
    });
  }

  let created = 0;
  let duplicates = 0;
  const seen = new Set();
  // Work in batches so there is no limit on the number of rows.
  for (let start = 0; start < candidates.length; start += 500) {
    const batch = candidates.slice(start, start + 500);
    const existing = await Lead.find({ $or: [{ phone: { $in: batch.map((c) => c.phone) } }, { email: { $in: batch.map((c) => c.email).filter(Boolean) } }] }).select("phone email").lean();
    existing.forEach((lead) => { if (lead.phone) seen.add(lead.phone); if (lead.email) seen.add(lead.email); });
    const fresh = batch.filter((c) => {
      if (seen.has(c.phone) || (c.email && seen.has(c.email))) { duplicates += 1; return false; }
      seen.add(c.phone); if (c.email) seen.add(c.email);
      return true;
    });
    await Lead.insertMany(fresh.map((c) => ({ ...c, source: "Excel import", status: "NEW", createdBy: user._id, assignedTo: user.role === "sales_executive" ? user._id : undefined })));
    created += fresh.length;
  }
  return { created, duplicates, invalid };
}

module.exports = { importLeads };
