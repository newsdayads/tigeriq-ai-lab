-- TigerIQ Life V0.1 schema for PostgreSQL 16
CREATE TABLE IF NOT EXISTS life_transactions (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  ledger_id TEXT NOT NULL CHECK (ledger_id IN ('personal', 'family', 'business')),
  tx_type TEXT NOT NULL CHECK (tx_type IN ('income', 'expense')),
  amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
  wallet_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  tx_date DATE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  report_flag TEXT NOT NULL DEFAULT 'normal' CHECK (report_flag IN ('normal', 'excluded')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  client_request_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_life_tx_owner_req
  ON life_transactions (owner_sub, client_request_id);

CREATE INDEX IF NOT EXISTS idx_life_tx_owner_date
  ON life_transactions (owner_sub, tx_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_life_tx_ledger_status
  ON life_transactions (owner_sub, ledger_id, status);
