CREATE OR REPLACE FUNCTION fpl_cortex.claim_manager(
  p_fpl_manager_id bigint,
  p_owner_user_id uuid,
  p_display_name text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, fpl_cortex
AS $$
DECLARE
  claimed_manager_id uuid;
BEGIN
  INSERT INTO fpl_cortex.managers (fpl_manager_id, owner_user_id, display_name)
  VALUES (p_fpl_manager_id, p_owner_user_id, p_display_name)
  ON CONFLICT (fpl_manager_id) DO UPDATE
    SET owner_user_id = EXCLUDED.owner_user_id,
        display_name = COALESCE(EXCLUDED.display_name, managers.display_name),
        updated_at = now()
    WHERE managers.owner_user_id IS NULL
       OR managers.owner_user_id = EXCLUDED.owner_user_id
  RETURNING id INTO claimed_manager_id;

  IF claimed_manager_id IS NULL THEN
    RAISE EXCEPTION 'This FPL team is already linked to another account.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN claimed_manager_id;
END;
$$;

REVOKE ALL ON FUNCTION fpl_cortex.claim_manager(bigint, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fpl_cortex.claim_manager(bigint, uuid, text) TO service_role;
