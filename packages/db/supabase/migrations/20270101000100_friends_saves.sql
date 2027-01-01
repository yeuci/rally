-- Saves that friends can read: a game asks for the slot its friends wrote, e.g. the monster each of them saved last
-- in Stitched Up. Pinned by test/friends-saves.test.ts.
--
--   * A slot is shared by its name alone: every slot that starts with `friends-` can be read by the writer's accepted
--     friends, every other slot stays private as before. Written with save_put like any save; no new table, so export,
--     deletion and the 8-slot cap already cover it.
--   * Such a slot holds less than 8 KB of JSON (game_saves_friends_size), because friends_saves hands out many at once.
--   * friends_saves(p_game_id, p_slot, p_limit) -> the friends' rows, newest first. Left out: anybody blocked either
--     way and anybody whose `privacy.games` is 'private' (private.can_view, as the activity feed and public_profile_games).
--   * What is in the data was written by the other player's device. The game must check it like any input and must not
--     show free text from it; the username comes from profiles.
--
--   game_saves itself stays owner-only (RLS and grants unchanged): this function is the only way to a friend's slot.

alter table public.game_saves add constraint game_saves_friends_size
  check (slot not like 'friends-%' or octet_length(data::text) < 8192);

create or replace function public.friends_saves(p_game_id text, p_slot text, p_limit int default 50)
returns table (user_id uuid, username text, data jsonb, updated_at timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  v_uid uuid := private.require_member();
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  if p_slot is null or p_slot not like 'friends-%' then
    raise exception 'INVALID: only slots that start with friends- are shared' using errcode = 'invalid_parameter_value';
  end if;
  return query
    select p.id, p.username::text, s.data, s.updated_at
      from public.friendships f
      join public.profiles p on p.id = case when f.user_id = v_uid then f.friend_id else f.user_id end
      join public.game_saves s on s.user_id = p.id and s.game_id = p_game_id and s.slot = p_slot
     where f.status = 'accepted' and (f.user_id = v_uid or f.friend_id = v_uid)
       and private.can_view(p.id, v_uid, 'games')
     order by s.updated_at desc, p.username
     limit v_limit;
end $$;

revoke execute on function public.friends_saves(text, text, int) from public, anon;
grant execute on function public.friends_saves(text, text, int) to authenticated, service_role;
