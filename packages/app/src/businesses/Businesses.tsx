import { errorMessage } from "@balebase/client-sdk";
import {
  Banner,
  Button,
  Card,
  confirmDialog,
  EmptyState,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  PageSection,
  Toast,
} from "@balebase/ui/react";
import type { Business } from "@balebase/validators/businesses";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { balebase } from "../balebase";
import { ListRow, type ListRowItem } from "../shared/ListRow";
import { countLabel, formatCalendarDate } from "../shared/labels";
import { useFocusOnOpen } from "../shared/useFocusOnOpen";
import { useFocusWhenFolded } from "../shared/useFocusWhenFolded";
import { gone } from "../shared/useLoad";
import { businessIdForPath, businessPath } from "../workspace/workspacePaths";
import { BusinessDetailPage } from "./BusinessDetail";
import {
  BusinessFields,
  type BusinessFormState,
  businessForm,
  businessInput,
  changedBusinessInput,
  emptyBusinessForm,
} from "./BusinessForm";
import { businessRowTransition, initialBusinessRow } from "./businessRowState";
import {
  type BusinessListState,
  businessIdentifiers,
  businessListReducer,
  type CopyIdentifier,
  formatBusinessAddress,
  formatDuns,
  formatEin,
  initialBusinessListState,
  useIdentifierCopy,
} from "./businessState";
import { DeletedBusinesses } from "./DeletedBusinesses";

export function Businesses({
  onNavigate,
  pathname,
}: {
  onNavigate: (pathname: string) => void;
  pathname: string;
}) {
  const businessId = businessIdForPath(pathname);
  return businessId ? (
    <BusinessDetailPage
      id={businessId}
      key={businessId}
      onNavigate={onNavigate}
    />
  ) : (
    <BusinessListPage onNavigate={onNavigate} />
  );
}

function BusinessListPage({
  onNavigate,
}: {
  onNavigate: (pathname: string) => void;
}) {
  const [state, dispatch] = useReducer(
    businessListReducer,
    initialBusinessListState,
  );
  const requests = useRef(0);
  const load = useCallback(async () => {
    const request = ++requests.current;
    dispatch({ type: "loadStarted", request });
    try {
      const data = await balebase().api.businesses.list();
      dispatch({ type: "loaded", data, request });
    } catch (cause) {
      dispatch({
        type: "loadFailed",
        gone: gone(cause),
        message: errorMessage(cause, "Could not load businesses."),
        request,
      });
    }
  }, []);
  // Again whenever the page is shown again (see `PageStack`).
  useEffect(() => void load(), [load]);
  const { copyNotice, onCopy } = useIdentifierCopy();

  return (
    <BusinessListView
      {...state}
      copyNotice={copyNotice}
      onAddingChange={(adding) =>
        dispatch({ type: adding ? "addOpened" : "addCancelled" })
      }
      onCopy={onCopy}
      onCreated={(business) => dispatch({ type: "created", business })}
      onDeleted={(id) => dispatch({ type: "deleted", id })}
      onError={(message) => dispatch({ type: "failed", message })}
      onNavigate={onNavigate}
      onRestored={load}
      onUpdated={(business) => dispatch({ type: "updated", business })}
    />
  );
}

interface BusinessListViewProps extends BusinessListState {
  copyNotice: ReturnType<typeof useIdentifierCopy>["copyNotice"];
  onAddingChange: (adding: boolean) => void;
  onCopy: CopyIdentifier;
  onCreated: (business: Business) => void;
  onDeleted: (id: string) => void;
  onError: (message: string) => void;
  onNavigate: (pathname: string) => void;
  onRestored: () => Promise<void>;
  onUpdated: (business: Business) => void;
}

/**
 * The first business is added from an open form. Once one exists, the form
 * folds behind an "Add business" header action so the list leads the page.
 */
export function BusinessListView(props: BusinessListViewProps) {
  const { adding, data, onAddingChange } = props;
  const canManage = data?.canManage ?? false;
  const hasBusinesses = (data?.businesses.length ?? 0) > 0;
  const formOpen = canManage && (adding || !hasBusinesses);
  const addButton = useFocusWhenFolded(formOpen);
  return (
    <Page>
      <PageHeader
        actions={
          canManage &&
          hasBusinesses &&
          !adding && (
            <Button
              icon="add"
              onClick={() => onAddingChange(true)}
              ref={addButton}
              variant="primary"
            >
              Add business
            </Button>
          )
        }
        description="Keep the businesses belonging to this organization in one place."
        eyebrow="Records"
        title="Businesses"
      />
      <PageBody>
        <BusinessListBody {...props} formOpen={formOpen} />
      </PageBody>
    </Page>
  );
}

