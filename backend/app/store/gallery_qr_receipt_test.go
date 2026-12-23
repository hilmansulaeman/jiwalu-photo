package store

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"urbanmenphoto/backend/app/models"
)

func exerciseGalleryReceipt(t *testing.T, s Store) {
	t.Helper()
	now := time.Now().UTC().Truncate(time.Microsecond)
	item := models.Session{ID: "issued-gallery-fixture", ShortCode: "issuedshort", Status: "paid", CreatedAt: now, UpdatedAt: now, ExpiresAt: now.Add(time.Hour)}
	if err := s.InsertSession(item); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	exact, old, err := s.ReadIssuedGalleryQR(ctx, item.ID)
	if err != nil || old != "" || exact.Status != "paid" {
		t.Fatal("fresh/legacy row must not contain inferred evidence")
	}
	if _, _, err := s.ReadIssuedGalleryQR(ctx, item.ShortCode); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("shortcut read forbidden")
	}
	item.Status = "finalized"
	item.FinalImage = &models.StoredImage{Key: "sessions/issued-gallery-fixture/qr-" + strings.Repeat("1", 32) + "/final-digital.png", URL: "/fixture-final"}
	proof := strings.Repeat("0f", 32)
	if err := s.FinalizeSessionWithQRReceipt(item, "not a fingerprint"); err == nil {
		t.Fatal("malformed fingerprint was saved")
	}
	if err := s.FinalizeSessionWithQRReceipt(item, proof); err != nil {
		t.Fatal(err)
	}
	if err := s.FinalizeSessionWithQRReceipt(item, strings.Repeat("ab", 32)); err == nil {
		t.Fatal("existing receipt was replaced")
	}
	if err := s.UpdateSession(item); err != nil {
		t.Fatal(err)
	}
	exact, original, err := s.ReadIssuedGalleryQR(ctx, item.ID)
	if err != nil || original != proof || exact.FinalImage == nil || exact.FinalImage.Key != item.FinalImage.Key {
		t.Fatal("original evidence not preserved")
	}
	if _, err := s.DeleteSession(item.ID); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.ReadIssuedGalleryQR(ctx, item.ID); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("removed gallery still exists")
	}
}
func TestGalleryQRReceiptJSON(t *testing.T) {
	s, err := NewJSONStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	exerciseGalleryReceipt(t, s)
}

// Only an isolated PostgreSQL instance listening on a dedicated test Unix socket is accepted.
func TestGalleryQRReceiptDisposablePostgres(t *testing.T) {
	dir := os.Getenv("JIWALU_QR_RECEIPT_TEST_SOCKET")
	if dir == "" {
		t.Skip("no disposable QR receipt PostgreSQL socket requested")
	}
	if !regexp.MustCompile(`^/private/tmp/jiwalu-qr-receipt-test\.[A-Za-z0-9]+/socket$`).MatchString(dir) || filepath.Clean(dir) != dir {
		t.Fatal("not the private disposable socket")
	}
	s, err := NewPostgresStore("host=" + dir + " port=55823 user=qr_fixture dbname=qr_receipt_fixture sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	exerciseGalleryReceipt(t, s)
}
