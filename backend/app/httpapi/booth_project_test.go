package httpapi

import (
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"urbanmenphoto/backend/app/auth"
	"urbanmenphoto/backend/app/config"
	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/app/store"
)

const bindingPath = "/api/admin/booth-project"

type boothContextFixture struct {
	boothProjectView
	Settings map[string]any `json:"settings"`
	Frames   []models.Frame `json:"frames"`
}

func newBoothProjectFixture(t *testing.T) (*Server, *store.JSONStore) {
	t.Helper()
	dir := t.TempDir()
	d, err := store.NewJSONStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	pass, err := auth.HashPassword("test-password-123")
	if err != nil {
		t.Fatal(err)
	}
	if err := d.UpsertAdminUser(models.AdminUser{ID: "demo-owner", Email: "admin@example.test", Role: "owner", PasswordHash: pass}); err != nil {
		t.Fatal(err)
	}
	for _, p := range []models.Project{
		{ID: "a", Name: "Proyek A", Settings: map[string]any{"sessionTimer": 4, "cameraProfiles": []any{map[string]any{"id": "camera-1", "captureMode": "dslr", "tetherPort": " a/raw ", "privateProfileField": "sentinel"}}, "lockFullscreenPin": "sentinel"}},
		{ID: "b", Name: "Proyek B", Settings: map[string]any{"sessionTimer": 8, "cameraDeviceId": "camera-B", "cameraDeviceLabel": "Device B", "backendApiUrl": "http://sentinel.invalid"}},
	} {
		if err := d.CreateProject(p); err != nil {
			t.Fatal(err)
		}
	}
	if err := d.UpdateDeviceSettings(map[string]any{"sessionTimer": 5, "cameraTimer": 3, "cameraProfiles": []any{map[string]any{"id": "camera-1", "captureMode": "webcam", "deviceId": "global-camera"}}, "operatorName": "sentinel", "backendApiUrl": "http://sentinel.invalid"}); err != nil {
		t.Fatal(err)
	}
	for _, frame := range []models.Frame{{ID: "enabledFrame", Name: "Enabled", Active: true}, {ID: "disabledFrame", Name: "Disabled", Active: false}} {
		if err := d.UpsertFrame(frame); err != nil {
			t.Fatal(err)
		}
	}
	return NewServer(config.Config{DataDir: dir, StorageDir: t.TempDir(), PublicBaseURL: "http://fixture.invalid", AdminTokenTTLHrs: 12, MaxBodyBytes: 1 << 20}, d), d
}

