CREATE OR REPLACE FUNCTION fpl_cortex.sync_manager_profile(
  p_fpl_manager_id bigint,
  p_display_name text
)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, fpl_cortex
AS $$
  INSERT INTO fpl_cortex.managers (fpl_manager_id, display_name)
  VALUES (p_fpl_manager_id, p_display_name)
  ON CONFLICT (fpl_manager_id) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        updated_at = now()
  RETURNING id;
$$;

REVOKE ALL ON FUNCTION fpl_cortex.sync_manager_profile(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fpl_cortex.sync_manager_profile(bigint, text) TO service_role;
