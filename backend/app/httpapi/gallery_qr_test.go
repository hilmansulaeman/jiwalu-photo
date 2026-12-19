package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"urbanmenphoto/backend/app/models"
)

func TestLANGalleryPaidExactAtomicAndPrivateGuest(t *testing.T) {
	s, store := systemFixture(t)
	h := s.Routes()
	session := responseData[models.Session](t, hit(h, "POST", "/api/sessions", "{}", nil), http.StatusCreated)
	route := "/api/sessions/" + session.ID + "/finalize"
	input := models.FinalizeSessionRequest{QRDeliveryID: strings.Repeat("a", 32), FinalImage: tinyPNGDataURL,
		LiveImage: tinyGIFDataURL, AnimatedImage: tinyGIFDataURL, Images: []string{tinyPNGDataURL, tinyPNGDataURL, tinyPNGDataURL}}
	token := map[string]string{"X-Session-Token": session.CustomerToken}
	send := func(value models.FinalizeSessionRequest, headers map[string]string) *httptest.ResponseRecorder {
		body, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		return hit(h, "POST", route, string(body), headers)
	}
	if reply := send(input, token); reply.Code != 503 {
		t.Fatalf("closed listener accepted a QR result: %d", reply.Code)
	}
	s.lanGallery = &lanGalleryConfig{address: "192.168.23.11:8799", prefix: netip.MustParsePrefix("192.168.23.0/24"), secret: bytes.Repeat([]byte{51}, 32)}
	if reply := send(input, token); reply.Code != 409 {
		t.Fatalf("unpaid QR result: %d", reply.Code)
	}
	saved, _ := store.FindSession(session.ID)
	saved.Status = "paid"
	if err := store.UpdateSession(saved); err != nil {
		t.Fatal(err)
	}
	if reply := send(input, nil); reply.Code != 401 {
		t.Fatalf("uncredentialed QR result: %d", reply.Code)
	}
	invalid := input
	invalid.AnimatedImage = tinyPNGDataURL
	if reply := send(invalid, token); reply.Code != 400 {
		t.Fatalf("invalid motion unexpectedly saved: %d", reply.Code)
	}
	saved, _ = store.FindSession(session.ID)
	if saved.Status != "paid" || saved.FinalImage != nil {
		t.Fatal("partial writes changed the session")
	}
	type qr struct {
		models.Gallery
		GuestURL string `json:"guestUrl"`
	}
	approved := responseData[qr](t, send(input, token), 200)
	if approved.Status != "finalized" || approved.LiveImage == nil || approved.AnimatedImage == nil || len(approved.Images) != 6 ||
		strings.Contains(approved.GuestURL, session.CustomerToken) || !strings.HasPrefix(approved.FinalImage.URL, "/files/sessions/"+session.ID+"/") {
		t.Fatal("wrong finalized QR contract")
	}
	retry := responseData[qr](t, send(input, token), 200)
	if retry.GuestURL != approved.GuestURL || retry.FinalImage.URL != approved.FinalImage.URL {
		t.Fatal("idempotent QR retry changed the asset batch")
	}
	changed := input
	changed.QRDeliveryID = strings.Repeat("b", 32)
	if reply := send(changed, token); reply.Code != 409 {
		t.Fatalf("new intent replaced old QR: %d", reply.Code)
	}
	old := input
	old.QRDeliveryID = ""
	old.LiveImage = ""
	if reply := send(old, token); reply.Code != 409 {
		t.Fatalf("legacy overwrite of QR result: %d", reply.Code)
	}
	guest, err := url.Parse(approved.GuestURL)
	if err != nil {
		t.Fatal(err)
	}
	lan := func(method, p, peer, host string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "http://"+host+p, nil)
		r.RemoteAddr = peer
		w := httptest.NewRecorder()
		s.serveLANGallery(w, r)
		return w
	}
	const near = "192.168.23.57:5212"
	opened := lan("GET", guest.Path, near, guest.Host)
	if opened.Code != 200 {
		t.Fatalf("valid local capability did not render: %d", opened.Code)
	}
	html := opened.Body.String()
	for _, label := range []string{"Foto berbingkai", "LIVE berbingkai", "GIF tiga jepretan", "Foto original 1", "Foto original 2", "Foto original 3"} {
		if !strings.Contains(html, label) {
			t.Fatalf("missing guest label %s", label)
		}
	}
	for _, check := range []struct{ method, path, peer, host string }{
		{"POST", guest.Path, near, guest.Host}, {"GET", "/api/settings", near, guest.Host},
		{"GET", "/api/dslr/cameras", near, guest.Host}, {"GET", "/admin", near, guest.Host},
		{"GET", approved.FinalImage.URL, near, guest.Host}, {"GET", guest.Path, "192.168.24.57:5212", guest.Host},
		{"GET", guest.Path, near, "other.test"}, {"GET", guest.Path + "/asset/6", near, guest.Host},
		{"GET", guest.Path + "/asset/01", near, guest.Host}, {"GET", guest.Path + "?x=1", near, guest.Host},
		{"GET", "/g/" + session.ID + "/" + strings.Repeat("Z", 43), near, guest.Host},
	} {
		if reply := lan(check.method, check.path, check.peer, check.host); reply.Code != 404 {
			t.Fatalf("unexpected guest access %s %s: %d", check.method, check.path, reply.Code)
		}
	}
	if reply := lan("GET", guest.Path+"/asset/1", near, guest.Host); reply.Code != 200 || reply.Header().Get("Content-Type") != "image/gif" {
		t.Fatal("true live GIF not scoped/served")
	}
	saved, _ = store.FindSession(session.ID)
	saved.ExpiresAt = time.Now().Add(-time.Minute)
	if err := store.UpdateSession(saved); err != nil {
		t.Fatal(err)
	}
	if reply := lan("GET", guest.Path+"/asset/0", near, guest.Host); reply.Code != 404 {
		t.Fatal("expired capability can open files")
	}
}

