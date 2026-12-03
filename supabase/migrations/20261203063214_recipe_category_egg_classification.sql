create or replace function app_private.classify_recipe_type(p_title text,p_context text default '') returns text[]
language sql immutable set search_path=pg_catalog as $$
 select coalesce(array_agg(kind order by ordinal),array[case when lower(p_context) ~ 'бульон|варите суп' then 'Суп' else 'Основное блюдо' end]) from (values
('Суп','суп|борщ|щи |^щи$|уха|рассольник|солянка',0),
('Салат','салат|винегрет',1),
('Блины и оладьи','блин|олад|панкейк|сырник',2),
('Блюдо из яиц','омлет|яичниц|шакшук|^запеч[её]нные яйца',3),
('Бутерброд','бутерброд|сэндвич|тост|гренк',4),
('Каша','каша',5),
('Пельмени и вареники','пельмен|вареник',6),
('Пицца','пицц',7),
('Паста','паста|макарон|спагетти',8),
('Напиток','смузи|компот|морс|коктейль|кисель',9),
('Выпечка','вафл|пирог|булоч|кекс|печень',10),
('Десерт','десерт|творог с|творожная запеканка|йогурт с',11),
('Соус','^соус',12),
('Гарнир','^пюре|^рис отвар|^гречка отвар',13)
 ) rules(kind,pattern,ordinal) where lower(p_title) ~ pattern;
$$;
-- Correct a clear case found while reviewing the automatic assignment report.
alter table public.dishes disable trigger dishes_touch;
update public.dishes set dish_types=array['Блюдо из яиц'] where lower(title) ~ '^запеч[её]нные яйца' and dish_types=array['Основное блюдо'];
alter table public.dishes enable trigger dishes_touch;
update app_private.recipe_category_migration a set assigned_types=d.dish_types,needs_review=false from public.dishes d where d.id=a.id and lower(d.title) ~ '^запеч[её]нные яйца';
notify pgrst,'reload schema';
