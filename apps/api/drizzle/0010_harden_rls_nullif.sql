DROP POLICY IF EXISTS "user_settings_tenant_isolation" ON "user_settings";
--> statement-breakpoint
CREATE POLICY "user_settings_tenant_isolation" ON "user_settings" FOR ALL USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')) WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint
DROP POLICY IF EXISTS "accounts_tenant_isolation" ON "accounts";
--> statement-breakpoint
CREATE POLICY "accounts_tenant_isolation" ON "accounts" FOR ALL USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')) WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint
DROP POLICY IF EXISTS "categories_tenant_isolation" ON "categories";
--> statement-breakpoint
CREATE POLICY "categories_tenant_isolation" ON "categories" FOR ALL USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')) WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint
DROP POLICY IF EXISTS "transactions_tenant_isolation" ON "transactions";
--> statement-breakpoint
CREATE POLICY "transactions_tenant_isolation" ON "transactions" FOR ALL USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')) WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint
DROP POLICY IF EXISTS "recurring_commitments_tenant_isolation" ON "recurring_commitments";
--> statement-breakpoint
CREATE POLICY "recurring_commitments_tenant_isolation" ON "recurring_commitments" FOR ALL USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')) WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint
DROP POLICY IF EXISTS "income_sources_tenant_isolation" ON "income_sources";
--> statement-breakpoint
CREATE POLICY "income_sources_tenant_isolation" ON "income_sources" FOR ALL USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')) WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint
DROP POLICY IF EXISTS "sync_operations_tenant_isolation" ON "sync_operations";
--> statement-breakpoint
CREATE POLICY "sync_operations_tenant_isolation" ON "sync_operations" FOR ALL USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')) WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), ''));
