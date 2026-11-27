ALTER TABLE `bl_materials` ADD `photo_worker` text;--> statement-breakpoint
CREATE UNIQUE INDEX `bl_materials_photo_worker_unique` ON `bl_materials` (`photo_worker`);