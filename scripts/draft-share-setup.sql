-- 초안 공유 링크 (2026-12-22)
-- Supabase SQL Editor 에 통째로 붙여 넣고 Run. (다시 실행해도 괜찮음)
--  · 인도자(본인)나 관리자가 초안의 '공유'를 누르면 추측하기 어려운 링크 열쇠(share_token)를 만들어 줌
--  · 링크를 받은 사람은 열쇠로 그 초안 하나만 볼 수 있음 (수정은 못 함). 열쇠 칸은 밖에서 읽을 수 없음
--  · 초안이 공개되면 같은 링크가 공개된 콘티로 넘어감
-- (conti-draft-setup.sql 을 먼저 실행해 둔 상태여야 함)

alter table public.conti_entry add column if not exists share_token text;
create unique index if not exists conti_entry_share_token on public.conti_entry (share_token) where share_token is not null;

-- 공유 열쇠 받기: 본인(이름+번호) 또는 관리자(비밀번호)만
create or replace function public.draft_share(p_key text, p_name text, p_pass text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare is_admin boolean := public.is_talk_admin(p_pass); chk json; cur public.conti_entry; tok text;
begin
  if not is_admin then
    chk := public._leader_check(p_name, p_pass);
    if not (chk->>'ok')::boolean then return chk; end if;
  end if;
  select * into cur from public.conti_entry where key = trim(coalesce(p_key, ''));
  if not found or cur.deleted or not cur.draft then return json_build_object('ok', false, 'error', 'notdraft'); end if;
  if not is_admin and cur.leader <> trim(p_name) then return json_build_object('ok', false, 'error', 'owner'); end if;
  tok := cur.share_token;
  if tok is null then
    tok := encode(gen_random_bytes(12), 'hex');
    update public.conti_entry set share_token = tok where key = cur.key;
  end if;
  return json_build_object('ok', true, 'token', tok);
end $$;
grant execute on function public.draft_share(text, text, text) to anon, authenticated;

-- 링크로 초안 보기: 열쇠가 맞는 초안 하나만
create or replace function public.draft_view(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare cur public.conti_entry;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{24}$' then return json_build_object('ok', false); end if;
  select * into cur from public.conti_entry where share_token = p_token;
  if not found or cur.deleted then return json_build_object('ok', false); end if;
  if not cur.draft then return json_build_object('ok', true, 'published', true, 'key', cur.key); end if;
  return json_build_object('ok', true, 'key', cur.key, 'leader', cur.leader, 'note', cur.note);
end $$;
grant execute on function public.draft_view(text) to anon, authenticated;
