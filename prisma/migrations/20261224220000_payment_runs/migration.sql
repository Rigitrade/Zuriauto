-- Every run of the payments job: when TWINT's mail was last read, and whether
-- the site could send email then.
CREATE TABLE "PaymentRun" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readError" TEXT,
    "mailError" TEXT,
    "failedMails" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PaymentRun_organisationId_at_idx" ON "PaymentRun"("organisationId", "at");