function BusinessListBody({
  copyNotice,
  data,
  deletions,
  error,
  formOpen,
  loading,
  notice,
  onAddingChange,
  onCopy,
  onCreated,
  onDeleted,
  onError,
  onNavigate,
  onRestored,
  onUpdated,
}: BusinessListViewProps & { formOpen: boolean }) {
  const hasBusinesses = (data?.businesses.length ?? 0) > 0;
  return (
    <>
      {error && <Toast tone="danger">{error}</Toast>}
      {notice && <Toast tone="success">{notice}</Toast>}
      {copyNotice && <Toast tone={copyNotice.tone}>{copyNotice.message}</Toast>}
      {loading !== undefined && !data ? (
        <LoadingState label="Loading businesses…" />
      ) : data ? (
        <>
          {!data.canManage && <ReadOnlyNotice />}
          {formOpen && (
            <BusinessCreateForm
              onCancel={hasBusinesses ? () => onAddingChange(false) : undefined}
              onCreated={onCreated}
              onError={onError}
            />
          )}
          <BusinessList
            businesses={data.businesses}
            canManage={data.canManage}
            onCopy={onCopy}
            onDeleted={onDeleted}
            onError={onError}
            onNavigate={onNavigate}
            onUpdated={onUpdated}
          />
          <DeletedBusinesses
            deletions={deletions}
            onNavigate={onNavigate}
            onRestored={onRestored}
          />
        </>
      ) : (
        <BusinessEmptyState title="Businesses could not be loaded." />
      )}
    </>
  );
}

function ReadOnlyNotice() {
  return (
    <Banner announce={false} icon="lock" tone="neutral">
      Only organization owners and admins can add or change businesses.
    </Banner>
  );
}

