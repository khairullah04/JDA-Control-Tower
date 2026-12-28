import { CtFrame } from "@/components/ct/frame";
import "../ct-styles/tokens.css";
import "../ct-styles/report.css";
import "../ct-styles/sidebar.css";
import "../ct-styles/frame.css";
import "../ct-styles/control-tower.css";
import "../ct-styles/ct-additions.css";
import "../ct-styles/progress.css";

// The Invoice Tracker's frame: the sidebar, the top bar and the page. Its styles are scoped to `.ct-root`.
// There is no sign-in in this copy (src/lib/auth/session.ts).
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <CtFrame>{children}</CtFrame>;
}
