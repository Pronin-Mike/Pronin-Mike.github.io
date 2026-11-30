-- SECURITY INVOKER needs permission to update the amount in ON CONFLICT.
grant update(amount) on public.shopping_list_items to authenticated;
