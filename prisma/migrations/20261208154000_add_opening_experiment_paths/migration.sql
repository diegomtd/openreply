ALTER TABLE "Automation" ADD COLUMN "bonusMessageB" TEXT;
ALTER TABLE "AutomationStep"
    ADD COLUMN "messageB" TEXT,
    ADD COLUMN "delayMinutesB" INTEGER,
    ADD COLUMN "conditionB" "StepCondition";
ALTER TABLE "DmLog" ADD COLUMN "experimentStage" TEXT;
