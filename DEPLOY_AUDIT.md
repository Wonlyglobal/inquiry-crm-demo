# Production deployment audit

## 2026-09-20 — publish risk review center phase A

- Authorization: the user explicitly requested production publication after reviewing the local Phase A implementation and its safety boundary.
- Target: Supabase project `plhverjihjilnuhlhlxi` (`WONLY Global / wonly-inquiry-crm / main / PRODUCTION`) and GitHub Pages repository `Wonlyglobal/inquiry-crm-demo`, branch `main`.
- Database: `20260920090000_risk_review_center.sql` was executed in the authenticated production SQL editor and returned `Success. No rows returned`; the hourly deterministic business-risk scan was scheduled without scanning or changing customer ownership during deployment.
- Rollback acceptance: `production-risk-review-center-rollback.sql` returned `risk_cases=true; immutable_events=true; reviewed_rpc=true; anon_review_denied=false`. The transaction was rolled back and left no test risk case, control or audit residue.
- Verification before publication: complete automated suite `285/285`, frontend/module syntax validation and `git diff --check` passed.
- Publication: commit `15c5196` was pushed to `main`; GitHub Pages workflow `35482432790` completed successfully. The live `index.html` and local release file share SHA-256 `c7650355a422c2822e208d35a3013314ad85570764276d9d2d5d303268554c19`, and the live source contains the role-gated risk navigation plus all three risk RPC calls.
- Safety: the release does not automatically delete customers, change inquiry ownership, punish employees or send customer communications. P0/P1 containment is owner-controlled; real session revocation, unified server-side export enforcement and external tamper-resistant archival remain future work.

## 2026-09-18 — live role guide and timestamped change history

- Scope: move Role Guide to the final sidebar position, generate the signed-in account's visible-module summary from the production `roleViewAccess` matrix, filter operating procedures to the current role, and show a newest-first list of timestamped role/process updates.
- Verification: dedicated role tests passed `8/8`; the complete automated suite passed `256/256`; the extracted frontend ES module passed syntax validation and `git diff --check` reported no errors.
- Data safety: the change is frontend-only and does not alter employee roles, inquiries, mail, customers or permissions in the database.

## 2026-09-18 — correct Li Huayan's CRM permission role

- Authorization: after the live smoke test exposed that the market-department account still had owner access, the user confirmed that Li Huayan should use the market role.
- Target: the single active production profile `chloelee@wonlyglobal.com` (`c43bd3c2-6e3a-4228-99c7-dc95f33643f2`).
- Change: updated only `profiles.role` from `owner` to `marketing`, guarded by the exact profile ID, normalized email and previous `owner` value; name, title, department and active state were left unchanged.
- Verification: the production `RETURNING` result reported `team=市场部`, `role=marketing`, `active=true`. A fresh production CRM load immediately used the corrected role.
- Live role acceptance: the navigation exposed only dashboard, market workbench, inquiry overview, scoped customer data, knowledge, role guide, email triage, nurture, research and 360. System settings, personal mailbox, WhatsApp, quotation, fulfillment, assignment pool, public pool and sales reports were absent. An assigned inquiry exposed only research, source/original review, validity, attribution, user-path and company-event tabs; sales communication, follow-up, quotation and fulfillment tabs were absent. The 360 page reported anonymous collaborative evaluation with no access to other employees' results.
- Safety: this acceptance was read-only. No email was classified or moved, no inquiry was converted, no research field was saved, no message was sent and no business record was changed.

## 2026-09-18 — publish audited CRM role responsibility boundaries

- Authorization: the user explicitly requested `发布生产` after the role-overlap implementation and local verification were complete.
- Target: Supabase project `plhverjihjilnuhlhlxi` (`WONLY Global / wonly-inquiry-crm / main / PRODUCTION`) and GitHub Pages repository `Wonlyglobal/inquiry-crm-demo`, branch `main`.
- Database: `20260918130000_role_function_overlap_optimization.sql` first passed a full transaction rollback dry-run through the authenticated Supabase Management API, then was applied to production successfully.
- Rollback acceptance: `production-role-function-overlap-rollback.sql` proved the market hand-off boundary, manager workflow boundary and assigned-sales document duty inside one rolled-back transaction. Final evidence: `trigger=t; market_assigned_message_scope=t; market_quote_scope=t; manager_document_write=f; rollback_audits=0; rollback_documents=0`.
- Frontend and policy scope: one central role matrix now gates navigation and direct view entry; market loses sales execution after assignment; managers retain assignment, approval, audit and qualification review without impersonating sales execution; knowledge authorship and historical import have one accountable role; legacy direct outreach-draft insertion is restricted to owner or assigned sales.
- Verification before publication: complete automated suite `254/254`, frontend ES-module syntax parsing and `git diff --check` passed.
- Publication: implementation commit `928e71a` was pushed to `main`; GitHub Pages workflow `35304582279` completed successfully. A cache-busted production fetch confirmed `roleViewAccess`, the manager-only assignment gate, public-mailbox status and market hidden-detail-tab rules are live.
- Safety: no real inquiry, customer, email, document or employee record was modified by acceptance; all acceptance writes were rolled back and residue counts were zero.

## 2026-09-17 — audited AI suggestion foundation and email-intake triage

- Authorization: the user explicitly confirmed production publication after reviewing the completed local implementation and its safety boundary.
- Database: `20260917094500_ai_suggestion_feedback_foundation.sql` was executed in the authenticated Supabase production SQL editor and returned `Success. No rows returned`.
- Function: `email-intake-ai` and the shared read-only guard were deployed to Supabase project `plhverjihjilnuhlhlxi`.
- Rollback acceptance: `production-ai-suggestion-feedback-rollback.sql` returned `ai_suggestion_feedback_rollback_passed`; suggestion review, modified applied data and audit persistence were proven inside a transaction, while direct authenticated table writes were rejected.
- Final ACL evidence: `table_exists=true; auth_select=true; auth_write=false; readonly_select=true; readonly_write=false; anon_review=false; auth_review=true; readonly_review=false; rollback_rows=0`.
- Safety: the AI treats email content as untrusted, retains only exact source quotes, caps suggestions without verified quotes below 50%, and never automatically converts, deletes, assigns or contacts a customer. No real inquiry was classified during deployment.
- Verification before publication: complete automated suite `218/218`, module syntax check and `git diff --check` passed.
- Publication: implementation commit `9fe3fe5` and rollout record `10b9b47` were pushed to `main`; GitHub Pages workflow `35172131821` completed successfully. A direct production source fetch confirmed `email-intake-ai`, `review_ai_suggestion` and the non-automatic safety message are published.
- Visible acceptance: the production CRM loaded under the existing authorized manager session; Mail Triage showed two pending messages, and opening the newest message displayed the `AI 分拣建议` card and `AI 分析` button. The button was deliberately not invoked, so no real email was classified or changed. Production function inventory reports `email-intake-ai` version `1`, `ACTIVE`, `verify_jwt=true`.

## 2026-09-17 — send and synchronize the accepted #000080 reply