function BusinessCreateForm({
  onCancel,
  onCreated,
  onError,
}: {
  /** Present when the form was opened on demand and can fold away again. */
  onCancel: (() => void) | undefined;
  onCreated: (business: Business) => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState<BusinessFormState>(emptyBusinessForm);
  const [busy, setBusy] = useState(false);
  // A form that is simply open on arrival leaves focus where it was.
  const nameField = useFocusOnOpen<HTMLInputElement>({
    open: Boolean(onCancel),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await balebase().api.businesses.create(
        businessInput(form),
      );
      setForm(emptyBusinessForm());
      onCreated(result.business);
    } catch (cause) {
      onError(errorMessage(cause, "Could not add the business."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      footer={
        <>
          <span className="textSm textSubtle">
            Only the business name is required.
          </span>
          <div className="cluster">
            {onCancel && (
              <Button disabled={busy} onClick={onCancel} variant="ghost">
                Cancel
              </Button>
            )}
            <Button
              busy={busy}
              disabled={!form.name.trim()}
              icon="add"
              type="submit"
              variant="primary"
            >
              {busy ? "Adding…" : "Add business"}
            </Button>
          </div>
        </>
      }
      onSubmit={(event) => void submit(event)}
      title="Add a business"
    >
      <BusinessFields
        disabled={busy}
        form={form}
        nameField={nameField}
        onChange={setForm}
      />
    </Card>
  );
}

function BusinessList({
  businesses,
  canManage,
  onNavigate,
  onCopy,
  onDeleted,
  onError,
  onUpdated,
}: {
  businesses: Business[];
  canManage: boolean;
  onNavigate: (pathname: string) => void;
  onCopy: CopyIdentifier;
  onDeleted: (id: string) => void;
  onError: (message: string) => void;
  onUpdated: (business: Business) => void;
}) {
  const count = businesses.length;
  return (
    <PageSection
      actions={
        <span className="sectionCount">
          {countLabel(count, "business", "businesses")}
        </span>
      }
      title="Organization businesses"
    >
      {count === 0 ? (
        <BusinessEmptyState title="No businesses yet." />
      ) : (
        <Card flush>
          <ul className="rowList">
            {businesses.map((business) => (
              <BusinessRow
                business={business}
                canManage={canManage}
                key={business.id}
                onNavigate={onNavigate}
                onCopy={onCopy}
                onDeleted={onDeleted}
                onError={onError}
                onUpdated={onUpdated}
              />
            ))}
          </ul>
        </Card>
      )}
    </PageSection>
  );
}

function BusinessRow({
  business,
  canManage,
  onNavigate,
  onCopy,
  onDeleted,
  onError,
  onUpdated,
}: {
  business: Business;
  canManage: boolean;
  onNavigate: (pathname: string) => void;
  onCopy: CopyIdentifier;
  onDeleted: (id: string) => void;
  onError: (message: string) => void;
  onUpdated: (business: Business) => void;
}) {
  const [row, dispatch] = useReducer(businessRowTransition, initialBusinessRow);

  async function remove() {
    if (!(await confirmBusinessDeletion(business))) return;
    dispatch({ type: "deleteStarted" });
    try {
      await balebase().api.businesses.delete(business.id);
      onDeleted(business.id);
    } catch (cause) {
      onError(errorMessage(cause, "Could not delete the business."));
      dispatch({ type: "deleteFailed" });
    }
  }

  if (row.status === "editing") {
    return (
      <BusinessEditRow
        business={business}
        onCancel={() => dispatch({ type: "editClosed" })}
        onError={onError}
        onUpdated={(updatedBusiness) => {
          onUpdated(updatedBusiness);
          dispatch({ type: "editClosed" });
        }}
      />
    );
  }

  const changes: ListRowItem[] = canManage
    ? [
        {
          icon: "edit",
          id: "edit",
          label: "Edit",
          onSelect: () => dispatch({ type: "editOpened" }),
        },
        {
          icon: "trash",
          id: "delete",
          label: "Delete",
          onSelect: () => void remove(),
        },
      ]
    : [];
  return (
    <ListRow
      busy={row.status === "deleting"}
      icon="businesses"
      items={[...businessCopies(business, onCopy), ...changes]}
      meta={<BusinessMeta business={business} />}
      open={{ href: businessPath(business.id), onNavigate }}
      title={business.name}
    />
  );
}

/** Copies each of a business's identifiers; one it lacks is disabled. */
function businessCopies(
  business: Business,
  onCopy: CopyIdentifier,
): ListRowItem[] {
  return businessIdentifiers(business).map(({ id, identifier, value }) => ({
    disabled: !value,
    icon: "copy",
    id: `copy-${id}`,
    label: `Copy ${identifier}`,
    onSelect: () => {
      if (value) onCopy(identifier, value);
    },
  }));
}

/** A business's identifiers and incorporation date, then its address. */
function BusinessMeta({ business }: { business: Business }) {
  const facts = [
    business.ein ? `EIN ${formatEin(business.ein)}` : "EIN not provided",
  ];
  if (business.duns) facts.push(`DUNS ${formatDuns(business.duns)}`);
  if (business.incorporationDate) {
    facts.push(
      `Incorporated ${formatCalendarDate(business.incorporationDate)}`,
    );
  }
  const address = formatBusinessAddress(business);
  return (
    <>
      <span className="tabular">{facts.join(" · ")}</span>
      {address && (
        <>
          <br />
          {address}
        </>
      )}
    </>
  );
}

function BusinessEditRow({
  business,
  onCancel,
  onError,
  onUpdated,
}: {
  business: Business;
  onCancel: () => void;
  onError: (message: string) => void;
  onUpdated: (business: Business) => void;
}) {
  // The business as editing began; later refreshes must not move it.
  const [baseline] = useState(() => businessForm(business));
  const [form, setForm] = useState<BusinessFormState>(baseline);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await balebase().api.businesses.update(
        business.id,
        changedBusinessInput(baseline, form),
      );
      onUpdated(result.business);
    } catch (cause) {
      onError(errorMessage(cause, "Could not save the business."));
      setBusy(false);
    }
  }

  return (
    <li className="row businessEditRow">
      <form
        aria-label={`Edit ${business.name}`}
        className="formGrid businessEditForm"
        onSubmit={(event) => void save(event)}
      >
        <p className="textSm textStrong">Edit business</p>
        <BusinessFields
          compact
          disabled={busy}
          form={form}
          onChange={setForm}
        />
        <div className="formActions businessEditActions">
          <Button disabled={busy} onClick={onCancel} size="sm" variant="ghost">
            Cancel
          </Button>
          <Button
            busy={busy}
            disabled={!form.name.trim()}
            icon="check"
            size="sm"
            type="submit"
            variant="primary"
          >
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </li>
  );
}

function BusinessEmptyState({ title }: { title: string }) {
  return (
    <EmptyState icon="businesses" title={title}>
      Business details will appear here.
    </EmptyState>
  );
}

function confirmBusinessDeletion(business: Business) {
  return confirmDialog({
    confirmLabel: "Delete business",
    message:
      "An owner or admin can restore it from Deleted businesses. It keeps its EIN and DUNS number meanwhile.",
    title: `Delete ${business.name}?`,
    tone: "danger",
  });
}
