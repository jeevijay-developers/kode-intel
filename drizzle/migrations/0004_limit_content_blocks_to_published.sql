DROP POLICY IF EXISTS "Content blocks are viewable by everyone" ON public.page_content_blocks;
CREATE POLICY "Published content blocks are viewable" ON public.page_content_blocks FOR SELECT
USING (
  public.is_admin(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.book_pages p JOIN public.digital_books b ON b.id = p.digital_book_id
    WHERE p.id = page_content_blocks.page_id AND p.is_published = true AND b.is_published = true
  )
);
CREATE INDEX IF NOT EXISTS page_content_blocks_page_id_idx ON public.page_content_blocks (page_id);