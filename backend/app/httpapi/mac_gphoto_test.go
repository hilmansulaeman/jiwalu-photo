package httpapi

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"urbanmenphoto/backend/app/auth"
	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/internal/camera"
)

type fakeMacCamera struct {
	jpeg            []byte
	shutters        int
	previews        int
	previewDeadline time.Time
	focuses         int
	focusErr        error
}

func (p *fakeMacCamera) List(context.Context) ([]camera.Info, error) {
	return []camera.Info{{Model: "Canon EOS 1200D", Port: camera.MacGPhotoSelector}}, nil
}
func (p *fakeMacCamera) Capture(context.Context, string) ([]byte, error) {
	p.shutters++
	return p.jpeg, nil
}
func (p *fakeMacCamera) LiveViewFrame(context.Context) ([]byte, string, error) {
	return nil, "", camera.ErrLiveViewUnsupported
}
func (p *fakeMacCamera) StreamPreview(ctx context.Context, write func([]byte) error) error {
	p.previews++
	p.previewDeadline, _ = ctx.Deadline()
	for i := 0; i < 2; i++ {
		if err := write(p.jpeg); err != nil {
			return err
		}
	}
	return nil
}

func TestMacGPhotoHTTPRequiresOriginAndAuthorizedPaidSession(t *testing.T) {
	service, data := systemFixture(t)
	service.macGPhoto = true
	service.cfg.Host = "127.0.0.1"
	service.cfg.Port = "8787"
	service.cfg.PublicBaseURL = "http://127.0.0.1:8787"
	// An accidental external storage configuration must not receive JPEGs.
	service.cfg.SupabaseURL, service.cfg.SupabaseServiceRoleKey, service.cfg.SupabaseBucket = "https://invalid.invalid", "synthetic", "fixture"
	var out bytes.Buffer
	if err := jpeg.Encode(&out, image.NewRGBA(image.Rect(0, 0, 20, 12)), nil); err != nil {
		t.Fatal(err)
	}
	fake := &fakeMacCamera{jpeg: out.Bytes()}
	service.cameraProvider = fake
	routes := service.Routes()
	fixture := models.Session{
		ID: "mock-session", ShortCode: "mock", Status: "paid", ExpiresAt: time.Now().Add(time.Hour),
		CustomerTokenHash: auth.HashToken("mock-customer-token"),
	}
	if err := data.InsertSession(fixture); err != nil {
		t.Fatal(err)
	}

	send := func(origin, host, peer, mediaType, token string, expect int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "http://"+host+"/api/dslr/capture",
			strings.NewReader(`{"port":"gphoto2:canon-eos-1200d","sessionId":"mock-session"}`))
		r.RemoteAddr = peer
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", mediaType)
		r.Header.Set("X-Session-Token", token)
		rec := httptest.NewRecorder()
		routes.ServeHTTP(rec, r)
		if rec.Code != expect {
			t.Fatalf("HTTP %d; want %d", rec.Code, expect)
		}
		return rec
	}
	origin := "http://127.0.0.1:8787"
	host := "127.0.0.1:8787"
	peer := "127.0.0.1:45000"
	content := "application/json"
	token := "mock-customer-token"
	send("", host, peer, content, token, http.StatusForbidden)
	send("https://unrelated.invalid", host, peer, content, token, http.StatusForbidden)
	send(origin, "unrelated.invalid", peer, content, token, http.StatusForbidden)
	send(origin, host, "192.0.2.10:45000", content, token, http.StatusForbidden)
	send(origin, host, peer, "text/plain", token, http.StatusUnsupportedMediaType)
	send(origin, host, peer, content, "", http.StatusUnauthorized)
	for _, state := range []string{"created", "finalized", "expired"} {
		fixture.Status = state
		if err := data.UpdateSession(fixture); err != nil {
			t.Fatal(err)
		}
		send(origin, host, peer, content, token, http.StatusUnauthorized)
	}
	fixture.Status = "paid"
	if err := data.UpdateSession(fixture); err != nil {
		t.Fatal(err)
	}
	res := send(origin, host, peer, content, token, http.StatusOK)
	var payload struct{ Data map[string]string }
	if err := json.Unmarshal(res.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	files, err := os.ReadDir(service.cfg.StorageDir)
	if fake.shutters != 1 || !strings.HasPrefix(payload.Data["url"], "data:image/jpeg;base64,") ||
		res.Header().Get("Cache-Control") != "no-store" || err != nil || len(files) != 0 {
		t.Fatal("one authorized photo must remain private and must not save a server copy")
	}
}

