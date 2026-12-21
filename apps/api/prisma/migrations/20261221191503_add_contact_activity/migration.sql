-- CreateTable
CREATE TABLE "ContactActivity" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contactId" TEXT NOT NULL,
    -- SQLite stores Prisma enums as text. Enforce the same values for direct writes.
    "type" TEXT NOT NULL CHECK ("type" IN ('CONTACT_UPDATED', 'TAG_ADDED', 'TAG_REMOVED')),
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContactActivity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ContactActivity_contactId_createdAt_id_idx" ON "ContactActivity"("contactId", "createdAt", "id");
