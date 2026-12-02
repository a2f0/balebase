import { JobItemReport, type MaintenanceRun } from "../jobs/jobItems";

/** A maintenance run for calling a job directly; its report keeps its items. */
export function testRun(id = "run-1"): MaintenanceRun {
  return { id, report: new JobItemReport() };
}
