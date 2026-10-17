-- Empty bindings were accepted as absent but still occupied the unique path index.
-- Keep resource identities, valid bindings, and raw role associations unchanged.
UPDATE resources SET path = NULL WHERE path = '';
UPDATE resources SET url = NULL WHERE url = '';
