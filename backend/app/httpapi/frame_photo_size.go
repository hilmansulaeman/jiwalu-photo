package httpapi

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"urbanmenphoto/backend/app/models"
)

const (
	framePhotoWidth     = 1200
	framePhotoHeight    = 1800
	maxFrameUploadBytes = 10 << 20
)

var localFramePhotoName = regexp.MustCompile(`(?i)^[a-z0-9_-]+\.(png|jpe?g)$`)

func verifyFramePhotoBytes(raw []byte) error {
	input := bytes.NewReader(raw)
	size, format, err := image.DecodeConfig(input)
	if err != nil || (format != "png" && format != "jpeg") {
		return errors.New("File frame harus berupa PNG atau JPG yang dapat dibaca.")
	}
	if size.Width != framePhotoWidth || size.Height != framePhotoHeight {
		return fmt.Errorf("Ukuran file harus tepat 1200 × 1800 px (lebar × tinggi). File ini %d × %d px.", size.Width, size.Height)
	}
	if framePhotoEXIFSwaps(raw, format) {
		return errors.New("Ukuran file setelah orientasi harus tepat 1200 × 1800 px; gambar ini terbaca 1800 × 1200 px.")
	}
	// Decode pixels only after the exact, bounded dimensions check; a header
	// alone would accept the right-looking prefix of a corrupt image.
	_, _ = input.Seek(0, io.SeekStart)
	picture, decoded, err := image.Decode(input)
	if err != nil || decoded != format || picture.Bounds().Dx() != framePhotoWidth || picture.Bounds().Dy() != framePhotoHeight {
		return errors.New("Isi file PNG atau JPG rusak atau tidak bisa dibuka.")
	}
	return nil
}

// The browser applies EXIF orientation to previews. Reject exact-sized
// stored rasters whose orientation metadata would turn them landscape.
func framePhotoEXIFSwaps(raw []byte, format string) bool {
	if format == "png" {
		for i := 8; i+12 <= len(raw); {
			size := uint64(binary.BigEndian.Uint32(raw[i:]))
			if size > uint64(len(raw)-i-12) {
				return false
			}
			next := i + 12 + int(size)
			if string(raw[i+4:i+8]) == "eXIf" && tiffFrameOrientationSwaps(raw[i+8:next-4]) {
				return true
			}
			i = next
		}
		return false
	}
	for i := 2; i+2 < len(raw) && raw[i] == 0xff; {
		for i < len(raw) && raw[i] == 0xff {
			i++
		}
		if i >= len(raw) {
			return false
		}
		marker := raw[i]
		i++
		if marker == 0xda || marker == 0xd9 {
			break
		}
		if marker == 0x01 || marker >= 0xd0 && marker <= 0xd7 {
			continue
		}
		if i+2 > len(raw) {
			break
		}
		size := int(binary.BigEndian.Uint16(raw[i:]))
		if size < 2 || size > len(raw)-i {
			break
		}
		payload := raw[i+2 : i+size]
		if marker == 0xe1 && bytes.HasPrefix(payload, []byte("Exif\x00\x00")) &&
			tiffFrameOrientationSwaps(payload[6:]) {
			return true
		}
		i += size
	}
	return false
}

