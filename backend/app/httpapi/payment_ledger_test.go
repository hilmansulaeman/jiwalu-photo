package httpapi

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/app/store"
)

type ledgerPageFixture struct {
	Items []ledgerPayment `json:"items"`
	Total int             `json:"total"`
}

func makeLedgerSession(t *testing.T, app http.Handler, id string) models.Session {
	t.Helper()
	return responseData[models.Session](t, hit(app, "POST", "/api/sessions", `{"id":"`+id+`","email":"contact-sentinel@example.invalid"}`, nil), 201)
}

func TestPaymentLedgerSnapshotsAndScope(t *testing.T) {
	s, d := newBoothProjectFixture(t)
	s.cfg.AllowPaymentSimulation = true
	app := s.Routes()
	staff := map[string]string{"Authorization": "Bearer " + createAndLoginStaff(t, app)}
	owner := map[string]string{"Authorization": "Bearer " + loginAdmin(t, app)}
	if err := d.UpsertVoucher(models.Voucher{ID: "voucher-history", Code: "FROZEN_CODE", Name: "Frozen", Type: "fixed", Value: 5000, Active: true}); err != nil {
		t.Fatal(err)
	}
	a := makeLedgerSession(t, app, "with-voucher")
	b := makeLedgerSession(t, app, "without-voucher")
	c := makeLedgerSession(t, app, "unpaid")
	h := func(session models.Session) map[string]string {
		return map[string]string{"X-Session-Token": session.CustomerToken}
	}
	checkout := func(session models.Session, code string) models.Payment {
		args := models.CreatePaymentRequest{SessionID: session.ID, Provider: "qris-simulation", Amount: 35000, Currency: "IDR", VoucherCode: code}
		body, _ := json.Marshal(args)
		result := hit(app, "POST", "/api/payments", string(body), h(session))
		if strings.Contains(result.Body.String(), "FROZEN_CODE") {
			t.Fatal("customer response exposed the Admin snapshot")
		}
		return responseData[models.Payment](t, result, 201)
	}
	paid := checkout(a, "FROZEN_CODE")
	freeOfVoucher := checkout(b, "")
	if paid.Amount != 30000 || paid.Status != "paid" || freeOfVoucher.Amount != 35000 {
		t.Fatal("checkout behavior changed")
	}
	oldID, oldVoucher, privateCheckout, privateQR := "custom_old-frame", "dangling-old-voucher", "checkout-sentinel", "qr-sentinel"
	if err := d.InsertSession(models.Session{ID: "legacy-session", FrameID: &oldID, Status: "finalized", CreatedAt: time.Now(), ExpiresAt: time.Now().Add(time.Hour), DownloadURL: "media-sentinel"}); err != nil {
		t.Fatal(err)
	}
	if err := d.InsertPayment(models.Payment{ID: "old-payment", SessionID: "legacy-session", VoucherID: &oldVoucher, Status: "paid", CreatedAt: time.Now(), SnapToken: &privateCheckout, QRString: &privateQR}); err != nil {
		t.Fatal(err)
	}
	if err := d.InsertPayment(models.Payment{ID: "older-unknown", SessionID: "not-linked", DiscountAmount: 5000, Status: "paid", CreatedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	if err := d.UpsertVoucher(models.Voucher{ID: "voucher-history", Code: "CODE_RENAMED", Type: "fixed", Value: 5000, Active: true}); err != nil {
		t.Fatal(err)
	}
	if err := d.DeleteVoucher("voucher-history"); err != nil {
		t.Fatal(err)
	}

	const frameBody = `{"frameId":"custom_enabledFrame","frameName":"Enabled"}`
	capture := func(session models.Session) string { return "/api/sessions/" + session.ID + "/captured-frame" }
	for _, sample := range []struct {
		path, body string
		headers    map[string]string
		code       int
	}{
		{capture(a), frameBody, nil, 401},
		{capture(a), frameBody, h(b), 401},
		{capture(c), frameBody, h(c), 409},
		{capture(a), `{"frameId":"custom_unknown","frameName":"fake"}`, h(a), 404},
		{capture(a), `{"frameId":"custom_enabledFrame","images":["sentinel"]}`, h(a), 400},
	} {
		if res := hit(app, "PUT", sample.path, sample.body, sample.headers); res.Code != sample.code {
			t.Fatalf("checkpoint %s = %d, want %d %s", sample.path, res.Code, sample.code, res.Body)
		}
	}
	if got := responseData[models.CapturedFrame](t, hit(app, "PUT", capture(a), frameBody, h(a)), 200); got.Name != "Enabled" {
		t.Fatalf("wrong captured frame: %+v", got)
	}
	if _, err := d.PatchFrameMetadata(t.Context(), "enabledFrame", pointerOfLedger("Renamed"), nil); err != nil {
		t.Fatal(err)
	}
	if got := responseData[models.CapturedFrame](t, hit(app, "PUT", capture(b), frameBody, h(b)), 200); got.ID != "custom_enabledFrame" || got.Name != "" {
		t.Fatalf("inferred a newer catalog name: %+v", got)
	}
	if err := d.DeleteFrame("enabledFrame"); err != nil {
		t.Fatal(err)
	}
	if got := responseData[models.CapturedFrame](t, hit(app, "PUT", capture(a), frameBody, h(a)), 200); got.Name != "Enabled" {
		t.Fatalf("replay forgot durable choice: %+v", got)
	}
	if response := hit(app, "PUT", capture(a), `{"frameId":"custom_disabledFrame","frameName":"Disabled"}`, h(a)); response.Code != 409 {
		t.Fatalf("allowed rewrite: %d", response.Code)
	}
	if actual, ok := d.FindSession(a.ID); !ok || actual.Status != "paid" || len(actual.Images) != 0 || actual.FrameID != nil {
		t.Fatalf("checkpoint mutated existing fields: %+v", actual)
	}
	if err := d.InsertPaymentLog(models.PaymentLog{ID: "private-log", PaymentID: paid.ID, SessionID: a.ID, Event: "payment.webhook", StatusAfter: "paid", RequestPayload: "raw-log-sentinel", IP: "ip-sentinel", UserAgent: "ua-sentinel", CreatedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}

	reopened, err := store.NewJSONStore(s.cfg.DataDir)
	if err != nil {
		t.Fatal(err)
	}
	app = NewServer(s.cfg, reopened).Routes()
	if hit(app, "GET", "/api/admin/payments", "", nil).Code != 401 {
		t.Fatal("anonymous ledger allowed")
	}
	res := hit(app, "GET", "/api/admin/payments?pageSize=10", "", owner)
	want := responseData[ledgerPageFixture](t, res, 200)
	if want.Total != 4 {
		t.Fatalf("ledger count: %d", want.Total)
	}
	byID := map[string]ledgerPayment{}
	for _, row := range want.Items {
		byID[row.ID] = row
	}
	if row := byID[paid.ID]; row.Voucher.Code != "FROZEN_CODE" || row.Voucher.State != "used" || row.Frame == nil || row.Frame.Name != "Enabled" {
		t.Fatalf("new immutable row: %+v", row)
	}
	if row := byID[freeOfVoucher.ID]; row.Voucher.State != "none" || row.Frame == nil || row.Frame.Name != "" {
		t.Fatalf("wrong known-none/ID-only row: %+v", row)
	}
	if row := byID["old-payment"]; row.Frame == nil || row.Frame.ID != oldID || row.Frame.Name != "" || row.Voucher.ID != oldVoucher || row.Voucher.Code != "" {
		t.Fatalf("invented legacy metadata: %+v", row)
	}
	if row := byID["older-unknown"]; row.Voucher.State != "unrecorded" || row.Frame != nil {
		t.Fatalf("guessed absent metadata: %+v", row)
	}
	filtered := hit(app, "GET", "/api/admin/payments?q="+url.QueryEscape(paid.ID)+"&status=paid&pageSize=10", "", staff)
	if page := responseData[ledgerPageFixture](t, filtered, 200); page.Total != 1 || page.Items[0].Voucher.State != "used" || page.Items[0].Voucher.Code != "" {
		t.Fatalf("wrong staff scope: %+v", page)
	}
	for _, rec := range []string{
		res.Body.String(), filtered.Body.String(),
		hit(app, "GET", "/api/admin/payment-logs?view=ledger&paymentId="+paid.ID, "", staff).Body.String(),
	} {
		for _, forbidden := range []string{"checkout-sentinel", "qr-sentinel", "contact-sentinel", "media-sentinel", "raw-log-sentinel", "ip-sentinel", "ua-sentinel"} {
			if strings.Contains(rec, forbidden) {
				t.Fatal("ledger leaked an unauthorized fixture field")
			}
		}
	}
	if raw := hit(app, "GET", "/api/admin/sessions/"+a.ID, "", staff); strings.Contains(raw.Body.String(), "FROZEN_CODE") {
		t.Fatal("voucher code leaked through session payment JSON")
	}
}

func pointerOfLedger(value string) *string { return &value }
