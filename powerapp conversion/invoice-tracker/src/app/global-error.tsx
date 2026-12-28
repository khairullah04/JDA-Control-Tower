"use client";
import { digestOf, ErrorNotice } from "@/components/error-notice";

// The last resort: the frame around every page broke. It replaces the whole document, so it brings its own.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif" }}>
        <ErrorNotice reference={digestOf(error)} retry={retry} />
      </body>
    </html>
  );
}
