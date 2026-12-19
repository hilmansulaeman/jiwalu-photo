package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"urbanmenphoto/backend/app/config"
	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/app/store"
)

func systemFixture(t *testing.T) (*Server, *store.JSONStore) {
	t.Helper()
	storage := t.TempDir()
	data, err := store.NewJSONStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return NewServer(config.Config{
		PublicBaseURL: "http://booth.example.invalid", StorageDir: storage,
		PaymentWebhookSecret: "synthetic-notification-fixture", MaxBodyBytes: 12 << 20,
	}, data), data
}

func hit(handler http.Handler, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	reply := httptest.NewRecorder()
	handler.ServeHTTP(reply, request)
	return reply
}

func responseData[T any](t *testing.T, reply *httptest.ResponseRecorder, status int) T {
	t.Helper()
	if reply.Code != status {
		t.Fatalf("HTTP status %d, want %d", reply.Code, status)
	}
	var envelope struct {
		Data T `json:"data"`
	}
	if err := json.Unmarshal(reply.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	return envelope.Data
}

func TestCustomerPaymentReadsAuthoritativeStatus(t *testing.T) {
	service, data := systemFixture(t)
	app := service.Routes()
	session := responseData[models.Session](t, hit(app, http.MethodPost, "/api/sessions", `{}`, nil), http.StatusCreated)
	customerHeaders := map[string]string{"X-Session-Token": session.CustomerToken}
	payment := responseData[models.Payment](t, hit(app, http.MethodPost, "/api/payments",
		`{"sessionId":"`+session.ID+`","provider":"manual","amount":50000}`, customerHeaders), http.StatusCreated)
	paymentPath := "/api/payments/" + payment.ID
	for _, path := range []string{paymentPath, paymentPath + "/confirm"} {
		method := http.MethodGet
		if strings.HasSuffix(path, "/confirm") {
			method = http.MethodPost
		}
		if reply := hit(app, method, path, "", nil); reply.Code != http.StatusUnauthorized {
			t.Fatalf("payment is not scoped to its customer session: HTTP %d", reply.Code)
		}
	}
	pending := responseData[models.Payment](t, hit(app, http.MethodPost, paymentPath+"/confirm", `{}`, customerHeaders), http.StatusOK)
	if pending.Status != "pending" {
		t.Fatal("customer confirmation should report the stored pending status")
	}
	saved, _ := data.FindSession(session.ID)
	saved.Status = "finalized"
	if err := data.UpdateSession(saved); err != nil {
		t.Fatal(err)
	}
	notificationHeaders := map[string]string{"X-Webhook-Secret": "synthetic-notification-fixture"}
	responseData[models.Payment](t, hit(app, http.MethodPost, paymentPath+"/webhook", `{"status":"paid"}`, notificationHeaders), http.StatusOK)
	success := responseData[models.Payment](t, hit(app, http.MethodGet, paymentPath, "", customerHeaders), http.StatusOK)
	saved, _ = data.FindSession(session.ID)
	if success.Status != "paid" || saved.Status != "finalized" {
		t.Fatal("trusted payment should be visible without regressing the existing gallery")
	}
}

func TestPaymentSimulationRequiresLocalOptIn(t *testing.T) {
	service, data := systemFixture(t)
	app := service.Routes()
	session := responseData[models.Session](t, hit(app, http.MethodPost, "/api/sessions", `{}`, nil), http.StatusCreated)
	headers := map[string]string{"X-Session-Token": session.CustomerToken}
	body := `{"sessionId":"` + session.ID + `","provider":"qris-simulation","amount":50000}`
	if reply := hit(app, http.MethodPost, "/api/payments", body, headers); reply.Code != http.StatusForbidden {
		t.Fatalf("simulation should be disabled by default, got HTTP %d", reply.Code)
	}
	service.cfg.AllowPaymentSimulation = true
	service.cfg.MidtransEnvironment = "production"
	if reply := hit(app, http.MethodPost, "/api/payments", body, headers); reply.Code != http.StatusForbidden {
		t.Fatalf("simulation should be disabled in production, got HTTP %d", reply.Code)
	}
	if len(data.PaymentsBySession(session.ID)) != 0 {
		t.Fatal("disabled simulation should not write a payment")
	}
}

type rejectSessionUpdate struct {
	store.Store
}

func (f rejectSessionUpdate) UpdateSession(models.Session) error {
	return errors.New("synthetic storage failure")
}

func TestFailedGalleryRetryPreservesPublishedFiles(t *testing.T) {
	service, data := systemFixture(t)
	app := service.Routes()
	session := responseData[models.Session](t, hit(app, http.MethodPost, "/api/sessions", `{}`, nil), http.StatusCreated)
	headers := map[string]string{"X-Session-Token": session.CustomerToken}
	path := "/api/sessions/" + session.ID + "/finalize"
	first := responseData[models.Session](t, hit(app, http.MethodPost, path, `{"finalImage":"`+tinyPNGDataURL+`"}`, headers), http.StatusOK)
	original := filepath.Join(service.cfg.StorageDir, filepath.FromSlash(first.FinalImage.Key))
	previousBytes, err := os.ReadFile(original)
	if err != nil {
		t.Fatal(err)
	}
	service.store = rejectSessionUpdate{data}
	if discarded := hit(app, http.MethodPost, path, `{"finalImage":"`+tinyPNGDataURL+`"}`, headers); discarded.Code != http.StatusInternalServerError {
		t.Fatalf("failed metadata save should fail the attempt, got %d", discarded.Code)
	}
	kept, ok := data.FindSession(session.ID)
	after, err := os.ReadFile(original)
	if !ok || kept.FinalImage.Key != first.FinalImage.Key || err != nil || !bytes.Equal(after, previousBytes) {
		t.Fatal("failed finalize attempt changed an earlier gallery")
	}
	batches, err := os.ReadDir(filepath.Join(service.cfg.StorageDir, "sessions", session.ID))
	if err != nil || len(batches) != 1 || !batches[0].IsDir() {
		t.Fatal("only the original published upload batch should remain")
	}
}

func TestUnknownProjectCannotReplaceGlobalSettings(t *testing.T) {
	service, data := systemFixture(t)
	if err := data.UpdateDeviceSettings(map[string]any{"kioskName": "Original fixture"}); err != nil {
		t.Fatal(err)
	}
	if err := data.CreateProject(models.Project{ID: "fixture", Name: "Fixture", Settings: map[string]any{"operatorName": "test only"}}); err != nil {
		t.Fatal(err)
	}
	app := service.Routes()
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		reply := hit(app, method, "/api/settings?projectId=removed-project", `{"kioskName":"Changed fixture"}`, nil)
		if reply.Code != http.StatusNotFound {
			t.Fatalf("%s unknown project should return 404, got %d", method, reply.Code)
		}
	}
	if state := data.GetDeviceSettings(); state["kioskName"] != "Original fixture" {
		t.Fatal("project request changed global booth settings")
	}
	options := responseData[[]map[string]any](t, hit(app, http.MethodGet, "/api/projects", "", nil), http.StatusOK)
	if len(options) != 1 || options[0]["id"] != "fixture" || options[0]["settings"] != nil {
		t.Fatal("public project options must not include operator settings")
	}
}

