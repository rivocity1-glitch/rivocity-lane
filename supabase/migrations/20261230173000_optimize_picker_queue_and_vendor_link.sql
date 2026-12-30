-- Picker performance: index the order_items foreign-key lookup used by
-- the Picker queue and RLS checks. Also support the Picker history filter.
CREATE INDEX IF NOT EXISTS order_items_order_id_idx
  ON public.order_items (order_id);

CREATE INDEX IF NOT EXISTS order_item_picking_tasks_vendor_worker_status_idx
  ON public.order_item_picking_tasks (vendor_id, worker_id, status, picked_at DESC);

-- Reconciliation must be idempotent and must not lock/update an existing worker
-- on every Picker page refresh. The unique auth_user_id constraint serializes
-- concurrent first-time inserts; an existing inactive worker stays inactive.
CREATE OR REPLACE FUNCTION public.ensure_picker_vendor_link()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_picker record;
  v_worker record;
BEGIN
  SELECT p.id, p.auth_user_id, p.full_name, p.application_status,
         p.registration_source, p.created_by_vendor_id
    INTO v_picker
  FROM public.picker_profiles p
  WHERE p.auth_user_id = (SELECT auth.uid());

  IF v_picker.id IS NULL THEN
    RAISE EXCEPTION 'Picker profile not found';
  END IF;

  IF v_picker.registration_source IS DISTINCT FROM 'vendor'
     OR v_picker.created_by_vendor_id IS NULL THEN
    RAISE EXCEPTION 'This Picker uses the independent registration flow';
  END IF;

  IF v_picker.application_status <> 'approved' THEN
    RAISE EXCEPTION 'Picker application is not approved';
  END IF;

  SELECT w.id, w.vendor_id, w.status
    INTO v_worker
  FROM public.vendor_workers w
  WHERE w.auth_user_id = v_picker.auth_user_id;

  IF v_worker.id IS NULL THEN
    INSERT INTO public.vendor_workers(vendor_id, auth_user_id, worker_name, status)
    VALUES (
      v_picker.created_by_vendor_id,
      v_picker.auth_user_id,
      v_picker.full_name,
      'active'
    )
    ON CONFLICT (auth_user_id) DO NOTHING;

    SELECT w.id, w.vendor_id, w.status
      INTO v_worker
    FROM public.vendor_workers w
    WHERE w.auth_user_id = v_picker.auth_user_id;
  END IF;

  IF v_worker.vendor_id IS DISTINCT FROM v_picker.created_by_vendor_id THEN
    RAISE EXCEPTION 'Vendor-created Picker link does not match its original vendor';
  END IF;

  RETURN jsonb_build_object(
    'worker_id', v_worker.id,
    'vendor_id', v_worker.vendor_id,
    'status', v_worker.status
  );
END;
$function$;