func TestMacGPhotoHTTPPreviewRequiresExplicitLocalAuthorizedPost(t *testing.T) {
	service, data := systemFixture(t)
	service.macGPhoto = true
	service.cfg.Host, service.cfg.Port, service.cfg.PublicBaseURL = "127.0.0.1", "8789", "http://127.0.0.1:8789"
	var jpegBytes bytes.Buffer
	if err := jpeg.Encode(&jpegBytes, image.NewRGBA(image.Rect(0, 0, 24, 20)), nil); err != nil {
		t.Fatal(err)
	}
	cameraMock := &fakeMacCamera{jpeg: jpegBytes.Bytes()}
	service.cameraProvider = cameraMock
	session := models.Session{
		ID: "preview-fixture", ShortCode: "viewmock", Status: "created", ExpiresAt: time.Now().Add(time.Hour),
		CustomerTokenHash: auth.HashToken("mock-view-token"),
	}
	if err := data.InsertSession(session); err != nil {
		t.Fatal(err)
	}
	route := service.Routes()
	call := func(method, origin, token, selector string, want int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "http://127.0.0.1:8789/api/dslr/liveview", strings.NewReader(
			"{"+"\"port\":\""+selector+"\",\"sessionId\":\"preview-fixture\"}"))
		r.RemoteAddr = "127.0.0.1:47777"
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Session-Token", token)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		route.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("preview status %d, want %d", w.Code, want)
		}
		return w
	}
	origin := "http://127.0.0.1:8789"
	call(http.MethodGet, origin, "mock-view-token", camera.MacGPhotoSelector, http.StatusMethodNotAllowed)
	call(http.MethodPost, "http://other.invalid", "mock-view-token", camera.MacGPhotoSelector, http.StatusForbidden)
	call(http.MethodPost, origin, "mock-view-token", "usb:001,002", http.StatusBadRequest)
	call(http.MethodPost, origin, "mock-view-token", camera.MacGPhotoSelector, http.StatusUnauthorized)
	session.Status = "paid"
	if err := data.UpdateSession(session); err != nil {
		t.Fatal(err)
	}
	call(http.MethodPost, origin, "", camera.MacGPhotoSelector, http.StatusUnauthorized)
	res := call(http.MethodPost, origin, "mock-view-token", camera.MacGPhotoSelector, http.StatusOK)
	var framed bytes.Buffer
	for n := 0; n < 2; n++ {
		_ = binary.Write(&framed, binary.BigEndian, uint32(jpegBytes.Len()))
		framed.Write(jpegBytes.Bytes())
	}
	_ = binary.Write(&framed, binary.BigEndian, uint32(0))
	if res.Header().Get("Cache-Control") != "no-store" || res.Header().Get("Content-Type") != "application/vnd.jiwalu.jpeg-stream" ||
		!bytes.Equal(res.Body.Bytes(), framed.Bytes()) || cameraMock.previews != 1 || cameraMock.shutters != 0 ||
		!cameraMock.previewDeadline.Equal(session.ExpiresAt) {
		t.Fatal("authorized preview was not a private stream bounded by auth and independent from shutter")
	}
}

func (p *fakeMacCamera) FocusPreview(_ context.Context, _ string) ([]byte, error) {
	p.focuses++
	return p.jpeg, p.focusErr
}

func TestMacFocusHTTPRequiresAuthorizedLocalActionNoShutterAndTruthfulFrame(t *testing.T) {
	service, data := systemFixture(t)
	service.macGPhoto = true
	service.cfg.Host, service.cfg.Port, service.cfg.PublicBaseURL = "127.0.0.1", "8789", "http://127.0.0.1:8789"
	var fixture bytes.Buffer
	if err := jpeg.Encode(&fixture, image.NewRGBA(image.Rect(0, 0, 18, 20)), nil); err != nil {
		t.Fatal(err)
	}
	fake := &fakeMacCamera{jpeg: fixture.Bytes()}
	service.cameraProvider = fake
	session := models.Session{ID: "fixture-focus", ShortCode: "focusmock", Status: "created", ExpiresAt: time.Now().Add(time.Hour),
		CustomerTokenHash: auth.HashToken("focus-mock-token")}
	if err := data.InsertSession(session); err != nil {
		t.Fatal(err)
	}
	route := service.Routes()
	origin := "http://127.0.0.1:8789"
	call := func(method, requestOrigin, token string, selector string, want int) *httptest.ResponseRecorder {
		t.Helper()
		body, _ := json.Marshal(dslrCaptureRequest{Port: selector, SessionID: "fixture-focus"})
		r := httptest.NewRequest(method, origin+"/api/dslr/focus-preview", bytes.NewReader(body))
		r.RemoteAddr = "127.0.0.1:49604"
		r.Header.Set("Origin", requestOrigin)
		r.Header.Set("X-Session-Token", token)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		route.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("focus route status=%d want=%d", w.Code, want)
		}
		return w
	}
	call(http.MethodGet, origin, "focus-mock-token", camera.MacGPhotoSelector, http.StatusMethodNotAllowed)
	call(http.MethodPost, "", "focus-mock-token", camera.MacGPhotoSelector, http.StatusForbidden)
	call(http.MethodPost, "http://other.invalid", "focus-mock-token", camera.MacGPhotoSelector, http.StatusForbidden)
	call(http.MethodPost, origin, "focus-mock-token", "usb:001,002", http.StatusBadRequest)
	call(http.MethodPost, origin, "focus-mock-token", camera.MacGPhotoSelector, http.StatusUnauthorized)
	session.Status = "paid"
	if err := data.UpdateSession(session); err != nil {
		t.Fatal(err)
	}
	call(http.MethodPost, origin, "", camera.MacGPhotoSelector, http.StatusUnauthorized)
	ok := call(http.MethodPost, origin, "focus-mock-token", camera.MacGPhotoSelector, http.StatusOK)
	if ok.Header().Get("Cache-Control") != "no-store" || ok.Header().Get("X-Jiwalu-Focus") != "requested-lock-unverified" ||
		!bytes.Equal(ok.Body.Bytes(), fixture.Bytes()) || fake.focuses != 1 || fake.shutters != 0 || fake.previews != 0 {
		t.Fatal("unsafe focus wire reply")
	}
	fake.focusErr = camera.ErrMacFocusFailed
	bad := call(http.MethodPost, origin, "focus-mock-token", camera.MacGPhotoSelector, http.StatusServiceUnavailable)
	if bad.Header().Get("X-Jiwalu-Focus") != "" || bytes.Equal(bad.Body.Bytes(), fixture.Bytes()) || fake.shutters != 0 {
		t.Fatal("failed focus carried an image or made a shutter request")
	}
}
