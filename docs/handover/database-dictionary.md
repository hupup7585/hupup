# Database Dictionary

Generated from the code by `npx tsx scripts/handover-docs.ts` (do not edit by hand). 136 tables. "Required" means the column can never be empty.

## action_claims

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('action_claims_id_seq') |  |
| key | text | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| expires_at | timestamp with time zone | yes |  |  |

## address_checks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| order_id (key) | integer | yes |  | orders.id |
| address | text | yes |  |  |
| status | text | yes | 'unconfirmed' |  |
| problem_kind | text |  |  |  |
| problem | text |  |  |  |
| source | text |  |  |  |
| paid_kind | text |  |  |  |
| paid_zone | text |  |  |  |
| tries | integer | yes | 0 |  |
| first_at | timestamp with time zone | yes | now() |  |
| last_at | timestamp with time zone |  |  |  |
| next_at | timestamp with time zone | yes | now() |  |
| alerts | jsonb | yes | '[]' |  |
| updated_at | timestamp with time zone | yes | now() |  |

## admin_sessions

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('admin_sessions_id_seq') |  |
| token_hash | text | yes |  |  |
| user_agent | text |  |  |  |
| expires_at | timestamp with time zone | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| user_id | integer |  |  |  |
| method | text |  |  |  |
| two_step_state | text |  |  |  |

## admin_users

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('admin_users_id_seq') |  |
| name | text | yes |  |  |
| phone | text | yes |  |  |
| email | text |  |  |  |
| role | text | yes |  |  |
| active | boolean | yes | true |  |
| password_hash | text |  |  |  |
| password_set_at | timestamp with time zone |  |  |  |
| failed_logins | integer | yes | 0 |  |
| locked_until | timestamp with time zone |  |  |  |
| last_login_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| username | text |  |  |  |
| google_email | text |  |  |  |
| role_id | integer |  |  |  |
| pin_hash | text |  |  |  |
| access_expires_at | timestamp with time zone |  |  |  |
| totp_secret | text |  |  |  |
| totp_enabled_at | timestamp with time zone |  |  |  |
| totp_recovery_hashes | jsonb |  |  |  |
| last_active_at | timestamp with time zone |  |  |  |

## api_idempotency

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| key (key) | text | yes |  |  |
| user_id | integer |  |  |  |
| route | text | yes |  |  |
| request_hash | text | yes |  |  |
| status | integer | yes |  |  |
| response | jsonb | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## api_keys

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('api_keys_id_seq') |  |
| name | text | yes |  |  |
| service | text | yes |  |  |
| purpose | text |  |  |  |
| mode | text | yes | 'test' |  |
| value_enc | text | yes |  |  |
| last4 | text | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| updated_by | integer |  |  |  |
| vercel_synced_at | timestamp with time zone |  |  |  |
| vercel_error | text |  |  |  |

## api_keys_log

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('api_keys_log_id_seq') |  |
| at | timestamp with time zone | yes | now() |  |
| user_id | integer |  |  |  |
| action | text | yes |  |  |
| key_name | text |  |  |  |
| ok | boolean | yes | true |  |
| ip | text |  |  |  |
| user_agent | text |  |  |  |

## api_keys_unlocks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('api_keys_unlocks_id_seq') |  |
| user_id | integer | yes |  |  |
| token_hash | text | yes |  |  |
| expires_at | timestamp with time zone | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## app_settings

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| key (key) | text | yes |  |  |
| value | jsonb |  |  |  |
| updated_at | timestamp with time zone | yes | now() |  |
| updated_by | integer |  |  |  |

## audit_log

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('audit_log_id_seq') |  |
| user_id | integer |  |  |  |
| action | text | yes |  |  |
| entity_type | text |  |  |  |
| entity_id | text |  |  |  |
| before | jsonb |  |  |  |
| after | jsonb |  |  |  |
| ip | text |  |  |  |
| user_agent | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_bank_lines

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_bank_lines_id_seq') |  |
| account | text | yes | 'bank' |  |
| import_name | text |  |  |  |
| line_date | date | yes |  |  |
| description | text | yes |  |  |
| amount_cents | integer | yes |  |  |
| status | text | yes | 'unmatched' |  |
| matched_entry_ids | jsonb | yes | '[]' |  |
| match_note | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_bills

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_bills_id_seq') |  |
| vendor | text | yes |  |  |
| category | text |  |  |  |
| bill_date | date | yes |  |  |
| due_date | date | yes |  |  |
| amount_cents | integer | yes |  |  |
| notes | text |  |  |  |
| file_id | integer |  |  |  |
| status | text | yes | 'open' |  |
| recurring_id | integer |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_categories

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_categories_id_seq') |  |
| kind | text | yes | 'expense' |  |
| name | text | yes |  |  |
| active | boolean | yes | true |  |
| sort_order | integer | yes | 0 |  |

## book_chargebacks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_chargebacks_id_seq') |  |
| provider | text | yes |  |  |
| order_id | integer |  |  |  |
| amount_cents | integer | yes |  |  |
| fee_cents | integer | yes | 0 |  |
| dispute_date | date | yes |  |  |
| reason | text |  |  |  |
| status | text | yes | 'open' |  |
| stripe_dispute_id | text |  |  |  |
| booked_at | timestamp with time zone |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |

## book_deposit_items

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_deposit_items_id_seq') |  |
| deposit_id | integer | yes |  | book_deposits.id |
| entry_id | integer | yes |  |  |

## book_deposits

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_deposits_id_seq') |  |
| deposit_date | date | yes |  |  |
| total_cents | integer | yes |  |  |
| notes | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_entries

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_entries_id_seq') |  |
| entry_date | date | yes |  |  |
| kind | text | yes |  |  |
| category | text |  |  |  |
| amount_cents | integer | yes |  |  |
| rental_cents | integer | yes | 0 |  |
| delivery_cents | integer | yes | 0 |  |
| tax_cents | integer | yes | 0 |  |
| tip_cents | integer | yes | 0 |  |
| method | text |  |  |  |
| check_no | text |  |  |  |
| party | text |  |  |  |
| order_id | integer |  |  |  |
| invoice_id | integer |  |  |  |
| bill_id | integer |  |  |  |
| product_id | integer |  |  |  |
| person_name | text |  |  |  |
| county | text |  |  |  |
| tax_exempt | boolean | yes | false |  |
| ref | text |  |  |  |
| notes | text |  |  |  |
| file_id | integer |  |  |  |
| source | text | yes | 'manual' |  |
| corrects_id | integer |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| project_id | integer |  |  |  |
| services_cents | integer | yes | 0 |  |
| tax_period | text |  |  |  |
| location | text |  |  |  |

## book_equipment

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_equipment_id_seq') |  |
| product_id | integer |  |  |  |
| name | text | yes |  |  |
| purchase_date | date | yes |  |  |
| cost_cents | integer | yes |  |  |
| qty | integer | yes | 1 |  |
| life_years | integer | yes | 5 |  |
| notes | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| disposed_on | date |  |  |  |
| disposed_cents | integer |  |  |  |
| disposal_note | text |  |  |  |
| asset_tag | text |  |  |  |
| category | text |  |  |  |
| serial | text |  |  |  |
| condition | text |  |  |  |
| location | text |  |  |  |
| in_service_date | date |  |  |  |
| salvage_cents | integer |  |  |  |

