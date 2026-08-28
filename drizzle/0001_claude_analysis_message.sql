ALTER TABLE "analysis_runs" ADD COLUMN "gmail_message_id" uuid;
--> statement-breakpoint
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_gmail_message_id_gmail_messages_id_fk" FOREIGN KEY ("gmail_message_id") REFERENCES "public"."gmail_messages"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "analysis_runs_message_unique" ON "analysis_runs" USING btree ("gmail_message_id");
