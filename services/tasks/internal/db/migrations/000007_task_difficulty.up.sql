ALTER TABLE tasks ADD COLUMN IF NOT EXISTS difficulty TEXT
    CHECK (difficulty IN ('easy', 'medium', 'hard'));
