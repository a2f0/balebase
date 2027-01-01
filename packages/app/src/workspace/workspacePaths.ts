import type { FinanceFilters } from "@balebase/client-sdk";
import type { OrganizationCapability } from "@balebase/validators/organizationGroups";

/** The page at `base`, or a page beneath it. */
export function isWithin(pathname: string, base: string) {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * The record ID in a `<prefix>/<id>` path, if the path is one. A malformed
 * escape is kept as typed, so the page reports an unavailable record instead
 * of throwing.
 */
export function recordIdForPath(pathname: string, prefix: string) {
  if (!pathname.startsWith(`${prefix}/`)) return undefined;
  const segment = /^([^/]+)\/?$/.exec(pathname.slice(prefix.length + 1))?.[1];
  if (!segment) return undefined;
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The library root, or one folder within it. */
export function libraryPath(folderId?: string) {
  return folderId ? `/library/${encodeURIComponent(folderId)}` : "/";
}

export function libraryFolderIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/library");
}

/** One library file's history, readable after the file is deleted. */
export function libraryFilePath(fileId: string) {
  return `/library/files/${encodeURIComponent(fileId)}`;
}

export function libraryFileIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/library/files");
}

/** The equipment list, or one item of equipment. */
export function equipmentPath(equipmentId?: string) {
  return equipmentId
    ? `/equipment/${encodeURIComponent(equipmentId)}`
    : "/equipment";
}

export function equipmentIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/equipment");
}

/** The project list, or one project. */
export function projectPath(projectId?: string) {
  return projectId ? `/projects/${encodeURIComponent(projectId)}` : "/projects";
}

export function projectIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/projects");
}

/** A form this device started for a project, and keeps until it syncs. */
export function projectFormPath(projectId: string, formId: string) {
  return `${projectPath(projectId)}/forms/${encodeURIComponent(formId)}`;
}

/** The project and device form in a `projectFormPath`, if it is one. */
export function projectFormForPath(pathname: string) {
  const match = /^\/projects\/([^/]+)\/forms\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1] || !match[2]) return undefined;
  const decode = (segment: string) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  };
  return { formId: decode(match[2]), projectId: decode(match[1]) };
}

/** The background check list, or one background check. */
export function backgroundCheckPath(requirementId?: string) {
  return requirementId
    ? `/background-checks/${encodeURIComponent(requirementId)}`
    : "/background-checks";
}

export function backgroundCheckIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/background-checks");
}

/** The capability a path's pages need, if they need one. */
export function capabilityForPath(
  pathname: string,
): OrganizationCapability | undefined {
  if (isWithin(pathname, "/finance")) return "finance";
  if (isWithin(pathname, backgroundCheckPath())) return "background_checks";
  return undefined;
}

/** The business list, or one business. */
export function businessPath(businessId?: string) {
  return businessId
    ? `/businesses/${encodeURIComponent(businessId)}`
    : "/businesses";
}

export function businessIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/businesses");
}

/** The contract list, or one contract. */
export function contractPath(contractId?: string) {
  return contractId
    ? `/contracts/${encodeURIComponent(contractId)}`
    : "/contracts";
}

export function contractIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/contracts");
}

/** Reusable contract template families, separate from issued contracts. */
export function contractTemplatePath(id?: string) {
  return id
    ? `/contracts/templates/${encodeURIComponent(id)}`
    : "/contracts/templates";
}

export function contractTemplateIdForPath(pathname: string) {
  return recordIdForPath(pathname, contractTemplatePath());
}

/** My documents, or the background check form for one request there. */
export function myDocumentsPath(screeningId?: string) {
  return screeningId
    ? `/me/screening/${encodeURIComponent(screeningId)}`
    : "/me";
}

export function myScreeningIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/me/screening");
}

/** One request in My documents: what it is, where it stands, what's next. */
export function myRequirementPath(requirementId: string) {
  return `/me/requests/${encodeURIComponent(requirementId)}`;
}

export function myRequirementIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/me/requests");
}

export function formRunPath(id: string) {
  return `/forms/runs/${encodeURIComponent(id)}`;
}

/** A template's page, opened on its Projects tab when `tab` says so. */
export function formTemplatePath(id: string, tab?: "projects") {
  const path = `/forms/templates/${encodeURIComponent(id)}`;
  return tab ? `${path}?tab=${tab}` : path;
}

export function issuePath(id: string) {
  return `/issues/${encodeURIComponent(id)}`;
}

export function transactionIssuePath(id: string) {
  return `/issues/new/transactions/${encodeURIComponent(id)}`;
}

/** Finance's overview, and the start of every path in Finance. */
export const financePath = "/finance";

export const financeConnectionsPath = `${financePath}/connections`;

export type FinancePage =
  "categories" | "connections" | "overview" | "reports" | "rules";

