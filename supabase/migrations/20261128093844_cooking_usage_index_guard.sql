-- JSON numbers are required for recipe-slot identity: "0" and "00" must not
-- be accepted as distinct keys that both resolve to slot zero.
alter table app_private.cook_operations
  add constraint cook_operations_numeric_usage_indices
  check (request_usage is null or (
    jsonb_typeof(request_usage) = 'array'
    and not jsonb_path_exists(request_usage, '$[*] ? (@.index.type() != "number")')
  ));
