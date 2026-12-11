-- Overview: the weekly check-in becomes a weekly goal the member works toward.
-- A goal can be counted automatically from the project (new leads, customers
-- won, income, evidence, testimonials, tests finished), by the member's own
-- count, or simply checked off. (Applied 2026-12-11.)
alter table public.checkins add column if not exists goal text check (goal is null or char_length(goal) <= 200);
alter table public.checkins add column if not exists goal_measure text not null default 'none' check (goal_measure in ('none', 'count', 'leads', 'customers', 'income', 'evidence', 'testimonials', 'tests'));
alter table public.checkins add column if not exists goal_target numeric check (goal_target is null or (goal_target > 0 and goal_target <= 100000000));
alter table public.checkins add column if not exists goal_progress numeric not null default 0 check (goal_progress >= 0 and goal_progress <= 100000000);
alter table public.checkins add column if not exists goal_done boolean not null default false;
