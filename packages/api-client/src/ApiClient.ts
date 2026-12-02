import { accountSettingsApi } from "./accountSettings";
import { activityApi } from "./activity";
import { adminFormTemplatesApi } from "./adminFormTemplates";
import { adminJobsApi } from "./adminJobs";
import { adminOrganizationsApi } from "./adminOrganizations";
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
  readonly #areas = new Map<string, unknown>();

  #area<T>(name: string, build: (transport: Transport) => T): T {
    const existing = this.#areas.get(name);
    if (existing !== undefined) return existing as T;
    const created = build(this);
    this.#areas.set(name, created);
    return created;
  }

  get accountSettings() {
    return this.#area("accountSettings", accountSettingsApi);
  }
  get activity() {
    return this.#area("activity", activityApi);
  }
  get adminFormTemplates() {
    return this.#area("adminFormTemplates", adminFormTemplatesApi);
  }
  get adminJobs() {
    return this.#area("adminJobs", adminJobsApi);
  }
  get adminOrganizations() {
    return this.#area("adminOrganizations", adminOrganizationsApi);
  }
  get adminUsers() {
    return this.#area("adminUsers", adminUsersApi);
  }
  get apiKeys() {
    return this.#area("apiKeys", apiKeysApi);
  }
  get billing() {
    return this.#area("billing", billingApi);
  }
  get businesses() {
    return this.#area("businesses", businessesApi);
  }
  get contracts() {
    return this.#area("contracts", contractsApi);
  }
  get contractTemplates() {
    return this.#area("contractTemplates", contractTemplatesApi);
  }
  get employeeForms() {
    return this.#area("employeeForms", employeeFormsApi);
  }
  get equipment() {
    return this.#area("equipment", equipmentApi);
  }
  get finance() {
    return this.#area("finance", financeApi);
  }
  get forms() {
    return this.#area("forms", formsApi);
  }
  get inbox() {
    return this.#area("inbox", inboxApi);
  }
  get issues() {
    return this.#area("issues", issuesApi);
  }
  get libraryFolders() {
    return this.#area("libraryFolders", libraryFoldersApi);
  }
  get objects() {
    return this.#area("objects", objectsApi);
  }
  get offline() {
    return this.#area("offline", offlineApi);
  }
  get organizationGroups() {
    return this.#area("organizationGroups", organizationGroupsApi);
  }
  get organizationSettings() {
    return this.#area("organizationSettings", organizationSettingsApi);
  }
  get projects() {
    return this.#area("projects", projectsApi);
  }
  get session() {
    return this.#area("session", sessionApi);
  }
  get signing() {
    return this.#area("signing", signingApi);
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