func tiffFrameOrientationSwaps(t []byte) bool {
	if len(t) < 8 {
		return false
	}
	var order binary.ByteOrder
	switch string(t[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return false
	}
	if order.Uint16(t[2:]) != 42 {
		return false
	}
	start := uint64(order.Uint32(t[4:]))
	if start > uint64(len(t)-2) {
		return false
	}
	count := int(order.Uint16(t[start:]))
	index := int(start) + 2
	if count > (len(t)-index)/12 {
		return false
	}
	for i := 0; i < count; i++ {
		tag := t[index+i*12:]
		if order.Uint16(tag) == 0x0112 && order.Uint16(tag[2:]) == 3 && order.Uint32(tag[4:]) == 1 {
			orientation := order.Uint16(tag[8:])
			return orientation >= 5 && orientation <= 8
		}
	}
	return false
}

func (s *Server) validateStoredFramePhoto(imageURL string) error {
	badReference := errors.New("Unggah PNG atau JPG 1200 × 1800 px ke penyimpanan bingkai booth terlebih dahulu.")
	asset, err := url.Parse(imageURL)
	if err != nil || asset.Host == "" && asset.Scheme != "" || asset.User != nil ||
		asset.RawQuery != "" || asset.ForceQuery || asset.Fragment != "" || asset.RawPath != "" ||
		strings.HasPrefix(imageURL, "//") {
		return badReference
	}
	if asset.Host != "" {
		base, err := url.Parse(s.cfg.PublicBaseURL)
		if err != nil || (asset.Scheme != "http" && asset.Scheme != "https") ||
			!strings.EqualFold(asset.Host, base.Host) || asset.Scheme != base.Scheme {
			return badReference
		}
	}
	name, ok := strings.CutPrefix(asset.Path, "/files/frames/")
	if !ok || !localFramePhotoName.MatchString(name) {
		return badReference
	}
	// Read only a known file owned by the booth. Never make an HTTP request for
	// the supplied URL, and never follow a filesystem link out of this folder.
	root, err := os.OpenRoot(filepath.Join(s.cfg.StorageDir, "frames"))
	if err != nil {
		return badReference
	}
	defer root.Close()
	info, err := root.Stat(name)
	if err != nil || !info.Mode().IsRegular() {
		return badReference
	}
	file, err := root.Open(name)
	if err != nil {
		return badReference
	}
	defer file.Close()
	stat, err := file.Stat()
	if err != nil || !stat.Mode().IsRegular() || stat.Size() <= 0 || stat.Size() > maxFrameUploadBytes {
		return badReference
	}
	raw, err := io.ReadAll(io.LimitReader(file, maxFrameUploadBytes+1))
	if err != nil || len(raw) == 0 || len(raw) > maxFrameUploadBytes {
		return badReference
	}
	return verifyFramePhotoBytes(raw)
}

// Older records retain their original canvas when only their label/active
// metadata changes. Every new image or intentional layout edit is checked.
func (s *Server) framePhotoChange(body *models.UpsertFrameRequest, id string) error {
	if id != "" {
		for _, saved := range s.store.ListFrames() {
			if saved.ID == id && saved.ImageURL == body.ImageURL && saved.SlotJSON == body.SlotJSON {
				return nil
			}
		}
	}
	if err := s.validateStoredFramePhoto(body.ImageURL); err != nil {
		return err
	}
	geometry := make(map[string]json.RawMessage)
	rawSlots := bytes.TrimSpace([]byte(body.SlotJSON))
	if len(rawSlots) == 0 {
		geometry["slots"] = json.RawMessage("[]")
	} else if rawSlots[0] == '[' {
		var slots []json.RawMessage
		if err := json.Unmarshal(rawSlots, &slots); err != nil {
			return errors.New("Data kotak foto tidak valid.")
		}
		geometry["slots"] = rawSlots
	} else {
		if err := json.Unmarshal(rawSlots, &geometry); err != nil || geometry == nil {
			return errors.New("Data kotak foto tidak valid.")
		}
	}
	for _, dimension := range []struct {
		key  string
		size int
	}{{"width", framePhotoWidth}, {"height", framePhotoHeight}} {
		if raw, found := geometry[dimension.key]; found {
			var n int
			if err := json.Unmarshal(raw, &n); err != nil || n != dimension.size {
				return errors.New("Ukuran kanvas frame harus tepat 1200 × 1800 px.")
			}
		}
		geometry[dimension.key] = json.RawMessage(fmt.Sprint(dimension.size))
	}
	encoded, err := json.Marshal(geometry)
	if err != nil {
		return errors.New("Data kotak foto tidak valid.")
	}
	body.SlotJSON = string(encoded)
	return nil
}