- Scope: controlled internal acceptance reply for inquiry `#000080`; recipient `chloelee@wonlyglobal.com`; subject `Re: RFQ-CRM-20260917-A: 12 Steel Security Doors for Training Center`.
- Authorization: the operator reviewed the recipient, subject and body in CRM and explicitly confirmed sending. The first blocked attempt did not transmit a message.
- Root cause: the original message existed as both a personal Sent copy and a shared-inbox copy. Classifying by the latest copy's stored `direction` incorrectly treated a legitimate reply as proactive outreach.
- Fix: `mailbox-send` now compares the latest message sender with the verified original intake/customer sender, preserving correct reply classification when inbound and outbound mailbox copies coexist. Regression coverage includes this duplicate-copy case.
- Verification: complete automated suite passed 213/213 tests. Production Edge Function `mailbox-send` was deployed from commit `bca3ff2` (`Classify email replies by verified sender`). The direct-reply UI was previously published from commit `e1699b4`; Pages workflow `35169156778` succeeded.
- Send result: CRM reported `Sent · 2026-09-17 09:15:11`; the persisted draft is `sent` with no error.
- Synchronization result: linked messages increased `2→4`; the new Sent and Inbox copies share one RFC Message-ID and both reference the original Message-ID; email follow-ups increased `1→3`; communication-summary versions increased `1→3`.
- Safety: this was an internal controlled acceptance message, not a production-customer communication. No customer record or email was deleted.

## 2026-09-17 — link manually converted mailbox messages to inquiries

- Target: Supabase production project `plhverjihjilnuhlhlxi` and GitHub Pages source `Wonlyglobal/inquiry-crm-demo` branch `main`.
- Reason: converting a reviewed shared-inbox email only updated `email_intake.inquiry_id`; the synchronized `email_messages` copies remained `pending`, so the inquiry could not show the original email, record email follow-up evidence, generate a communication summary, or reliably match later replies.
- Database change: `20260917090000_link_manual_email_conversion_messages.sql` links only exact non-empty RFC Message-ID copies and refuses to overwrite a copy already linked to another inquiry. All mailbox copies are linked for threading; one inbound/shared copy is selected as the canonical follow-up and initial summary source. Existing converted intakes are backfilled idempotently.
- Production application: Supabase CLI dry-run was attempted through both the saved pooler and linked project, but the remote closed both database connections before SQL validation. The saved migration was therefore executed in the authenticated production SQL editor and returned `Success. No rows returned`.
- Acceptance inquiry: `#000080` / `b175fd07-3e21-4060-aeda-e3c869c11847`. Before: `linked messages=0; summaries=0; subject copies=2; states=pending:null,pending:null`. After: `linked messages=2; email-sync follow-ups=1; summaries=1; both copies=matched:manual_intake_conversion; helper installed=true`.
- Frontend change: after a successful conversion, unique inquiry IDs invoke `email-communication-ai` with the `mail_sync` trigger so future conversions receive a complete thread summary in addition to the transaction-safe rules fallback.
- Verification: complete automated suite passed 210/210 tests; `git diff --check` passed. No test inquiry or email was deleted.
- Publication: source commit `a216d6a` (`Link converted emails to inquiry threads`) was pushed to `main`; GitHub Pages workflow `35168509608` completed successfully. A direct production fetch confirmed the published `convertEmailIntakes` invokes `email-communication-ai` after conversion.
- Visible acceptance: after refreshing production CRM and opening #000080 → “分配与跟进”, the page displayed the rules summary, the inbound customer email, the outbound sent copy, and one email-sync timeline item. The optional DeepSeek refresh did not add a second version during this run, but the transaction-safe rules summary remains available and the linkage/reply-thread state is complete.

## 2026-09-16 — deploy audited contact avatar workflow to production

- Target source: GitHub repository `Wonlyglobal/inquiry-crm-demo`, branch `main`.
- Source commit: `4175e89` (`Lock contact writes to audited workflows`). GitHub Pages workflow `35063465724` completed successfully.
- Verification: the complete automated suite passed 206/206 tests before publication.
- Change summary: replace the browser's direct `contacts` update with `set_customer_contact_avatar`; validate active role, current customer scope, caller-owned storage path and uploaded object; write `contact_avatar_updated` audit evidence; prepare revocation of direct authenticated contact mutations.
- Production migration: after the user's explicit confirmation, `20260916100000_lock_contacts_to_workflows.sql` was executed in the authenticated Supabase SQL editor; Supabase returned `Success. No rows returned`.
- Rollback acceptance: the first attempt exposed an ambiguity in the acceptance script's local `actor_id` variable and aborted without committing. The variable was renamed to `test_actor_id`, the transaction was explicitly rolled back, and the corrected acceptance passed with `function=t; anon_execute=f; authenticated_execute=t; authenticated_insert=f; authenticated_update=f; authenticated_delete=f; rollback_objects=0; rollback_audits=0`.
- Safety state: direct authenticated contact mutations are revoked; audited avatar updates remain available; no rollback-test storage object or audit row remains.

## 2026-09-16 — deploy audited follow-up workflow to production

- Target source: GitHub repository `Wonlyglobal/inquiry-crm-demo`, branch `main`.
- Source commit: `9cb639d` (`Lock follow-ups to audited workflows`). GitHub Pages workflow `35062638916` completed successfully.
- Verification: the complete automated suite passed 203/203 tests before publication.
- Production database before deployment: read-only privilege query returned `anon_create=f; auth_insert=t; auth_update=f; auth_delete=f`.
- Production migration: after the user's explicit confirmation, `20260916000000_lock_followups_to_workflows.sql` was executed in the authenticated Supabase SQL editor; Supabase returned `Success. No rows returned`.
- Rollback acceptance: `table=t; anon_create_execute=f; authenticated_create_execute=t; authenticated_insert=f; authenticated_update=f; rollback_followups=0`. The audited create/complete flow and both audit entries were proved inside the transaction; direct insert/update were rejected and no test follow-up remains.
- Final combined permission check: `follow_create=t; follow_complete=t; follow_insert=f; follow_update=f; follow_delete=f; contact_avatar=t; contact_insert=f; contact_update=f; contact_delete=f`.

## 2026-09-03 09:35:41 +08:00 — redefine company events as sourced online milestones

- Targets: GitHub Pages production site and Supabase company record linked to inquiry #000002.
- Executor: Codex acting through the authenticated `Wonlyglobal` GitHub account and the existing production mail-sync service role.
- Reason: company events incorrectly duplicated CRM inquiry signals and even displayed research failures as events; the business owner defined this view as sourced online company milestones with an explicit relationship judgement against the current inquiry.
- Before commit: `9333878a25beaa266c20c20261098773e5e854b7`.
- Before `index.html` SHA-256: `b45c1afe036b5e5b183f7e054927dd58ec759dd37b96e90c1403a056186feb39`.
- Before data retention: the prior and resulting `company_events`, execution time and reason are stored in `audit_logs` under action `company_events_online_research`.
- Change summary: remove operational failure placeholders and duplicate inquiry-derived signals; keep the inquiry only as a timeline anchor; add `direct`, `possible`, `none` and `unknown` relationship judgements with reasons; display source links and preserve manual events.
- #000002 result: online founding event dated 2004-04-20 (`none`) and official mining-license event dated 2020-04-24 (`possible`), plus the current inquiry anchor (`direct`) generated in the UI.
- Reproducibility: the guarded population script is retained at `mail-sync/scripts/populate-mineracao-company-events.mjs`.

## 2026-09-03 09:27:13 +08:00 — reject public-email domains and repair Mineracao Canaa research