export const financePages: {
  label: string;
  page: FinancePage;
  path: string;
}[] = [
  { label: "Overview", page: "overview", path: financePath },
  { label: "Reports", page: "reports", path: "/finance/reports" },
  { label: "Categories", page: "categories", path: "/finance/categories" },
  { label: "Rules", page: "rules", path: "/finance/rules" },
  { label: "Connections", page: "connections", path: financeConnectionsPath },
];

/** Expense category paths and unknown finance subpaths show the overview. */
export function financePageFor(pathname: string): FinancePage {
  if (reportCategoryFiltersFor(pathname)) return "reports";
  return (
    financePages.find(({ path }) => path !== financePath && path === pathname)
      ?.page ?? "overview"
  );
}

const expenseCategoryPrefix = "/finance/expenses/category";
/** The API never gives a category this slug. */
const uncategorizedSlug = "uncategorized";

/** One expense category, or the uncategorized bucket; neither selects none. */
export type ExpenseCategoryFilters = Pick<
  FinanceFilters,
  "categorySlug" | "uncategorized"
>;

/** The overview path that bookmarks a category or the uncategorized bucket. */
export function financeOverviewPath(filters: ExpenseCategoryFilters) {
  return categoryPath(expenseCategoryPrefix, filters) ?? financePath;
}

/** The category filters an overview path selects; plain /finance selects none. */
export function expenseCategoryFiltersFor(
  pathname: string,
): ExpenseCategoryFilters {
  return (
    categoryFiltersAt(pathname, expenseCategoryPrefix) ?? {
      categorySlug: null,
      uncategorized: false,
    }
  );
}

export const financeReportsPath = "/finance/reports";
const reportCategoryPrefix = `${financeReportsPath}/category`;

/** Reports, or the expenses one category's total there counts. */
export function financeReportPath(filters: ExpenseCategoryFilters) {
  return categoryPath(reportCategoryPrefix, filters) ?? financeReportsPath;
}

/** The category a Reports path opens, if it opens one. */
export function reportCategoryFiltersFor(
  pathname: string,
): ExpenseCategoryFilters | undefined {
  return categoryFiltersAt(pathname, reportCategoryPrefix);
}

function categoryPath(
  prefix: string,
  { categorySlug, uncategorized }: ExpenseCategoryFilters,
) {
  const slug = uncategorized ? uncategorizedSlug : categorySlug;
  return slug ? `${prefix}/${encodeURIComponent(slug)}` : undefined;
}

function categoryFiltersAt(
  pathname: string,
  prefix: string,
): ExpenseCategoryFilters | undefined {
  const slug = recordIdForPath(pathname, prefix);
  if (!slug) return undefined;
  return slug === uncategorizedSlug
    ? { categorySlug: null, uncategorized: true }
    : { categorySlug: slug, uncategorized: false };
}

export const financeCategoriesPath = "/finance/categories";
const financeRulesPath = "/finance/rules";

/** Rules, with a new categorization rule for `payee` filled in. */
export function financeRulePath(payee: string) {
  return `${financeRulesPath}?${new URLSearchParams({ payee })}`;
}

export function financeAccountPath(id: string) {
  return `/finance/accounts/${encodeURIComponent(id)}`;
}

export function financeConnectionPath(id: string) {
  return `/finance/connections/${encodeURIComponent(id)}`;
}

export function financeTransactionPath(id: string) {
  return `/finance/transactions/${encodeURIComponent(id)}`;
}

const financeRecordPrefixes = {
  account: `${financePath}/accounts`,
  connection: financeConnectionsPath,
  transaction: `${financePath}/transactions`,
};

type FinanceRecordType = keyof typeof financeRecordPrefixes;

/** The Finance record a path opens, if it opens one. */
export function financeRecordForPath(
  pathname: string,
): { id: string; type: FinanceRecordType } | undefined {
  for (const type of Object.keys(
    financeRecordPrefixes,
  ) as FinanceRecordType[]) {
    const id = recordIdForPath(pathname, financeRecordPrefixes[type]);
    if (id) return { id, type };
  }
  return undefined;
}

/** Whether a path shows Finance's overview, whatever its filters. */
export function isFinanceOverview(pathname: string) {
  return (
    isWithin(pathname, financePath) &&
    !financeRecordForPath(pathname) &&
    financePageFor(pathname) === "overview"
  );
}

/** Whether a path lists transactions: the overview, or a report category. */
export function listsTransactions(pathname: string) {
  return (
    isFinanceOverview(pathname) ||
    reportCategoryFiltersFor(pathname) !== undefined
  );
}

export const billingPath = "/organization/billing";

/** Groups and the access they grant. */
export const organizationAccessPath = "/organization/access";

/** The group list, or one group's page. */
export function organizationGroupPath(groupId?: string) {
  return groupId
    ? `${organizationAccessPath}/groups/${encodeURIComponent(groupId)}`
    : organizationAccessPath;
}

export function organizationGroupIdForPath(pathname: string) {
  return recordIdForPath(pathname, `${organizationAccessPath}/groups`);
}

