-- 소통(댓글) 표 만들기: Supabase → SQL Editor에 통째로 붙여 넣고 Run
create table if not exists public.conti_talk (
  id bigint generated always as identity primary key,
  conti_key text not null,
  name text not null check (char_length(name) between 1 and 20),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists conti_talk_key_idx on public.conti_talk (conti_key, created_at);

alter table public.conti_talk enable row level security;

-- 누구나 읽기, 누구나 쓰기 (고치기·지우기는 Supabase 화면에서만)
drop policy if exists "talk read" on public.conti_talk;
create policy "talk read" on public.conti_talk for select to anon, authenticated using (true);
drop policy if exists "talk write" on public.conti_talk;
create policy "talk write" on public.conti_talk for insert to anon, authenticated
  with check (char_length(name) between 1 and 20 and char_length(body) between 1 and 500);

grant select, insert on public.conti_talk to anon, authenticated;
