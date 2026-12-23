package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"image/png"
	"io"
	"net/http"
	"regexp"
	"time"

	"urbanmenphoto/backend/app/store"
)

const gifArtMaxBytes = 3 << 20
const gifArtMaxSide = 4096
const gifArtMaxPixels = 8 * 1024 * 1024
const gifArtPrefix = "data:image/png;base64,"

var gifArtID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`)
var newGifArtID = regexp.MustCompile(`^custom_[a-f0-9]{32}$`)

// Bound the compressed input and decoded surface before allocation. New artwork is a still PNG overlay,
// not an animation or a Frame Photo print asset. Transparent presets are valid even when entirely empty.
func validGifArtPNG(b []byte) bool {
	if len(b) < 33 || len(b) > gifArtMaxBytes || !bytes.Equal(b[:8], []byte{137, 80, 78, 71, 13, 10, 26, 10}) {
		return false
	}
	foundEnd := false
	for i := 8; i < len(b); {
		if len(b)-i < 12 {
			return false
		}
		size := int64(binary.BigEndian.Uint32(b[i : i+4]))
		end := int64(i) + 12 + size
		if end > int64(len(b)) {
			return false
		}
		switch string(b[i+4 : i+8]) {
		case "acTL", "fcTL", "fdAT":
			return false
		case "IEND":
			if size != 0 || end != int64(len(b)) {
				return false
			}
			foundEnd = true
		}
		i = int(end)
	}
	if !foundEnd {
		return false
	}
	c, e := png.DecodeConfig(bytes.NewReader(b))
	if e != nil || c.Width < 1 || c.Height < 1 || c.Width > gifArtMaxSide || c.Height > gifArtMaxSide || c.Width*c.Height > gifArtMaxPixels {
		return false
	}
	img, e := png.Decode(bytes.NewReader(b))
	if e != nil {
		return false
	}
	for y := 0; y < c.Height; y++ {
		for x := 0; x < c.Width; x++ {
			_, _, _, a := img.At(x, y).RGBA()
			if a < 65535 {
				return true
			}
		}
	}
	return false
}
func (s *Server) handleAdminGifArtwork(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("cache-control", "no-store")
	if !s.requireOwnerAccess(w, r) {
		return
	}
	if r.Method == http.MethodGet {
		frames, err := s.store.ReadGifArtwork(r.Context())
		if err != nil {
			writeError(w, 500, "Frame GIF belum bisa dimuat.")
			return
		}
		writeJSON(w, http.StatusOK, response{Data: frames})
		return
	}
	if r.Method != http.MethodPut && r.Method != http.MethodPost {
		writeError(w, 405, "Method not allowed")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, gifArtMaxBytes+(64<<10))
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		writeError(w, 400, "Format file atau ukuran tidak sesuai.")
		return
	}
	defer r.MultipartForm.RemoveAll()
	values := r.MultipartForm.Value
	files := r.MultipartForm.File
	if len(files) != 1 || len(files["file"]) != 1 || len(values["id"]) != 1 || !gifArtID.MatchString(values["id"][0]) {
		writeError(w, 400, "Pilih satu frame dan satu file.")
		return
	}
	id := values["id"][0]
	var expected *time.Time
	if r.Method == http.MethodPost {
		if len(values) != 1 || !newGifArtID.MatchString(id) {
			writeError(w, 400, "ID awal tidak sesuai.")
			return
		}
	} else {
		if len(values) != 2 || len(values["updatedAt"]) != 1 {
			writeError(w, 400, "Versi frame diperlukan.")
			return
		}
		v, e := time.Parse(time.RFC3339Nano, values["updatedAt"][0])
		if e != nil || v.IsZero() {
			writeError(w, 400, "Versi frame tidak sesuai.")
			return
		}
		expected = &v
	}
	f, e := files["file"][0].Open()
	if e != nil {
		writeError(w, 400, "File belum terbaca.")
		return
	}
	defer f.Close()
	raw, e := io.ReadAll(io.LimitReader(f, gifArtMaxBytes+1))
	if len(raw) > gifArtMaxBytes {
		writeError(w, 413, "Ukuran maksimum adalah 3 MB.")
		return
	}
	if e != nil || !validGifArtPNG(raw) {
		writeError(w, 422, "Gunakan PNG transparan tanpa animasi dengan ukuran yang didukung.")
		return
	}
	result, e := s.store.SaveGifArtwork(r.Context(), id, expected, gifArtPrefix+base64.StdEncoding.EncodeToString(raw))
	if errors.Is(e, store.ErrGifArtworkConflict) {
		writeError(w, 409, "Frame sudah berubah. Muat ulang koleksi sebelum menyimpan.")
		return
	}
	if e != nil {
		writeError(w, 500, "Perubahan belum terkonfirmasi.")
		return
	}
	writeJSON(w, 200, response{Data: result})
}
