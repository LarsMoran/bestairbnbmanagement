import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const leadStatusEnum = pgEnum("lead_status", ["incoming", "scheduled", "warm", "cold"]);
export const processingStatusEnum = pgEnum("processing_status", [
  "queued",
  "parsing",
  "analyzed",
  "drafted",
  "failed",
]);
export const proposalStatusEnum = pgEnum("proposal_status", ["generated", "synced", "edited", "failed"]);
export const jobStatusEnum = pgEnum("job_status", ["pending", "running", "completed", "failed"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

export const mailboxAccounts = pgTable("mailbox_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  encryptedRefreshToken: text("encrypted_refresh_token"),
  lastHistoryId: text("last_history_id"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  ...timestamps,
});

export const zones = pgTable("zones", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
  active: boolean("active").default(true).notNull(),
  ...timestamps,
});

export const zonePostalCodes = pgTable(
  "zone_postal_codes",
  {
    zoneId: uuid("zone_id").notNull().references(() => zones.id, { onDelete: "cascade" }),
    postalCode: text("postal_code").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.zoneId, table.postalCode] }),
    uniqueIndex("zone_postal_code_unique").on(table.postalCode),
  ],
);

export const services = pgTable("services", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description").notNull(),
  active: boolean("active").default(true).notNull(),
  ...timestamps,
});

export const zoneServices = pgTable(
  "zone_services",
  {
    zoneId: uuid("zone_id").notNull().references(() => zones.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").notNull().references(() => services.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.zoneId, table.serviceId] })],
);

export const properties = pgTable(
  "properties",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    normalizedAddress: text("normalized_address").notNull(),
    displayAddress: text("display_address").notNull(),
    postalCode: text("postal_code"),
    propertyType: text("property_type"),
    bedrooms: integer("bedrooms"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    ...timestamps,
  },
  (table) => [index("properties_normalized_address_idx").on(table.normalizedAddress)],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    propertyId: uuid("property_id").references(() => properties.id, { onDelete: "set null" }),
    zoneId: uuid("zone_id").references(() => zones.id, { onDelete: "set null" }),
    status: leadStatusEnum("status").default("incoming").notNull(),
    processingStatus: processingStatusEnum("processing_status").default("queued").notNull(),
    processingAttempts: integer("processing_attempts").default(0).notNull(),
    coldReason: text("cold_reason"),
    analysisConfidence: integer("analysis_confidence"),
    ...timestamps,
  },
  (table) => [
    index("leads_status_idx").on(table.status),
    index("leads_contact_email_idx").on(table.contactEmail),
  ],
);

export const gmailMessages = pgTable(
  "gmail_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mailboxAccountId: uuid("mailbox_account_id")
      .notNull()
      .references(() => mailboxAccounts.id, { onDelete: "cascade" }),
    gmailMessageId: text("gmail_message_id").notNull(),
    gmailThreadId: text("gmail_thread_id").notNull(),
    fromAddress: text("from_address"),
    subject: text("subject"),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("gmail_messages_provider_unique").on(table.mailboxAccountId, table.gmailMessageId),
    index("gmail_messages_thread_idx").on(table.gmailThreadId),
  ],
);

export const leadMessages = pgTable(
  "lead_messages",
  {
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    gmailMessageId: uuid("gmail_message_id")
      .notNull()
      .references(() => gmailMessages.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.leadId, table.gmailMessageId] })],
);

export const analysisRuns = pgTable(
  "analysis_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    gmailMessageId: uuid("gmail_message_id").references(() => gmailMessages.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputHash: text("input_hash").notNull(),
    output: jsonb("output").$type<Record<string, unknown>>().notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("analysis_runs_message_unique").on(table.gmailMessageId)],
);

export const proposals = pgTable(
  "proposals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    gmailDraftId: text("gmail_draft_id"),
    subject: text("subject").notNull(),
    htmlBody: text("html_body").notNull(),
    textBody: text("text_body").notNull(),
    version: integer("version").default(1).notNull(),
    status: proposalStatusEnum("status").default("generated").notNull(),
    ...timestamps,
  },
  (table) => [index("proposals_lead_idx").on(table.leadId)],
);

export const calendarEventLinks = pgTable(
  "calendar_event_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    googleEventId: text("google_event_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    summary: text("summary"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("calendar_event_provider_unique").on(table.googleEventId)],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("audit_events_lead_idx").on(table.leadId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: text("type").notNull(),
    status: jobStatusEnum("status").default("pending").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(5).notNull(),
    runAfter: timestamp("run_after", { withTimezone: true }).defaultNow().notNull(),
    lastError: text("last_error"),
    ...timestamps,
  },
  (table) => [index("jobs_claim_idx").on(table.status, table.runAfter)],
);
