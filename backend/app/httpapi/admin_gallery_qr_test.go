package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/app/store"
)

func TestAdminOriginalGalleryQR(t *testing.T) {
	s, d := newBoothProjectFixture(t)
	h := s.Routes()
	staff := map[string]string{"Authorization": "Bearer " + createAndLoginStaff(t, h)}
	owner := map[string]string{"Authorization": "Bearer " + loginAdmin(t, h)}
	source := responseData[models.Session](t, hit(h, "POST", "/api/sessions", `{"id":"qr-fixture"}`, nil), 201)
	saved, _ := d.FindSession(source.ID)
	saved.Status = "paid"
	saved.ExpiresAt = time.Now().Add(time.Hour)
	if err := d.UpdateSession(saved); err != nil {
		t.Fatal(err)
	}
	path := "/api/admin/sessions/" + source.ID + "/gallery-qr"
	beforeFinal := hit(h, "GET", path, "", owner)
	if beforeFinal.Code != 409 {
		t.Fatalf("unissued row returned %d; expected 409", beforeFinal.Code)
	}
	lan := &lanGalleryConfig{address: "192.168.23.10:8799", prefix: netip.MustParsePrefix("192.168.23.0/24"), secret: bytes.Repeat([]byte{32}, 32), ready: func() bool { return true }}
	s.lanGallery = lan
	input, _ := json.Marshal(models.FinalizeSessionRequest{QRDeliveryID: strings.Repeat("8", 32), FinalImage: tinyPNGDataURL, Images: []string{tinyPNGDataURL, tinyPNGDataURL, tinyPNGDataURL}})
	customer := map[string]string{"X-Session-Token": source.CustomerToken}
	submit := func() string { return "/api/sessions/" + source.ID + "/finalize" }
	original := responseData[struct {
		GuestURL string `json:"guestUrl"`
	}](t, hit(h, "POST", submit(), string(input), customer), 200).GuestURL
	if original == "" {
		t.Fatal("unsuccessful synthetic issuer")
	}
	before, _ := os.ReadFile(filepath.Join(s.cfg.DataDir, "db.json"))
	if bytes.Contains(before, []byte(original)) || bytes.Contains(before, []byte(original[strings.LastIndexByte(original, '/')+1:])) {
		t.Fatal("issuer persisted a bearer URL")
	}
	for _, headers := range []map[string]string{owner, staff} {
		a := hit(h, "GET", path, "", headers)
		result := responseData[map[string]string](t, a, 200)
		if len(result) != 3 || result["guestUrl"] != original || result["sessionId"] != source.ID || result["expiresAt"] == "" ||
			a.Header().Get("Cache-Control") != "no-store" || a.Header().Get("Referrer-Policy") != "no-referrer" {
			t.Fatal("read-only response differs from the exact original")
		}
	}
	after, _ := os.ReadFile(filepath.Join(s.cfg.DataDir, "db.json"))
	if sha256.Sum256(before) != sha256.Sum256(after) {
		t.Fatal("read-only operation modified the database")
	}
	for _, i := range []struct {
		method, path string
		headers      map[string]string
		want         int
	}{
		{"GET", path, nil, 401}, {"GET", path, customer, 401}, {"DELETE", path, owner, 405},
		{"GET", path + "?id=foreign", owner, 404}, {"GET", path + "/extra", staff, 404},
		{"GET", "/api/admin/sessions/" + source.ShortCode + "/gallery-qr", owner, 404},
		{"GET", path, map[string]string{"Authorization": owner["Authorization"], "Origin": "https://other.invalid"}, 403},
	} {
		r := hit(h, i.method, i.path, "", i.headers)
		if r.Code != i.want || strings.Contains(r.Body.String(), original) || r.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("failed closed contract %s want %d got %d", i.method, i.want, r.Code)
		}
	}
	for _, p := range []string{"/api/admin/sessions", "/api/admin/sessions/" + source.ID, "/api/admin/audit-logs", "/api/admin/payments"} {
		out := hit(h, "GET", p, "", owner).Body.String()
		if strings.Contains(out, original) || strings.Contains(out, galleryURLFingerprint(original)) {
			t.Fatal("broad read leaked private receipt")
		}
	}
	previousKey := lan.secret
	lan.secret = bytes.Repeat([]byte{31}, 32)
	if hit(h, "GET", path, "", owner).Code != 409 || hit(h, "POST", submit(), string(input), customer).Code != 409 {
		t.Fatal("changed signer offered replacement")
	}
	lan.secret = previousKey
	lan.address = "192.168.23.9:8799"
	if hit(h, "GET", path, "", owner).Code != 409 {
		t.Fatal("changed audience offered replacement")
	}
	lan.address = "192.168.23.10:8799"
	lan.ready = func() bool { return false }
	if hit(h, "GET", path, "", owner).Code != 503 {
		t.Fatal("inactive original binding accepted")
	}
	s.lanGallery = nil
	if hit(h, "GET", path, "", owner).Code != 503 {
		t.Fatal("missing listener accepted")
	}
	s.lanGallery = lan
	lan.ready = func() bool { return true }
	reopened, err := store.NewJSONStore(s.cfg.DataDir)
	if err != nil {
		t.Fatal(err)
	}
	s.store = reopened
	if responseData[map[string]string](t, hit(h, "GET", path, "", owner), 200)["guestUrl"] != original {
		t.Fatal("original proof lost across restart")
	}
	snapshot, _ := reopened.FindSession(source.ID)
	if err := os.Remove(filepath.Join(s.cfg.StorageDir, snapshot.FinalImage.Key)); err != nil {
		t.Fatal(err)
	}
	if hit(h, "GET", path, "", owner).Code != 409 {
		t.Fatal("missing original frame accepted")
	}
	snapshot.Status = "expired"
	if err := reopened.UpdateSession(snapshot); err != nil {
		t.Fatal(err)
	}
	if hit(h, "GET", path, "", owner).Code != 410 {
		t.Fatal("revoked session accepted")
	}
	snapshot.Status = "finalized"
	snapshot.ExpiresAt = time.Now().Add(-time.Minute)
	if err := reopened.UpdateSession(snapshot); err != nil {
		t.Fatal(err)
	}
	if hit(h, "GET", path, "", owner).Code != 410 {
		t.Fatal("expired session accepted")
	}
	if _, err := reopened.DeleteSession(source.ID); err != nil {
		t.Fatal(err)
	}
	if hit(h, "GET", path, "", owner).Code != 404 {
		t.Fatal("deleted session accepted")
	}
	privateAfter, _ := os.ReadFile(filepath.Join(s.cfg.DataDir, "db.json"))
	if bytes.Contains(privateAfter, []byte(galleryURLFingerprint(original))) {
		t.Fatal("deleted receipt retained")
	}
	// Revoked admin account cannot discover whether the session exists.
	if err := reopened.DeleteAdminUser("demo-owner"); err != nil {
		t.Fatal(err)
	}
	if hit(h, "GET", path, "", owner).Code != 401 {
		t.Fatal("revoked admin accepted")
	}
}

