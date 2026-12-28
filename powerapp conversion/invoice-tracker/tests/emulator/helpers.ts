import { createProject } from "@/lib/data/projects";
import type { RecordInput } from "@/lib/finance/core";
import { COLUMNS } from "@/lib/finance/cji3";
import type { Sheet } from "@/lib/finance/sheets";

// Empties the emulator's database (the emulator's own REST call), so each test starts from nothing.
export async function clearDatabase() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const project = process.env.FIREBASE_PROJECT_ID;
  const res = await fetch(`http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(`Could not clear the emulator: ${res.status}`);
}

export const ACTOR = "aina@petronas.com";
export async function projects() {
  return {
    ca: await createProject("jda3", "CA", ACTOR),
    cb: await createProject("jda3", "CB", ACTOR),
    aa: await createProject("jda1", "AA", ACTOR),
  };
}
// An invoice of JDA 3 project CA: RM 1,000 + 8% tax = RM 1,080.00 taxed.
export const invoice = (projectId: string, over: RecordInput = {}): RecordInput => ({
  jdaId: "jda3",
  projectId,
  partner: "IBM",
  invoiceNo: "INV-CA-101",
  documentDate: "2026-09-01",
  currency: "MYR",
  amount: "1000",
  ...over,
});

// A CJI3 file, with the real export's headings (the Forex one as SAP writes it).
const HEAD = COLUMNS.map(([, label]) =>
  label === "Forex" ? "Forex Confidential - For PETRONAS Staff Only&1#" : label,
);
export const cji3Line = (over: Record<string, string> = {}) => {
  const v: Record<string, string> = {
    "WBS Element": "C-26-001",
    "CO Object Name": "CA",
    "Cost Element": "52999900",
    "Cost element descr.": "Contract services",
    Name: "TriCipta AI - CA(IBM)",
    "Object Currency": "MYR",
    "Value in Obj. Crcy": "1,000.00",
    "Document Type": "KR",
    "Fiscal Year": "2026",
    Period: "9",
    "Posting Date": "09/15/2026",
    "Document Date": "09/01/2026",
    "Recovery Indicator": "",
    "User Name": "AINA",
    "Transaction Currency": "MYR",
    "Value TranCurr": "1,000.00",
    "Document Header Text": "IBM Sep",
    "Val/COArea Crcy": "1,080.00",
    "Created on": "09/15/2026",
    Reference: "INV-CA-101",
    Remarks: "",
    Forex: "",
    ...over,
  };
  return COLUMNS.map(([, label]) => v[label]);
};
export const cji3File = (...rows: string[][]): Sheet[] => [
  { name: "Sheet1", rows: [["CJI3 export"], [], HEAD, ...rows] },
];
