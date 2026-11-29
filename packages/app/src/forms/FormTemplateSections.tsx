import { Button, Card, EmptyState, Field, Select } from "@balebase/ui/react";
import type {
  FormTemplate,
  FormTemplateItem,
  FormTemplateSection,
} from "@balebase/validators/forms";
import { formLimits } from "@balebase/validators/rules";
import { countLabel } from "../shared/labels";
import {
  entryProps,
  type FocusTarget,
  PositionMenu,
  type ReorderableProps,
  ReorderHandle,
  refocus,
} from "./FormReorderControls";
import { moveEntry, useReorderDrag } from "./useReorderDrag";

/**
 * Editable template details, sections, and questions. While `busy` is true,
 * the fieldset disables fields and drag/keyboard reorders are ignored so an
 * in-flight save or version load does not drop later edits.
 */
export function FormTemplateSections({
  busy,
  onChange: change,
  template,
}: {
  busy: boolean;
  onChange: (template: FormTemplate) => void;
  template: FormTemplate;
}) {
  const onChange = (next: FormTemplate) => {
    if (!busy) change(next);
  };
  const sections = template.definition.sections;
  const updateSections = (nextSections: FormTemplateSection[]) =>
    onChange({
      ...template,
      definition: { ...template.definition, sections: nextSections },
    });
  const moveSection = (from: number, to: number, focus: FocusTarget) => {
    const moved = sections[from];
    if (!moved || to < 0 || to >= sections.length) return;
    updateSections(moveEntry(sections, from, to));
    refocus(focus, moved.id);
  };
  const sectionDrag = useReorderDrag(
    sections.map(({ id }) => id),
    (from, to) => moveSection(from, to, "handle"),
  );
  return (
    <fieldset className="fieldset formBuilderFields" disabled={busy}>
      <TemplateDetails template={template} update={onChange} />
      <div className="stack">
        <div className="sectionHeader">
          <h2 className="sectionTitle">Sections</h2>
          <span className="sectionCount">
            {countLabel(sections.length, "section")} ·{" "}
            {countLabel(questionCount(sections), "question")}
          </span>
        </div>
        {sections.map((section, index) => (
          <SectionEditor
            canRemove={sections.length > 1}
            count={sections.length}
            entry={sectionDrag.entryState(index)}
            handle={sectionDrag.handleProps(index)}
            index={index}
            key={section.id}
            onShift={(step) => moveSection(index, index + step, "number")}
            onChange={(nextSection) =>
              updateSections(replaceById(sections, nextSection))
            }
            onRemove={() =>
              updateSections(
                sections.filter((candidate) => candidate.id !== section.id),
              )
            }
            section={section}
          />
        ))}
        <Button
          block
          className="formAddButton"
          icon="add"
          onClick={() => updateSections([...sections, newSection()])}
        >
          Add section
        </Button>
      </div>
    </fieldset>
  );
}

function TemplateDetails({
  template,
  update,
}: {
  template: FormTemplate;
  update: (template: FormTemplate) => void;
}) {
  return (
    <Card title="Details">
      <div className="formGrid">
        <Field label="Template name">
          <input
            className="input"
            maxLength={formLimits.name}
            onChange={(event) =>
              update({ ...template, name: event.target.value })
            }
            required
            value={template.name}
          />
        </Field>
        <Field label="Description" optional>
          <textarea
            className="textarea formDescriptionInput"
            maxLength={formLimits.description}
            onChange={(event) =>
              update({ ...template, description: event.target.value })
            }
            placeholder="What should someone know before filling this in?"
            rows={3}
            value={template.description}
          />
        </Field>
      </div>
    </Card>
  );
}