func TestLANConfigurationRejectsUnsafeBeforeBinding(t *testing.T) {
	s, _ := systemFixture(t)
	s.cfg.Host = "127.0.0.1"
	key := strings.Repeat("ca", 32)
	for _, input := range []string{"0.0.0.0:8799", "8.8.8.8:8799", "127.0.0.1:8799", "192.168.23.9:8799"} {
		if err := s.StartLANGallery(input, "192.168.23.0/24", "no-fixture-interface", key); err == nil {
			t.Fatal("invalid interface/address passed")
		}
	}
	if s.lanGalleryOrigin() != "" {
		t.Fatal("unsafe configuration somehow enabled gallery")
	}
}

// Opt-in synthetic socket proof. Never loads booth credentials, real data,
// launches the kiosk API, or keeps the test listener after the process exits.
func TestSyntheticPrivateLANGallerySocket(t *testing.T) {
	address := os.Getenv("JIWALU_FIXTURE_WIFI_ADDRESS")
	if address == "" {
		t.Skip("synthetic private listener not requested")
	}
	s, store := systemFixture(t)
	s.cfg.Host = "127.0.0.1"
	if err := s.StartLANGallery(address, os.Getenv("JIWALU_FIXTURE_WIFI_SUBNET"), os.Getenv("JIWALU_FIXTURE_WIFI_INTERFACE"), strings.Repeat("45", 32)); err != nil {
		t.Fatal(err)
	}
	h := s.Routes()
	session := responseData[models.Session](t, hit(h, "POST", "/api/sessions", "{}", nil), 201)
	got, _ := store.FindSession(session.ID)
	got.Status = "paid"
	if err := store.UpdateSession(got); err != nil {
		t.Fatal(err)
	}
	data := models.FinalizeSessionRequest{QRDeliveryID: strings.Repeat("5", 32), FinalImage: tinyPNGDataURL,
		LiveImage: tinyGIFDataURL, AnimatedImage: tinyGIFDataURL, Images: []string{tinyPNGDataURL, tinyPNGDataURL, tinyPNGDataURL}}
	raw, err := json.Marshal(data)
	if err != nil {
		t.Fatal(err)
	}
	type issued struct {
		GuestURL string `json:"guestUrl"`
	}
	signed := responseData[issued](t, hit(h, "POST", "/api/sessions/"+session.ID+"/finalize", string(raw),
		map[string]string{"X-Session-Token": session.CustomerToken}), 200)
	client := &http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{}}
	for _, item := range []struct {
		url    string
		code   int
		marker string
	}{
		{signed.GuestURL, 200, "LIVE berbingkai"},
		{signed.GuestURL + "/asset/1", 200, "GIF89a"},
		{s.lanGalleryOrigin() + "/admin", 404, "404"},
		{s.lanGalleryOrigin() + "/api/settings", 404, "404"},
		{s.lanGalleryOrigin() + "/api/dslr/cameras", 404, "404"},
	} {
		res, err := client.Get(item.url)
		if err != nil {
			t.Fatal(err)
		}
		payload, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != item.code || !strings.Contains(string(payload), item.marker) {
			t.Fatalf("unexpected isolated guest result: code %d", res.StatusCode)
		}
	}
}
