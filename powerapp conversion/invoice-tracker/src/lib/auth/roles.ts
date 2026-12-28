import "server-only";
import { ROLES, roleFor, type Move } from "@/lib/finance/workflow";
import { parseEmails } from "./rules";

// Who may do what, from the role lists (comma-separated emails). Owner's decision, 2026-10-27: everyone
// signed in may do everything, and some functions become PM- or Project Lead-only later. So an empty list
// lets everyone in; filling it in limits that function to the people on it.
//   ROLE_PM, ROLE_LEAD     Approve, Undo approval, Reject, Restore (either list)
//   ROLE_ACCOUNTANT2       CJI3 uploads, matching, confirming a payment by hand
const list = (name: string) => parseEmails(process.env[name]);

export function mayMove(email: string) {
  return (move: Move): string => {
    const role = roleFor(move);
    const allowed =
      role === "approver" ? [...list("ROLE_PM"), ...list("ROLE_LEAD")] : role ? list(`ROLE_${role.toUpperCase()}`) : [];
    if (!allowed.length || allowed.includes(email.toLowerCase())) return "";
    return `Only the ${role === "approver" ? "Project Manager or Project Lead" : ROLES[role as keyof typeof ROLES]} may do this (${move.action}).`;
  };
}

export function mayHandleCji3(email: string): string {
  const allowed = list("ROLE_ACCOUNTANT2");
  return !allowed.length || allowed.includes(email.toLowerCase())
    ? ""
    : "Only Accountant 2 may upload or match CJI3 lines.";
}
