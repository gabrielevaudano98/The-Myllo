-- #62: myllo_quote_content ignora le note interne sul luogo dei lavori (lo snapshot non le contiene),
-- così una revisione non risulta «diverged» per loro. Se marcate per il PDF, contano.
DO $$
DECLARE
  work jsonb := '{"subject":"a","workSite":{"address":"Via Uno 1","notes":"chiavi dal portiere"}}';
  sent jsonb := '{"subject":"a","workSite":{"address":"Via Uno 1"}}';
  marked jsonb := '{"workSite":{"address":"Via Uno 1","notes":"suonare","notesInPdf":true}}';
BEGIN
  ASSERT public.myllo_quote_content(work) = public.myllo_quote_content(sent), 'note interne contate';
  ASSERT public.myllo_quote_content(marked) -> 'workSite' ->> 'notes' = 'suonare', 'note stampate perse';
  ASSERT public.myllo_quote_content(marked || '{"workSite":{"sameAsClient":true,"notesInPdf":true,"notes":"x"}}') -> 'workSite' -> 'notes' IS NULL, 'uguale al cliente';
  ASSERT public.myllo_quote_content(sent) IS DISTINCT FROM public.myllo_quote_content('{"subject":"a","workSite":{"address":"Via Due 2"}}'), 'indirizzo ignorato';
  ASSERT public.myllo_quote_content('{"subject":"a"}') = '{"subject":"a"}'::jsonb, 'documento senza luogo';
  ASSERT public.myllo_quote_content(NULL) = '{}'::jsonb, 'null';
END $$;
