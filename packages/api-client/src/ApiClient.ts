import { accountSettingsApi } from "./accountSettings";
import { activityApi } from "./activity";
import { adminFormTemplatesApi } from "./adminFormTemplates";
import { adminJobsApi } from "./adminJobs";
import { adminOrganizationsApi } from "./adminOrganizations";
import { adminPlaidUsageApi } from "./adminPlaidUsage";
import { adminUsersApi } from "./adminUsers";
import { apiKeysApi } from "./apiKeys";
import { billingApi } from "./billing";
import { businessesApi } from "./businesses";
import { contractsApi } from "./contracts";
import { contractTemplatesApi } from "./contractTemplates";
import { employeeFormsApi } from "./employeeForms";
import { equipmentApi } from "./equipment";
import { financeApi } from "./finance";
import { formsApi } from "./forms";
import { inboxApi } from "./inbox";
import { issuesApi } from "./issues";
import { libraryFoldersApi } from "./libraryFolders";
import { objectsApi } from "./objects";
import { offlineApi } from "./offline";
import { organizationGroupsApi } from "./organizationGroups";
import { organizationSettingsApi } from "./organizationSettings";
import { projectsApi } from "./projects";
import { sessionApi } from "./session";
import { signingApi } from "./signing";
import { Transport } from "./transport";

/**
 * Every API call the app makes, grouped by area. Each method sends one route
 * from the shared contract, so its input and result are typed by it. Areas are
 * built on first access so `withSignal` allocates only the areas a caller uses.
 */
export class ApiClient extends Transport {
  readonly #areas = new Map<(transport: Transport) => unknown, unknown>();

  #area<T>(build: (transport: Transport) => T): T {
    const existing = this.#areas.get(build);
    if (existing !== undefined) return existing as T;
    const created = build(this);
    this.#areas.set(build, created);
    return created;
  }

  get accountSettings() {
    return this.#area(accountSettingsApi);
  }
  get activity() {
    return this.#area(activityApi);
  }
  get adminFormTemplates() {
    return this.#area(adminFormTemplatesApi);
  }
  get adminJobs() {
    return this.#area(adminJobsApi);
  }
  get adminOrganizations() {
    return this.#area(adminOrganizationsApi);
  }
  get adminPlaidUsage() {
    return this.#area(adminPlaidUsageApi);
  }
  get adminUsers() {
    return this.#area(adminUsersApi);
  }
  get apiKeys() {
    return this.#area(apiKeysApi);
  }
  get billing() {
    return this.#area(billingApi);
  }
  get businesses() {
    return this.#area(businessesApi);
  }
  get contracts() {
    return this.#area(contractsApi);
  }
  get contractTemplates() {
    return this.#area(contractTemplatesApi);
  }
  get employeeForms() {
    return this.#area(employeeFormsApi);
  }
  get equipment() {
    return this.#area(equipmentApi);
  }
  get finance() {
    return this.#area(financeApi);
  }
  get forms() {
    return this.#area(formsApi);
  }
  get inbox() {
    return this.#area(inboxApi);
  }
  get issues() {
    return this.#area(issuesApi);
  }
  get libraryFolders() {
    return this.#area(libraryFoldersApi);
  }
  get objects() {
    return this.#area(objectsApi);
  }
  get offline() {
    return this.#area(offlineApi);
  }
  get organizationGroups() {
    return this.#area(organizationGroupsApi);
  }
  get organizationSettings() {
    return this.#area(organizationSettingsApi);
  }
  get projects() {
    return this.#area(projectsApi);
  }
  get session() {
    return this.#area(sessionApi);
  }
  get signing() {
    return this.#area(signingApi);
  }

  /**
   * This client with every request also ending when `signal` aborts, such as
   * when the screen that asked for it goes away. Each route's own timeout
   * still applies, so a request ends at whichever comes first.
   */
  override withSignal(signal: AbortSignal): ApiClient {
    return new ApiClient(this.optionsWithSignal(signal));
  }
}
