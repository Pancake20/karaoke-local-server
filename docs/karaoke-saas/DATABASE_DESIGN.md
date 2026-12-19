# Database Design

## 1. Central Cloud Database (PostgreSQL)
- `tenants`: `id`, `name`, `contact_email`, `status`, `created_at`
- `sites`: `id`, `tenant_id`, `name`, `site_code` (unique), `max_rooms`, `status` (`trial`, `active`, `grace_period`, `expired`, `suspended`, `cancelled`), `last_heartbeat_at`
- `subscription_plans`: `id`, `name`, `max_rooms`, `price_monthly`, `features_json`
- `subscriptions`: `id`, `site_id`, `plan_id`, `starts_at`, `ends_at`, `grace_days`, `status`
- `invoices`: `id`, `subscription_id`, `amount`, `status` (`unpaid`, `paid`, `void`), `paid_at`, `verified_by`
- `licenses`: `id`, `site_id`, `payload_json`, `signature`, `issued_at`, `expires_at`, `revoked_at`
- `site_telemetry_logs`: `id`, `site_id`, `active_rooms_count`, `daily_sessions_count`, `daily_revenue_summary`, `recorded_at`
- `audit_logs`: `id`, `actor_id`, `site_id`, `action`, `metadata_json`, `created_at`

## 2. Local Karaoke Server Database (PostgreSQL)
- `users`: `id`, `name`, `email`, `password`, `role` (`owner`, `cashier`), `is_active`
- `site_license_cache`: `id`, `payload_json`, `signature`, `last_verified_online_at`, `offline_days_count`, `status`
- `rooms`: `id`, `name`, `room_type`, `hourly_rate`, `status` (`available`, `occupied`, `maintenance`), `is_tablet_locked`
- `devices`: `id`, `room_id`, `device_type` (`room_client`, `tablet`), `pairing_code`, `device_token_hash`, `last_seen_at`
- `karaoke_sessions`: `id`, `room_id`, `cashier_id`, `started_at`, `scheduled_end_at`, `actual_end_at`, `status` (`active`, `ended`), `total_amount`
- `queue_items`: `id`, `session_id`, `youtube_url`, `youtube_video_id`, `title`, `position`, `status` (`queued`, `playing`, `played`, `skipped`)
- `transactions`: `id`, `session_id`, `amount`, `payment_method` (`cash`, `qris_static`, `transfer`, `edc`), `receipt_number`, `paid_at`, `cashier_id`
- `local_audit_logs`: `id`, `user_id`, `action`, `details_json`, `synced_to_cloud_at`, `created_at`
