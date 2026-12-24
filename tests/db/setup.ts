import { afterAll, beforeEach } from "vitest";
import { prisma } from "@/lib/db";

/**
 * Empties the database between tests.
 *
 * Truncating rather than dropping and re-migrating: the schema is stable
 * within a run, and re-migrating per file would dominate the suite's runtime.
 * `CASCADE` takes the foreign keys with it, so the order of the list does not
 * have to be maintained as the schema grows.
 */
export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "Asset", "RentalEvent", "Contract", "CarNotification", "CarRepair",
      "Rental", "Customer", "Car", "ContractCounter", "SubmissionAttempt",
      "AdminUser", "FineNotification", "FineEvent", "FinePaymentProof",
      "FineDocument", "Fine", "PaymentEvent", "Payment", "PayerAlias",
      -- No foreign key, so CASCADE from another table never reaches it. Every
      -- audit table lands here: they are deliberately detached from the rows
      -- they describe, which is exactly what stops CASCADE from clearing them.
      -- "AvailabilityAlert" is here for the same structural reason rather
      -- than as an audit table: it names an organisation without a relation
      -- to one, so nothing cascades into it.
      "CustomerLookup", "AssetAccess", "CarHistoryLookup",
      "AvailabilityAlert", "PaymentRun", "PaymentMailIssue", "OfficeNotice", "Organisation"
    RESTART IDENTITY CASCADE
  `);
}

beforeEach(resetDatabase);

// Without this the pool keeps the worker alive and Vitest waits on it.
afterAll(async () => {
  await prisma.$disconnect();
});