## book_files

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_files_id_seq') |  |
| name | text | yes |  |  |
| content_type | text | yes |  |  |
| size_bytes | integer | yes |  |  |
| data | bytea | yes |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_invoice_lines

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_invoice_lines_id_seq') |  |
| invoice_id | integer | yes |  |  |
| description | text | yes |  |  |
| qty | integer | yes | 1 |  |
| unit_cents | integer | yes |  |  |
| line_cents | integer | yes |  |  |
| product_id | integer |  |  |  |
| sort_order | integer | yes | 0 |  |
| detail | text |  |  |  |
| line_kind | text |  |  |  |

## book_invoices

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_invoices_id_seq') |  |
| customer_name | text | yes |  |  |
| customer_id | integer |  |  |  |
| order_id | integer |  |  |  |
| issue_date | date | yes |  |  |
| due_date | date | yes |  |  |
| amount_cents | integer | yes |  |  |
| tax_exempt | boolean | yes | false |  |
| exempt_cert_no | text |  |  |  |
| exempt_file_id | integer |  |  |  |
| notes | text |  |  |  |
| status | text | yes | 'open' |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| number | text |  |  |  |
| kind | text | yes | 'invoice' |  |
| customer_email | text |  |  |  |
| customer_phone | text |  |  |  |
| billing_address | text |  |  |  |
| subtotal_cents | integer |  |  |  |
| discount_cents | integer | yes | 0 |  |
| tax_cents | integer | yes | 0 |  |
| deposit_required_cents | integer | yes | 0 |  |
| terms_days | integer |  |  |  |
| manual_status | text |  |  |  |
| related_invoice_id | integer |  |  |  |
| sent_at | timestamp with time zone |  |  |  |
| link_version | integer | yes | 0 |  |

## book_locks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| month (key) | text | yes |  |  |
| locked_by | integer |  |  |  |
| locked_at | timestamp with time zone | yes | now() |  |
| status | text | yes | 'locked' |  |
| reopened_by | integer |  |  |  |
| reopened_at | timestamp with time zone |  |  |  |
| reopen_reason | text |  |  |  |

## book_mileage

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_mileage_id_seq') |  |
| trip_date | date | yes |  |  |
| vehicle | text |  |  |  |
| driver | text |  |  |  |
| miles_tenths | integer | yes |  |  |
| purpose | text |  |  |  |
| order_id | integer |  |  |  |
| notes | text |  |  |  |
| corrects_id | integer |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_reconciliations

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_reconciliations_id_seq') |  |
| account | text | yes | 'bank' |  |
| period_from | date | yes |  |  |
| statement_date | date | yes |  |  |
| beginning_cents | integer | yes |  |  |
| ending_cents | integer | yes |  |  |
| lines_cents | integer | yes |  |  |
| difference_cents | integer | yes |  |  |
| adjustment_cents | integer | yes | 0 |  |
| adjustment_note | text |  |  |  |
| snapshot | jsonb | yes |  |  |
| statement_file_id | integer |  |  |  |
| status | text | yes | 'completed' |  |
| completed_by | integer |  |  |  |
| completed_at | timestamp with time zone | yes | now() |  |
| reopened_by | integer |  |  |  |
| reopened_at | timestamp with time zone |  |  |  |
| reopen_reason | text |  |  |  |

## book_records

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_records_id_seq') |  |
| kind | text | yes |  |  |
| title | text | yes |  |  |
| details | jsonb | yes | '{}' |  |
| order_id | integer |  |  |  |
| customer_id | integer |  |  |  |
| amount_cents | integer |  |  |  |
| starts_on | date |  |  |  |
| ends_on | date |  |  |  |
| follow_up_on | date |  |  |  |
| status | text | yes | 'open' |  |
| file_id | integer |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| decided_by | integer |  |  |  |
| decided_at | timestamp with time zone |  |  |  |

## book_recurring

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_recurring_id_seq') |  |
| vendor | text | yes |  |  |
| category | text |  |  |  |
| amount_cents | integer | yes |  |  |
| method | text |  |  |  |
| frequency | text | yes | 'monthly' |  |
| next_date | date | yes |  |  |
| active | boolean | yes | true |  |
| notes | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_supplies

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_supplies_id_seq') |  |
| name | text | yes |  |  |
| unit | text | yes | 'each' |  |
| reorder_at | integer | yes | 0 |  |
| active | boolean | yes | true |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_supply_moves

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_supply_moves_id_seq') |  |
| supply_id | integer | yes |  |  |
| kind | text | yes |  |  |
| qty | integer | yes |  |  |
| reason | text |  |  |  |
| order_id | integer |  |  |  |
| override | boolean | yes | false |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## book_tax_filings

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('book_tax_filings_id_seq') |  |
| period_label | text | yes |  |  |
| period_from | date | yes |  |  |
| period_to | date | yes |  |  |
| filed_on | date | yes |  |  |
| confirmation | text |  |  |  |
| amount_cents | integer | yes | 0 |  |
| entry_id | integer |  |  |  |
| filed_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## call_events

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('call_events_id_seq') |  |
| call_sid | text | yes |  |  |
| at | timestamp with time zone | yes | now() |  |
| step | text |  |  |  |
| kind | text | yes |  |  |
| label | text | yes |  |  |
| detail | jsonb | yes | '{}' |  |

## call_sessions

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| call_sid (key) | text | yes |  |  |
| from_number | text |  |  |  |
| order_id | integer |  |  | orders.id |
| data | jsonb | yes | '{}' |  |
| status | text | yes | 'in_progress' |  |
| outcome | text | yes | 'browsing' |  |
| started_at | timestamp with time zone | yes | now() |  |
| ended_at | timestamp with time zone |  |  |  |

## catalog_drafts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('catalog_drafts_id_seq') |  |
| product_id | integer | yes |  | products.id |
| fields | jsonb | yes |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| published_at | timestamp with time zone |  |  |  |
| published_by | integer |  |  |  |
| discarded_at | timestamp with time zone |  |  |  |
| discarded_by | integer |  |  |  |

## catalog_email_requests

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('catalog_email_requests_id_seq') |  |
| sender | text | yes |  |  |
| subject | text |  |  |  |
| replied | boolean | yes | false |  |
| reason | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## catalog_file_chunks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| file_id (key) | integer | yes |  | catalog_files.id |
| idx (key) | integer | yes |  |  |
| data | bytea | yes |  |  |

## catalog_files

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('catalog_files_id_seq') |  |
| file_name | text | yes |  |  |
| size_bytes | integer | yes |  |  |
| complete | boolean | yes | false |  |
| current | boolean | yes | false |  |
| uploaded_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## categories

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('categories_id_seq') |  |
| name | text | yes |  |  |
| description | text | yes | '' |  |
| spoken_name | text | yes | '' |  |
| ivr_digit | integer |  |  |  |
| emoji | text | yes | '🎉' |  |
| image_url | text |  |  |  |
| sort_order | integer | yes | 0 |  |
| active | boolean | yes | true |  |
| created_at | timestamp with time zone | yes | now() |  |

