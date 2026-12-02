-- 소통(댓글) 저장소 만들기
-- Supabase → SQL Editor에 통째로 붙여 넣고, 맨 아래 '관리자비밀번호'만 원하는 비밀번호로 바꾼 뒤 Run
-- (다시 실행해도 괜찮음)

create extension if not exists pgcrypto with schema extensions;

-- 1) 소통 글
create table if not exists public.conti_talk (
  id bigint generated always as identity primary key,
  conti_key text not null,
  name text not null check (char_length(name) between 1 and 20),
  body text not null check (char_length(body) between 1 and 500),
  owner_token text not null check (char_length(owner_token) between 16 and 64),
  created_at timestamptz not null default now()
);
create index if not exists conti_talk_key_idx on public.conti_talk (conti_key, created_at);
alter table public.conti_talk enable row level security;

drop policy if exists "talk read" on public.conti_talk;
create policy "talk read" on public.conti_talk for select to anon, authenticated using (true);
drop policy if exists "talk write" on public.conti_talk;
create policy "talk write" on public.conti_talk for insert to anon, authenticated with check (true);

-- 글쓴이 표시(owner_token)는 밖에서 못 읽게: 필요한 칸만 공개
revoke all on public.conti_talk from anon, authenticated;
grant select (id, conti_key, name, body, created_at) on public.conti_talk to anon, authenticated;
grant insert (conti_key, name, body, owner_token) on public.conti_talk to anon, authenticated;

-- 2) 관리자 비밀번호 (암호화해서 보관, 밖에서 못 읽음)
create table if not exists public.talk_admin (id int primary key default 1 check (id = 1), pass_hash text not null);
alter table public.talk_admin enable row level security;
revoke all on public.talk_admin from anon, authenticated;

create or replace function public.set_talk_admin(p_pass text) returns void
language sql security definer set search_path = public, extensions as $$
  insert into public.talk_admin (id, pass_hash) values (1, crypt(p_pass, gen_salt('bf')))
  on conflict (id) do update set pass_hash = excluded.pass_hash;
$$;
revoke all on function public.set_talk_admin(text) from public, anon, authenticated;

create or replace function public.is_talk_admin(p_pass text) returns boolean
language sql security definer set search_path = public, extensions as $$
  select exists (select 1 from public.talk_admin where pass_hash = crypt(coalesce(p_pass, ''), pass_hash));
$$;
grant execute on function public.is_talk_admin(text) to anon, authenticated;

-- 3) 지우기: 글 쓴 사람(같은 기기) 또는 관리자만
create or replace function public.delete_talk(p_id bigint, p_token text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  delete from public.conti_talk
   where id = p_id
     and (owner_token = p_token or public.is_talk_admin(p_token));
  get diagnostics n = row_count;
  return n > 0;
end $$;
grant execute on function public.delete_talk(bigint, text) to anon, authenticated;

-- 4) 관리자 비밀번호 정하기 ← '관리자비밀번호'를 바꿔서 실행
select public.set_talk_admin('관리자비밀번호');
