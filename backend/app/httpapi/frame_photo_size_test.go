package httpapi

import (
	"bytes"
	"encoding/json"
	"image"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"urbanmenphoto/backend/app/auth"
	"urbanmenphoto/backend/app/config"
	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/app/store"
)

func photoFrameBytes(t *testing.T, width, height int, useJPEG bool) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	var buffer bytes.Buffer
	var err error
	if useJPEG {
		err = jpeg.Encode(&buffer, img, nil)
	} else {
		err = png.Encode(&buffer, img)
	}
	if err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func frameExifJPEG(jpg []byte) []byte {
	app := []byte{0xff, 0xe1, 0, 34, 'E', 'x', 'i', 'f', 0, 0,
		'I', 'I', 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0}
	return append(append(append([]byte{}, jpg[:2]...), app...), jpg[2:]...)
}

func TestFramePhotoSizePixels(t *testing.T) {
	png := photoFrameBytes(t, 1200, 1800, false)
	jpg := photoFrameBytes(t, 1200, 1800, true)
	for _, raw := range [][]byte{png, jpg} {
		if err := verifyFramePhotoBytes(raw); err != nil {
			t.Fatalf("exact fixture rejected: %v", err)
		}
	}
	for _, fixture := range []struct {
		width, height int
		want          string
	}{
		{1199, 1800, "1199 × 1800"}, {1200, 1799, "1200 × 1799"}, {1201, 1800, "1201 × 1800"},
		{1200, 1801, "1200 × 1801"}, {1800, 1200, "1800 × 1200"}, {2400, 3600, "2400 × 3600"},
	} {
		err := verifyFramePhotoBytes(photoFrameBytes(t, fixture.width, fixture.height, false))
		if err == nil || !strings.Contains(err.Error(), fixture.want) {
			t.Fatalf("wrong dimensions not reported: %+v, %v", fixture, err)
		}
	}
	for _, raw := range [][]byte{png[:len(png)/2], jpg[:len(jpg)/2], {1, 2, 3}, frameExifJPEG(jpg)} {
		if err := verifyFramePhotoBytes(raw); err == nil {
			t.Fatal("corrupt or orientation-swapped fixture accepted")
		}
	}
}

func TestFramePhotoSizeAdminLifecycle(t *testing.T) {
	tmp := t.TempDir()
	st, err := store.NewJSONStore(filepath.Join(tmp, "data"))
	if err != nil {
		t.Fatal(err)
	}
	password, err := auth.HashPassword("test-password-123")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if err := st.UpsertAdminUser(models.AdminUser{ID: "synthetic", Email: "admin@example.test", PasswordHash: password, Role: "owner", CreatedAt: now, UpdatedAt: now}); err != nil {
		t.Fatal(err)
	}
	legacy := models.Frame{ID: "legacy", Name: "Saved older artwork", ImageURL: "https://old-frame.example.test/legacy.jpg",
		SlotJSON: "{\"width\":1080,\"height\":1920,\"slots\":[]}", TemplateType: "strip", PaperSize: "strip-2x6", Orientation: "portrait", Active: true}
	if err := st.UpsertFrame(legacy); err != nil {
		t.Fatal(err)
	}
	api := NewServer(config.Config{PublicBaseURL: "http://example.test", StorageDir: filepath.Join(tmp, "storage"), AdminTokenTTLHrs: 1}, st).Routes()
	token := loginAdmin(t, api)
	admin := map[string]string{"Authorization": "Bearer " + token, "Content-Type": "application/json"}
	doUpload := func(path string, raw []byte, expected int) string {
		t.Helper()
		var buf bytes.Buffer
		w := multipart.NewWriter(&buf)
		part, e := w.CreateFormFile("file", "synthetic.png")
		if e != nil {
			t.Fatal(e)
		}
		if _, e = part.Write(raw); e != nil {
			t.Fatal(e)
		}
		if e = w.Close(); e != nil {
			t.Fatal(e)
		}
		response := hit(api, http.MethodPost, path, buf.String(), map[string]string{"Authorization": "Bearer " + token, "Content-Type": w.FormDataContentType()})
		if response.Code != expected {
			t.Fatalf("%s expected %d, got %d: %s", path, expected, response.Code, response.Body)
		}
		if expected != http.StatusOK {
			return ""
		}
		return responseData[map[string]string](t, response, expected)["url"]
	}
	strict := "/api/admin/frames/upload?purpose=photo-frame"
	png := photoFrameBytes(t, 1200, 1800, false)
	exact := doUpload(strict, png, http.StatusOK)
	wrong := photoFrameBytes(t, 400, 600, false)
	doUpload(strict, wrong, http.StatusBadRequest)
	doUpload(strict, png[:len(png)/2], http.StatusBadRequest)
	cover := doUpload("/api/admin/frames/upload", wrong, http.StatusOK)
	doUpload("/api/admin/frames_gif/upload?purpose=photo-frame", wrong, http.StatusOK)

	change := func(method, path, imageURL, slots string, active bool, expected int) models.Frame {
		t.Helper()
		payload, e := json.Marshal(models.UpsertFrameRequest{Name: "fixture", ImageURL: imageURL, SlotJSON: slots, Active: &active})
		if e != nil {
			t.Fatal(e)
		}
		reply := hit(api, method, path, string(payload), admin)
		if reply.Code != expected {
			t.Fatalf("%s %s: expected %d got %d: %s", method, path, expected, reply.Code, reply.Body)
		}
		if expected != http.StatusOK {
			return models.Frame{}
		}
		return responseData[models.Frame](t, reply, expected)
	}
	const path = "/api/admin/frames"
	good := change(http.MethodPost, path, exact, "[{\"source\":\"photo_1\"}]", true, http.StatusOK)
	if !strings.Contains(good.SlotJSON, "\"width\":1200") || !strings.Contains(good.SlotJSON, "\"height\":1800") {
		t.Fatalf("canonical dimensions not stored: %s", good.SlotJSON)
	}
	change(http.MethodPost, path, cover, "[]", true, http.StatusBadRequest)
	change(http.MethodPost, path, legacy.ImageURL, legacy.SlotJSON, true, http.StatusBadRequest)
	change(http.MethodPost, path, exact, "{\"width\":1080,\"height\":1920,\"slots\":[]}", true, http.StatusBadRequest)
	change(http.MethodPut, path+"/"+good.ID, cover, "[]", true, http.StatusBadRequest)
	newArtwork := doUpload(strict, photoFrameBytes(t, 1200, 1800, true), http.StatusOK)
	replaced := change(http.MethodPut, path+"/"+good.ID, newArtwork, good.SlotJSON, true, http.StatusOK)
	if replaced.ImageURL != newArtwork {
		t.Fatal("valid local replacement not stored")
	}
	changedLegacy := change(http.MethodPut, path+"/"+legacy.ID, legacy.ImageURL, legacy.SlotJSON, false, http.StatusOK)
	if changedLegacy.SlotJSON != legacy.SlotJSON || changedLegacy.ImageURL != legacy.ImageURL || changedLegacy.Active {
		t.Fatal("activation-only edit altered legacy image or geometry")
	}
}
