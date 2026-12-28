"use client";
import { ConfirmAction } from "@/components/confirm-action";
import { deleteSanctioned } from "./actions";

export function DeleteSanctioned({ id, name, deleted }: { id: string; name: string; deleted: boolean }) {
  return deleted ? (
    <ConfirmAction
      label="Restore"
      title={`Restore ${name}`}
      description="It counts in the Payment Table again."
      run={() => deleteSanctioned(id, true)}
    />
  ) : (
    <ConfirmAction
      label="Delete"
      variant="destructive"
      title={`Delete ${name}`}
      description="It stops counting in the Payment Table at once. It can be restored from the deleted list."
      run={() => deleteSanctioned(id, false)}
    />
  );
}
