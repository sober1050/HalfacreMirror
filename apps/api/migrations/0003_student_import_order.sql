-- A batch shares one creation timestamp; preserve the order of imported rows.
ALTER TABLE students ADD COLUMN sort_order integer GENERATED ALWAYS AS IDENTITY;