- Targets: GitHub Pages production site and Supabase company record linked to inquiry #000002.
- Executor: Codex acting through the authenticated `Wonlyglobal` GitHub account and the existing production mail-sync service role.
- Reason: the autonomous research flow incorrectly treated the contact's Gmail domain as the company's website domain, leaving the company identity and evidence empty.
- Before commit: `bc21bb2439d134f77e1016751d1f39b722e11ea8`.
- Before `index.html` SHA-256: `2d930436eeca4a1aa8af2fc3c6ed8edbcc927c372993ede4c4fb4aa49bc9bed8`.
- Before data retention: the complete company row before and after the correction, executor context, timestamp and reason are stored in `audit_logs` under action `company_research_corrected`.
- Change summary: block public mailbox providers from company-domain matching; fall back to unique company-name plus country matching; correct #000002 to `mineracaocanaa.com.br`; store four confirmed facts, one inbound demand signal and three evidence sources while keeping `research_required` because the website is unavailable and the Gmail contact still requires verification.
- Reproducibility: the guarded one-off repair is retained at `mail-sync/scripts/repair-mineracao-canaa-research.mjs` and refuses to overwrite a later domain correction.

## 2026-09-02 16:50:28 +08:00 — color every inquiry pipeline stage

- Target: GitHub Pages production site `http://crm.foreverdoodle.com/`.
- Executor: Codex acting through the authenticated `Wonlyglobal` GitHub account.
- Reason: historical inquiries can lack an explicit `pending_assignment` history row, which left an already-passed pipeline step looking unentered; the business owner also requested visible color blocks for every stage.
- Before commit: `0d4e0b25b1eb3093f653edde8ed02cba61fc4811`.
- Before `index.html` SHA-256: `9275fce248d49733bc741eaa3328018efce52279aaf7fbc911a84b7cac8c877d`.
- Before content retention: the complete prior `index.html` remains recoverable from the Git parent commit above.
- Change summary: give every stage a distinct pastel block, infer already-passed stages from the current stage order, label missing historical timestamps as `流程已通过`, and retain the stronger current-stage border without inventing timestamps.

## 2026-09-02 16:08:43 +08:00 — bilingual country display

- Target: GitHub Pages production site `http://crm.foreverdoodle.com/`.
- Executor: Codex acting through the authenticated `Wonlyglobal` GitHub account.
- Reason: business owner requested country/region values be displayed in both Chinese and English.
- Before commit: `cc82547a3e7d1b7df6a7dcd2e7ec489af655259a`.
- Before `index.html` SHA-256: `3f0a2145200974696968903dfa1c77eb4c32eaf1a9d7e99d4c96388bbb19699c`.
- Before content retention: the complete prior `index.html` remains recoverable from the Git parent commit above.
- Change summary: add a normalized bilingual country display helper and apply it to inquiry/public-pool lists, dashboard country filters, sales profiles, daily reports, and historical lead lists without changing stored country values.

## 2026-09-02 15:51:50 +08:00 — correct the real-inquiry baseline

- Target: Supabase production project `plhverjihjilnuhlhlxi`.
- Executor: Codex acting through the authenticated `Wonlyglobal` Supabase account after explicit user confirmation.
- Reason: business owner confirmed only #000001 and Mineracao Canaa are real inquiries, and Mineracao Canaa must be the second business inquiry.
- Before content retention: complete before/after snapshots and reasons are retained in `audit_logs`; the executable transaction is retained in `supabase/migrations/20260902070000_reclassify_non_business_inquiries.sql`.
- Change summary: swap the quarantined warm-up #000002 with Mineracao Canaa #000046; exclude #000007/#000050/#000051; clear their related notifications; restore the workflow trigger and `GENERATED ALWAYS` identity before commit.
- Verification: visible inquiry count 2; five complete correction audit records; related test notifications 0; workflow trigger enabled; identity generation `ALWAYS`.

## 2026-09-02 14:49:00 +08:00 — filter the marketing workbench intake queue

- Target: GitHub Pages production site `http://crm.foreverdoodle.com/`.
- Executor: Codex acting through the authenticated `Wonlyglobal` GitHub account.
- Reason: the marketing workbench still surfaced quarantined warm-up subjects through `email_intake` after the inquiry and dashboard queries were filtered.
- Before commit: `7b9890e6f5715429b74b4ce2a0b76453aa02a384`.
- Before content retention: the complete prior `index.html` remains recoverable from the Git parent commit above.
- Change summary: restrict marketing workbench intake KPIs and tasks to unlinked intake items or inquiry IDs present in the already filtered dashboard row set.

## 2026-09-02 14:39:10 +08:00 — exclude quarantined warm-up records

- Target: GitHub Pages production site `http://crm.foreverdoodle.com/`.
- Executor: Codex acting through the authenticated `Wonlyglobal` GitHub account.
- Reason: prevent the 48 quarantined Instantly warm-up records from appearing in inquiry management, the management dashboard, sales daily reporting, or historical lead reporting.
- Before commit: `79a9429a94508400bb5485abf58168d97201fbdc`.
- Before `index.html` SHA-256: `2accbd34c49f50ed1995375e9175aaaded46f30da646bff785b1c177780daf77`.
- Before content retention: the complete prior `index.html` remains recoverable from the Git parent commit above.
- Change summary: add `excluded_from_dashboard = false` to every list/statistics query that feeds the four affected UI surfaces; keep direct-detail and duplicate-detection queries unchanged because they are not dashboard/list output and historical duplicate evidence must remain discoverable.

## 2026-09-16 — market read-only account

- User explicitly approved publishing the read-only feature and creating Chen Xiaoyu's account. Initial broad pre-request-hook proposal was rejected and was not applied. Final implementation introduces an independent role with SELECT-only copies of existing RLS visibility; no existing member privileges or request hook were changed.
- Prior frontend/source commit: `8dd18e9`. Database migration: `20260916090000_marketing_read_only_access.sql`. Edge functions keep their original JWT-gateway settings; the five pre-existing no-verify functions are crm-ai-assistant, email-communication-ai, mailbox-ai-draft, whatsapp-send and whatsapp-connection-admin.
- Live source backup: `/private/tmp/crm-readonly-live-backup`. Local original function bodies were compared with deployed source before wrapping them; the company-website-images download contained multiple source variants, including an exact match to the checked-in body.
- Validation uses `tests/production-marketing-read-only-rollback.sql`, which rolls back every test record and compares complete visible-row fingerprints internally without exporting customer/mail data. Business writes and RPCs are forbidden; initial password completion is the only scoped write exception.
- Account creation is recorded in production `audit_logs`. No password, service key or user session token is retained in repository files.

## 2026-09-17 — real-email AI triage production acceptance

- Targets: GitHub Pages production CRM and Supabase project `plhverjihjilnuhlhlxi`.
- Reason: execute an evidence-bearing AI analysis on a real website inquiry and verify the generic suggestion/audit foundation end to end.
- Source changes: `98b7ed6` disables obsolete gateway JWT verification for `email-intake-ai` while retaining verified internal user authorization; `f00db46` gives this 40-second model call a 50-second client timeout. Pages workflow `35176045900` completed successfully.
- Provider outcome: DeepSeek returned `Insufficient Balance` and no DeepSeek suggestion was persisted. Codex produced the fallback result and it is explicitly recorded as `provider=openai-codex`, `model=gpt-5`; no provider identity was falsified.
- Persisted evidence: classification `real_inquiry`, confidence `0.9900`, seven exact email evidence quotes, and a matching `ai_suggestion_generated` audit row attributed to the authenticated owner profile. Record identifiers remain in the production database rather than repository documentation.
- Verification: the production CRM visibly renders the result, extracted facts, confidence, evidence, and human accept/modify/reject controls. Full automated regression is 219/219. No customer communication or automatic business workflow mutation was performed.
- Outstanding: restore DeepSeek credit or configure an alternate production provider before relying on the automatic `AI 分析` button for future emails.

## 2026-09-18 — sales 360 scoring production foundation

