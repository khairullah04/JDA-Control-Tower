import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listProjects } from "@/lib/data/projects";
import { Loading, PageTitle } from "@/components/bits";
import { InvoiceForm } from "../invoice-form";

export default function NewInvoicePage() {
  return (
    <>
      <PageTitle title="New invoice">It is saved as Pending. Approve it on its page once it is approved.</PageTitle>
      <Suspense fallback={<Loading what="the form" />}>
        <Form />
      </Suspense>
    </>
  );
}

async function Form() {
  await requireUser();
  const projects = await listProjects();
  if (!projects.length) return <p className="text-sm">No projects yet. Add them under Projects & settings first.</p>;
  return <InvoiceForm projects={projects} />;
}
