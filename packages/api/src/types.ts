import type { StoredObject } from "@balebase/validators/objects";

export interface Bindings {
  AUTH_EMAIL_FROM: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  CORS_ORIGIN: string;
  CHECKR_API_KEY?: string;
  CHECKR_ENV?: "staging" | "production";
  CHECKR_BACKGROUND_PACKAGE?: string;
  DB: D1Database;
  FINANCE_SYNC_QUEUE?: Queue<{ jobId: string }>;
  EMAIL: SendEmail;
  SMTP_INGRESS_TOKEN?: string;
  SMTP_MX_HOST?: string;
  INBOUND_EMAIL_DOMAIN: string;
  PLATFORM_MAILBOX_ORGANIZATION_ID?: string;
  IMAGES: ImagesBinding;
  PLAID_CLIENT_ID?: string;
  PLAID_ENV?: "development" | "production" | "sandbox";
  PLAID_REDIRECT_URI?: string;
  PLAID_SECRET?: string;
  PLAID_TOKEN_ENCRYPTION_KEY?: string;
  /** What Plaid charges per connection per month, such as "0.30". */
  PLAID_TRANSACTIONS_MONTHLY_USD?: string;
  STRIPE_PRO_PRICE_ID?: string;
  STRIPE_PRO_LEGACY_PRICE_IDS?: string;
  STRIPE_PORTAL_CONFIGURATION_ID?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STORAGE: R2Bucket;
}

export interface StoredObjectRow {
  folder_id: string | null;
  id: string;
  object_key: string;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
}

export function toStoredObject(row: StoredObjectRow): StoredObject {
  return {
    folderId: row.folder_id,
    id: row.id,
    objectKey: row.object_key,
    filename: row.filename,
    contentType: row.content_type,
    size: row.size,
    createdAt: row.created_at,
  };
}
