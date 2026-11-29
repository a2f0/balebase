import type { EmployeeRequirement } from "@balebase/validators/employeeForms";
import { useCallback } from "react";
import { balebase } from "../balebase";
import { useAction } from "../shared/useAction";
import { useLoad } from "../shared/useLoad";

/**
 * Requests either belong to one current member, or have no member page: they
 * target a pending invitation, or a member who has since left.
 */
export type RequirementScope =
  | { kind: "member"; memberId: string }
  | { kind: "unattached"; memberIds: string[] };

export function inRequirementScope(
  scope: RequirementScope,
  requirement: EmployeeRequirement,
) {
  if (scope.kind === "member") return requirement.memberId === scope.memberId;
  return (
    !requirement.memberId || !scope.memberIds.includes(requirement.memberId)
  );
}

/**
 * Every request in the organization the person handles (forms and credit
 * checks for managers, background checks for those with Background checks
 * access), and an action that reloads them afterwards.
 */
export function useManagedRequirements() {
  const loaded = useLoad(
    useCallback(
      async () => (await balebase().api.employeeForms.list()).requirements,
      [],
    ),
    "Could not load requirements.",
  );
  const change = useAction("Could not update requirements.");
  const { reload, setData } = loaded;

  async function action<T>(
    work: () => Promise<T>,
    success: string | ((result: T) => string),
  ) {
    // Reload either way so a refused change shows what is stored, and stay
    // busy until it has, so no action runs against stale requirements.
    await change.run(async () => {
      try {
        return await work();
      } catch (cause) {
        // Until the reload succeeds, nothing stale stays actionable.
        setData(undefined);
        throw cause;
      } finally {
        await reload();
      }
    }, success);
  }
  return {
    action,
    busy: change.busy,
    error: change.error ?? loaded.error,
    loading: loaded.loading,
    notice: change.notice,
    reload,
    requirements: loaded.data,
  };
}

export type RequirementAction = <T>(
  work: () => Promise<T>,
  success: string | ((result: T) => string),
) => Promise<void>;