- Targets: GitHub Pages production CRM and Supabase project `plhverjihjilnuhlhlxi`.
- Authorization: the business owner explicitly requested production release with “上线吧”.
- Database changes: applied `20260918110000_sales_360_score_foundation.sql` and `20260918120000_sales_360_reminders_and_talent_actions.sql` through the authenticated Supabase SQL Editor after the saved local pooler credential failed password validation.
- Safety result: migration-time reminder processing inserted `0` notifications; production contains `0` sales 360 cycles, so no test cycle, score, talent action or employee notification was created.
- Verification: both primary tables and both workspace/talent RPCs resolve; anonymous cycle creation is denied; authenticated cycle creation is granted; marketing read-only users are blocked from talent recommendations; the hourly reminder cron job exists.
- Regression: all automated tests pass (`248/248`), including `16/16` sales-360 tests; frontend module syntax and `git diff --check` pass.
- Frontend release: source commit `6f3de59` was pushed to `main`; GitHub Pages workflow `35299762144` completed successfully. The live HTML was fetched from `https://crm.foreverdoodle.com/?v=6f3de59` and contains the 360 center, shadow-cycle action and talent-review UI.
- Release boundary: this release installs the audited scoring, anonymous evaluation, calibration, appeal, reminder and talent-recommendation foundation only. Creating the first production cycle remains a separate, explicit business action and must begin in shadow mode.
## 2026-09-18 14:31 +08:00 — password change with bound-email verification

- Target: GitHub Pages production CRM at `https://crm.foreverdoodle.com/`.
- Reason: the business owner requested a password-change entry that requires email verification.
- Change: every signed-in role receives a header-level `修改密码` entry; the request is forced to the authenticated account's bound company email and that field is read-only. The existing Supabase recovery callback remains the only path that exposes the new-password form.
- Security: no password is stored or sent through CRM tables, no administrator can choose another recipient from this flow, and no database or customer record is changed.
- Verification before release: focused tests `12/12`, full regression `260/260`, extracted module syntax check and `git diff --check` all pass.

## 2026-09-18 15:18 +08:00 — AI email draft pre-send fact checking

- Targets: GitHub Pages production CRM and Supabase project `plhverjihjilnuhlhlxi`.
- Reason: the business owner requested factual verification before an AI-generated email draft can be sent.
- Evidence boundary: the checker uses the inquiry's complete email thread, structured CRM facts, confirmed company facts, latest communication summary, and only approved or sent quotations. AI-supported claims retain exact source excerpts; unverifiable excerpts are downgraded.
- Enforcement: generated or restored AI drafts are checked automatically; editing the subject or body invalidates the result. Unsupported high-risk price, delivery, certification, warranty, capability, discount/sample, or binding commitments block sending. The send worker independently verifies draft ownership, fact-check ownership, inquiry target, content hash and verdict before SMTP delivery.
- Scheduling boundary: AI drafts cannot be scheduled in this release because evidence may change between scheduling and execution; manual and non-AI scheduled mail behavior is unchanged.
- Deployment: commit `44f5a66` was pushed to `main`; GitHub Pages workflow `35318661271` completed successfully. Supabase functions `mailbox-draft-fact-check` and `mailbox-compose-send` were deployed successfully.
- Verification: full automated regression `265/265`, extracted browser module syntax and `git diff --check` pass. Live HTML contains the check panel, function call, scheduled-send guard and server-verification IDs. An unauthenticated production call to the new function returns `403` with the CRM permission guard header.
- Data safety: acceptance did not send customer email, invoke DeepSeek on production customer data, or create test business records.

## 2026-09-18 15:26 +08:00 — visible-scope duplicate and repurchase candidate detection

- Targets: GitHub Pages production CRM and Supabase project `plhverjihjilnuhlhlxi`.
- Reason: continue the audited AI roadmap with duplicate-customer and repurchase-opportunity recognition during email triage.
- Matching: candidates combine exact contact email, non-free business domain, exact company/contact identity, product overlap and project overlap. The result includes a bounded score, explicit reasons and at most five candidates.
- Authorization boundary: candidate source rows are loaded with the authenticated user's Supabase client, so AI processing cannot reveal contacts, companies or inquiries hidden by that role's existing RLS visibility.
- Human control: the UI only labels possible duplicates or repurchases and links to the visible inquiry for review; it never merges, overwrites or mutates customer records.
- Audit: the enriched result stays inside the existing `ai_suggestions` generation/review trail.
- Verification before release: focused duplicate/repurchase coverage passes; full automated regression `266/266`, extracted browser module syntax and `git diff --check` pass.
- Data safety: static acceptance did not invoke DeepSeek, modify production customer data or create test business records.
- Deployment: commit `8d54613` was pushed to `main`; GitHub Pages workflow `35319731521` completed successfully; `email-intake-ai` was deployed to Supabase production. Live HTML contains the candidate panel, inquiry links and no-auto-merge warning. An unauthenticated production call returns `403` with `x-crm-permission-guard: 20260916`.

## 2026-09-18 15:48 +08:00 — queued company-research freshness and conflict monitoring

- Target: Supabase project `plhverjihjilnuhlhlxi` and the GitHub Pages CRM.
- Reason: move research quality checks from inquiry-open time to a durable intake-triggered queue and expose freshness/conflict evidence without creating unverified facts.
- Queue: inquiry insert or company/country/contact identity changes enqueue one company research monitor job; a five-minute scheduler processes pending work and retries failed jobs at most three times.
- Checks: 90-day source freshness, traceable evidence count, inquiry/company country mismatch, and business-email/company-domain mismatch.
- Safety: the monitor only writes dedicated health metadata and job audit rows. It does not update confirmed facts, demand signals, customer identity or commercial workflow state.
- Authorization: manual refresh requires an active CRM account and is limited to owners, managers, marketing or the inquiry's current salesperson. Anonymous table and RPC access remains revoked.
- Production recovery: the first idempotent rollout exposed a PL/pgSQL local-variable/column name collision while processing the five initial jobs. Read-only production verification caught it before acceptance; commit `8837573` renamed the local value, commit `56eb467` made the rerun idempotent, and the corrected migration recovered all five jobs without changing research facts.
- Verification: focused tests `6/6`, full automated regression `272/272`, extracted browser module syntax and `git diff --check` pass. The rollback-only production acceptance completed successfully and proved confirmed facts and demand signals remain unchanged.
- Production state: `company_research_jobs`, the inquiry trigger and the five-minute cron job all resolve; `5/5` jobs are completed, `0` failed and `5` companies have a monitoring timestamp. Anonymous RPC execution and anonymous queue reads are both denied; authenticated execution remains available through the role-aware RPC.
- Deployment: commit `56eb467` was pushed to `main`; GitHub Pages workflow `35321379134` completed successfully. Live HTML contains the monitoring panel, manual refresh RPC, non-overwrite warning and timestamped role-guide entry.

## 2026-09-18 16:23 +08:00 — evidence-aware first-response assistant

