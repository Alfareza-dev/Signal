-- DropIndex
DROP INDEX "MonitoredAccount_handle_key";

-- CreateIndex
CREATE UNIQUE INDEX "MonitoredAccount_platform_handle_key" ON "MonitoredAccount"("platform", "handle");
