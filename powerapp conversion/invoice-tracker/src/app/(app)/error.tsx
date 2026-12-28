"use client";
import { ErrorScreen } from "@/components/error-screen";

// A signed-in page that broke.
export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
