DROP INDEX "users_email_unique";--> statement-breakpoint
CREATE INDEX "organizer_members_user_id_idx" ON "organizer_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "events_organizer_status_starts_idx" ON "events" USING btree ("organizer_id","status","starts_at");--> statement-breakpoint
CREATE INDEX "events_public_discovery_idx" ON "events" USING btree ("status","visibility","starts_at");--> statement-breakpoint
CREATE INDEX "venues_organizer_id_idx" ON "venues" USING btree ("organizer_id");--> statement-breakpoint
CREATE INDEX "ticket_types_event_id_idx" ON "ticket_types" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "bookings_user_id_idx" ON "bookings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "bookings_event_status_idx" ON "bookings" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "bookings_pending_expires_idx" ON "bookings" USING btree ("expires_at") WHERE "bookings"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "booking_items_ticket_type_id_idx" ON "booking_items" USING btree ("ticket_type_id");--> statement-breakpoint
CREATE INDEX "payments_booking_id_idx" ON "payments" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "payments_provider_order_idx" ON "payments" USING btree ("provider","provider_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree (lower("email"));