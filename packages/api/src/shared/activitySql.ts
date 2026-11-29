/**
 * The head of an `INSERT ... SELECT` that snapshots an event from the stored
 * rows it describes. Select the columns in this order, joining the actor as
 * `user AS actor`. Kept import-free so modules imported by `auth.ts` can share
 * it without introducing a cycle through `apiEnv.ts`.
 */
export const insertActivity = `INSERT INTO activity_events (
  organization_id, root_type, root_id, root_label, subject_type, subject_id,
  action, actor_user_id, actor_name, actor_email, occurred_at, details
)`;
