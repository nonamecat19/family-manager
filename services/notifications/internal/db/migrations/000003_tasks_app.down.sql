DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM push_tokens WHERE app = 'tasks') THEN
        RAISE EXCEPTION 'cannot downgrade push token app constraint while tasks tokens exist';
    END IF;
END $$;

ALTER TABLE push_tokens
    DROP CONSTRAINT push_tokens_app_check,
    ADD CONSTRAINT push_tokens_app_check CHECK (app IN ('notes', 'finance', 'recipes'));
