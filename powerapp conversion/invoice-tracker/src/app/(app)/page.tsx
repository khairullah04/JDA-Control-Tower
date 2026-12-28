import { redirect } from "next/navigation";

// The tracker opens on Approvals.
export default function Home() {
  redirect("/list");
}
