INSERT INTO bl_settings (key,value) SELECT 'worker_counter_offset',CAST(16-count(*) AS TEXT) FROM bl_workers w WHERE w.deleted=0 AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.status='approved') ON CONFLICT(key) DO UPDATE SET value=excluded.value;
--> statement-breakpoint
INSERT INTO bl_settings (key,value) VALUES ('worker_counter_started_at',strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(key) DO NOTHING;
