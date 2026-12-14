-- 인도자 직접 등록 (2026-12-14)
-- Supabase(goodness.jsk 계정, 프로젝트 worship) → SQL Editor 에 통째로 붙여 넣고 Run.
-- 맨 아래 '인도자 번호 정하기'의 번호 4자리만 바꿔서 실행. (다시 실행해도 괜찮음, 번호도 다시 정해짐)
--
--  · conti_leader : 인도자 이름 + 번호(암호화). 밖에서 못 읽음. 5번 틀리면 10분 잠금
--  · conti_entry  : 사이트에서 등록한 콘티(노트 마크다운 그대로). 누구나 읽기, 쓰기는 아래 함수로만
--  · 지우기는 관리자(소통 관리자 비밀번호)만. 지운 콘티는 deleted=true 로 남겨서 GitHub 노트도 지우게 함
-- (소통 저장소 talk-setup.sql 을 먼저 실행해 둔 상태여야 함: is_talk_admin 사용)

create extension if not exists pgcrypto with schema extensions;

-- 1) 인도자 번호
create table if not exists public.conti_leader (
  name text primary key check (char_length(name) between 1 and 20),
  pin_hash text not null,
  fails int not null default 0,
  locked_until timestamptz
);
alter table public.conti_leader enable row level security;
revoke all on public.conti_leader from anon, authenticated;

-- 관리자만 (SQL Editor 에서): 번호 정하기·바꾸기
create or replace function public.set_leader_pin(p_name text, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_pin !~ '^\d{4}$' then raise exception '번호는 숫자 4자리'; end if;
  insert into public.conti_leader (name, pin_hash) values (trim(p_name), crypt(p_pin, gen_salt('bf')))
  on conflict (name) do update set pin_hash = excluded.pin_hash, fails = 0, locked_until = null;
end $$;
revoke all on function public.set_leader_pin(text, text) from public, anon, authenticated;

-- 번호가 있는 인도자 이름 (사이트 목록용)
create or replace function public.leader_names() returns setof text
language sql security definer set search_path = public as $$
  select name from public.conti_leader order by name;
$$;
grant execute on function public.leader_names() to anon, authenticated;

-- 번호 확인: {"ok":true} / {"ok":false,"error":"wrong","left":3} / {"ok":false,"error":"locked","minutes":7} / {"ok":false,"error":"none"}
-- (틀린 횟수를 남겨야 해서 예외를 던지지 않고 결과로 돌려줌)
create or replace function public._leader_check(p_name text, p_pin text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare r public.conti_leader;
begin
  select * into r from public.conti_leader where name = trim(coalesce(p_name, '')) for update;
  if not found then return json_build_object('ok', false, 'error', 'none'); end if;
  if r.locked_until is not null and r.locked_until > now() then
    return json_build_object('ok', false, 'error', 'locked', 'minutes', ceil(extract(epoch from r.locked_until - now()) / 60));
  end if;
  if r.pin_hash = crypt(coalesce(p_pin, ''), r.pin_hash) then
    update public.conti_leader set fails = 0, locked_until = null where name = r.name;
    return json_build_object('ok', true);
  end if;
  if r.fails + 1 >= 5 then
    update public.conti_leader set fails = 0, locked_until = now() + interval '10 minutes' where name = r.name;
    return json_build_object('ok', false, 'error', 'locked', 'minutes', 10);
  end if;
  update public.conti_leader set fails = r.fails + 1 where name = r.name;
  return json_build_object('ok', false, 'error', 'wrong', 'left', 5 - (r.fails + 1));
end $$;
revoke all on function public._leader_check(text, text) from public, anon, authenticated;

create or replace function public.check_leader(p_name text, p_pin text) returns json
language sql security definer set search_path = public as $$
  select public._leader_check(p_name, p_pin);
$$;
grant execute on function public.check_leader(text, text) to anon, authenticated;

-- 2) 사이트에서 등록한 콘티
create table if not exists public.conti_entry (
  key text primary key,                 -- 노트 이름 "2026-12-20 주일예배 김진승" (소통 글이 여기에 묶임, 수정해도 안 바뀜)
  leader text not null,                 -- 이 콘티를 고칠 수 있는 인도자
  note text not null default '',        -- 옵시디언 노트 마크다운 그대로
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.conti_entry enable row level security;
drop policy if exists "entry read" on public.conti_entry;
create policy "entry read" on public.conti_entry for select to anon, authenticated using (true);
revoke all on public.conti_entry from anon, authenticated;
grant select (key, leader, note, deleted, updated_at) on public.conti_entry to anon, authenticated;

-- 등록·수정: 인도자 번호(자기 콘티만) 또는 관리자 비밀번호(모두)
--   p_new = true  : 새 콘티 (같은 이름이 있으면 'exists')
--   p_new = false : 기존 콘티 수정 (주인: 표에 있으면 그 leader, 옵시디언에서 올린 콘티면 노트 이름 끝 단어)
create or replace function public.conti_save(p_key text, p_leader text, p_note text, p_new boolean, p_name text, p_pass text)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  is_admin boolean := public.is_talk_admin(p_pass);
  chk json; cur public.conti_entry; owner text;
begin
  p_key := trim(coalesce(p_key, '')); p_leader := trim(coalesce(p_leader, ''));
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

  insert into public.conti_entry (key, leader, note, deleted, updated_at, updated_by)
  values (p_key, p_leader, p_note, false, now(), case when is_admin then '관리자' else trim(p_name) end)
  on conflict (key) do update set leader = excluded.leader, note = excluded.note, deleted = false,
    updated_at = now(), updated_by = excluded.updated_by;
  return json_build_object('ok', true, 'key', p_key);
end $$;
grant execute on function public.conti_save(text, text, text, boolean, text, text) to anon, authenticated;

-- 지우기: 관리자만
create or replace function public.conti_delete(p_key text, p_pass text) returns json
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_talk_admin(p_pass) then return json_build_object('ok', false, 'error', 'admin'); end if;
  insert into public.conti_entry (key, leader, note, deleted, updated_at, updated_by)
  values (trim(p_key), '', '', true, now(), '관리자')
  on conflict (key) do update set deleted = true, updated_at = now(), updated_by = '관리자';
  return json_build_object('ok', true);
end $$;
grant execute on function public.conti_delete(text, text) to anon, authenticated;

-- 3) 인도자 번호 정하기 ← 숫자 4자리를 바꿔서 실행 (나중에 한 사람만 바꿀 때도 이 줄만 실행)
select public.set_leader_pin('김진승', '0000');
select public.set_leader_pin('박효국', '0000');
select public.set_leader_pin('문지선', '0000');
select public.set_leader_pin('장은아', '0000');
