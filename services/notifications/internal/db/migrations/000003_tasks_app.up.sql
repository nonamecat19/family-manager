ALTER TABLE push_tokens
    DROP CONSTRAINT push_tokens_app_check,
    ADD CONSTRAINT push_tokens_app_check CHECK (app IN ('notes', 'finance', 'recipes', 'tasks'));
