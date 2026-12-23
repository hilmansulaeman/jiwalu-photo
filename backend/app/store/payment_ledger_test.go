package store

import (
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	"urbanmenphoto/backend/app/models"
)

// Opt-in only against an address supplied by the isolated Unix-socket test setup.
func TestPostgresPaymentLedgerSnapshots(t *testing.T) {
	dsn := os.Getenv("JIWALU_LEDGER_FIXTURE_DSN")
	if dsn == "" {
		t.Skip("no isolated ledger PostgreSQL fixture")
	}
	s, err := NewPostgresStore(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	now := time.Now()
	const id = "paid-ledger-fixture"
	if err := s.InsertSession(models.Session{ID: id, ShortCode: "ledger-fixture", Status: "paid", CustomerTokenHash: "fixture-hash",
		CreatedAt: now, UpdatedAt: now, ExpiresAt: now.Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}
	v := models.Voucher{ID: "ledger-fixture-voucher", Code: "CODE_AT_CHECKOUT", Name: "Fixture", Type: "fixed", Value: 5000, Active: true, CreatedAt: now, UpdatedAt: now}
	if err := s.UpsertVoucher(v); err != nil {
		t.Fatal(err)
	}
	if err := s.InsertPayment(models.Payment{ID: "ledger-fixture-payment", SessionID: id, Provider: "qris-simulation", Status: "paid", Currency: "IDR",
		Amount: 30000, OriginalAmount: 35000, DiscountAmount: 5000, VoucherSnapshot: &v.Code, VoucherID: &v.ID, CreatedAt: now, UpdatedAt: now}); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteVoucher(v.ID); err != nil {
		t.Fatal(err)
	}
	options := []models.CapturedFrame{{ID: "custom_one", Name: "First fixture"}, {ID: "custom_two", Name: "Second fixture"}}
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, option := range options {
		wg.Add(1)
		go func(frame models.CapturedFrame) {
			defer wg.Done()
			_, err := s.RecordCapturedFrame(t.Context(), id, now, frame)
			results <- err
		}(option)
	}
	wg.Wait()
	close(results)
	wins, conflicts := 0, 0
	for result := range results {
		if result == nil {
			wins++
		} else if errors.Is(result, ErrCapturedFrameConflict) {
			conflicts++
		} else {
			t.Fatal(result)
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatalf("expected one immutable choice; %d vs %d", wins, conflicts)
	}
	frame, found, err := s.CapturedFrameBySession(t.Context(), id)
	if err != nil || !found || frame.Name == "" {
		t.Fatalf("frame not retained: %+v, %v", frame, err)
	}
	rows, err := s.ListAdminPaymentRecords(t.Context())
	if err != nil || len(rows) < 1 {
		t.Fatalf("ledger projection: %+v %v", rows, err)
	}
	var foundNew, foundOld bool
	for _, row := range rows {
		switch row.ID {
		case "ledger-fixture-payment":
			foundNew = true
			if row.SelectedFrame != frame || row.VoucherID != nil || row.VoucherSnapshot == nil || *row.VoucherSnapshot != "CODE_AT_CHECKOUT" {
				t.Fatalf("snapshot did not survive FK deletion: %+v", row)
			}
		case "pre-ledger-fixture-payment":
			foundOld = true
			if row.SessionFrameID != "custom_before_migration" || row.VoucherSnapshot != nil || row.SelectedFrame.ID != "" {
				t.Fatalf("migration backfilled old records: %+v", row)
			}
		}
	}
	if !foundNew || !foundOld {
		t.Fatalf("missing new (%v) or pre-migration record (%v)", foundNew, foundOld)
	}
	if _, err := s.DeleteSession(id); err != nil {
		t.Fatal(err)
	}
	if _, found, err := s.CapturedFrameBySession(t.Context(), id); err != nil || found {
		t.Fatalf("captured frame outlived its session: %v %v", found, err)
	}
}
