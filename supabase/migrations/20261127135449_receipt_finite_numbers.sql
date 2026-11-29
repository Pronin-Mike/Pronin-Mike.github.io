-- NOT VALID preserves existing rows; all new/changed rows must satisfy the contract.
alter table public.receipts add constraint receipts_finite_money
check(total_amount is null or (total_amount::text not in ('NaN','Infinity','-Infinity') and total_amount >= 0 and total_amount=round(total_amount,2))) not valid;
alter table public.receipt_items add constraint receipt_items_finite_values check(
  (total_price is null or (total_price::text not in ('NaN','Infinity','-Infinity') and total_price>=0 and total_price=round(total_price,2)))
  and (unit_price is null or (unit_price::text not in ('NaN','Infinity','-Infinity') and unit_price>=0))
  and (receipt_quantity is null or (receipt_quantity::text not in ('NaN','Infinity','-Infinity') and receipt_quantity>0))
  and (fridge_amount is null or (fridge_amount::text not in ('NaN','Infinity','-Infinity') and fridge_amount>0))
  and (package_amount is null or (package_amount::text not in ('NaN','Infinity','-Infinity') and package_amount>0))
) not valid;
alter table public.product_aliases add constraint product_aliases_finite_package
check(package_amount is null or (package_amount::text not in ('NaN','Infinity','-Infinity') and package_amount>0)) not valid;
