import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { SettingRow } from "../SettingRow";
import { SettingsCard } from "../SettingsCard";

interface Props {
  /** Called only after the user confirms. */
  onDeleteConfirmed: () => void;
  deleting?: boolean;
  error?: string | null;
}

export function DangerSection({ onDeleteConfirmed, deleting = false, error }: Props) {
  function handleClick() {
    if (!deleting && window.confirm("Delete your account? This cannot be undone."))
      onDeleteConfirmed();
  }

  return (
    <SettingsCard
      icon={TriangleAlert}
      tone="danger"
      title="Delete Account"
      description="Permanently remove your platform profile and data"
    >
      <SettingRow
        filled
        description="Permanently remove your profile, interview history, and calendar connections. This action cannot be undone."
        control={
          <Button variant="danger" size="sm" onClick={handleClick} disabled={deleting}>
            {deleting ? "Deleting…" : "Delete Account"}
          </Button>
        }
      />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
    </SettingsCard>
  );
}
