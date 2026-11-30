-- Path setup answers are saved as the option's text. The copy sweep
-- (PR 0) reworded options that had em dashes or British spellings, so saved
-- answers are rewritten to the new wording; otherwise the setup form would
-- show them unselected. Only whole values that exactly equal an old option
-- are touched (a quoted JSON string match), never free text a member typed.
-- Safe to re-run. Run before 2026-11-30_workspaces.sql, which copies
-- path_answers into workspaces.settings.

create or replace function pg_temp.reword(j jsonb) returns jsonb language plpgsql immutable as $$
declare
  s text := j::text;
  pair text[];
begin
  if j is null then return null; end if;
  foreach pair slice 1 in array array[
    ['None — need income now',          'None, need income now'],
    ['Not started — no audience yet',   'Not started, no audience yet'],
    ['No — faceless',                   'No, faceless'],
    ['Group programme',                 'Group program'],
    ['No — I would hire',               'No, I would hire'],
    ['Alcohol licence',                 'Alcohol license'],
    ['Music licence',                   'Music license'],
    ['None — it must be made to order', 'None, it must be made to order'],
    ['A fulfilment service',            'A fulfillment service'],
    ['Nothing to ship — digital',       'Nothing to ship (digital)'],
    ['None — being first is the plan',  'None, being first is the plan'],
    ['Partly — with no-code tools',     'Partly, with no-code tools'],
    ['Partly — with AI help',           'Partly, with AI help']
  ] loop
    s := replace(s, to_jsonb(pair[1])::text, to_jsonb(pair[2])::text);
  end loop;
  return s::jsonb;
end $$;

update public.profiles set path_answers = pg_temp.reword(path_answers)
 where path_answers is distinct from pg_temp.reword(path_answers);
update public.profiles set saved_paths = pg_temp.reword(saved_paths)
 where saved_paths is not null and saved_paths is distinct from pg_temp.reword(saved_paths);
