import { Button, Field, Select } from "@balebase/ui/react";
import type { EmployeeRequirementKind } from "@balebase/validators/employeeForms";
import { employeeRequirementLimits } from "@balebase/validators/rules";
import { useState } from "react";
import { useHandlesBackgroundChecks } from "../backgroundChecks/BackgroundChecksAccess";
import { usePaidFeaturesEnabled } from "../organizations/PaidFeatures";
import { formatCalendarDate } from "../shared/labels";
import type { RequirementDraft } from "./employeeOnboarding";

const options: Array<{ kind: EmployeeRequirementKind; title: string }> = [
  { kind: "form", title: "W-4" },
  { kind: "form", title: "W-9" },
  { kind: "form", title: "I-9" },
  { kind: "form", title: "W-2" },
  { kind: "form", title: "1099" },
  { kind: "form", title: "Other form" },
  { kind: "background_check", title: "Background check" },
  { kind: "credit_check", title: "Credit check" },
];

function optionKeyOf(option: { kind: string; title: string } | undefined) {
  return option ? `${option.kind}:${option.title}` : "";
}

export function RequirementDraftEditor({
  drafts,
  disabled,
  onChange,
}: {
  drafts: RequirementDraft[];
  disabled: boolean;
  onChange: (drafts: RequirementDraft[]) => void;
}) {
  const paidFeaturesEnabled = usePaidFeaturesEnabled();
  // Only those whose groups grant Background checks request them.
  const handlesBackgroundChecks = useHandlesBackgroundChecks();
  const offered = options.filter(
    ({ kind }) => kind !== "background_check" || handlesBackgroundChecks,
  );
  // Chosen by name, not position, so a choice stays put when access changes
  // what is offered; one no longer offered falls back to the first.
  const [optionKey, setOptionKey] = useState(optionKeyOf(options[0]));
  const [dueDate, setDueDate] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const selected = offered.find(
    (option) => optionKeyOf(option) === optionKey,
  ) ??
    offered[0] ?? { kind: "form", title: "W-4" };
  function add() {
    const title =
      selected.title === "Other form" ? customTitle.trim() : selected.title;
    if (
      (selected.kind === "background_check" && !paidFeaturesEnabled) ||
      !title ||
      !dueDate ||
      drafts.length >= employeeRequirementLimits.requirements
    )
      return;
    onChange([
      ...drafts,
      { id: crypto.randomUUID(), kind: selected.kind, title, dueDate },
    ]);
    setCustomTitle("");
  }
  return (
    <div className="requirementEditor">
      <div className="requirementEditorFields">
        <Field label="Requirement">
          <Select
            disabled={disabled}
            onChange={(event) => setOptionKey(event.target.value)}
            value={optionKeyOf(selected)}
          >
            {offered.map((option) => (
              <option
                disabled={
                  option.kind === "background_check" && !paidFeaturesEnabled
                }
                key={optionKeyOf(option)}
                value={optionKeyOf(option)}
              >
                {option.title}
              </option>
            ))}
          </Select>
        </Field>
        {selected.title === "Other form" && (
          <Field label="Form name">
            <input
              className="input"
              disabled={disabled}
              maxLength={employeeRequirementLimits.title}
              onChange={(event) => setCustomTitle(event.target.value)}
              value={customTitle}
            />
          </Field>
        )}
        <Field label="Due date">
          <input
            className="input"
            disabled={disabled}
            onChange={(event) => setDueDate(event.target.value)}
            type="date"
            value={dueDate}
          />
        </Field>
        <Button
          disabled={
            disabled ||
            (selected.kind === "background_check" && !paidFeaturesEnabled) ||
            !dueDate ||
            (selected.title === "Other form" && !customTitle.trim()) ||
            drafts.length >= employeeRequirementLimits.requirements
          }
          onClick={add}
          size="sm"
          type="button"
        >
          Add
        </Button>
      </div>
      {drafts.length > 0 && (
        <ul className="requirementDrafts">
          {drafts.map((draft, index) => (
            <li key={draft.id}>
              <span>
                {draft.title} · Due {formatCalendarDate(draft.dueDate)}
              </span>
              <Button
                aria-label={`Remove ${draft.title}`}
                disabled={disabled}
                onClick={() => onChange(drafts.filter((_, at) => at !== index))}
                size="sm"
                type="button"
                variant="ghost"
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
