-- V0.2 migration: add legacy ledger, import catalog, batch, and origin provenance
ALTER TABLE life_transactions DROP CONSTRAINT IF EXISTS life_transactions_ledger_id_check;
ALTER TABLE life_transactions ADD CONSTRAINT life_transactions_ledger_id_check
  CHECK (ledger_id IN ('personal', 'family', 'business', 'legacy'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'life_transactions_owner_id_unique'
  ) THEN
    ALTER TABLE life_transactions ADD CONSTRAINT life_transactions_owner_id_unique UNIQUE (owner_sub, id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS life_import_catalog (
  owner_sub TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('wallet', 'category')),
  id TEXT NOT NULL,
  label TEXT NOT NULL CHECK (length(label) > 0),
  tx_type TEXT NOT NULL DEFAULT '' CHECK (tx_type IN ('', 'income', 'expense')),
  PRIMARY KEY (owner_sub, kind, id),
  CHECK ((kind = 'wallet' AND tx_type = '') OR (kind = 'category' AND tx_type <> ''))
);

CREATE TABLE IF NOT EXISTS life_import_batch (
  owner_sub TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source = 'moneylover-full'),
  digest TEXT NOT NULL,
  item_count INTEGER NOT NULL CHECK (item_count > 0),
  totals JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_sub, source, digest),
  UNIQUE (owner_sub, source)
);

CREATE TABLE IF NOT EXISTS life_import_origin (
  owner_sub TEXT NOT NULL,
  source TEXT NOT NULL,
  digest TEXT NOT NULL,
  occurrence_key TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  source_row_id TEXT NOT NULL,
  raw_record JSONB NOT NULL,
  PRIMARY KEY (owner_sub, source, occurrence_key),
  UNIQUE (transaction_id),
  FOREIGN KEY (owner_sub, transaction_id) REFERENCES life_transactions (owner_sub, id) ON DELETE RESTRICT,
  FOREIGN KEY (owner_sub, source, digest) REFERENCES life_import_batch (owner_sub, source, digest)
);
