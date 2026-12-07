-- 콘티 입력 '내 악보 올리기' 저장소 (Supabase Storage)
-- Supabase → SQL Editor 에 통째로 붙여 넣고 Run 한 번.
--   · 버킷 conti-sheets : 누구나 읽기(공개), 사진·PDF만, 한 파일 10MB까지
--   · 올리기: 로그인 없이 가능, 단 '날짜/파일' 모양의 경로만 (예: 2026-12-20/abc.jpg)
--   · 지우기·덮어쓰기: 막음 (관리자만 Supabase 화면에서)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('conti-sheets', 'conti-sheets', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "conti-sheets upload" on storage.objects;
create policy "conti-sheets upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'conti-sheets'
    and name ~ '^\d{4}-\d{2}-\d{2}/[a-z0-9-]+\.(jpg|pdf)$'
  );
