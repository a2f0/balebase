-- Plaid bills each connected bank (an Item) for every UTC calendar month it
-- exists in, until /item/remove. One row per connection says when that was.
-- It has no foreign keys because a billed month must outlive the connection.
-- Deleting a connection that Plaid removed leaves only the months it was
-- billed for, with nothing that names the connection or its organization.
CREATE TABLE plaid_item_usage (
  connection_id TEXT NOT NULL PRIMARY KEY,
  -- Null once the connection is deleted.
  organization_id TEXT,
  -- Plaid's ID, kept only while Plaid still has the Item. For a connection
  -- deleted without removing its Item, it is all that is left to identify it.
  plaid_item_id TEXT,
  connected_at TEXT NOT NULL,
  -- When the Item was removed at Plaid. Null means Plaid still bills it.
  removed_at TEXT,
  -- When our connection row was deleted with its Item still at Plaid.
  deleted_at TEXT
);
CREATE INDEX plaid_item_usage_period
  ON plaid_item_usage(connected_at, removed_at);

INSERT INTO plaid_item_usage
  (connection_id, organization_id, plaid_item_id, connected_at, removed_at)
SELECT id, organization_id,
  CASE WHEN disconnected_at IS NULL THEN plaid_item_id END,
  created_at, disconnected_at
FROM plaid_items;

CREATE TRIGGER plaid_item_usage_connected AFTER INSERT ON plaid_items
BEGIN
  INSERT INTO plaid_item_usage
    (connection_id, organization_id, plaid_item_id, connected_at, removed_at)
  VALUES (NEW.id, NEW.organization_id,
    CASE WHEN NEW.disconnected_at IS NULL THEN NEW.plaid_item_id END,
    NEW.created_at, NEW.disconnected_at);
END;

CREATE TRIGGER plaid_item_usage_removed
AFTER UPDATE OF disconnected_at ON plaid_items
WHEN NEW.disconnected_at IS NOT NULL AND OLD.disconnected_at IS NULL
BEGIN
  UPDATE plaid_item_usage
  SET removed_at = NEW.disconnected_at, plaid_item_id = NULL
  WHERE connection_id = NEW.id;
END;

-- Plaid keeps billing an Item whose connection is deleted without removing it,
-- so that row keeps what it takes to have Plaid remove it.
CREATE TRIGGER plaid_item_usage_deleted AFTER DELETE ON plaid_items
BEGIN
  UPDATE plaid_item_usage
  SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE connection_id = OLD.id AND removed_at IS NULL;
  UPDATE plaid_item_usage
  SET connection_id = lower(hex(randomblob(16))),
    organization_id = NULL,
    connected_at = substr(connected_at, 1, 7) || '-01T00:00:00.000Z',
    removed_at = substr(removed_at, 1, 7) || '-01T00:00:00.000Z'
  WHERE connection_id = OLD.id AND removed_at IS NOT NULL;
END;
