UPDATE clients
SET due_date = (
      SELECT p.previous_due_date FROM payments p
      WHERE p.client_id = clients.id
        AND p.new_due_date = clients.due_date
        AND (p.amount_cents = 33000
             OR (p.client_name = 'Valter Araujo' AND p.amount_cents = 30000))
      ORDER BY p.id DESC LIMIT 1
    ),
    updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (
  SELECT 1 FROM payments p
  WHERE p.client_id = clients.id
    AND p.new_due_date = clients.due_date
    AND (p.amount_cents = 33000
         OR (p.client_name = 'Valter Araujo' AND p.amount_cents = 30000))
);
--> statement-breakpoint
DELETE FROM receipts WHERE payment_id IN (
  SELECT id FROM payments
  WHERE amount_cents = 33000
     OR (client_name = 'Valter Araujo' AND amount_cents = 30000
         AND client_id NOT IN (SELECT id FROM clients))
);
--> statement-breakpoint
DELETE FROM pc_gamer_entries WHERE payment_id IN (
  SELECT id FROM payments
  WHERE amount_cents = 33000
     OR (client_name = 'Valter Araujo' AND amount_cents = 30000
         AND client_id NOT IN (SELECT id FROM clients))
);
--> statement-breakpoint
DELETE FROM payments
WHERE amount_cents = 33000
   OR (client_name = 'Valter Araujo' AND amount_cents = 30000
       AND client_id NOT IN (SELECT id FROM clients));