- Targets: GitHub Pages production CRM and Supabase project `plhverjihjilnuhlhlxi`.
- Reason: continue the AI roadmap with a safe first-response workflow that helps sales respond quickly without inventing commercial commitments.
- Response behavior: an authorized user can generate a 60–120 word minimum first reply that acknowledges confirmed points, asks at most three essential questions and proposes one low-friction next step. A separate full-reply action remains available.
- Evidence controls: every generated or restored reply still passes the existing mandatory pre-send fact check. The UI separately lists acknowledged items, missing clarifications and unsupported price, delivery, certification, payment or capability promises. Manual edits invalidate both the fact check and the generated response plan.
- Timing: the assistant derives a reviewable 09:00–11:00 customer-local business-day window from the inquiry country. The user may copy that value into scheduling, but the assistant never sends or schedules automatically.
- Persistence and authorization: migration `20260918170000_first_response_assistant.sql` adds private `response_plan` metadata and a backward-compatible 10-argument service-only draft workflow. Production verification confirmed the column and both RPC overloads; only `service_role` can invoke the new overload, while `anon` and `authenticated` are denied.
- Deployment: migration commit `a401ee0` and application commit `241e1f0` were pushed to `main`; GitHub Pages workflow `35324029550` completed successfully. Supabase function `mailbox-ai-draft` was deployed, and an unauthenticated production call returned `403` with the CRM guard header.
- Verification: focused tests `11/11`, full automated regression `278/278`, extracted browser-module syntax and `git diff --check` pass. The production rollback acceptance persisted and inspected a real linked-message response plan inside a transaction, then rolled it back successfully. Live HTML contains the minimum-reply action, response-plan panel and response mode marker.
- Data safety: acceptance did not send or schedule email, invoke DeepSeek on production customer content, or leave any test draft or audit record.

## 2026-09-20T09:44:57+08:00 — sales task actions release

- Authorization: user explicitly requested “发布生产”; executor: Codex.
- Target: Wonlyglobal/inquiry-crm-demo main / https://crm.foreverdoodle.com/.
- Reason: release the accepted first-stage task actions UI.
- Before: c77d3ed; live index SHA-256 3566aee135bff9bbd9400e395085d117c392c2f9d02525526e9b5cf438d66ce6 matches that source exactly.
- Scope: index.html, task-action tests and acceptance documentation only. Risk-center work in the original checkout is excluded. No database migration, permissions change, AI request or customer communication.
- Validation: isolated release tree 283/283 tests, module syntax, diff check, synthetic Chrome checks for failure/input retention, retries, duplicate submission, exact task completion and mobile overflow. The earlier 290 total included 7 unreleased risk-center tests.
- Rollback: revert this release commit on main; prior runtime page is retained in c77d3ed. No database rollback needed.
- Deployment: prepared for authorized push; Pages success and live hash will be verified after push and recorded in project WORKLOG.md. Production customer writes are not part of acceptance.


## 2026-09-20T09:55:27+08:00 — GitHub 安全加固

- 授权人：本次用户；执行人：Codex；目标：Wonlyglobal/inquiry-crm-demo；原因：限制生产直推与公开托管风险。
- 已生效：main 强制 PR/独立一人审核/两项 CI/管理员约束，禁止强推和删除；Dependabot 漏洞告警与安全更新、私密报告开启。API 回读验证通过。
- 审核人 chloe19980401 已按用户指定邀请 write，待接受。账号双重验证已启用；GitHub Free 已核实，改私有可能使 Pages 下线，因此未更改可见性或付费套餐。
- 验证：历史 501 提交密钥模式扫描未命中；本地最终 290/290 测试通过，CRM HTTPS 200。扫描不等同全部业务敏感信息无泄漏。
- 代码交付：安全 PR #1，自动检查与 Pages 文件排除待独立审核合并；仓库设置已生效，应用与数据库无本轮变更。
- 回滚：代码走受保护 revert PR；安全控制降低须另行明确批准。剩余风险：公开历史、待接受邀请、待合并 PR、套餐/托管选择。完整记录 docs/GITHUB-SECURITY-HARDENING-2026-09-20.md。


## 2026-09-20 Codeup 迁移（无生产部署）

用户授权改用 Codeup，Codex 完成私有源码副本与主分支独立审核保护。两分支/507 个可达提交一致；WIP MR #1 未合并。独立审核成员及 Flow CI 尚未接入。原 GitHub Pages、域名、数据库均未变更，源码托管迁移不代表生产发布迁移完成。回滚为暂停新托管流程，保留原受保护发布路径。详见项目 docs/CODEUP-MIGRATION-2026-09-20.md。


## 2026-09-20 风险续审（未部署）

用户授权继续风险审查。Codex 对 0b59af6 发现风险 RPC 空值授权、多案件控制覆盖、AI 团队隔离与外发门禁、导出下载控制缺口。仅源码审查及官方 SQL 语义核对，无生产变更、利用或客户数据外发。完整触发条件、验收及剩余风险见项目 docs/RISK-REVIEW-FOLLOWUP-2026-09-20.md。文档可撤回，无运行时回滚。用户已选择继续 GitHub，Codeup 迁移暂停。


## 2026-09-20 风险修复候选（未部署）

用户授权“开始修复”，Codex 完成两条风险/存储迁移和邮件 AI 权限、外发阻断候选。297 项回归与 22 项隔离 PostgreSQL 行为断言通过。生产无变更，未提交合并或部署。审批网关与服务端导出尚未建设，独立审核尚待人员落实。授权、前后状态、影响、验证、回滚与剩余风险见 docs/risk-hardening-acceptance-2026-09-20.md。


## 2026-09-20 第二批受控导出候选（未部署）

用户授权开始第二批并继续。Codex 完成固定字段导出服务端双审批、单次领取、撤回及审计，页面导出转审批，市场部只读存储风险覆盖，八个已盘点 DeepSeek 入口默认阻断。300 项 Node 和 62 项隔离 PostgreSQL 断言通过，合成浏览器流程通过。无真实客户操作、真实审批或生产状态变化。尚待独立审核、生产兼容核对与发布；完整 AI 分级网关、原多表 Excel/PDF 仍未完成。前后状态、影响、回滚及剩余风险见 docs/controlled-exports-acceptance-2026-09-20.md。


## 2026-09-20 — 风险修复第三批（本地，未部署）

- 授权人：用户“继续”；执行人：Codex；目标：导出审批通知、报价明细；原因：补齐审批提醒并收口未审批打印。
- 交付：按角色与团队生成站内审批/状态通知，缺少独立审核人明确提示；禁止客户端伪造或改绑导出通知；报价保留在线查看并移除直接打印入口。
- 验证：301 项 Node 回归、48 项隔离 PostgreSQL 导出断言、页面模块语法和 diff 检查通过。均为本地/合成数据，无实际通知或生产写入；前后生产状态不变。
- 回滚：未发布可按差异撤销本批；发布后保留审计向前修复，不恢复无审批打印。剩余：独立审核、生产 notifications/RLS 兼容及浏览器验收、正式报价打印审批、催办、AI 分级网关和外部归档。详见 docs/export-notifications-acceptance-2026-09-20.md。


## 2026-09-21 12:30 +08:00 — 生产验收数据安全隔离与 P1 误报关闭

