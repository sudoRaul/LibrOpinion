-- ════════════════════════════════════════════════════════════════════════════
-- Tests de la frontera de seguridad (RLS + triggers) con pgTAP.
--   npx supabase db start      # Postgres local en Docker, aplica las migraciones
--   npm run test:db            # = supabase test db (SOLO contra la base local)
-- Todo corre dentro de una transacción que se deshace al final: no deja datos.
-- ════════════════════════════════════════════════════════════════════════════
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- ── Reparto ─────────────────────────────────────────────────────────────────
--   autora    cuenta pública: una cita pública y una privada
--   privada   cuenta privada: una cita pública
--   seguidor  sigue a «privada» y ella le ha aceptado
--   pendiente ha pedido seguir a «privada» (sin aceptar)
--   extrano   sin relación con nadie
--   bloqueado bloqueado por «autora» (antes la seguía)
--   baneado   cuenta baneada, con una cita pública
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'autora@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'privada@test.local'),
  ('00000000-0000-0000-0000-00000000000c', 'seguidor@test.local'),
  ('00000000-0000-0000-0000-00000000000d', 'pendiente@test.local'),
  ('00000000-0000-0000-0000-00000000000e', 'extrano@test.local'),
  ('00000000-0000-0000-0000-00000000000f', 'bloqueado@test.local'),
  ('00000000-0000-0000-0000-000000000010', 'baneado@test.local');
-- El trigger handle_new_user ya ha creado sus perfiles; les doy username.
update public.profiles set username = split_part((select email from auth.users u where u.id = profiles.id), '@', 1)
 where id in (select id from auth.users where email like '%@test.local');
update public.profiles set is_private = true where id = '00000000-0000-0000-0000-00000000000b';

-- Baneo: is_banned está protegido por un trigger (solo lo cambia un admin). Lo
-- desactivo SOLO para preparar este dato; más abajo se testea que protege.
alter table public.profiles disable trigger protect_privileged_profile_columns_trg;
update public.profiles set is_banned = true, ban_reason = 'test' where id = '00000000-0000-0000-0000-000000000010';
alter table public.profiles enable trigger protect_privileged_profile_columns_trg;

insert into public.books (id, title, author) values
  ('00000000-0000-0000-0000-0000000000b1', 'Libro de prueba', 'Anónimo');
insert into public.quotes (id, user_id, book_id, content, is_private) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000b1', 'Cita pública de la autora', false),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000b1', 'Cita privada de la autora', true),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 'Cita de la cuenta privada', false),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-0000000000b1', 'Cita del bloqueado', false),
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000000b1', 'Cita del baneado', false);

-- Follows: el trigger decide el estado según la privacidad del destino.
insert into public.follows (follower_id, following_id) values
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000a');

select is(
  (select status from public.follows where follower_id = '00000000-0000-0000-0000-00000000000d'
     and following_id = '00000000-0000-0000-0000-00000000000b'),
  'pending',
  'seguir a una cuenta privada crea una solicitud pendiente'
);
-- «privada» acepta al seguidor (el pendiente sigue sin aceptar).
update public.follows set status = 'accepted'
 where follower_id = '00000000-0000-0000-0000-00000000000c' and following_id = '00000000-0000-0000-0000-00000000000b';

-- «autora» bloquea a «bloqueado», que la seguía.
insert into public.blocks (blocker_id, blocked_id) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000f');
select is(
  (select count(*)::int from public.follows
    where (follower_id, following_id) in (('00000000-0000-0000-0000-00000000000f'::uuid, '00000000-0000-0000-0000-00000000000a'::uuid),
                                          ('00000000-0000-0000-0000-00000000000a'::uuid, '00000000-0000-0000-0000-00000000000f'::uuid))),
  0,
  'bloquear rompe los follows entre ambos'
);

-- ── Citas privadas ──────────────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000a2'), 1,
  'la autora ve su propia cita privada');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000a2'), 0,
  'nadie más ve una cita privada');
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000a1'), 1,
  'una cita pública de una cuenta pública la ve cualquiera con sesión');

-- ── Cuentas privadas ────────────────────────────────────────────────────────
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000b2'), 0,
  'un extraño no ve las citas de una cuenta privada');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000b2'), 1,
  'un seguidor aceptado sí ve las citas de la cuenta privada');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000b2'), 0,
  'una solicitud pendiente no da acceso a las citas');

-- ── Bloqueos (en los dos sentidos) ──────────────────────────────────────────
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000a1'), 0,
  'el bloqueado no ve las citas de quien le bloqueó');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000f1'), 0,
  'quien bloquea tampoco ve las citas del bloqueado');

-- ── Baneo ───────────────────────────────────────────────────────────────────
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000010","role":"authenticated"}';
select is((select count(*)::int from public.quotes), 0,
  'un baneado no puede leer ninguna cita');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-000000000101'), 0,
  'el contenido de un baneado se oculta a los demás');

-- ── Columnas privilegiadas de profiles ──────────────────────────────────────
-- La RLS deja editar el propio perfil, pero el trigger repone las columnas de
-- moderación: ni hacerse admin ni quitarse un baneo.
update public.profiles set is_admin = true where id = '00000000-0000-0000-0000-00000000000e';
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000010","role":"authenticated"}';
update public.profiles set is_banned = false where id = '00000000-0000-0000-0000-000000000010';
reset role;
select is((select is_admin from public.profiles where id = '00000000-0000-0000-0000-00000000000e'), false,
  'un usuario no puede hacerse admin editando su perfil');
select is((select is_banned from public.profiles where id = '00000000-0000-0000-0000-000000000010'), true,
  'un baneado no puede quitarse el baneo editando su perfil');

-- ── Visitante sin sesión (permalink público) ────────────────────────────────
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000a1'), 1,
  'sin sesión se ve una cita pública de una cuenta pública');
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000b2'), 0,
  'sin sesión no se ven citas de cuentas privadas');
select is((select count(*)::int from public.quotes where id = '00000000-0000-0000-0000-0000000000a2'), 0,
  'sin sesión no se ven citas privadas');
reset role;

select * from finish();
rollback;
