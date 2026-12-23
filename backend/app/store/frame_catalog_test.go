package store

import (
	"context"
	"database/sql"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/migrations"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func testCatalogIDs(frames []models.Frame) []string {
	out := make([]string, 0, len(frames))
	for _, f := range frames {
		out = append(out, f.ID)
	}
	return out
}

func TestFrameCatalogJSONFailedCommitPreservesLastState(t *testing.T) {
	dir := t.TempDir()
	s, err := NewJSONStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	a := models.Frame{ID: "a", Name: "A", Active: true, ImageURL: "/fixture", SlotJSON: `{"width":1080,"height":1920}`}
	b := models.Frame{ID: "b", Name: "B"}
	for _, frame := range []models.Frame{a, b} {
		if err := s.UpsertFrame(frame); err != nil {
			t.Fatal(err)
		}
	}
	ctx := context.Background()
	s.path = filepath.Join(dir, "missing", "db.json")
	newName := "Bad save"
	if _, err := s.PatchFrameMetadata(ctx, a.ID, &newName, nil); err == nil {
		t.Fatal("patch incorrectly acknowledged")
	}
	if _, err := s.SaveFrameOrder(ctx, []string{"b", "a"}, []string{"a", "b"}); err == nil {
		t.Fatal("reorder incorrectly acknowledged")
	}
	if err := s.UpsertFrame(models.Frame{ID: "c"}); err == nil {
		t.Fatal("create incorrectly acknowledged")
	}
	if err := s.DeleteFrame("a"); err == nil {
		t.Fatal("delete incorrectly acknowledged")
	}
	frames, err := s.ReadFrameCatalog(ctx)
	if err != nil || !reflect.DeepEqual(frames, []models.Frame{b, a}) {
		t.Fatalf("failed writes changed in-memory rows: %+v, %v", frames, err)
	}
	reopened, err := NewJSONStore(dir)
	if err != nil || !reflect.DeepEqual(reopened.ListFrames(), []models.Frame{b, a}) {
		t.Fatalf("failed writes changed committed rows: %v", err)
	}
}

func TestFrameCatalogDisposablePostgresUpgrade(t *testing.T) {
	dsn := os.Getenv("JIWALU_TEST_FRAME_CATALOG_PG")
	if dsn == "" {
		t.Skip("run with an isolated filesystem socket for the PostgreSQL migration probe")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || parsed.Host != "" || parsed.Path != "/jiwalu_frame_catalog_test" || !strings.HasPrefix(parsed.Query().Get("host"), "/private/tmp/jiwalu-frame-catalog-pg.") {
		t.Fatal("refusing a non-disposable Frame Catalog PostgreSQL target")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	files, err := filepath.Glob("../../migrations/00[1-5]_*.sql")
	if err != nil || len(files) != 5 {
		t.Fatalf("missing v5 fixtures: %v", err)
	}
	for _, file := range files {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.ExecContext(ctx, string(data)); err != nil {
			t.Fatal(err)
		}
	}
	old := time.Now().Add(-time.Hour).UTC().Truncate(time.Microsecond)
	for i, id := range []string{"legacy", "six", "ten"} {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO frames (id,name,category,layout_count,image_url,slot_json,active,created_at,updated_at)
			VALUES ($1,$1,'custom',6,'/old-source',$2::jsonb,$3,$4,$4)`, id, `{"width":1080,"height":1920,"slots":[]}`, i != 1, old.Add(time.Duration(i)*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	if err := migrations.Apply(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := migrations.Apply(ctx, db); err != nil {
		t.Fatal(err)
	}
	s := &PostgresStore{db: db}
	catalog, err := s.ReadFrameCatalog(ctx)
	defaults := []string{"ten", "six", "legacy"}
	if err != nil || !slices.Equal(testCatalogIDs(catalog), defaults) {
		t.Fatalf("legacy sort on upgrade %v %v", catalog, err)
	}
	name := "Dinamai ulang"
	active := false
	patched, err := s.PatchFrameMetadata(ctx, "legacy", &name, &active)
	if err != nil || patched.Active || patched.Name != name || patched.ImageURL != catalog[2].ImageURL || patched.SlotJSON != catalog[2].SlotJSON || !patched.CreatedAt.Equal(catalog[2].CreatedAt) {
		t.Fatalf("metadata wrote art/creation: %+v, %v", patched, err)
	}
	ordered := []string{"legacy", "ten", "six"}
	if _, err := s.SaveFrameOrder(ctx, defaults, ordered); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveFrameOrder(ctx, defaults, []string{"six", "legacy", "ten"}); !errors.Is(err, ErrFrameCatalogChanged) {
		t.Fatalf("stale save: %v", err)
	}
	if err := s.UpsertFrame(models.Frame{ID: "new", Name: "New", Category: "custom", ImageURL: "/new-source", LayoutCount: 8, CreatedAt: time.Now(), UpdatedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	reopenedDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer reopenedDB.Close()
	frames, err := (&PostgresStore{db: reopenedDB}).ReadFrameCatalog(ctx)
	if err != nil || !slices.Equal(testCatalogIDs(frames), []string{"new", "legacy", "ten", "six"}) {
		t.Fatalf("explicit ordering not durable: %+v %v", frames, err)
	}
}