- 授权：用户明确“确认执行以上生产隔离及 P1 误报关闭”；执行人：Codex；目标：Supabase 生产项目 `plhverjihjilnuhlhlxi`。
- 精确对象：测试账号 `CRM 验收测试员`、询盘 `#80 / RFQ-CRM-20260917-A`，以及仅被该询盘使用的公司和联系人。执行前脚本再次断言 UUID、账号邮箱/名称/团队、询盘编号/标题/归属、公司联系人独占性、风险状态和无活动风险控制；任一断言不符均整笔回滚。
- 结果：测试账号停用；四类核心记录标记 `is_test_data=true / data_environment=test`；询盘设为无效并排除经营看板；历史邮件、跟进、分配、AI、研究及风险证据均保留，未执行物理删除。
- 运营清理：该询盘开放数据质量告警、回复提醒、相关未读通知和活动风险案件均为 `0`；唯一 P1 `business.first_response_overdue` 案件状态为 `false_positive`。
- 安全边界：四表新增受保护测试分类、约束和限制性 RLS；普通认证身份对四个隔离对象的实测可见数均为 `0`。生产存在 8 条隔离策略和 8 个按事件计数的分类保护触发器。
- 审计：四个核心对象各有 `test_data_quarantined` 审计，P1 案件另有 1 条 `risk_case_false_positive` 审计及风险事件；理由包含授权日期、目的和不计入经营/提醒/风险统计的范围。
- 验证：独立只读验收 PASS；6/6 数据质量告警已解决，3 条历史提醒中原开放项已关闭且当前开放提醒为 `0`，未读通知/活动风险均为 `0`；P1 为 `false_positive` 且风险案件仍保留 1 条；本地完整回归 `310/310`、专项测试 `4/4`、`git diff --check` 通过。
- 迁移记录：生产库当前没有 `supabase_migrations.schema_migrations` 表，因此未伪造 CLI 迁移历史；仓库迁移设计为完整终态可安全重放、部分状态则失败回滚。
- 回滚：仅允许经负责人再次批准的受控向前迁移恢复核心记录和业务状态；不得删除本次审计或历史证据，也不得机械重开已判定误报的风险案件。


## 2026-09-22 — 经营趋势收起按钮与周期页签避让（已发布生产）

- 授权：用户反馈“ui问题”；执行人：Codex；目标：经营看板“经营趋势”标题栏。
- 问题：模块收起按钮绝对定位在右上角，未预留布局空间，窄宽度下覆盖“每年”页签。
- 修复：所有可折叠标题栏为收起按钮预留 `58px`；趋势标题栏和周期页签允许换行，保证“每日／每月／每年”与收起按钮互不遮挡。
- 验证：同步最新生产 `main` 后，经营看板专项 `17/17`、完整 Node 回归 `334/334`、`git diff --check` 通过。
- 数据与安全：仅修改页面 CSS 与静态回归测试；无数据库、权限、客户数据、AI、通知或生产环境变更。
- 发布：`Wonlyglobal` 提交，`chloe19980401` 独立批准 PR #30；两项必需检查通过，正常合并为 `c35f1c6e29d837f73ef0ae1159dc628dae67cddf`。生产安全检查 `35675368030` 与 Pages 发布 `35675367786` 均成功。
- 生产核验：`origin/main:index.html` 与 `https://crm.foreverdoodle.com/` 的 SHA-256 均为 `0fd6159db1ad6b46393a90e9b1beb31770e28adcb9c600d1037e2b1e20ff5b89`。浏览器登录会话在发布后已失效，因此未把未登录页面目视检查冒充登录态验收。
- 回滚：通过受保护 PR revert `c35f1c6`；本次不含数据库迁移，无数据库回滚。剩余风险仅为需在有效登录会话中复核用户原截图对应宽度。

## 2026-09-22T10:17:43+08:00 — 侧边栏真实待办计数（生产迁移已应用，页面待合并）

- 授权人：用户明确要求“修改”并随后要求“发布”；执行人：Codex；目标：Supabase 生产项目 `plhverjihjilnuhlhlxi` 与 `Wonlyglobal/inquiry-crm-demo` PR #36。
- 原因与前态：历史通知累计使“今日工作台”和“我的邮箱”显示 `99+`，与邮箱列表 6 条及真实待办不一致；前端缺少按当前账号实时业务状态计算的权威口径。
- 数据库后态：已创建只读 `public.get_my_sidebar_actionable_counts()`，仅为当前活动账号返回个人邮箱未读入站数、去重待办数和计算时间；不返回客户内容。`authenticated` 可执行，`anon` 不可执行。
- 生产验证：SQL Editor 执行成功；独立权限回读结果为 `function_exists=true`、`authenticated_execute=true`、`anon_execute=false`。迁移未修改客户、邮件、通知、询盘或已读数据。
- 代码验证：341/341 Node 回归及 `git diff --check` 通过；PR #36 的 Secret scan 与 CRM regression 均通过。
- 发布状态：数据库迁移已生效；页面变更正在通过受保护 PR 合并，Pages 结果与生产登录态显示仍需在合并后核验。
- 回滚：优先 revert 页面调用；确认无客户端调用后再通过受控迁移撤销该只读函数。不得删除邮件已读记录或任何业务数据。剩余风险为不同角色真实账号的视觉计数仍需登录态验收。

## 2026-09-23 智能体信息简报

授权：用户确认自动获取信息、每日更新、重要变化、每周汇总；执行Codex。PR76/1ae0a6b，合并b64d1ed，Pages35814738990成功。408项回归、语法与合成浏览器通过；真实登录只读确认即时简报和公开资料，五份线上资产字节一致。前态无情报，后态本地规则汇总与公开feed可用。未改角色/RLS/数据库，未外发客户内容。自动化grace-brian-jay已ACTIVE，每日9点、周一周报，依赖本机和授权会话；尚无首次定时成功证据，内部周报本地/当前任务交付。回滚前端并暂停该任务，保留已有记录。

2026-09-26 evidence gate candidate: user requested CRM/Grace integration; Codex added response-side material evidence validation without permission/database/model changes. 537 offline tests and browser syntax passed. Not deployed; live-file freshness and public-model answer checking remain outside this candidate. Rollback: revert this change; preserve existing audit records.
## 2026-10-13 询盘回收站与邮箱批量已读 — 已发布

- 授权人：用户明确要求“增加删除询盘功能”“增加选择，可全选，一键已读”及“上线”；执行人：Codex。
- 目标：CRM 静态前端、Supabase `plhverjihjilnuhlhlxi` 数据库；原因：提供可恢复的询盘清理和个人邮箱 CRM 已读管理。
- 变更前：最新 `origin/main` `aaa4137`。Supabase Management API 只读预检显示：所需基础列与邮件回执表存在；归档列、归档/恢复/批量已读 RPC 尚不存在；存在隔离合成询盘和个人邮箱未读测试候选。未读客户正文，未修改任何数据。预检还发现额外的营销只读 permissive SELECT policy，故迁移含全角色 restrictive 归档过滤，避免其它策略绕过。
- 变更后：2026-10-13 约 10:35–10:40 Asia/Shanghai，用户以“上线”明确授权。Codex 使用已登录 Supabase CLI 在目标 `plhverjihjilnuhlhlxi` 应用迁移 `20261013110000_inquiry_archive_and_mailbox_bulk_read.sql`。其仅新增归档字段/策略/函数和已读回执函数；无业务邮件正文或客户内容读取/变更。rollback-only 生产测试 PASS：隔离合成询盘归档/恢复及个人收件 CRM 已读动作均成功，事务回滚且审计临时行无残留。
- 权限核验：归档和邮件操作 RPC 为 SECURITY DEFINER、`search_path=""`；`authenticated` execute=true、`anon/public` execute=false；`inquiries_not_archived` 为 `PUBLIC` restrictive ALL policy，USING/WITH CHECK 均限定 `archived_at IS NULL`。新旧 permissive read policy 均不能绕过已归档过滤。
- 验证结果：主分支合并后 `node --test tests/*.test.mjs` 797/797；相关专项 20/20；`node scripts/check-browser-syntax.mjs`、`node --test mail-sync/tests/*.test.mjs` 9/9、`git diff --check` 均通过。PR #240 最新提交 CRM regression 与 Secret scan 成功（run `38336519354`）。Pages 发布成功（run `38337377440`）；只读生产页面源码检查找到回收站、恢复、批量已读入口和 RPC 标记。Docker build 未本地运行。
- 合并：PR #240 已于 2026-10-13 02:32 UTC squash merge 至 `main`，merge commit `6c334acc17832eeebd0cd40e96a1b126ce294931`。
- 恢复：前端通过 reviewed revert PR 回滚。若要停用数据库入口，使用受控前向迁移；如已有归档数据须保留并先完成记录恢复/审查，不执行物理删除或删除审计。当前 rollback-only 验收无残留。阿里邮箱 Sent→CRM 进度同步是已有 worker 路径，本次没有重部署 worker、发送邮件或修改客户沟通记录；运行时健康与实际异步到达延迟未单独验证。
- 剩余风险：UI 生产源码已更新，但本次未用业务员登录态逐屏验收；邮箱一键已读只改变 CRM 阅读回执，不改变 Aliyun 邮箱原件；物理删除仍禁止。