function SectionEditor({
  canRemove,
  count,
  entry,
  handle,
  index,
  onChange,
  onRemove,
  onShift,
  section,
}: ReorderableProps & {
  canRemove: boolean;
  onChange: (section: FormTemplateSection) => void;
  onRemove: () => void;
  section: FormTemplateSection;
}) {
  const updateItem = (item: FormTemplateItem) =>
    onChange({ ...section, items: replaceById(section.items, item) });
  const moveQuestion = (from: number, to: number, focus: FocusTarget) => {
    const moved = section.items[from];
    if (!moved || to < 0 || to >= section.items.length) return;
    onChange({ ...section, items: moveEntry(section.items, from, to) });
    refocus(focus, moved.id);
  };
  const questionDrag = useReorderDrag(
    section.items.map(({ id }) => id),
    (from, to) => moveQuestion(from, to, "handle"),
  );
  const label = `Section ${index + 1}`;
  return (
    <article {...entryProps(entry, "card formSectionCard")}>
      <header className="formSectionHeader">
        <ReorderHandle entryId={section.id} handle={handle} label={label} />
        <PositionMenu
          className="formSectionNumber"
          count={count}
          entryId={section.id}
          index={index}
          label={label}
          onShift={onShift}
        >
          {String(index + 1).padStart(2, "0")}
        </PositionMenu>
        <input
          aria-label={`Section ${index + 1} title`}
          className="input formSectionTitle"
          maxLength={formLimits.sectionTitle}
          onChange={(event) =>
            onChange({ ...section, title: event.target.value })
          }
          value={section.title}
        />
        <Button
          aria-label={`Remove section ${index + 1}`}
          className="formRemoveButton"
          disabled={!canRemove}
          icon="trash"
          iconOnly
          onClick={onRemove}
          size="sm"
          title="Remove section"
          variant="ghost"
        />
      </header>
      {section.items.length > 0 ? (
        <div className="formQuestionList">
          {section.items.map((item, itemIndex) => (
            <QuestionEditor
              count={section.items.length}
              entry={questionDrag.entryState(itemIndex)}
              handle={questionDrag.handleProps(itemIndex)}
              index={itemIndex}
              item={item}
              key={item.id}
              onChange={updateItem}
              onShift={(step) =>
                moveQuestion(itemIndex, itemIndex + step, "number")
              }
              onRemove={() =>
                onChange({
                  ...section,
                  items: section.items.filter(
                    (candidate) => candidate.id !== item.id,
                  ),
                })
              }
            />
          ))}
        </div>
      ) : (
        <EmptyState
          className="formQuestionEmpty"
          compact
          icon="template"
          plain
          title="No questions in this section"
        />
      )}
      <div className="formSectionFooter">
        <Button
          block
          className="formAddButton"
          icon="add"
          onClick={() =>
            onChange({ ...section, items: [...section.items, newItem()] })
          }
          size="sm"
        >
          Add question
        </Button>
      </div>
    </article>
  );
}

function QuestionEditor({
  count,
  entry,
  handle,
  index,
  item,
  onChange,
  onRemove,
  onShift,
}: ReorderableProps & {
  item: FormTemplateItem;
  onChange: (item: FormTemplateItem) => void;
  onRemove: () => void;
}) {
  const label = `Question ${index + 1}`;
  return (
    <div {...entryProps(entry, "formQuestion")}>
      <ReorderHandle entryId={item.id} handle={handle} label={label} />
      <PositionMenu
        className="formQuestionNumber"
        count={count}
        entryId={item.id}
        index={index}
        label={label}
        onShift={onShift}
      >
        {index + 1}
      </PositionMenu>
      <textarea
        aria-label={`Question ${index + 1}`}
        className="textarea formQuestionPrompt"
        maxLength={formLimits.prompt}
        onChange={(event) => onChange({ ...item, prompt: event.target.value })}
        rows={2}
        value={item.prompt}
      />
      <div className="formQuestionControls">
        <Select
          aria-label="Response type"
          className="inputSm formResponseType"
          onChange={(event) =>
            onChange({
              ...item,
              responseType: event.target.value === "text" ? "text" : "check",
            })
          }
          value={item.responseType}
        >
          <option value="check">Pass / fail / N/A</option>
          <option value="text">Text answer</option>
        </Select>
        <label className="check formRequired">
          <input
            checked={item.required}
            onChange={(event) =>
              onChange({ ...item, required: event.target.checked })
            }
            type="checkbox"
          />
          Required
        </label>
      </div>
      <Button
        aria-label={`Delete question ${index + 1}`}
        className="formRemoveButton formQuestionRemove"
        icon="trash"
        iconOnly
        onClick={onRemove}
        size="sm"
        title="Delete question"
        variant="ghost"
      />
    </div>
  );
}

function newItem(): FormTemplateItem {
  return {
    id: crypto.randomUUID(),
    prompt: "Untitled question",
    required: true,
    responseType: "check",
  };
}

function newSection(): FormTemplateSection {
  return { id: crypto.randomUUID(), items: [newItem()], title: "New section" };
}

function replaceById<T extends { id: string }>(items: T[], replacement: T) {
  return items.map((item) => (item.id === replacement.id ? replacement : item));
}

function questionCount(sections: FormTemplateSection[]) {
  return sections.reduce((count, section) => count + section.items.length, 0);
}
