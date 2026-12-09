"use client";

import { PageContainer, PageHeader } from "@/components/layout/PageContainer";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ProfileSection } from "./sections/ProfileSection";
import { NotificationsSection } from "./sections/NotificationsSection";
import { SubscriptionSection } from "./sections/SubscriptionSection";
import { DangerSection } from "./sections/DangerSection";
import type {
  Plan,
  SettingChangeHandler,
  SettingsValues,
} from "../../types/settings";

interface Props {
  initialValues: SettingsValues;
  plan: Plan;
}

export function SettingsForm({
  initialValues,
  plan,
}: Props) {
  const router = useRouter();
  const [saved, setSaved] =
    useState<SettingsValues>(initialValues);

  const [values, setValues] =
    useState<SettingsValues>(initialValues);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const onChange: SettingChangeHandler = (key, value) => {
    setValues((prev) => ({
      ...prev,
      [key]: value,
    }));

    setMessage(null);
  };

  const dirty =
    JSON.stringify(values) !== JSON.stringify(saved);

  async function handleSave() {
    setSaving(true);
    setMessage(null);

    try {
      const response = await fetch("/api/settings/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fullName: values.fullName,
          role: values.role,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to save settings"
        );
      }

      setSaved(values);
      setMessage("Settings saved.");
      router.refresh();
    } catch (error) {
      console.error("Failed to save settings:", error);

      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to save settings"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch("/api/settings/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE" }),
      });
      const data = await response.json();
      if (!response.ok || data.success !== true) throw new Error(data.error || "Unable to delete account.");
      window.location.replace("/goodbye");
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Unable to delete account. Please retry.");
    } finally {
      setDeleting(false);
    }
  }

  function handleDiscard() {
    setValues(saved);
    setMessage(null);
  }

  return (
    <PageContainer>
      <PageHeader
        title="Settings"
        subtitle="Manage your profile and notification preferences."
        aside={
          <div className="flex items-center gap-2">
            <Button
              variant="soft"
              onClick={handleDiscard}
              disabled={!dirty || saving}
            >
              Discard
            </Button>

            <Button
              onClick={handleSave}
              disabled={!dirty || saving}
            >
              <Check className="size-4" aria-hidden />

              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        }
      />

      {message && (
        <p className="text-sm text-secondary">
          {message}
        </p>
      )}

      <ProfileSection
        tier={plan.name}
        values={values}
        onChange={onChange}
      />

      <NotificationsSection
        values={values}
        onChange={onChange}
      />

      <SubscriptionSection plan={plan} />

      <DangerSection
        onDeleteConfirmed={handleDelete}
        deleting={deleting}
        error={deleteError}
      />
    </PageContainer>
  );
}