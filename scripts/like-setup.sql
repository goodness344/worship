-- 좋아요 저장소 만들기
-- Supabase → SQL Editor에 통째로 붙여 넣고 Run (다시 실행해도 괜찮음)
-- 한 기기(폰·컴퓨터)에서 콘티마다 한 번씩만 누를 수 있고, 다시 누르면 취소됨

create table if not exists public.conti_like (
  conti_key text not null check (char_length(conti_key) between 1 and 200),
  owner_token text not null check (char_length(owner_token) between 16 and 64),
  created_at timestamptz not null default now(),
  primary key (conti_key, owner_token)
);
alter table public.conti_like enable row level security;

drop policy if exists "like read" on public.conti_like;
create policy "like read" on public.conti_like for select to anon, authenticated using (true);

-- 누른 사람 표시(owner_token)는 밖에서 못 읽게: 콘티 이름만 공개, 쓰기는 아래 함수로만
revoke all on public.conti_like from anon, authenticated;
grant select (conti_key) on public.conti_like to anon, authenticated;

create or replace function public.set_like(p_key text, p_token text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_key is null or char_length(p_key) not between 1 and 200 then return; end if;
  if p_token is null or char_length(p_token) not between 16 and 64 then return; end if;
  if p_on then
    insert into public.conti_like (conti_key, owner_token) values (p_key, p_token) on conflict do nothing;
  else
    delete from public.conti_like where conti_key = p_key and owner_token = p_token;
  end if;
end $$;
revoke all on function public.set_like(text, text, boolean) from public;
grant execute on function public.set_like(text, text, boolean) to anon, authenticated;
