package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
	"urbanmenphoto/backend/app/models"
)

func artFixture(t *testing.T, w, h int, transparent bool) []byte {
	t.Helper()
	m := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			m.SetNRGBA(x, y, color.NRGBA{R: 80, A: 255})
		}
	}
	if transparent {
		m.SetNRGBA(w-1, h-1, color.NRGBA{R: 66, A: 150})
	}
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
func artChunk(k string, p []byte) []byte {
	b := make([]byte, len(p)+12)
	binary.BigEndian.PutUint32(b, uint32(len(p)))
	copy(b[4:], k)
	copy(b[8:], p)
	binary.BigEndian.PutUint32(b[len(b)-4:], crc32.ChecksumIEEE(b[4:len(b)-4]))
	return b
}
func TestGifArtRasterBoundTransparencyAndRealLimit(t *testing.T) {
	p := artFixture(t, 7, 3, true)
	if !validGifArtPNG(p) || validGifArtPNG(artFixture(t, 7, 3, false)) {
		t.Fatal("visible alpha required")
	}
	opaque := artFixture(t, 1, 1, false)
	for _, raw := range [][]byte{nil, []byte("GIF89a"), opaque[:len(opaque)-4], append(bytes.Clone(p), 1), artFixture(t, 4097, 1, true), append(append(bytes.Clone(p[:33]), artChunk("acTL", make([]byte, 8))...), p[33:]...)} {
		if validGifArtPNG(raw) {
			t.Fatal("invalid input accepted")
		}
	}
	pad := bytes.Repeat([]byte{'p'}, gifArtMaxBytes-len(p)-12)
	atLimit := append(append(bytes.Clone(p[:33]), artChunk("tEXt", pad)...), p[33:]...)
	if len(atLimit) != gifArtMaxBytes || !validGifArtPNG(atLimit) || validGifArtPNG(append(atLimit, 0)) {
		t.Fatalf("size boundary %d", len(atLimit))
	}
}
func TestGifArtworkOwnerOnlyStrictScopedReceipt(t *testing.T) {
	h := newTestServer(t)
	staff := createAndLoginStaff(t, h)
	owner := loginAdmin(t, h)
	const path = "/api/admin/frame-gif-artwork"
	ask := func(method, token, id, version string, file []byte) *httptest.ResponseRecorder {
		var b bytes.Buffer
		mw := multipart.NewWriter(&b)
		if id != "" {
			mw.WriteField("id", id)
		}
		if version != "" {
			mw.WriteField("updatedAt", version)
		}
		if file != nil {
			p, e := mw.CreateFormFile("file", "test.png")
			if e != nil {
				t.Fatal(e)
			}
			p.Write(file)
		}
		mw.Close()
		req := httptest.NewRequest(method, path, &b)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	png1 := artFixture(t, 4, 2, true)
	png2 := artFixture(t, 4, 3, true)
	id := "custom_11111111111111111111111111111111"
	for _, m := range []string{"GET", "PUT", "POST"} {
		if ask(m, "", id, "", png1).Code != 401 || ask(m, staff, id, "", png1).Code != 403 {
			t.Fatal("missing access guard")
		}
	}
	if ask("GET", owner, "", "", nil).Code != 200 || ask("PUT", owner, id, "", png1).Code != 400 || ask("POST", owner, id, "", artFixture(t, 3, 3, false)).Code != 422 {
		t.Fatal("validation")
	}
	read := func(rec *httptest.ResponseRecorder) models.FrameGif {
		if rec.Code != 200 {
			t.Fatal(rec.Code)
		}
		var v struct{ Data models.FrameGif }
		if e := json.Unmarshal(rec.Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v.Data
	}
	orig := read(ask("POST", owner, id, "", png1))
	if orig.ID != id || orig.Name != "Frame GIF" || !orig.Active || orig.SlotJSON != "[]" || orig.ImageURL != gifArtPrefix+base64.StdEncoding.EncodeToString(png1) {
		t.Fatal("wrong receipt")
	}
	if ask("POST", owner, "custom_22222222222222222222222222222222", "", png1).Code != 409 {
		t.Fatal("nonempty catalog accepted create")
	}
	next := read(ask("PUT", owner, id, orig.UpdatedAt.Format("2006-01-02T15:04:05.999999999Z07:00"), png2))
	if next.CreatedAt != orig.CreatedAt || next.UpdatedAt.Equal(orig.UpdatedAt) || next.ImageURL != gifArtPrefix+base64.StdEncoding.EncodeToString(png2) {
		t.Fatal("wrong replacement")
	}
	if ask("PUT", owner, id, orig.UpdatedAt.Format("2006-01-02T15:04:05.999999999Z07:00"), png1).Code != 409 {
		t.Fatal("stale overwrite")
	}
	if ask(http.MethodDelete, owner, id, "", nil).Code != 405 {
		t.Fatal("unexpected operation")
	}
}
