-- M-004c - searching children and guardians by name (KF-S2-CHILD-011; Domain Part 9).
--
-- `name_search_key` turns a name, and what someone typed, into the same form: lower
-- case, no accents or tashkeel, one spelling for the letters that people mix up in
-- Arabic (alef, taa marbuta, alef maqsura, hamza carriers), single spaces. LIKE's own
-- characters are dropped, so that a typed `%` matches nothing special.
--
-- Rollback: deploy the previous image, which does not read the columns.

CREATE FUNCTION name_search_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  -- With its dictionary named, unaccent() does not depend on any setting.
  SELECT btrim(regexp_replace(
    translate(
      lower(public.unaccent('public.unaccent'::regdictionary, p_name)),
      -- The first ten become a plain letter. The rest are removed.
      U&'\0623\0625\0622\0671\0649\0629\0624\0626\0643\06A9'
        || U&'\064B\064C\064D\064E\064F\0650\0651\0652\0670\0640' || '%_\',
      U&'\0627\0627\0627\0627\064A\0647\0648\064A\0643\0643'
    ),
    '\s+', ' ', 'g'
  ))
$$;

ALTER TABLE "children"
  ADD COLUMN "search_ar" TEXT GENERATED ALWAYS AS (name_search_key("name_ar")) STORED,
  ADD COLUMN "search_en" TEXT GENERATED ALWAYS AS (name_search_key("name_en")) STORED;

ALTER TABLE "guardians"
  ADD COLUMN "search_name" TEXT GENERATED ALWAYS AS (name_search_key("full_name")) STORED;

-- The tenant is not in the index: btree_gin is not installed, and a name narrows more.
CREATE INDEX "children_search_ar" ON "children" USING gin ("search_ar" gin_trgm_ops);
CREATE INDEX "children_search_en" ON "children" USING gin ("search_en" gin_trgm_ops);
CREATE INDEX "guardians_search_name" ON "guardians" USING gin ("search_name" gin_trgm_ops);
