ALTER TABLE task_reminders ADD COLUMN IF NOT EXISTS push_delivered_at TIMESTAMPTZ;

UPDATE task_reminders SET push_delivered_at = acked_at WHERE acked_at IS NOT NULL AND push_delivered_at IS NULL;

CREATE INDEX IF NOT EXISTS task_reminders_push_due ON task_reminders (remind_at, id) WHERE push_delivered_at IS NULL;
