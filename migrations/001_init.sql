CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  description TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  paid_by INTEGER NOT NULL REFERENCES users(id),
  split_type TEXT NOT NULL CHECK (split_type IN ('50_50','percentage','custom','equal')),
  split_value TEXT,
  date DATE NOT NULL,
  is_private INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','claimed','confirmed')),
  receipt_path TEXT,
  recurring_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_expenses_household_date ON expenses(household_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_status ON expenses(payment_status);

CREATE TABLE IF NOT EXISTS expense_splits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount REAL NOT NULL,
  paid INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_expense_splits_expense ON expense_splits(expense_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_user ON expense_splits(user_id, paid);

-- Categorías por defecto para gastos. Idempotentes (no se duplican si ya existen).
INSERT INTO categories (household_id, name, icon, color, kind)
  SELECT NULL, 'Comida', 'utensils', '#ef4444', 'expense'
  WHERE NOT EXISTS (SELECT 1 FROM categories WHERE household_id IS NULL AND name = 'Comida' AND kind = 'expense');
INSERT INTO categories (household_id, name, icon, color, kind)
  SELECT NULL, 'Hogar', 'home', '#f97316', 'expense'
  WHERE NOT EXISTS (SELECT 1 FROM categories WHERE household_id IS NULL AND name = 'Hogar' AND kind = 'expense');
INSERT INTO categories (household_id, name, icon, color, kind)
  SELECT NULL, 'Transporte', 'car', '#eab308', 'expense'
  WHERE NOT EXISTS (SELECT 1 FROM categories WHERE household_id IS NULL AND name = 'Transporte' AND kind = 'expense');
INSERT INTO categories (household_id, name, icon, color, kind)
  SELECT NULL, 'Ocio', 'gamepad-2', '#22c55e', 'expense'
  WHERE NOT EXISTS (SELECT 1 FROM categories WHERE household_id IS NULL AND name = 'Ocio' AND kind = 'expense');
INSERT INTO categories (household_id, name, icon, color, kind)
  SELECT NULL, 'Salud', 'heart-pulse', '#06b6d4', 'expense'
  WHERE NOT EXISTS (SELECT 1 FROM categories WHERE household_id IS NULL AND name = 'Salud' AND kind = 'expense');
INSERT INTO categories (household_id, name, icon, color, kind)
  SELECT NULL, 'Suscripciones', 'credit-card', '#a855f7', 'expense'
  WHERE NOT EXISTS (SELECT 1 FROM categories WHERE household_id IS NULL AND name = 'Suscripciones' AND kind = 'expense');
INSERT INTO categories (household_id, name, icon, color, kind)
  SELECT NULL, 'Otros', 'tag', '#94a3b8', 'expense'
  WHERE NOT EXISTS (SELECT 1 FROM categories WHERE household_id IS NULL AND name = 'Otros' AND kind = 'expense');
