-- Reference numbers, verification codes and per-organization sequences for generated documents.
ALTER TABLE "GeneratedDocument" ADD COLUMN "referenceNumber" TEXT;
ALTER TABLE "GeneratedDocument" ADD COLUMN "verificationCode" TEXT;
ALTER TABLE "GeneratedDocument" ADD COLUMN "subjectName" TEXT;
ALTER TABLE "GeneratedDocument" ADD COLUMN "supersededAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "GeneratedDocument_verificationCode_key" ON "GeneratedDocument"("verificationCode");
CREATE UNIQUE INDEX "GeneratedDocument_organizationId_referenceNumber_key" ON "GeneratedDocument"("organizationId", "referenceNumber");

CREATE TABLE "DocumentSequence" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentType" "DocumentType" NOT NULL,
    "year" INTEGER NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentSequence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DocumentSequence_organizationId_documentType_year_key" ON "DocumentSequence"("organizationId", "documentType", "year");

ALTER TABLE "DocumentSequence" ADD CONSTRAINT "DocumentSequence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