func TestAdminUploadUsesActualImageAndGatewayChangesAreExplicitlyUnsupported(t *testing.T) {
	app := newTestServer(t)
	staffToken := createAndLoginStaff(t, app)
	token := loginAdmin(t, app)
	for _, path := range []string{"/api/admin/wallet", "/api/admin/payment_keys"} {
		reply := hit(app, http.MethodGet, path, "", map[string]string{"Authorization": "Bearer " + staffToken})
		if reply.Code != http.StatusForbidden {
			t.Fatalf("owner-only route %s gave HTTP %d", path, reply.Code)
		}
	}
	ownerHeaders := map[string]string{"Authorization": "Bearer " + token}
	for _, method := range []string{http.MethodGet, http.MethodPut} {
		if reply := hit(app, method, "/api/admin/payment_keys", `{}`, ownerHeaders); reply.Code != http.StatusNotImplemented {
			t.Fatalf("dashboard gateway edit is not implemented, got HTTP %d", reply.Code)
		}
	}
	asset, err := parseDataURL(tinyPNGDataURL)
	if err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	file, err := form.CreateFormFile("file", "fixture-image")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.Write(asset.Bytes); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	ownerHeaders["Content-Type"] = form.FormDataContentType()
	uploaded := responseData[map[string]string](t, hit(app, http.MethodPost, "/api/admin/frames/upload", body.String(), ownerHeaders), http.StatusOK)
	if !strings.HasSuffix(uploaded["url"], ".png") {
		t.Fatal("image should use its actual content extension")
	}
}
