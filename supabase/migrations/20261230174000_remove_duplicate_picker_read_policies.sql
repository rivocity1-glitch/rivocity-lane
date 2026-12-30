-- Remove legacy broad Picker policies that duplicate the newer scoped
-- SECURITY DEFINER task-aware policies. This reduces repeated RLS joins while
-- keeping Picker visibility tied to order/task rows for the active worker's vendor.
DROP POLICY IF EXISTS "Picker can read vendor order items" ON public.order_items;
DROP POLICY IF EXISTS "Picker can read vendor orders" ON public.orders;
