CREATE TABLE "PilotApplication" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "instagramUsername" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PilotApplication_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PilotApplication_email_instagramUsername_key" ON "PilotApplication"("email", "instagramUsername");
CREATE INDEX "PilotApplication_createdAt_id_idx" ON "PilotApplication"("createdAt", "id");
