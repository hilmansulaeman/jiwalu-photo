package migrations

import (
	"reflect"
	"strings"
	"testing"
)

func TestEmbeddedMigrationSequence(t *testing.T) {
	expected := []string{
		"001_initial_schema.sql",
		"002_add_google_auth.sql",
		"003_add_2fa.sql",
		"004_voucher_relations.sql",
		"005_operational_model_parity.sql",
		"006_frame_photo_display_order.sql",
		"007_payment_ledger_snapshots.sql",
		"008_gallery_qr_receipt.sql",
	}
	names, err := sqlMigrations()
	if err != nil || !reflect.DeepEqual(names, expected) {
		t.Fatalf("embedded migrations = %v; error = %v", names, err)
	}
	features := [][]string{
		{"CREATE TABLE IF NOT EXISTS filters", "CREATE TABLE IF NOT EXISTS sessions"},
		{"google_id", "avatar_url", "password_hash DROP NOT NULL"},
		{"two_factor_enabled", "CREATE TABLE IF NOT EXISTS login_otps"},
		{"original_amount", "voucher_id", "discount_amount"},
		{"qr_string", "qr_image_data", "CREATE TABLE IF NOT EXISTS subscriptions", "CREATE TABLE IF NOT EXISTS frames_gif"},
		{"ALTER TABLE frames ADD COLUMN IF NOT EXISTS display_order BIGINT"},
		{"voucher_snapshot_code", "CREATE TABLE IF NOT EXISTS session_captured_frames"},
		{"ALTER TABLE sessions ADD COLUMN IF NOT EXISTS gallery_qr_receipt_sha256 TEXT"},
	}
	for i, name := range names {
		body, err := scripts.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		for _, feature := range features[i] {
			if !strings.Contains(string(body), feature) {
				t.Errorf("%s lacks %q", name, feature)
			}
		}
	}
}
