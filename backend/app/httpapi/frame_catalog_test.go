package httpapi

import (
	"net/http"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/app/store"
)

func catalogIDs(frames []models.Frame) []string {
	ids := make([]string, 0, len(frames))
	for _, frame := range frames {
		ids = append(ids, frame.ID)
	}
	return ids
}

func TestFramePhotoCatalogHTTPAndSnapshot(t *testing.T) {
	s, d := newBoothProjectFixture(t)
	app := s.Routes()
	staff := map[string]string{"Authorization": "Bearer " + createAndLoginStaff(t, app)}
	owner := map[string]string{"Authorization": "Bearer " + loginAdmin(t, app)}
	const path = "/api/admin/frames"
	const order = path + "/order"
	const legacy = path + "/legacy"
	const context = "/api/settings?boothContext=1"
	legacyFrame := models.Frame{
		ID: "legacy", Name: "Legacy", Category: "historical", ImageURL: "https://fixture.invalid/old-art",
		LayoutCount: 6, SlotJSON: `{"width":1080,"height":1920,"slots":[{"x":20,"y":30,"width":300,"height":500,"shape":"oval","source":"photo_1","sourceRotate":90}]}`,
		Orientation: "portrait", PaperSize: "4R", PrintMode: "custom", PrintCopies: 2, TemplateType: "strip", Active: true,
	}
	fixture := []models.Frame{
		legacyFrame,
		{ID: "eight", Name: "Eight", LayoutCount: 8, ImageURL: "/files/frames/eight", Active: true},
		{ID: "ten", Name: "Ten", LayoutCount: 10, ImageURL: "/files/frames/ten", Active: true},
	}
	for _, f := range fixture {
		if err := d.UpsertFrame(f); err != nil {
			t.Fatal(err)
		}
	}
	firstIDs := []string{"ten", "eight", "legacy", "disabledFrame", "enabledFrame"}
	if got := catalogIDs(responseData[[]models.Frame](t, hit(app, "GET", path, "", staff), 200)); !slices.Equal(got, firstIDs) {
		t.Fatalf("Staff view order: %v", got)
	}
	snap := responseData[boothContextFixture](t, hit(app, "GET", context, "", nil), 200)
	if snap.Configured || snap.Settings != nil || !slices.Equal(catalogIDs(snap.Frames), []string{"ten", "eight", "legacy", "enabledFrame"}) {
		t.Fatalf("unexpected unconfigured snapshot: %+v", snap)
	}
	for _, tt := range []struct {
		method, path, body string
		cred               map[string]string
		status             int
	}{
		{"GET", path, "", nil, 401},
		{"PATCH", legacy, `{"active":false}`, nil, 401},
		{"PATCH", legacy, `{"name":"Not allowed"}`, staff, 403},
		{"PUT", order, `{"frameIds":[],"expectedFrameIds":[]}`, staff, 403},
		{"PATCH", legacy, `{"name":"   "}`, owner, 400},
		{"PATCH", legacy, `{"name":"` + strings.Repeat("é", 101) + `"}`, owner, 400},
		{"PATCH", legacy, `{"imageUrl":"https://fixture.invalid/new"}`, owner, 400},
		{"PATCH", legacy, `{"slotJson":"{}","active":false}`, owner, 400},
		{"PATCH", legacy, `{"active":false} {"name":"Other"}`, owner, 400},
		{"PATCH", legacy + "/more", `{"active":false}`, owner, 404},
		{"PATCH", path + "/unknown", `{"active":false}`, owner, 404},
		{"PUT", order, `{"frameIds":["eight"],"expectedFrameIds":["ten","eight","legacy","disabledFrame","enabledFrame"]}`, owner, 400},
		{"PUT", order, `{"frameIds":["ten","eight","legacy","disabledFrame","ten"],"expectedFrameIds":["ten","eight","legacy","disabledFrame","enabledFrame"]}`, owner, 400},
		{"PUT", order, `{"frameIds":[],"expectedFrameIds":["legacy"]}`, owner, 409},
	} {
		got := hit(app, tt.method, tt.path, tt.body, tt.cred)
		if got.Code != tt.status {
			t.Fatalf("%s %s returned %d, want %d: %s", tt.method, tt.path, got.Code, tt.status, got.Body)
		}
	}
	rename := responseData[models.Frame](t, hit(app, "PATCH", legacy, `{"name":"  Legacy Jiwalu  ","active":false}`, owner), 200)
	want := legacyFrame
	want.Name, want.Active, want.UpdatedAt = "Legacy Jiwalu", false, rename.UpdatedAt
	if !reflect.DeepEqual(rename, want) || rename.UpdatedAt.IsZero() {
		t.Fatalf("metadata-only changes overwrote artwork: %+v", rename)
	}
	secondIDs := []string{"disabledFrame", "eight", "legacy", "ten", "enabledFrame"}
	response := hit(app, "PUT", order, `{"frameIds":["disabledFrame","eight","legacy","ten","enabledFrame"],"expectedFrameIds":["ten","eight","legacy","disabledFrame","enabledFrame"]}`, owner)
	saved := responseData[[]models.Frame](t, response, 200)
	if !slices.Equal(catalogIDs(saved), secondIDs) || saved[2] != rename {
		t.Fatalf("bad durable catalog acknowledgement: %+v", saved)
	}
	if response.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("order response can be cached")
	}
	public := responseData[[]models.Frame](t, hit(app, "GET", "/api/frames", "", nil), 200)
	if !slices.Equal(catalogIDs(public), []string{"eight", "ten", "enabledFrame"}) {
		t.Fatalf("bad published order: %v", catalogIDs(public))
	}
	oldSnap := snap.Frames
	if oldSnap[2].Name != "Legacy" || !oldSnap[2].Active {
		t.Fatalf("started snapshot altered: %+v", oldSnap)
	}
	responseData[boothProjectView](t, hit(app, http.MethodPut, bindingPath, `{"projectId":"a","expectedRevision":0}`, owner), 200)
	managed := responseData[boothContextFixture](t, hit(app, "GET", context, "", nil), 200)
	if !managed.Configured || managed.Project.ID != "a" || !slices.Equal(catalogIDs(managed.Frames), catalogIDs(public)) {
		t.Fatalf("configured project had divergent catalog: %+v", managed)
	}
	reopened, err := store.NewJSONStore(s.cfg.DataDir)
	if err != nil {
		t.Fatal(err)
	}
	reopenedList := responseData[[]models.Frame](t, hit(NewServer(s.cfg, reopened).Routes(), "GET", path, "", staff), 200)
	if !slices.Equal(catalogIDs(reopenedList), secondIDs) || reopenedList[2].SlotJSON != legacyFrame.SlotJSON {
		t.Fatalf("restart did not preserve acknowledged metadata/order/slots: %+v", reopenedList)
	}
}

func TestFramePhotoCatalogOneConcurrentOrderWins(t *testing.T) {
	s, d := newBoothProjectFixture(t)
	app := s.Routes()
	owner := map[string]string{"Authorization": "Bearer " + loginAdmin(t, app)}
	if err := d.UpsertFrame(models.Frame{ID: "third", Name: "Third"}); err != nil {
		t.Fatal(err)
	}
	payloads := []string{
		`{"frameIds":["enabledFrame","third","disabledFrame"],"expectedFrameIds":["third","disabledFrame","enabledFrame"]}`,
		`{"frameIds":["third","enabledFrame","disabledFrame"],"expectedFrameIds":["third","disabledFrame","enabledFrame"]}`,
	}
	var wg sync.WaitGroup
	codes := make(chan int, len(payloads))
	for _, payload := range payloads {
		wg.Add(1)
		go func(body string) {
			defer wg.Done()
			codes <- hit(app, "PUT", "/api/admin/frames/order", body, owner).Code
		}(payload)
	}
	wg.Wait()
	close(codes)
	got := []int{}
	for status := range codes {
		got = append(got, status)
	}
	slices.Sort(got)
	if !slices.Equal(got, []int{200, 409}) {
		t.Fatalf("competing writes: %v", got)
	}
}
