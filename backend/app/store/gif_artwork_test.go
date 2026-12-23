package store

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
	"urbanmenphoto/backend/app/models"
)

func exerciseArtwork(t *testing.T, s Store) {
	t.Helper()
	ctx := context.Background()
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	ids := []string{"choice-A", "choice-B"}
	for _, id := range ids {
		wg.Add(1)
		go func(id string) { defer wg.Done(); _, e := s.SaveGifArtwork(ctx, id, nil, "first"); errs <- e }(id)
	}
	wg.Wait()
	close(errs)
	ok, conflicts := 0, 0
	for e := range errs {
		if e == nil {
			ok++
		} else if errors.Is(e, ErrGifArtworkConflict) {
			conflicts++
		} else {
			t.Fatal(e)
		}
	}
	if ok != 1 || conflicts != 1 {
		t.Fatal("racing empty creates", ok, conflicts)
	}
	rows, e := s.ReadGifArtwork(ctx)
	if e != nil || len(rows) != 1 {
		t.Fatal(e, len(rows))
	}
	first := rows[0]
	if _, e = s.SaveGifArtwork(ctx, first.ID, nil, "first"); e != nil {
		t.Fatal("exact retry", e)
	}
	keep := models.FrameGif{ID: "unrelated", Name: "Keep", ImageURL: "separate", SlotJSON: "preserve", Active: false, CreatedAt: time.Now(), UpdatedAt: time.Now()}
	if e = s.UpsertFrameGif(keep); e != nil {
		t.Fatal(e)
	}
	first.Name = "Saved name"
	first.Active = false
	first.SlotJSON = "exact slots"
	if e = s.UpsertFrameGif(first); e != nil {
		t.Fatal(e)
	}
	rows, e = s.ReadGifArtwork(ctx)
	if e != nil {
		t.Fatal(e)
	}
	for _, r := range rows {
		if r.ID == first.ID {
			first = r
		}
	}
	next, e := s.SaveGifArtwork(ctx, first.ID, &first.UpdatedAt, "second")
	if e != nil {
		t.Fatal(e)
	}
	if first.Name != next.Name || first.SlotJSON != next.SlotJSON || next.Active || !first.CreatedAt.Equal(next.CreatedAt) || next.ImageURL != "second" || !next.UpdatedAt.After(first.UpdatedAt) {
		t.Fatal("metadata not preserved")
	}
	if _, e = s.SaveGifArtwork(ctx, first.ID, &first.UpdatedAt, "third"); !errors.Is(e, ErrGifArtworkConflict) {
		t.Fatal("stale write", e)
	}
	if e = s.DeleteFrameGif(first.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = s.SaveGifArtwork(ctx, first.ID, &next.UpdatedAt, "fourth"); !errors.Is(e, ErrGifArtworkConflict) {
		t.Fatal("resurrected deletion", e)
	}
	rows, e = s.ReadGifArtwork(ctx)
	if e != nil || len(rows) != 1 || rows[0].ID != keep.ID || rows[0].ImageURL != keep.ImageURL {
		t.Fatal("unrelated data changed")
	}
}
func TestGifArtworkJSONAtomic(t *testing.T) {
	s, e := NewJSONStore(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	exerciseArtwork(t, s)
	rows, _ := s.ReadGifArtwork(context.Background())
	s.path = filepath.Join(t.TempDir(), "missing", "db.json")
	if _, e = s.SaveGifArtwork(context.Background(), rows[0].ID, &rows[0].UpdatedAt, "failed"); e == nil {
		t.Fatal("unconfirmed commit")
	}
	after, _ := s.ReadGifArtwork(context.Background())
	if after[0].ImageURL != rows[0].ImageURL {
		t.Fatal("failed save retained state")
	}
}
func TestGifArtworkDisposablePostgres(t *testing.T) {
	socket := os.Getenv("JIWALU_TEST_GIF_SOCKET")
	if socket == "" {
		t.Skip("use private disposable fixture")
	}
	if !strings.HasPrefix(socket, "/private/tmp/jiwalu-gif-dialog.") || !strings.HasSuffix(socket, "/socket") || strings.ContainsAny(socket, "' =\r\n") {
		t.Fatal("unsafe fixture destination")
	}
	s, e := NewPostgresStore("host=" + socket + " port=55762 user=gif_art_test dbname=gif_art_fixture sslmode=disable")
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	exerciseArtwork(t, s)
}
