-- This conversion is also performed automatically at application startup.
-- It preserves existing tender codes while allowing values such as 1.0 and 1.1.
ALTER TABLE public.boq_items
  ALTER COLUMN item_no TYPE VARCHAR(50)
  USING item_no::text;
