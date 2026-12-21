-- 콘티 초안 기능 (2026-12-22)
-- Supabase(goodness.jsk 계정, 프로젝트 worship) → SQL Editor 에 통째로 붙여 넣고 Run. (다시 실행해도 괜찮음)
--
--  · 초안(draft=true)은 누구나 읽는 목록에서 빠짐 → 사이트 폴더(GitHub)로 복사되지도, 카톡 공유 미리보기가 만들어지지도 않음
--  · 초안은 인도자 번호로 확인한 본인(또는 관리자 비밀번호)만 list_drafts 로 읽음
--  · 이미 공개된 콘티도 초안으로 되돌릴 수 있음: 공개 목록(conti_entry_pub)에 "지워짐" 표시만 남기고 내용은 비움
--    → 사이트에서 사라지고, 자동 갱신이 사이트 폴더(GitHub)의 노트·미리보기도 지움 (이미 본 사람·GitHub 기록에는 남을 수 있음)
-- (conti-entry-setup.sql, talk-setup.sql 을 먼저 실행해 둔 상태여야 함)

alter table public.conti_entry add column if not exists draft boolean not null default false;
alter table public.conti_entry add column if not exists was_public boolean not null default false;   -- 한 번이라도 공개됐던 콘티 (초안으로 되돌려도 '지워짐' 표시를 공개 목록에 남김)

-- 누구나 읽는 목록: 초안 제외
drop policy if exists "entry read" on public.conti_entry;
create policy "entry read" on public.conti_entry for select to anon, authenticated using (not draft);
grant select (draft) on public.conti_entry to anon, authenticated;   -- 정책이 이 칸을 봐야 해서 (공개 행은 항상 false)

-- 사이트와 자동 갱신이 읽는 공개 목록: 초안은 내용을 비우고 "지워짐"으로 보임. 처음부터 초안인 것은 아예 안 나옴
create or replace view public.conti_entry_pub as
  select key, leader, case when draft then '' else note end as note, (deleted or draft) as deleted, updated_at
  from public.conti_entry where not draft or was_public;
grant select on public.conti_entry_pub to anon, authenticated;

-- 등록·수정: 마지막에 p_draft (초안 여부) 가 늘었음. 예전 함수는 지움
drop function if exists public.conti_save(text, text, text, boolean, text, text);
create or replace function public.conti_save(p_key text, p_leader text, p_note text, p_new boolean, p_name text, p_pass text, p_draft boolean default false)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  is_admin boolean := public.is_talk_admin(p_pass);
  chk json; cur public.conti_entry; owner text;
begin
  p_key := trim(coalesce(p_key, '')); p_leader := trim(coalesce(p_leader, ''));
  p_draft := coalesce(p_draft, false);
  if p_key !~ '^\d{4}-\d{2}-\d{2} \S' or char_length(p_key) > 80 or p_key ~ '[/\\#?%*:|"<>]' or p_key ~ '\.\.' then
    return json_build_object('ok', false, 'error', 'key');
  end if;
  if char_length(coalesce(p_note, '')) not between 20 and 60000 or p_leader = '' then
    return json_build_object('ok', false, 'error', 'note');
  end if;

  if not is_admin then
    chk := public._leader_check(p_name, p_pass);
    if not (chk->>'ok')::boolean then return chk; end if;
    if p_leader <> trim(p_name) then return json_build_object('ok', false, 'error', 'owner'); end if;
  end if;

  select * into cur from public.conti_entry where key = p_key;
  if p_new and found and not cur.deleted then return json_build_object('ok', false, 'error', 'exists'); end if;
  if not is_admin and not p_new then
    owner := coalesce(cur.leader, regexp_replace(p_key, '^.*\s', ''));
    if owner <> trim(p_name) then return json_build_object('ok', false, 'error', 'owner'); end if;
  end if;
  -- 옵시디언 노트에서 온 콘티(이 표에 행이 없음)는 사이트에서 한 번 저장한 뒤에야 초안으로 되돌릴 수 있음
  if p_draft and not p_new and not found then
    return json_build_object('ok', false, 'error', 'published');
  end if;

  insert into public.conti_entry (key, leader, note, deleted, draft, was_public, updated_at, updated_by)
  values (p_key, p_leader, p_note, false, p_draft, false, now(), case when is_admin then '관리자' else trim(p_name) end)
  on conflict (key) do update set leader = excluded.leader, note = excluded.note, deleted = false, draft = excluded.draft,
    was_public = public.conti_entry.was_public or (not public.conti_entry.draft and not public.conti_entry.deleted),
    updated_at = now(), updated_by = excluded.updated_by;
  return json_build_object('ok', true, 'key', p_key, 'draft', p_draft);
end $$;
grant execute on function public.conti_save(text, text, text, boolean, text, text, boolean) to anon, authenticated;

-- 초안 목록: 인도자(이름+번호)는 자기 초안만, 관리자(비밀번호, 이름은 빈칸)는 전부
-- 결과: 초안 배열 [{key,leader,note,updated_at},...]  또는 번호가 틀리면 {"ok":false,"error":"wrong"...}
create or replace function public.list_drafts(p_name text, p_pass text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare is_admin boolean := public.is_talk_admin(p_pass); chk json;
begin
  if not is_admin then
    chk := public._leader_check(p_name, p_pass);
    if not (chk->>'ok')::boolean then return chk; end if;
  end if;
  return coalesce((
    select json_agg(json_build_object('key', key, 'leader', leader, 'note', note, 'updated_at', updated_at) order by key)
    from public.conti_entry
    where draft and not deleted and (is_admin or leader = trim(p_name))
  ), '[]'::json);
end $$;
grant execute on function public.list_drafts(text, text) to anon, authenticated;
