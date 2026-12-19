package store

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"

	"urbanmenphoto/backend/app/models"
)

func TestJSONSessionWriteFailureRestoresCommittedSession(t *testing.T) {
	dir := t.TempDir()
	state, err := NewJSONStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := state.InsertSession(models.Session{ID: "fixture", Status: "created"}); err != nil {
		t.Fatal(err)
	}
	oldFile := state.path
	committed, err := os.ReadFile(oldFile)
	if err != nil {
		t.Fatal(err)
	}
	state.path = filepath.Join(dir, "missing", "db.json")
	if err := state.UpdateSession(models.Session{ID: "fixture", Status: "finalized"}); err == nil {
		t.Fatal("expected write failure")
	}
	saved, ok := state.FindSession("fixture")
	after, err := os.ReadFile(oldFile)
	if !ok || saved.Status != "created" || err != nil || !bytes.Equal(after, committed) {
		t.Fatal("failed session write changed the last committed state")
	}
}
