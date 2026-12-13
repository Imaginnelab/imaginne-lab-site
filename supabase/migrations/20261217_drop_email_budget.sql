-- The store no longer counts its own e-mails (20261216_email_budget): Resend's free plan stops
-- by itself at its daily and monthly quota and never bills more, and the site records every
-- e-mail it refuses (security event 'email_unsent', reason 'limit'). The 'email_unsent' kind
-- added by 20261216 stays.
begin;

drop function if exists public.take_email_slot(integer, integer, text);
drop table if exists public.email_sends;

commit;