## 2026-11-16 密码重置回跳修复候选（未上线）
授权：项目负责人提供员工点击重置邮件又回普通登录页的截图，作为恢复流程故障修复；执行Codex。发现当前源码在大量初始化后才订阅PASSWORD_RECOVERY，SDK可能已清理hash/发出事件；截图不足以确认实际链接是否已过期或被邮件扫描消费。
变更：SDK创建前捕获恢复意图、创建后立即订阅并仅在内存缓存SDK已验证恢复事件；UI就绪后回放事件；新邮件回跳带auth=recovery意图，不以该标识或普通已登录session当作恢复验证。验证失败与网络失败给出明确提示；恢复页“保存新密码/取消重置”，成功和退出清理回跳参数。CRM/Grace由共享构建同步。
验证：1605项UTC回归、模块语法、diff检查通过。新增4项覆盖早/晚事件、SDK清hash、空事件、普通登录不作为恢复、登出清除、回跳与清理。只做本地合成认证事件，未发送邮件、打开真实重置链接、读取令牌、修改密码/profile、变更SMTP/认证策略/RLS或生产部署。本人真实邮箱闭环待发布后由用户自行输入新密码验收。
状态：分支fix/password-recovery-entry-20261116，本地候选；原生产未变。回滚正常回退前端，无数据迁移/历史删除。剩余：此截图实际认证日志/链接失效原因未确认；邮件安全扫描或跨设备WebView行为需真实链接单独核对；不得索要含token的重置链接。


## 2026-11-16 正文重复候选与已分配主询盘合并补丁（候选，未部署）
授权人：本会话项目负责人要求查看原文并明确确认“327合入325并保留原业务员”；后续继续。执行Codex。仅新增老板将未分配重复来信合入较早已分配主询盘的受控能力，市场部仍仅未分配双方，销售不能合并。保留预览哈希、排序行锁、状态/来源/产品/项目/私有邮件限制、不可改合并审计和可撤销；不转移业务员/跟进/报价/邮件或改原文及首次时间。客户签名Email优先于可能是转发平台的结构化邮箱，仍只作为候选，须人工核对。
根因核实：当前新增9不含已归档324；原文核对确认325/327同联系人、同主题编号和同目录/价格需求，仅后一封增加采购条款。其余7条原文客户/需求不同；含北京时间11月1日收到的一条，不能仅以6/7预期删减。源结构化身份候选未匹配，但正文身份与全历史交叉核对只匹配这一组。未将原文/联系方式放入Git、外部模型或邮件。
目标325有原业务员、5跟进、0报价；327未分配、1跟进、0报价，双方个人邮箱关联0。生产三个函数旧源码MD5与迁移精确一致。2624项UTC回归/模块语法/diff、40隔离PostgreSQL检查通过，隔离检查加入CI。当前仅候选，不声称生产已合并。
回滚正常恢复三个旧函数和前端；保留新合并证据，需要撤销具体业务合并由老板通过既有restore流程追加审计，不删除原记录。风险：邮箱相同只作线索，不代表不同项目可合并；已分配主询盘只老板确认，未实现销售申请/主管审批的完整队列。

## 2026-11-16 官方询盘指标明细（发布前）
授权：项目负责人本聊天明确测试后上线。执行：Codex。范围：index/Grace同源页、只读明细模块和行为测试；不改RLS、GRANT、角色或业务数据。原数字静态显示改为点击读取当前已应用筛选快照；实际收件时间与创建时间区别展示，合并来源仍不重复统计。2634回归/语法/diff及合成分页/重试/空态通过。生产上线与真实会话验收待记录。回滚：正常revert前端变更。剩余：客户签名仅原文标注待核实，历史读取仍受原角色权限限制。

## 2026-11-17 官方询盘表格中文摘要候选
授权：项目负责人本聊天要求测试后上线；执行Codex。范围：六列表格、默认本机中文摘要、折叠原文及独立宽度样式；不改数据库/RLS/接口/权限、不调用模型或发送。2642回归/语法/diff、合成表格原文切换/分页与现有8条原文摘要对账通过。发布和生产实际验收待执行；正常revert回滚前端，保留全部业务及审计。未知语言/否定条件标待核对，不称全文翻译器。
## 2026-11-23 Grace 指定成员入口 — 已发布

- 授权人：项目负责人；目标用户：胡译泰 `huyitai@wonlyglobal.com`、凌子学 `lingzx@wonlyglobal.com`；授权仅限 Grace 入口和成员级只读能力。
- 前端/函数：PR #553 合并至 `main`，merge `e5d189c928fb26594c732b370b7bbc1076e52e1a`；`agent-conversation` ACTIVE v203；Pages run `45104921522` 成功，主分支安全 run `45104921452` 成功。
- 权限边界：owner 原路径保持；指定成员不读取 owner 私有来源、不执行写操作；仅通用问答、CRM 指引、本人 JWT/RLS 可见的聚合统计；服务端审计与 12/min 限流。
- 生产核验：线上 `assets/agent-world.mjs` 已含两人精确邮箱；匿名函数请求 HTTP 401。未代用两人账号登录，不记录或重置其凭据。
- 回滚：revert PR #553 并部署上一函数版本；不删除查询审计，无数据库/业务数据回滚。


## 2026-11-25 Factual answer boundary and followup scope — candidate

Recognized company/product facts cannot fall through to unsupported model-generated claims. Model identity questions stay internal; ambiguous multi-model followups clarify the model and retain the requested field on selection. Natural project supply and short company-name followups retain their scopes. Company fact answers omit report-action controls; retry text is not duplicated. Source gaps remain explicit.

Validation: 2,821 offline tests passed; browser syntax and diff checks passed. Owner-only preview browser and physical iPhone Safari checks cover a three-turn identity/certification/model-selection chain, company-name followup, project filtering/supply, known dimensions/panel followup and fresh query after refresh. This is bounded acceptance, not full knowledge coverage. No internal evidence or screenshots are committed. Preview preserves original caller authentication, RLS, source limits and voice validation. Production has not changed. Rollback uses the saved full pre-change runtime.

## 2026-12-03 新增成员邮箱域名限制修复候选
授权人：本聊天项目负责人明确“不要限制域名”；执行Codex。删除member-admin及finalize_member_account_creation对邮箱域名的限制，保留有效格式、本人授权角色、启用生产账号、真实JWT、首次改密与审计。两前端和服务端预检已有成员邮箱，数据库按规范化邮箱防重复，Auth唯一性兜底。不新增或更改现有成员、不发信、不改客户只读。3118项回归、真实枚举隔离PostgreSQL跨域创建/重复/撤权/审计回滚与语法检查通过，尚待部署；回滚恢复旧函数及旧finalize定义、正常revert前端，保留全部账号与审计。

