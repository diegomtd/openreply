CREATE TYPE "InstagramPlan" AS ENUM ('ESSENCIAL', 'VENDAS');

ALTER TABLE "Workspace" ADD COLUMN "commercialPlan" "InstagramPlan";
ALTER TABLE "PilotApplication" ADD COLUMN "requestedPlan" TEXT;
