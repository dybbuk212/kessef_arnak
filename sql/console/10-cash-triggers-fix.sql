-- =====================================================================
-- 10 — CORRECTIFS CAISSE : triggers UPDATE/DELETE + audit des mouvements
-- Le trigger INSERT (09 : trg_cash_movement_balance) mettait le solde à
-- jour à la création seulement : toute correction/suppression de
-- mouvement laissait current_balance_centimes faux. Ce fichier ajoute
-- les triggers symétriques. Idempotent. À exécuter dans la console D1.
-- =====================================================================

CREATE TRIGGER IF NOT EXISTS trg_cash_movement_update
AFTER UPDATE ON cash_movements
BEGIN
  -- Annuler l'ancien mouvement
  UPDATE cash_registers
  SET current_balance_centimes = current_balance_centimes -
    CASE WHEN OLD.movement_type = 'IN' THEN OLD.amount_centimes ELSE -OLD.amount_centimes END
  WHERE id = OLD.cash_register_id;
  -- Appliquer le nouveau
  UPDATE cash_registers
  SET current_balance_centimes = current_balance_centimes +
    CASE WHEN NEW.movement_type = 'IN' THEN NEW.amount_centimes ELSE -NEW.amount_centimes END
  WHERE id = NEW.cash_register_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_cash_movement_delete
AFTER DELETE ON cash_movements
BEGIN
  UPDATE cash_registers
  SET current_balance_centimes = current_balance_centimes -
    CASE WHEN OLD.movement_type = 'IN' THEN OLD.amount_centimes ELSE -OLD.amount_centimes END
  WHERE id = OLD.cash_register_id;
END;

-- Audit des mouvements de caisse (triggers séparés INSERT/UPDATE/DELETE :
-- NEW/OLD n'existent pas pour tous les événements dans un trigger unique)
CREATE TRIGGER IF NOT EXISTS trg_audit_cash_insert
AFTER INSERT ON cash_movements
BEGIN
  INSERT INTO audit_log (id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), 'cash_movements', NEW.id, 'INSERT', NULL,
    json_object('amount_centimes', NEW.amount_centimes, 'type', NEW.movement_type,
                'cash_register_id', NEW.cash_register_id),
    'system'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_cash_update
AFTER UPDATE ON cash_movements
BEGIN
  INSERT INTO audit_log (id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), 'cash_movements', NEW.id, 'UPDATE',
    json_object('amount_centimes', OLD.amount_centimes, 'type', OLD.movement_type,
                'cash_register_id', OLD.cash_register_id),
    json_object('amount_centimes', NEW.amount_centimes, 'type', NEW.movement_type,
                'cash_register_id', NEW.cash_register_id),
    'system'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_cash_delete
AFTER DELETE ON cash_movements
BEGIN
  INSERT INTO audit_log (id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), 'cash_movements', OLD.id, 'DELETE',
    json_object('amount_centimes', OLD.amount_centimes, 'type', OLD.movement_type,
                'cash_register_id', OLD.cash_register_id),
    NULL, 'system'
  );
END;