func TestBoothProjectActivationReadScopeAndPersistence(t *testing.T) {
	service, d := newBoothProjectFixture(t)
	app := service.Routes()
	staffToken := createAndLoginStaff(t, app)
	ownerToken := loginAdmin(t, app)
	owner := map[string]string{"Authorization": "Bearer " + ownerToken}
	staff := map[string]string{"Authorization": "Bearer " + staffToken}
	public := "/api/settings?boothContext=1"
	global := responseData[boothContextFixture](t, hit(app, "GET", public, "", nil), 200)
	if global.Configured || global.Project != nil || global.Revision != 0 || global.Settings != nil {
		t.Fatalf("legacy first install overwritten: %+v", global)
	}
	for _, fixture := range []struct {
		method, path, body string
		headers            map[string]string
		status             int
	}{
		{"GET", bindingPath, "", nil, 401},
		{"PUT", bindingPath, `{"projectId":"a","expectedRevision":0}`, nil, 401},
		{"PUT", bindingPath, `{"projectId":"a","expectedRevision":0}`, staff, 403},
		{"PATCH", "/api/admin/projects/a", `{"settings":{"sessionTimer":1}}`, staff, 403},
		{"PUT", bindingPath, `{"expectedRevision":0}`, owner, 400},
		{"PUT", bindingPath, `{"projectId":"","expectedRevision":0}`, owner, 400},
		{"PUT", bindingPath, `{"projectId":"missing","expectedRevision":0}`, owner, 404},
	} {
		if result := hit(app, fixture.method, fixture.path, fixture.body, fixture.headers); result.Code != fixture.status {
			t.Fatalf("%s %s got %d, want %d", fixture.method, fixture.path, result.Code, fixture.status)
		}
	}
	first := responseData[boothProjectView](t, hit(app, "PUT", bindingPath, `{"projectId":"a","expectedRevision":0}`, owner), 200)
	if first.Revision != 1 || first.Project.ID != "a" {
		t.Fatalf("bad A acknowledgment: %+v", first)
	}
	stateFile := filepath.Join(service.cfg.DataDir, boothBindingFile)
	stat, err := os.Stat(stateFile)
	if err != nil || stat.Mode().Perm() != 0600 {
		t.Fatalf("state file permissions: %v %v", stat, err)
	}
	restart := NewServer(service.cfg, d).Routes()
	restartView := responseData[boothProjectView](t, hit(restart, "GET", bindingPath, "", owner), 200)
	if restartView.Project.ID != "a" || restartView.Revision != 1 {
		t.Fatalf("choice not persisted: %+v", restartView)
	}
	read := hit(restart, "GET", public, "", nil)
	if read.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("context may be cached")
	}
	if contains := containsFixtureSecret(read.Body.String()); contains {
		t.Fatal("private fixture passed into context")
	}
	pinned := responseData[boothContextFixture](t, read, 200)
	if pinned.Project.ID != "a" || pinned.Settings["sessionTimer"] != float64(4) || pinned.Settings["cameraTimer"] != float64(3) ||
		len(pinned.Frames) != 1 || pinned.Frames[0].ID != "enabledFrame" {
		t.Fatalf("incorrect A context: %+v", pinned)
	}
	if hit(app, "POST", "/api/settings?projectId=a", `{"sessionTimer":1}`, nil).Code != 401 {
		t.Fatal("legacy project write allowed behind explicit binding")
	}
	if hit(app, "DELETE", "/api/admin/projects/a", "", owner).Code != 409 {
		t.Fatal("active project was deletable")
	}

	if hit(app, http.MethodPost, "/api/settings", `{"sessionTimer":6,"cameraTimer":2}`, nil).Code != 200 {
		t.Fatal("global settings changed contract")
	}
	if responseData[boothProjectView](t, hit(app, "GET", bindingPath, "", owner), 200).Project.ID != "a" {
		t.Fatal("regular settings overwrite erased active project")
	}
	if hit(app, "PUT", bindingPath, `{"projectId":"b","expectedRevision":0}`, owner).Code != 409 {
		t.Fatal("stale activation unexpectedly succeeded")
	}
	second := responseData[boothProjectView](t, hit(app, "PUT", bindingPath, `{"projectId":"b","expectedRevision":1}`, owner), 200)
	if second.Revision != 2 || second.Project.ID != "b" {
		t.Fatalf("bad B acknowledgment: %+v", second)
	}
	newView := responseData[boothContextFixture](t, hit(restart, "GET", public, "", nil), 200)
	if newView.Project.ID != "b" || newView.Settings["cameraDeviceId"] != "camera-B" || newView.Settings["cameraProfiles"] != nil ||
		pinned.Project.ID != "a" || pinned.Settings["sessionTimer"] != float64(4) {
		t.Fatal("pinned or fresh customer context did not agree")
	}
	summary := responseData[boothContextFixture](t, hit(app, "GET", "/api/booth-project-status", "", nil), 200)
	if summary.Project.ID != "b" || summary.Settings != nil || summary.Frames != nil {
		t.Fatal("passive status returned settings or frames")
	}
	reset := responseData[boothProjectView](t, hit(restart, "PUT", bindingPath, `{"projectId":null,"expectedRevision":2}`, owner), 200)
	if !reset.Configured || reset.Project != nil || reset.Revision != 3 {
		t.Fatal("explicit global scope did not persist")
	}
	if err := os.WriteFile(stateFile, []byte(`{"revision":"bad"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if hit(app, "GET", public, "", nil).Code != 503 {
		t.Fatal("corrupt binding silently switched context")
	}
}

func containsFixtureSecret(s string) bool {
	for i := 0; i+8 <= len(s); i++ {
		if s[i:i+8] == "sentinel" {
			return true
		}
	}
	return false
}

func TestBoothProjectConcurrentOwnerConfirmations(t *testing.T) {
	service, _ := newBoothProjectFixture(t)
	app := service.Routes()
	owner := map[string]string{"Authorization": "Bearer " + loginAdmin(t, app)}
	outcomes := make(chan int, 2)
	var pending sync.WaitGroup
	for _, body := range []string{`{"projectId":"a","expectedRevision":0}`, `{"projectId":"b","expectedRevision":0}`} {
		pending.Add(1)
		go func(raw string) { defer pending.Done(); outcomes <- hit(app, "PUT", bindingPath, raw, owner).Code }(body)
	}
	pending.Wait()
	close(outcomes)
	counts := make(map[int]int)
	for got := range outcomes {
		counts[got]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatalf("confirmation results: %v", counts)
	}
}