## config_versions

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('config_versions_id_seq') |  |
| key | text | yes |  |  |
| value | jsonb |  |  |  |
| previous | jsonb |  |  |  |
| status | text | yes | 'draft' |  |
| reason | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| published_by | integer |  |  |  |
| published_at | timestamp with time zone |  |  |  |

## customer_contacts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('customer_contacts_id_seq') |  |
| customer_id | integer | yes |  | customers.id |
| kind | text | yes |  |  |
| value | text | yes |  |  |
| label | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| removed_at | timestamp with time zone |  |  |  |
| removed_by | integer |  |  |  |

## customer_discounts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('customer_discounts_id_seq') |  |
| phone | text | yes |  |  |
| kind | text | yes |  |  |
| amount_cents | integer |  |  |  |
| percent | numeric |  |  |  |
| ends_on | date |  |  |  |
| note | text | yes | '' |  |
| active | boolean | yes | true |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| turned_off_at | timestamp with time zone |  |  |  |

## customer_profiles

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| customer_id (key) | integer | yes |  |  |
| tags | jsonb | yes | '[]' |  |
| custom | jsonb | yes | '{}' |  |
| referred_by | text |  |  |  |
| blocked_at | timestamp with time zone |  |  |  |
| blocked_reason | text |  |  |  |
| blocked_by | integer |  |  |  |
| id_on_file | text |  |  |  |
| checklist | jsonb | yes | '{}' |  |
| updated_at | timestamp with time zone | yes | now() |  |

## customers

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('customers_id_seq') |  |
| name | text |  |  |  |
| phone | text |  |  |  |
| email | text |  |  |  |
| address | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| notes | text |  |  |  |
| sms_opt_out | boolean | yes | false |  |
| marketing_opt_in | boolean | yes | false |  |
| marketing_opt_in_at | timestamp with time zone |  |  |  |
| time_zone | text |  |  |  |
| time_zone_source | text |  |  |  |
| time_zone_set_at | timestamp with time zone |  |  |  |
| is_test | boolean | yes | false |  |
| customer_type | text |  |  |  |
| payment_policy_id | text |  |  |  |

## delivery_events

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('delivery_events_id_seq') |  |
| order_id | integer | yes |  |  |
| stop | text | yes |  |  |
| stage | text | yes |  |  |
| note | text |  |  |  |
| user_id | integer |  |  |  |
| at | timestamp with time zone | yes | now() |  |

## delivery_photos

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('delivery_photos_id_seq') |  |
| order_id | integer | yes |  |  |
| stop | text | yes |  |  |
| storage_key | text | yes |  |  |
| content_type | text | yes |  |  |
| size_bytes | integer | yes |  |  |
| taken_by | integer |  |  |  |
| taken_by_name | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| photo_type | text |  |  |  |
| client_upload_id | text |  |  |  |

## directory_entries

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('directory_entries_id_seq') |  |
| last_name | text | yes |  |  |
| first_name | text | yes | '' |  |
| house | text | yes |  |  |
| street | text | yes |  |  |
| unit | text |  |  |  |
| town | text | yes |  |  |
| state | text | yes | 'NY' |  |
| zip | text | yes |  |  |
| phone | text |  |  |  |
| area_printed | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| yiddish_last_name | text | yes | '' |  |
| yiddish_first_name | text | yes | '' |  |
| sort_order | double precision |  |  |  |

## doc_templates

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('doc_templates_id_seq') |  |
| kind | text | yes |  |  |
| name | text | yes |  |  |
| sections | jsonb | yes | '[]' |  |
| fields | jsonb | yes | '[]' |  |
| options | jsonb | yes | '{}' |  |
| version | integer | yes | 1 |  |
| link_token | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| removed_at | timestamp with time zone |  |  |  |

## driver_action_ids

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| action_id (key) | text | yes |  |  |
| user_id | integer |  |  |  |
| order_id | integer | yes |  |  |
| kind | text | yes |  |  |
| result | jsonb |  |  |  |
| at | timestamp with time zone | yes | now() |  |

## email_events

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('email_events_id_seq') |  |
| at | timestamp with time zone | yes | now() |  |
| notice_id | text | yes |  |  |
| type | text | yes |  |  |
| email | text | yes |  |  |
| subject | text |  |  |  |
| detail | text |  |  |  |

## email_unsubscribes

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| email (key) | text | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## equipment_units

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('equipment_units_id_seq') |  |
| product_id | integer | yes |  | products.id |
| code | text | yes |  |  |
| serial | text |  |  |  |
| model | text |  |  |  |
| purchase_date | date |  |  |  |
| purchase_price_cents | integer |  |  |  |
| replacement_value_cents | integer |  |  |  |
| condition | text | yes | 'good' |  |
| location | text |  |  |  |
| status | text | yes | 'available' |  |
| notes | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |

## error_log

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('error_log_id_seq') |  |
| at | timestamp with time zone | yes | now() |  |
| where_ | text | yes |  |  |
| message | text | yes |  |  |
| order_id | integer |  |  |  |

## geocode_cache

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| address (key) | text | yes |  |  |
| lat | double precision |  |  |  |
| lng | double precision |  |  |  |
| source | text | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## gift_card_uses

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('gift_card_uses_id_seq') |  |
| gift_card_id | integer | yes |  | gift_cards.id |
| order_id | integer |  |  |  |
| cents | integer | yes |  |  |
| note | text |  |  |  |
| by_user | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## gift_cards

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('gift_cards_id_seq') |  |
| code | text | yes |  |  |
| initial_cents | integer | yes |  |  |
| balance_cents | integer | yes |  |  |
| customer_id | integer |  |  |  |
| sold_on_order_id | integer |  |  |  |
| status | text | yes | 'active' |  |
| note | text |  |  |  |
| issued_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## gl_accounts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('gl_accounts_id_seq') |  |
| code | text | yes |  |  |
| name | text | yes |  |  |
| type | text | yes |  |  |
| parent_id | integer |  |  |  |
| active | boolean | yes | true |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## held_emails

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('held_emails_id_seq') |  |
| to_address | text | yes |  |  |
| subject | text | yes |  |  |
| body | text | yes |  |  |
| attachments | jsonb | yes | '[]' |  |
| opts | jsonb | yes | '{}' |  |
| hold_kind | text | yes |  |  |
| send_at | timestamp with time zone | yes |  |  |
| claimed_at | timestamp with time zone |  |  |  |
| sent_at | timestamp with time zone |  |  |  |
| tries | integer | yes | 0 |  |
| error | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## inbox_drafts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('inbox_drafts_id_seq') |  |
| reply_to_email_id | integer |  |  | inbox_emails.id |
| forward_of_email_id | integer |  |  | inbox_emails.id |
| to_address | text | yes | '' |  |
| subject | text | yes | '' |  |
| body | text | yes | '' |  |
| user_id | integer |  |  |  |
| sent_reply_id | integer |  |  |  |
| discarded_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| send_at | timestamp with time zone |  |  |  |
| file_ids | ARRAY | yes | '{}'[] |  |
| attach_catalog | boolean | yes | false |  |
| send_error | text |  |  |  |
| body_html | text |  |  |  |

