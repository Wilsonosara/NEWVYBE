create table if not exists public.vybe_style_items (
  id text primary key,
  name text not null,
  category text not null check (category in ('top', 'bottom', 'dress', 'hair', 'shoe', 'accessory')),
  color text not null,
  style text not null default 'casual',
  available_to_all boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.vybe_style_avatars (
  user_id uuid primary key references auth.users(id) on delete cascade,
  appearance jsonb not null default '{"skin":"#a96d4f","hair":"#241a18","hairStyle":"locs","top":"#a78bfa","topItem":"top-lilac","bottom":"#33305c","bottomItem":"bottom-indigo","shoe":"#f1eee9","shoeItem":"shoe-cream","shoeStyle":"sneaker","accessory":"earrings","background":"#f2eaff","face":"soft","eyes":"almond","eyebrows":"natural","nose":"rounded","mouth":"smile","body":"average","pose":"runway"}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.vybe_style_items drop constraint if exists vybe_style_items_category_check;
alter table public.vybe_style_items add constraint vybe_style_items_category_check
  check (category in ('top', 'bottom', 'dress', 'hair', 'shoe', 'accessory'));

create table if not exists public.vybe_style_owned_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null references public.vybe_style_items(id) on delete cascade,
  acquired_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

create table if not exists public.vybe_style_outfits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  appearance jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vybe_style_outfits_user_updated_idx
  on public.vybe_style_outfits (user_id, updated_at desc);

insert into public.vybe_style_items (id, name, category, color, style) values
  ('top-lilac', 'Lilac day tee', 'top', '#a78bfa', 'casual'),
  ('top-cream', 'Everyday cream', 'top', '#eadcc4', 'casual'),
  ('top-coral', 'Coral statement', 'top', '#f07d68', 'party'),
  ('top-jacket', 'Violet statement jacket', 'top', '#6b4cc2', 'streetwear'),
  ('top-hoodie', 'Soft weekend hoodie', 'top', '#557b92', 'casual'),
  ('bottom-indigo', 'Indigo trousers', 'bottom', '#33305c', 'casual'),
  ('bottom-sand', 'Sand wide-leg', 'bottom', '#c9a878', 'casual'),
  ('bottom-onyx', 'Onyx trousers', 'bottom', '#25252d', 'formal'),
  ('bottom-skirt', 'Pleated midi skirt', 'bottom', '#a74c65', 'party'),
  ('dress-plum', 'Plum evening dress', 'dress', '#773b78', 'formal'),
  ('dress-sunrise', 'Sunrise dress', 'dress', '#ef9b77', 'party'),
  ('hair-coils', 'Natural coils', 'hair', '#241a18', 'casual'),
  ('hair-copper', 'Copper curls', 'hair', '#a84f32', 'casual'),
  ('shoe-cream', 'Cream trainers', 'shoe', '#f1eee9', 'casual'),
  ('shoe-onyx', 'Onyx boots', 'shoe', '#27252d', 'streetwear'),
  ('shoe-gold', 'Evening heels', 'shoe', '#b89357', 'formal'),
  ('accessory-gold', 'Gold earrings', 'accessory', '#d6aa58', 'formal'),
  ('accessory-glasses', 'Studio glasses', 'accessory', '#423849', 'casual')
on conflict (id) do nothing;

alter table public.vybe_style_items enable row level security;
alter table public.vybe_style_avatars enable row level security;
alter table public.vybe_style_owned_items enable row level security;
alter table public.vybe_style_outfits enable row level security;

drop policy if exists "Style catalogue is readable by signed-in users" on public.vybe_style_items;
create policy "Style catalogue is readable by signed-in users"
  on public.vybe_style_items for select to authenticated using (true);

drop policy if exists "Users manage their own style avatar" on public.vybe_style_avatars;
create policy "Users manage their own style avatar"
  on public.vybe_style_avatars for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Users read their own style items" on public.vybe_style_owned_items;
create policy "Users read their own style items"
  on public.vybe_style_owned_items for select to authenticated using (user_id = auth.uid());

drop policy if exists "Users manage their own style outfits" on public.vybe_style_outfits;
create policy "Users manage their own style outfits"
  on public.vybe_style_outfits for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select on public.vybe_style_items to authenticated;
grant select, insert, update, delete on public.vybe_style_avatars to authenticated;
grant select on public.vybe_style_owned_items to authenticated;
grant select, insert, update, delete on public.vybe_style_outfits to authenticated;