type rejectQRFinalize struct{ store.Store }

func (rejectQRFinalize) FinalizeSessionWithQRReceipt(models.Session, string) error {
	return os.ErrPermission
}

func TestQRReceiptWriteFailurePublishesNothing(t *testing.T) {
	s, d := systemFixture(t)
	h := s.Routes()
	item := responseData[models.Session](t, hit(h, "POST", "/api/sessions", "{}", nil), 201)
	saved, _ := d.FindSession(item.ID)
	saved.Status = "paid"
	saved.ExpiresAt = time.Now().Add(time.Hour)
	if err := d.UpdateSession(saved); err != nil {
		t.Fatal(err)
	}
	s.lanGallery = &lanGalleryConfig{address: "192.168.22.8:8799", secret: bytes.Repeat([]byte{1}, 32)}
	s.store = rejectQRFinalize{d}
	raw, _ := json.Marshal(models.FinalizeSessionRequest{QRDeliveryID: strings.Repeat("7", 32), FinalImage: tinyPNGDataURL, Images: []string{tinyPNGDataURL, tinyPNGDataURL, tinyPNGDataURL}})
	r := hit(h, http.MethodPost, "/api/sessions/"+item.ID+"/finalize", string(raw), map[string]string{"X-Session-Token": item.CustomerToken})
	other, _ := d.FindSession(item.ID)
	if r.Code != 500 || strings.Contains(r.Body.String(), "guestUrl") || !reflect.DeepEqual(other, saved) {
		t.Fatal("partial issuance was exposed or saved")
	}
}