/** The People list, or one member's page. */
export function organizationPeoplePath(memberId?: string) {
  return memberId
    ? `/organization/people/${encodeURIComponent(memberId)}`
    : "/organization/people";
}

export function organizationMemberIdForPath(pathname: string) {
  return recordIdForPath(pathname, organizationPeoplePath());
}

/** A manager's page for one requested form or check, under People. */
export function organizationRequirementPath(requirementId: string) {
  return `/organization/requests/${encodeURIComponent(requirementId)}`;
}

export function organizationRequirementIdForPath(pathname: string) {
  return recordIdForPath(pathname, "/organization/requests");
}

/** Whether a path opens one member, group, or request in settings. */
export function isOrganizationRecord(pathname: string) {
  return Boolean(
    organizationMemberIdForPath(pathname) ||
      organizationGroupIdForPath(pathname) ||
      organizationRequirementIdForPath(pathname),
  );
}

type OrganizationSettingsPage =
  "access" | "api-keys" | "billing" | "general" | "people";

export function organizationSettingsPage(
  pathname: string,
): OrganizationSettingsPage {
  if (
    pathname === organizationPeoplePath() ||
    organizationMemberIdForPath(pathname) ||
    organizationRequirementIdForPath(pathname)
  ) {
    return "people";
  }
  if (
    pathname === organizationAccessPath ||
    organizationGroupIdForPath(pathname)
  )
    return "access";
  if (pathname === "/organization/api-keys") return "api-keys";
  if (pathname === billingPath) return "billing";
  return "general";
}

export function isRootAdminPath(pathname: string) {
  return (
    isWithin(pathname, adminJobPath()) ||
    isWithin(pathname, adminUserPath()) ||
    isWithin(pathname, adminOrganizationPath()) ||
    isWithin(pathname, adminPlaidUsagePath()) ||
    isWithin(pathname, globalTemplatesPath())
  );
}

export function organizationPathRequiresAccess(pathname: string) {
  return (
    !["/account", "/account/security", "/invite"].includes(pathname) &&
    !isRootAdminPath(pathname)
  );
}

/** Root admin's jobs, or one job's schedule and run history there. */
export function adminJobPath(jobId?: string) {
  return jobId ? `/root/jobs/${encodeURIComponent(jobId)}` : "/root/jobs";
}

export function adminJobIdForPath(pathname: string) {
  return recordIdForPath(pathname, adminJobPath());
}

/** Root admin's user list, or one person's organizations and history there. */
export function adminUserPath(userId?: string) {
  return userId ? `/root/users/${encodeURIComponent(userId)}` : "/root/users";
}

export function adminUserIdForPath(pathname: string) {
  return recordIdForPath(pathname, adminUserPath());
}

/** Root admin's organization list, or one organization there. */
export function adminOrganizationPath(organizationId?: string) {
  return organizationId
    ? `/root/organizations/${encodeURIComponent(organizationId)}`
    : "/root/organizations";
}

export function adminOrganizationIdForPath(pathname: string) {
  return recordIdForPath(pathname, adminOrganizationPath());
}

/** What Plaid bills the platform for, for root admins. */
export function adminPlaidUsagePath() {
  return "/root/plaid-usage";
}

/** Global templates, or one global template being managed there. */
export function globalTemplatesPath(templateId?: string) {
  return templateId
    ? `/root/global-templates/${encodeURIComponent(templateId)}`
    : "/root/global-templates";
}

export function globalFormTemplateIdForPath(pathname: string) {
  return recordIdForPath(pathname, globalTemplatesPath());
}

/** Forms was Audits until migration 0107 renamed it, with its global templates. */
const renamedFormPaths: [RegExp, string][] = [
  [/^\/audits(?=\/|$)/, "/forms"],
  [/^\/root\/global-audits(?=\/|$)/, "/root/global-templates"],
  [/^(\/projects\/[^/]+)\/audits(?=\/)/, "$1/forms"],
];

/**
 * Where an older link now lives. Background check emails sent before My
 * documents linked to a form under the person's People page, and Forms links
 * from before the rename name Audits.
 */
export function movedWorkspacePath(pathname: string) {
  const segment = /^\/organization\/people\/[^/]+\/screening\/([^/]+)\/?$/.exec(
    pathname,
  )?.[1];
  if (segment) return `/me/screening/${segment}`;
  const renamed = renamedFormPaths.find(([from]) => from.test(pathname));
  return renamed ? pathname.replace(...renamed) : undefined;
}

/** The token in a public `/sign/<token>` signing link, if the path is one. */
export function signingTokenForPath(pathname: string) {
  return /^\/sign\/([A-Za-z0-9_-]{43})\/?$/.exec(pathname)?.[1];
}

/** Opens one message in the inbox. */
export function inboxEmailPath(
  emailId: string,
  folder: "inbox" | "archived" = "inbox",
) {
  const query = new URLSearchParams({ email: emailId });
  if (folder === "archived") query.set("folder", folder);
  return `/inbox?${query}`;
}