## inbox_emails

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('inbox_emails_id_seq') |  |
| message_id | text |  |  |  |
| upload_id | text |  |  |  |
| from_address | text | yes |  |  |
| from_name | text |  |  |  |
| to_address | text |  |  |  |
| subject | text |  |  |  |
| text_body | text |  |  |  |
| html_body | text |  |  |  |
| received_at | timestamp with time zone | yes | now() |  |
| read_at | timestamp with time zone |  |  |  |
| customer_id | integer |  |  | customers.id |
| created_at | timestamp with time zone | yes | now() |  |
| starred | boolean | yes | false |  |
| archived_at | timestamp with time zone |  |  |  |
| trashed_at | timestamp with time zone |  |  |  |
| labels | ARRAY | yes | '{}'[] |  |
| snoozed_until | timestamp with time zone |  |  |  |
| important | boolean | yes | false |  |
| spam_at | timestamp with time zone |  |  |  |
| hidden_at | timestamp with time zone |  |  |  |

## inbox_file_chunks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| file_id (key) | integer | yes |  | inbox_files.id |
| idx (key) | integer | yes |  |  |
| data | bytea | yes |  |  |

## inbox_files

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('inbox_files_id_seq') |  |
| email_id | integer |  |  | inbox_emails.id |
| reply_id | integer |  |  |  |
| file_name | text | yes |  |  |
| content_type | text | yes |  |  |
| size_bytes | integer | yes |  |  |
| complete | boolean | yes | false |  |
| too_big | boolean | yes | false |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| in_r2 | boolean | yes | false |  |
| received_bytes | integer | yes | 0 |  |

## inbox_labels

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('inbox_labels_id_seq') |  |
| name | text | yes |  |  |
| color | text | yes | '#2585D8' |  |
| created_at | timestamp with time zone | yes | now() |  |

## inbox_raw

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| upload_id (key) | text | yes |  |  |
| parts | integer | yes |  |  |
| email_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## inbox_raw_chunks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| upload_id (key) | text | yes |  | inbox_raw.upload_id |
| idx (key) | integer | yes |  |  |
| data | bytea | yes |  |  |

## inbox_replies

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('inbox_replies_id_seq') |  |
| email_id | integer |  |  | inbox_emails.id |
| to_address | text | yes |  |  |
| subject | text | yes |  |  |
| body | text | yes |  |  |
| sent | boolean | yes | false |  |
| error | text |  |  |  |
| user_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| kind | text | yes | 'sent' |  |

## item_extras

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| product_id (key) | integer | yes |  |  |
| tags | jsonb | yes | '[]' |  |
| custom | jsonb | yes | '{}' |  |
| sales_only | boolean | yes | false |  |
| staff_photo_url | text |  |  |  |
| weight_lbs | integer |  |  |  |
| min_age | integer |  |  |  |
| setup_steps | text |  |  |  |
| inside_notes | text |  |  |  |
| inspection | text |  |  |  |
| updated_at | timestamp with time zone | yes | now() |  |

## job_runs

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('job_runs_id_seq') |  |
| name | text | yes |  |  |
| started_at | timestamp with time zone | yes | now() |  |
| finished_at | timestamp with time zone |  |  |  |
| ok | boolean |  |  |  |
| attempts | integer | yes | 1 |  |
| result | jsonb |  |  |  |
| error | text |  |  |  |

## journal_entries

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('journal_entries_id_seq') |  |
| entry_date | date | yes |  |  |
| memo | text | yes |  |  |
| source | text | yes | 'manual' |  |
| source_ref | text |  |  |  |
| status | text | yes | 'draft' |  |
| total_cents | integer | yes | 0 |  |
| prepared_by | integer |  |  |  |
| approved_by | integer |  |  |  |
| approved_at | timestamp with time zone |  |  |  |
| reverses_id | integer |  |  |  |
| file_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## journal_lines

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('journal_lines_id_seq') |  |
| entry_id | integer | yes |  |  |
| account_id | integer | yes |  |  |
| debit_cents | integer | yes | 0 |  |
| credit_cents | integer | yes | 0 |  |
| memo | text |  |  |  |
| project_id | integer |  |  |  |

## known_devices

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('known_devices_id_seq') |  |
| user_id | integer | yes |  |  |
| token_hash | text | yes |  |  |
| device | text |  |  |  |
| location | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| last_seen_at | timestamp with time zone | yes | now() |  |
| removed_at | timestamp with time zone |  |  |  |
| failed_logins | integer | yes | 0 |  |
| locked_until | timestamp with time zone |  |  |  |

## login_codes

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('login_codes_id_seq') |  |
| channel | text | yes |  |  |
| code_hash | text | yes |  |  |
| attempts | integer | yes | 0 |  |
| expires_at | timestamp with time zone | yes |  |  |
| used_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| user_id | integer |  |  |  |

## loyalty_entries

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('loyalty_entries_id_seq') |  |
| customer_id | integer | yes |  |  |
| points | integer | yes |  |  |
| order_id | integer |  |  |  |
| note | text |  |  |  |
| by_user | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## message_files

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('message_files_id_seq') |  |
| message_id | integer |  |  |  |
| direction | text | yes |  |  |
| contact_phone | text | yes |  |  |
| customer_id | integer |  |  |  |
| order_id | integer |  |  |  |
| storage_key | text | yes |  |  |
| content_type | text | yes |  |  |
| size_bytes | integer | yes |  |  |
| file_name | text |  |  |  |
| source_url | text |  |  |  |
| user_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## messages

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('messages_id_seq') |  |
| direction | text | yes |  |  |
| from_number | text |  |  |  |
| to_number | text |  |  |  |
| contact_phone | text | yes |  |  |
| body | text | yes | '' |  |
| media_urls | jsonb | yes | '[]' |  |
| kind | text | yes | 'transactional' |  |
| event | text |  |  |  |
| twilio_sid | text |  |  |  |
| status | text | yes | 'queued' |  |
| error_code | text |  |  |  |
| error_message | text |  |  |  |
| customer_id | integer |  |  | customers.id |
| order_id | integer |  |  | orders.id |
| call_sid | text |  |  |  |
| user_id | integer |  |  |  |
| template_id | integer |  |  |  |
| read_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| send_after | timestamp with time zone |  |  |  |

## music_radio

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| place (key) | text | yes |  |  |
| track_pos | integer | yes | 0 |  |
| piece | integer | yes | 0 |  |
| started_at | timestamp with time zone | yes | now() |  |

## music_tracks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('music_tracks_id_seq') |  |
| name | text | yes |  |  |
| pieces | integer | yes | 0 |  |
| piece_seconds | integer | yes | 8 |  |
| duration_sec | integer | yes | 0 |  |
| complete | boolean | yes | false |  |
| created_at | timestamp with time zone | yes | now() |  |
| trashed_at | timestamp with time zone |  |  |  |
| original_name | text |  |  |  |
| original_type | text |  |  |  |
| original_bytes | integer | yes | 0 |  |
| original_pieces | integer | yes | 0 |  |

## order_disputes

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('order_disputes_id_seq') |  |
| stripe_dispute_id | text | yes |  |  |
| order_id | integer |  |  | orders.id |
| amount_cents | integer | yes |  |  |
| reason | text |  |  |  |
| status | text | yes |  |  |
| evidence_due_by | timestamp with time zone |  |  |  |
| evidence_sent_at | timestamp with time zone |  |  |  |
| evidence_sent_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |

