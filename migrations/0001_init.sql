CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO config VALUES ('import','0'),('release','0'),('sunday','1997-01-05'),('daily','1997-01-01'),('author_page','1'),('lock_until','0');
CREATE TABLE IF NOT EXISTS jobs (url TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', tries INTEGER NOT NULL DEFAULT 0, detail TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status,kind,created);
CREATE TABLE IF NOT EXISTS entries (url TEXT PRIMARY KEY, title TEXT NOT NULL, original_date TEXT NOT NULL, author TEXT NOT NULL, evidence TEXT NOT NULL, body TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS entries_date ON entries(original_date,url);
CREATE TABLE IF NOT EXISTS releases (day TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE REFERENCES entries(url), released_at TEXT NOT NULL);