## 2026-12-04 候选优先背调候选实现
项目负责人明确要求按最可能背调先填、移除完整性限制；Codex使用business-research技能并按用户明确要求允许保存候选画像。删除前台证据条数/域名/人数/联系人完整性清单，不将保存资料冒充人工核验；按实际读取网页的名称/地区证据选择优先候选，仅用同一候选域名的资料填入空主营/类型，保留候选标签和来源；产品合作方向标推测、缺人数不编造数字，不覆盖人工值或公司身份/归属/阶段。新增窄RPC迁移保持原invoker/RLS/审计。3120回归、隔离PostgreSQL候选保存/只补空/候选不进confirmed_facts/审计回滚/跨人拒绝、实际保存shortcut不升ready、语法检查通过；尚未发布或声称真实客户重查完成。外部AI范围仍仅已批准公司名/国家，无原邮件/联系人外发，不发信。回滚恢复旧函数定义及完整Edge源码、正常revert页面，保留所有研究/业务/审计。

## 2026-12-04 PR656 背调及月度导出：未上线
授权人本聊天项目负责人，执行Codex。候选优先分项补空/取消完整性门槛，追加用户确认cisaperu.com的详细公开研究与陈笑喻月度Excel超长单元格修复。实际生产只读导出元数据与长度聚合、CISA旧自动背调保存被观察；未执行本轮迁移/Edge部署或代领导出。3125离线回归通过；GitHub精确head旧版本检查通过，保护规则仍要求checks，正常合并被拒；新集成检查遇GitHub TLS超时，浏览器断连。不得记为生产生效或CISA已回填。根artifacts/research-candidate-first-20261204和chen-month-export-20261204保存依据/备份/回滚和未完，恢复连接后继续正常合并与正式页面验收，不改保护规则、不发信。

## 2026-12-04 客户线索录入跟进和客户等级候选
授权人：本会话项目负责人；执行：Codex。原因：录入后跟进不明显、缺少客户优先级。前态：录入无跟进/下次字段，线索无等级；候选后态：同表单事务保存，A/B/C/未分级服务器过滤与本人修订，等级变更单独审计。生产函数及ACL已只读备份；RLS、角色、邮箱、官方询盘阶段不变。3145+144+18检查通过，合成DOM回读通过，尚未实际销售登录验收/部署。回滚恢复前端及serializer、撤销新RPC，保留列数据及不可改事件。后续上线状态以本节续记为准。

## 2026-12-04 全范围导出文件交付修复候选
授权人：本会话项目负责人；执行Codex。前态：领取仅生成Blob并刷新弹窗，下载未启动；后态候选：先选位置、后领取写文件，兼容浏览器主动下载，顶部保留免重复领取的保存重试。仅前端，不改角色/RLS/导出授权/审批/审计/单次领取规则。3148回归及合成Chrome真实下载、URL不变、取消不领取、一次领取多次本地保存验证通过；XLSX ZIP/XML有效。未使用生产客户下载、未发送邮件；浏览器连接工具不可用，明确不称真实已登录生产账号验收。上线及资源回读另记；回滚恢复旧前端，不逆转或删除已领取审计。

## 2026-12-07 统一邮箱路由v2候选
授权人本会话项目负责人，执行Codex；目标精确wonlyglobal@wonly.net自动确认/按To归属，李浩东及刘海洋附加地址由用户明确确认。修复合并References解析、同人别名去重和真实原件待分拣卡点；不覆盖人工异人负责人、无效/审核冲突，拒绝多用户/未知To、养号/排除、垃圾草稿，不新增登录或角色权限。3148/33/18检查通过，真实回滚验证三位归属正确、0外部群事件；未正式提交业务修改。两路由函数及群触发器备份/哈希防漂移；正式部署、精确邮箱映射审计和结果回读另记。回滚源码及helper入口，保留业务历史和审计，不自动回退真实归属，不发送邮件。

## 2026-12-07 合并操作外部通知保护候选
授权人本会话项目负责人，执行Codex；#353→#351逻辑合并明确授权且已在真实登录页面预览。拟将既有群触发器仅增加合并RPC上下文免发外部消息，保留合并审计及普通业务通知，不修改任何CRM权限/合并审批。3148/36检查通过，原件/邮件/跟进快照已保存；尚未部署或提交合并。回滚恢复通知函数，合并可通过正常restore撤销并保留审计。最终结果另记。

## 2026-12-11 客户来访候选

授权人为本聊天项目负责人，确认业务员／主管／运营的处理范围。执行 Codex，目标客户来访页及专用私有表，现有角色、RLS、业务数据和通知配置沿用。前态无独立来访工作区；候选后态开放已登录合格账号的角色化来访 RPC，审核字段仅含关联编号、修订号及状态，业务员手动同步复用既有普通纪要，未触发邮件或群推送。离线 3182 项、隔离 SQL 与合成 Chromium 验证通过。尚未部署数据库、前端及真实业务验收。上线后如需回退，恢复前端并撤销新 RPC 的执行授权，保留私有来访记录、既有普通跟进纪要及审计；来访关联的商机会受数据库外键保护，若需永久清理必须同时处理其留存策略。

### 2026-12-16 邮件追踪候选（未部署）
项目负责人要求新增，Codex 在 810a54e 上实现单封可选追踪，沿用原发信校验和审计，敏感邮件摘要仅启用原发件人及当前询盘权限交集可见。原 3214 回归、回调模拟及隔离 SQL 通过。未更改生产或发信。上线前核对授权、限流与保留期限，回滚恢复页面和发信端并保留跳转及审计。详见 docs/mail-tracking.md。

### 2026-12-16 PR739 上线记录
负责人批准上线及两内部邮箱测试，Codex 执行。迁移 20261216150000 已预演回滚再独立执行，回调和发信函数发布，主站 e567fb6 字节核对一致。原无追踪，现默认关闭，匿名无表读取权限，用户不可直写事件。公共询盘邮箱不属于个人发信入口，使用固定地址单次内部测试函数测试后删除，有审计。12:37:37 发送，12:38:48 打开一次，点击零。未验个人入口真实发信和点击。回滚恢复原发信与页面，保留回调、历史及审计，注意代理误报。

### 2026-12-16 已发送追踪列
项目负责人要求原位显示并授权本人两邮箱单封测试，Codex 执行。已预演并应用 20261216160000，更新发信写入邮箱及 Message-ID，仅发件人原权限内可见。按邮箱与编号匹配直接回复。回滚恢复页面和原发信函数，保留记录。前端发布及个人邮件结果待复核。

PR740 caa20b97 正式页面字节一致，3217 回归通过。用户授权个人邮箱单封内部测试，首次重复编号被拒未发送，修正后一次性程序成功一封并移除，有审计。生产同步后编号匹配，12:48:27 打开1，点击回复0。原组件本地渲染验证，未操作登录页面。

2026-12-16 项目负责人要求直接发布，Codex 在我的邮箱标题区加入本人新增邮箱入口。空白地址、已有连接保留、连接后刷新原页面，原权限和 IMAP/SMTP 测试不变，未新增凭据。3217 本地回归通过。发布前记录，回滚恢复 caa20b9 页面。

2026-12-21 | 项目负责人授权，Codex 同步已上线的 P7 补丁，防止重新生成邮件运行包时丢失收件逻辑。正式环境 website-inquiry-intake v37 和 mail-sync-worker v27 对应源码已核对。20261221041500_p7_receipt.sql 已单独执行，生产无 schema_migrations 历史表，已回读收件 RPC 和审核触发器，不要重复应用。旧版服务的直接回退可能中断备用投递，需先回退官网，保留原始回执、历史绑定及审计。本次同步不改生产权限、客户信息与审核规则。