## order_extras

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| order_id (key) | integer | yes |  |  |
| coordinator_id | integer |  |  |  |
| project | text |  |  |  |
| lost_at | timestamp with time zone |  |  |  |
| lost_reason | text |  |  |  |
| checklist | jsonb | yes | '[]' |  |
| archived_at | timestamp with time zone |  |  |  |
| archived_by | integer |  |  |  |
| off_invoice_lines | jsonb | yes | '[]' |  |
| hide_group | jsonb | yes | '{}' |  |
| updated_at | timestamp with time zone | yes | now() |  |

## order_items

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('order_items_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| product_id | integer | yes |  | products.id |
| qty | integer | yes |  |  |
| unit_price_cents | integer | yes |  |  |
| price_rule | jsonb |  |  |  |

## order_notes_thread

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('order_notes_thread_id_seq') |  |
| order_id | integer | yes |  |  |
| user_id | integer |  |  |  |
| body | text | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## order_refunds

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('order_refunds_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| amount_cents | integer | yes |  |  |
| stripe_refund_id | text |  |  |  |
| status | text | yes |  |  |
| error | text |  |  |  |
| source | text | yes | 'admin' |  |
| user_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| provider | text | yes | 'stripe' |  |
| balance_mode | text | yes | 'final' |  |

## order_services

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('order_services_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| name | text | yes |  |  |
| amount_cents | integer | yes |  |  |
| note | text |  |  |  |
| show_note_on_receipt | boolean | yes | false |  |
| taxable | boolean | yes | true |  |
| locked_at | timestamp with time zone |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |

## order_status_history

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('order_status_history_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| from_status | text |  |  |  |
| to_status | text | yes |  |  |
| at | timestamp with time zone | yes | now() |  |
| user_id | integer |  |  |  |
| reason | text |  |  |  |

## order_templates

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('order_templates_id_seq') |  |
| name | text | yes |  |  |
| items | jsonb | yes | '{}' |  |
| notes | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| removed_at | timestamp with time zone |  |  |  |

## orders

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('orders_id_seq') |  |
| status | text | yes | 'HOLD' |  |
| channel | text | yes |  |  |
| customer_id | integer |  |  | customers.id |
| event_date | date | yes |  |  |
| pickup_date | date | yes |  |  |
| delivery_address | text |  |  |  |
| delivery_time | text |  |  |  |
| subtotal_cents | integer | yes | 0 |  |
| paid_cents | integer | yes | 0 |  |
| payment_method | text |  |  |  |
| sola_ref_num | text |  |  |  |
| notes | text |  |  |  |
| hold_expires_at | timestamp with time zone |  |  |  |
| call_sid | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| delivery_zone | text |  |  |  |
| delivery_fee_cents | integer | yes | 0 |  |
| tax_percent | text |  |  |  |
| tax_cents | integer | yes | 0 |  |
| total_cents | integer |  |  |  |
| payment_group_id | integer |  |  |  |
| payment_result | text |  |  |  |
| payment_result_at | timestamp with time zone |  |  |  |
| card_last4 | text |  |  |  |
| stripe_payment_id | text |  |  |  |
| refunded_cents | integer | yes | 0 |  |
| delivery_driver_id | integer |  |  | admin_users.id |
| pickup_driver_id | integer |  |  | admin_users.id |
| link_removed | jsonb | yes | '[]' |  |
| offer_discount_cents | integer | yes | 0 |  |
| offer_note | text |  |  |  |
| link_opened_at | timestamp with time zone |  |  |  |
| span_days | real |  |  |  |
| unit_not_verified | boolean | yes | false |  |
| text_phone | text |  |  |  |
| services_cents | integer | yes | 0 |  |
| services_tax_cents | integer | yes | 0 |  |
| link_hold_kind | text |  |  |  |
| address_source | text |  |  |  |
| paid_notice_ref | text |  |  |  |
| tax_exempt | boolean | yes | false |  |
| exempt_number | text |  |  |  |
| exempt_file_id | integer |  |  |  |
| exempt_form_sent_at | timestamp with time zone |  |  |  |
| delivery_info | text |  |  |  |
| refund_due_again_cents | integer | yes | 0 |  |
| created_by_staff_id | integer |  |  |  |
| created_by_role | text |  |  |  |
| created_by_name | text |  |  |  |
| hand_price_cents | integer |  |  |  |
| hand_price_reason | text |  |  |  |
| hand_price_by | text |  |  |  |
| hand_price_at | timestamp with time zone |  |  |  |
| delivery_vehicle_id | integer |  |  | vehicles.id |
| pickup_vehicle_id | integer |  |  | vehicles.id |
| delivery_helper_id | integer |  |  | admin_users.id |
| pickup_helper_id | integer |  |  | admin_users.id |
| event_details | jsonb | yes | '{}' |  |
| customer_note | text |  |  |  |
| archived_at | timestamp with time zone |  |  |  |
| archived_by | text |  |  |  |
| span_days_exact | numeric |  |  |  |
| po_number | text |  |  |  |
| deposit_override_cents | integer |  |  |  |
| payment_policy_id | text |  |  |  |
| cash_hidden | boolean | yes | false |  |

## paid_services

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('paid_services_id_seq') |  |
| name | text | yes |  |  |
| purpose | text | yes | '' |  |
| plan | text | yes | '' |  |
| accounts | text | yes | '' |  |
| billing | text | yes | '' |  |
| price | text | yes | '' |  |
| monthly_cents | integer |  |  |  |
| annual_cents | integer |  |  |  |
| overage | text | yes | '' |  |
| trial_ends | date |  |  |  |
| renews_on | date |  |  |  |
| renewal | text | yes | '' |  |
| cancellation | text | yes | '' |  |
| usage | text | yes | '' |  |
| status | text | yes | 'listed' |  |
| decided_by | integer |  |  |  |
| decided_at | timestamp with time zone |  |  |  |
| price_seen | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## phonepay_attempts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('phonepay_attempts_id_seq') |  |
| order_id | integer |  |  | orders.id |
| call_sid | text | yes |  |  |
| amount_cents | integer | yes |  |  |
| started_at | timestamp with time zone | yes | now() |  |
| ended_at | timestamp with time zone |  |  |  |
| matched | boolean |  |  |  |
| sola_ref | text |  |  |  |
| last4 | text |  |  |  |
| card_type | text |  |  |  |
| note | text |  |  |  |
| kind | text | yes | 'order' |  |
| pay_leg_sid | text |  |  |  |
| result | text |  |  |  |
| try_number | integer | yes | 1 |  |
| caller_phone | text |  |  |  |
| sola_seen | text |  |  |  |
| unclear_refs | text |  |  |  |
| helper_ended_at | timestamp with time zone |  |  |  |
| bridged_at | timestamp with time zone |  |  |  |
| hold_started_at | timestamp with time zone |  |  |  |
| hold_done_at | timestamp with time zone |  |  |  |

## phonepay_blocks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('phonepay_blocks_id_seq') |  |
| phone | text | yes |  |  |
| blocked_at | timestamp with time zone | yes | now() |  |
| declines | integer | yes | 0 |  |
| unlocked_at | timestamp with time zone |  |  |  |
| unlocked_by | integer |  |  |  |

## pos_quote_versions

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('pos_quote_versions_id_seq') |  |
| quote_id | integer |  |  |  |
| version | integer | yes |  |  |
| book_invoice_id | integer |  |  | book_invoices.id |
| event_date | date | yes |  |  |
| customer_name | text | yes |  |  |
| customer_phone | text |  |  |  |
| form | jsonb | yes |  |  |
| total_cents | integer |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## post_event_charges

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('post_event_charges_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| kind | text | yes |  |  |
| item | text |  |  |  |
| amount_cents | integer | yes |  |  |
| note | text |  |  |  |
| status | text | yes | 'proposed' |  |
| proposed_by | integer |  |  |  |
| decided_by | integer |  |  |  |
| decided_at | timestamp with time zone |  |  |  |
| service_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## product_prices

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('product_prices_id_seq') |  |
| product_id | integer | yes |  | products.id |
| price_cents | integer | yes |  |  |
| effective_from | date | yes |  |  |
| reason | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| applied_at | timestamp with time zone |  |  |  |
| cancelled_at | timestamp with time zone |  |  |  |
| cancelled_by | integer |  |  |  |

## products

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('products_id_seq') |  |
| category_id | integer | yes |  | categories.id |
| name | text | yes |  |  |
| description | text | yes | '' |  |
| spoken_description | text | yes | '' |  |
| price_cents | integer | yes |  |  |
| quantity | integer | yes | 1 |  |
| image_url | text |  |  |  |
| sort_order | integer | yes | 0 |  |
| active | boolean | yes | true |  |
| created_at | timestamp with time zone | yes | now() |  |
| size_order | integer |  |  |  |
| trashed_at | timestamp with time zone |  |  |  |
| stock_group | text |  |  |  |
| dimensions | text | yes | '' |  |
| details | jsonb | yes | '{}' |  |
| details_public | jsonb | yes | '[]' |  |
| deposit_cents | integer |  |  |  |

## promo_picture_chunks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| picture_id (key) | integer | yes |  | promo_pictures.id |
| idx (key) | integer | yes |  |  |
| data | bytea | yes |  |  |

## promo_pictures

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('promo_pictures_id_seq') |  |
| token | text | yes |  |  |
| source | text | yes |  |  |
| product_id | integer |  |  |  |
| file_name | text |  |  |  |
| jpg | bytea | yes |  |  |
| jpg_bytes | integer | yes |  |  |
| width | integer |  |  |  |
| height | integer |  |  |  |
| original_type | text |  |  |  |
| original_bytes | integer |  |  |  |
| original_complete | boolean | yes | false |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## prompt_recording_chunks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| recording_id (key) | integer | yes |  | prompt_recordings.id |
| idx (key) | integer | yes |  |  |
| data | bytea | yes |  |  |

## prompt_recordings

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('prompt_recordings_id_seq') |  |
| prompt_key | text | yes |  |  |
| source | text | yes |  |  |
| file_name | text | yes |  |  |
| content_type | text | yes |  |  |
| size_bytes | integer | yes |  |  |
| wording | text |  |  |  |
| complete | boolean | yes | false |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## prompt_versions

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('prompt_versions_id_seq') |  |
| prompt_key | text | yes |  |  |
| text | text | yes |  |  |
| status | text | yes |  |  |
| note | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| approved_by | integer |  |  |  |
| approved_at | timestamp with time zone |  |  |  |

## record_files

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('record_files_id_seq') |  |
| entity_type | text | yes |  |  |
| entity_id | integer | yes |  |  |
| r2_key | text | yes |  |  |
| name | text | yes |  |  |
| content_type | text |  |  |  |
| size_bytes | integer |  |  |  |
| reuse | boolean | yes | false |  |
| source | text | yes | 'upload' |  |
| uploaded_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| removed_at | timestamp with time zone |  |  |  |
| removed_by | integer |  |  |  |

## record_profiles

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('record_profiles_id_seq') |  |
| entity_type | text | yes |  |  |
| entity_id | integer | yes |  |  |
| data | jsonb | yes | '{}' |  |
| updated_by | integer |  |  |  |
| updated_at | timestamp with time zone | yes | now() |  |

## recording_slots

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| key (key) | text | yes |  |  |
| confirmed_text | text |  |  |  |
| confirmed_at | timestamp with time zone |  |  |  |
| confirmed_by | integer |  |  |  |
| recorded_at | timestamp with time zone |  |  |  |
| recorded_by | integer |  |  |  |

## refund_requests

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('refund_requests_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| payment_key | text | yes |  |  |
| amount_cents | integer | yes |  |  |
| reason | text | yes |  |  |
| balance_mode | text |  |  |  |
| status | text | yes | 'pending' |  |
| requested_by | integer |  |  |  |
| requested_at | timestamp with time zone | yes | now() |  |
| decided_by | integer |  |  |  |
| decided_at | timestamp with time zone |  |  |  |
| decision_note | text |  |  |  |
| refund_id | integer |  |  |  |
| error | text |  |  |  |

## security_deposits

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('security_deposits_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| amount_cents | integer | yes |  |  |
| method | text | yes |  |  |
| status | text | yes | 'held' |  |
| kept_cents | integer | yes | 0 |  |
| note | text |  |  |  |
| created_by | integer |  |  |  |
| decided_by | integer |  |  |  |
| decided_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## service_catalog

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('service_catalog_id_seq') |  |
| name | text | yes |  |  |
| price_cents | integer | yes |  |  |
| taxable | boolean | yes | true |  |
| active | boolean | yes | true |  |
| sort_order | integer | yes | 0 |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| additional_price_cents | integer |  |  |  |
| outside_kj_extra_cents | integer |  |  |  |

## sign_ins

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('sign_ins_id_seq') |  |
| user_id | integer |  |  |  |
| method | text | yes |  |  |
| token_hash | text | yes |  |  |
| user_agent | text |  |  |  |
| signed_in_at | timestamp with time zone | yes | now() |  |
| expires_at | timestamp with time zone | yes |  |  |
| signed_out_at | timestamp with time zone |  |  |  |
| end_reason | text |  |  |  |
| location | text |  |  |  |
| kept_signed_in | boolean | yes | false |  |
| device_id | integer |  |  |  |
| new_device | boolean | yes | false |  |
| alert_pending | boolean | yes | false |  |

## signed_docs

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('signed_docs_id_seq') |  |
| template_id | integer | yes |  |  |
| template_version | integer | yes |  |  |
| order_id | integer |  |  |  |
| kind | text | yes |  |  |
| title | text | yes |  |  |
| sections | jsonb | yes | '[]' |  |
| fields | jsonb | yes | '[]' |  |
| content_hash | text | yes |  |  |
| token | text | yes |  |  |
| status | text | yes | 'waiting' |  |
| signer_name | text |  |  |  |
| signer_data | jsonb | yes | '{}' |  |
| signed_at | timestamp with time zone |  |  |  |
| signed_how | text |  |  |  |
| countersigned_by | integer |  |  |  |
| countersigned_at | timestamp with time zone |  |  |  |
| paper_received_at | timestamp with time zone |  |  |  |
| paper_note | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| voided_at | timestamp with time zone |  |  |  |

## site_visit_days

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| day (key) | date | yes |  |  |
| kind (key) | text | yes |  |  |
| count | integer | yes | 0 |  |

## sms_auto_replies

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('sms_auto_replies_id_seq') |  |
| keywords | text | yes |  |  |
| reply | text | yes | '' |  |
| file_id | integer |  |  |  |
| enabled | boolean | yes | true |  |
| is_catalog | boolean | yes | false |  |
| repeat_amount | integer |  |  |  |
| repeat_unit | text | yes | 'days' |  |
| after_reply_id | integer |  |  |  |
| after_amount | integer | yes | 1 |  |
| after_unit | text | yes | 'hours' |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| updated_by | integer |  |  |  |
| channel | text | yes | 'sms' |  |
| email_match | text | yes | 'subject' |  |
| email_subject | text | yes | '' |  |
| active_hours | text | yes | 'always' |  |
| approved_text | text |  |  |  |
| approved_at | timestamp with time zone |  |  |  |
| approved_by | integer |  |  |  |

## sms_campaign_sends

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('sms_campaign_sends_id_seq') |  |
| campaign_id | integer | yes |  | sms_campaigns.id |
| customer_id | integer | yes |  |  |
| phone | text | yes |  |  |
| message_id | integer |  |  |  |
| status | text | yes |  |  |
| reason | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## sms_campaigns

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('sms_campaigns_id_seq') |  |
| name | text | yes |  |  |
| body | text | yes |  |  |
| status | text | yes | 'draft' |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| approved_by | integer |  |  |  |
| approved_at | timestamp with time zone |  |  |  |
| sent_by | integer |  |  |  |
| sent_at | timestamp with time zone |  |  |  |
| eligible_count | integer |  |  |  |
| sent_count | integer |  |  |  |
| held_count | integer |  |  |  |
| skipped_count | integer |  |  |  |
| picture_ids | jsonb | yes | '[]' |  |
| rentals_link | boolean | yes | false |  |

## sms_consents

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('sms_consents_id_seq') |  |
| customer_id | integer |  |  | customers.id |
| phone | text | yes |  |  |
| scope | text | yes |  |  |
| action | text | yes |  |  |
| source | text | yes |  |  |
| wording | text |  |  |  |
| keyword | text |  |  |  |
| call_sid | text |  |  |  |
| user_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| method | text |  |  |  |
| wording_version | text |  |  |  |
| response | text |  |  |  |
| speech_confidence | real |  |  |  |
| caller_phone | text |  |  |  |
| order_id | integer |  |  |  |
| ip | text |  |  |  |
| user_agent | text |  |  |  |
| page_url | text |  |  |  |
| disclosure_read | boolean |  |  |  |
| corrects_consent_id | integer |  |  | sms_consents.id |
| correction_reason | text |  |  |  |
| reenrolls_after_id | integer |  |  | sms_consents.id |

## sms_reenroll_requests

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('sms_reenroll_requests_id_seq') |  |
| phone | text | yes |  |  |
| customer_id | integer |  |  | customers.id |
| scope | text | yes | 'transactional' |  |
| status | text | yes | 'pending' |  |
| prompt_text | text | yes |  |  |
| start_message | text |  |  |  |
| requested_at | timestamp with time zone | yes | now() |  |
| expires_at | timestamp with time zone | yes |  |  |
| resolved_at | timestamp with time zone |  |  |  |
| resolution | text |  |  |  |
| confirm_consent_id | integer |  |  | sms_consents.id |

## spoken_answers

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('spoken_answers_id_seq') |  |
| call_sid | text | yes |  |  |
| field | text | yes |  |  |
| recording_sid | text |  |  |  |
| recording_url | text |  |  |  |
| duration_sec | integer |  |  |  |
| text | text |  |  |  |
| status | text | yes | 'pending' |  |
| error | text |  |  |  |
| order_id | integer |  |  |  |
| customer_id | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## staff_api_keys

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('staff_api_keys_id_seq') |  |
| user_id | integer | yes |  |  |
| label | text | yes |  |  |
| kind | text | yes | 'delivery' |  |
| scopes | jsonb | yes | '[]' |  |
| key_prefix | text | yes |  |  |
| key_hash | text | yes |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| last_used_at | timestamp with time zone |  |  |  |
| revoked_at | timestamp with time zone |  |  |  |
| revoked_by | integer |  |  |  |

## staff_entries

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('staff_entries_id_seq') |  |
| kind | text | yes |  |  |
| user_id | integer |  |  |  |
| order_id | integer |  |  |  |
| data | jsonb | yes | '{}' |  |
| status | text | yes | 'open' |  |
| decided_by | integer |  |  |  |
| decided_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## staff_rates

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| user_id (key) | integer | yes |  |  |
| hourly_cents | integer | yes |  |  |
| updated_by | integer |  |  |  |
| updated_at | timestamp with time zone | yes | now() |  |

## staff_roles

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('staff_roles_id_seq') |  |
| name | text | yes |  |  |
| perms | ARRAY | yes | '{}'[] |  |
| preset | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |

## stock_blocks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('stock_blocks_id_seq') |  |
| product_id | integer | yes |  | products.id |
| qty | integer | yes |  |  |
| from_date | date | yes |  |  |
| to_date | date | yes |  |  |
| reason | text | yes |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| ended_at | timestamp with time zone |  |  |  |
| ended_by | integer |  |  |  |

## stripe_balance_lines

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | text | yes |  |  |
| type | text | yes |  |  |
| amount_cents | integer | yes |  |  |
| fee_cents | integer | yes | 0 |  |
| net_cents | integer | yes |  |  |
| description | text |  |  |  |
| source_id | text |  |  |  |
| order_id | integer |  |  |  |
| payout_id | text |  |  |  |
| happened_at | timestamp with time zone | yes |  |  |
| available_on | timestamp with time zone |  |  |  |
| synced_at | timestamp with time zone | yes | now() |  |

## stripe_payouts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | text | yes |  |  |
| amount_cents | integer | yes |  |  |
| status | text | yes |  |  |
| arrival_date | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes |  |  |
| synced_at | timestamp with time zone | yes | now() |  |

## studio_file_chunks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| file_id (key) | integer | yes |  | studio_files.id |
| idx (key) | integer | yes |  |  |
| data | bytea | yes |  |  |

## studio_files

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('studio_files_id_seq') |  |
| name | text | yes |  |  |
| source | text | yes |  |  |
| parent_id | integer |  |  |  |
| recording_id | integer |  |  |  |
| slot_key | text |  |  |  |
| content_type | text | yes |  |  |
| size_bytes | integer | yes |  |  |
| seconds | real |  |  |  |
| voice | text |  |  |  |
| speed_percent | integer |  |  |  |
| text | text |  |  |  |
| text_status | text |  |  |  |
| note | text |  |  |  |
| complete | boolean | yes | false |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| deleted_at | timestamp with time zone |  |  |  |
| deleted_by | integer |  |  |  |

## studio_projects

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('studio_projects_id_seq') |  |
| name | text | yes |  |  |
| data | jsonb | yes |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_by | integer |  |  |  |
| updated_at | timestamp with time zone | yes | now() |  |

## studio_slot_saves

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('studio_slot_saves_id_seq') |  |
| file_id | integer | yes |  | studio_files.id |
| recording_id | integer | yes |  |  |
| slot_key | text | yes |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## task_projects

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('task_projects_id_seq') |  |
| name | text | yes |  |  |
| notes | text |  |  |  |
| order_ids | jsonb | yes | '[]' |  |
| status | text | yes | 'open' |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## tasks

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('tasks_id_seq') |  |
| title | text | yes |  |  |
| notes | text |  |  |  |
| due_date | date |  |  |  |
| due_time | text |  |  |  |
| priority | text | yes | 'normal' |  |
| status | text | yes | 'todo' |  |
| assigned_to | integer |  |  |  |
| order_id | integer |  |  |  |
| project_id | integer |  |  |  |
| parent_id | integer |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
| done_at | timestamp with time zone |  |  |  |

## terms_acceptances

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('terms_acceptances_id_seq') |  |
| order_id | integer | yes |  | orders.id |
| customer_id | integer |  |  | customers.id |
| phone | text |  |  |  |
| terms_version | text | yes |  |  |
| terms_hash | text | yes |  |  |
| terms_text | text | yes |  |  |
| method | text | yes |  |  |
| acceptance_statement | text | yes |  |  |
| amount_cents | integer |  |  |  |
| ip | text |  |  |  |
| user_agent | text |  |  |  |
| page_url | text |  |  |  |
| user_id | integer |  |  |  |
| accepted_at | timestamp with time zone | yes | now() |  |
| caller_phone | text |  |  |  |
| call_sid | text |  |  |  |

## terms_versions

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| version (key) | text | yes |  |  |
| effective_date | text | yes |  |  |
| text | text | yes |  |  |
| text_hash | text | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## time_logs

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('time_logs_id_seq') |  |
| task_id | integer | yes |  |  |
| user_id | integer |  |  |  |
| started_at | timestamp with time zone | yes |  |  |
| ended_at | timestamp with time zone |  |  |  |
| minutes | integer |  |  |  |
| rate_cents | integer | yes | 0 |  |
| note | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## unit_bookings

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('unit_bookings_id_seq') |  |
| unit_id | integer | yes |  | equipment_units.id |
| day | date | yes |  |  |
| order_id | integer | yes |  | orders.id |
| created_at | timestamp with time zone | yes | now() |  |

## unit_status_history

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('unit_status_history_id_seq') |  |
| unit_id | integer | yes |  | equipment_units.id |
| from_status | text |  |  |  |
| to_status | text | yes |  |  |
| reason | text |  |  |  |
| user_id | integer |  |  |  |
| at | timestamp with time zone | yes | now() |  |

## user_permission_overrides

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| user_id (key) | integer | yes |  | admin_users.id |
| permission (key) | text | yes |  |  |
| allowed | boolean | yes |  |  |

## vehicles

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('vehicles_id_seq') |  |
| name | text | yes |  |  |
| capacity | integer |  |  |  |
| active | boolean | yes | true |  |
| notes | text |  |  |  |
| created_by | integer |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## vm_access_log

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('vm_access_log_id_seq') |  |
| call_sid | text |  |  |  |
| from_number | text |  |  |  |
| result | text | yes |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## voice_prompts

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| key (key) | text | yes |  |  |
| text | text |  |  |  |
| audio_url | text |  |  |  |
| updated_at | timestamp with time zone | yes | now() |  |
| updated_by | integer |  |  |  |
| recording_id | integer |  |  |  |
| approved_at | timestamp with time zone |  |  |  |
| approved_by | integer |  |  |  |
| line_set | text |  |  |  |

## voicemail_actions

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('voicemail_actions_id_seq') |  |
| box_id | integer |  |  |  |
| voicemail_id | integer |  |  |  |
| user_id | integer |  |  |  |
| action | text | yes |  |  |
| detail | text |  |  |  |
| call_sid | text |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |

## voicemail_boxes

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('voicemail_boxes_id_seq') |  |
| name | text | yes |  |  |
| is_main | boolean | yes | false |  |
| greeting_text | text |  |  |  |
| transcribe | boolean | yes | false |  |
| max_length_sec | integer | yes | 120 |  |
| enabled | boolean | yes | true |  |
| notify_sms | ARRAY | yes | '{}'[] |  |
| notify_email | ARRAY | yes | '{}'[] |  |
| created_at | timestamp with time zone | yes | now() |  |
| extension_key | text |  |  |  |
| owner_user_id | integer |  |  |  |
| box_number | text |  |  |  |
| pin_hash | text |  |  |  |
| wrong_tries | integer | yes | 0 |  |
| locked_until | timestamp with time zone |  |  |  |
| greeting_key | text |  |  |  |
| name_key | text |  |  |  |
| alerts_on | boolean | yes | true |  |

## voicemails

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('voicemails_id_seq') |  |
| box_id | integer | yes |  | voicemail_boxes.id |
| call_sid | text |  |  |  |
| from_number | text |  |  |  |
| recording_sid | text | yes |  |  |
| recording_url | text | yes |  |  |
| duration_sec | integer | yes | 0 |  |
| transcription | text |  |  |  |
| transcription_status | text | yes | 'pending' |  |
| urgent | boolean | yes | false |  |
| heard_at | timestamp with time zone |  |  |  |
| heard_by | integer |  |  | admin_users.id |
| notified_at | timestamp with time zone |  |  |  |
| deleted_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone | yes | now() |  |
| state | text | yes | 'submitted' |  |
| ready | boolean | yes | true |  |
| note | text |  |  |  |
| purged_at | timestamp with time zone |  |  |  |
| saved_at | timestamp with time zone |  |  |  |
| pieces | integer |  |  |  |
| from_box_id | integer |  |  |  |
| audio_of | integer |  |  |  |
| note_key | text |  |  |  |
| order_id | integer |  |  |  |

## website_inquiries

| Column | Type | Required | Default | Links to |
| --- | --- | --- | --- | --- |
| id (key) | integer | yes | nextval('website_inquiries_id_seq') |  |
| kind | text | yes |  |  |
| status | text | yes | 'new' |  |
| name | text | yes |  |  |
| phone | text | yes |  |  |
| email | text |  |  |  |
| event_date | date |  |  |  |
| town | text |  |  |  |
| address | text |  |  |  |
| interest | text |  |  |  |
| message | text |  |  |  |
| callback_time | text |  |  |  |
| org_name | text |  |  |  |
| attendance | integer |  |  |  |
| po_required | boolean | yes | false |  |
| location | text |  |  |  |
| order_texts_asked | boolean | yes | false |  |
| promo_texts_asked | boolean | yes | false |  |
| consent_words | text |  |  |  |
| source_page | text |  |  |  |
| ip | text |  |  |  |
| user_agent | text |  |  |  |
| duplicate_of | integer |  |  |  |
| customer_id | integer |  |  |  |
| assigned_to | integer |  |  |  |
| staff_notes | text | yes | '' |  |
| history | jsonb | yes | '[]' |  |
| created_at | timestamp with time zone | yes | now() |  |
| updated_at | timestamp with time zone | yes | now() |  |
