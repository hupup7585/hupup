# Incident Plan

Phase 1 item O30 (Complete Rental System p16 "incident response"). What to do, in order, when something goes wrong.
Every switch named here is in Admin and costs nothing.

## 1. Stop the harm (minutes)
- Texts or emails going out by mistake: All Settings > "Emergency pause: stop all texts and emails now". Sign-in codes
  still go. Stopped messages are logged and not sent later by themselves.
- A suspected stolen password or lost phone: Staff page > "Sign Out {name} Everywhere" (or "Sign Out Everyone Else"),
  then change the password. A lost phone with an authenticator app: "Clear {name}'s App".
- A job doing the wrong thing: System Status > Jobs, turn that job off.
- Payments: do not refund or charge from the system while unsure; Abraham decides.

## 2. Find out (first hour)
- System Status: blockers, Timed Jobs (failures in red), Email Delivery Problems, the error log.
- Admin audit log: who changed what and when.
- Vercel: the deployment list and its runtime errors (read only).

## 3. Fix and tell
- Code fixes go through the normal branch, tests and the 2-hourly merge (`docs/vercel-rules.md`). Never a manual deploy.
- If customer data may have been seen by someone else: write down what, whose and when, and tell Abraham the same day.
  Whether and how customers are told is Abraham's decision (open question; New York's notice law may apply).

## 4. After
- One paragraph in the audit folder (`docs/audit/`): what happened, the cause, the fix, and what stops it again.
- Turn off the emergency pause and check System Status is clean.
