UPDATE payments SET paid_at = '2026-12-04' WHERE paid_at = '2026-12-05' AND id IN (SELECT payment_id FROM receipts WHERE number = 1 AND client_name = 'Luz Lima');
--> statement-breakpoint
UPDATE receipts SET paid_at = '2026-12-04' WHERE number = 1 AND client_name = 'Luz Lima' AND paid_at = '2026-12-05';
