import { requireUser } from "@/lib/auth/session";
import { outboxEml } from "@/lib/adapters/mail-outbox";
import { FinanceError } from "@/lib/data/base";

// An approval request as a file: /list/email/<id>. Outlook opens it as an unsent draft, to check and send.
// Signed-in people only, and never cached.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  try {
    const { filename, content } = await outboxEml(id);
    return new Response(content, {
      headers: {
        "Content-Type": "message/rfc822",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof FinanceError) return new Response(e.message, { status: e.status });
    throw e;
  }
}
