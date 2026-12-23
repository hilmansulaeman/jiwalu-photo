package httpapi

import (
	"bytes"
	"hash/fnv"
	"image/gif"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"urbanmenphoto/backend/app/models"
)

var qrDeliveryIDPattern = regexp.MustCompile("^[a-f0-9]{32}$")
var qrSavedBatch = regexp.MustCompile("^qr-[a-f0-9]{32}$")

func (s *Server) qrFinalizeLock(id string) *sync.Mutex {
	h := fnv.New32a()
	_, _ = h.Write([]byte(id))
	return &s.qrFinalizeLocks[h.Sum32()%uint32(len(s.qrFinalizeLocks))]
}

// A strict QR export shares exactly the accepted assets for this paid session.
// The stable batch ID makes recovery safe after an ambiguous client timeout,
// without adding a schema field or changing legacy finalization behavior.
func (s *Server) finalizeQRResult(w http.ResponseWriter, r *http.Request, id string, body models.FinalizeSessionRequest) {
	if !validSlug(id, 128) || !qrDeliveryIDPattern.MatchString(body.QRDeliveryID) ||
		len(body.Images) < 3 || len(body.Images) > 6 || body.PrintImage != "" ||
		body.Email != nil || body.Phone != nil || body.FinalImage == "" {
		writeError(w, http.StatusBadRequest, "Invalid QR result.")
		return
	}
	if s.lanGallery == nil {
		writeError(w, http.StatusServiceUnavailable, "Wi-Fi gallery is not enabled.")
		return
	}
	mutex := s.qrFinalizeLock(id)
	mutex.Lock()
	defer mutex.Unlock()
	if r.Context().Err() != nil {
		return
	}
	session, ok := s.store.FindSession(id)
	if !ok {
		writeError(w, http.StatusNotFound, "Session not found.")
		return
	}
	if session.CustomerTokenHash == "" || requireCustomerSession(r, session) != nil {
		writeError(w, http.StatusUnauthorized, "Customer session token is required.")
		return
	}
	if !time.Now().Before(session.ExpiresAt) {
		writeError(w, http.StatusGone, "Session has expired.")
		return
	}
	batch := "qr-" + body.QRDeliveryID
	if session.Status == "finalized" && qrSessionBatch(session) == batch {
		// Only return the exact original result on retry. Never replace an old link
		// after a key/address change or backfill an unverifiable pre-upgrade receipt.
		issued, receipt, err := s.store.ReadIssuedGalleryQR(r.Context(), id)
		if err != nil {
			writeError(w, http.StatusServiceUnavailable, "Original gallery could not be confirmed.")
			return
		}
		url := s.lanGalleryURL(issued)
		if issued.ID != id || issued.Status != "finalized" || qrSessionBatch(issued) != batch || !time.Now().Before(issued.ExpiresAt) ||
			url == "" || receipt == "" || galleryURLFingerprint(url) != receipt {
			writeError(w, http.StatusConflict, "Original QR cannot be confirmed.")
			return
		}
		s.writeQRResult(w, session, url)
		return
	}
	if session.Status != "paid" {
		writeError(w, http.StatusConflict, "Only the current paid session can create this QR result.")
		return
	}
	committed := false
	defer func() {
		if !committed {
			_ = os.RemoveAll(filepath.Join(s.cfg.StorageDir, "sessions", id, batch))
		}
	}()
	save := func(stem, value string, animated bool) (models.StoredImage, error) {
		if err := r.Context().Err(); err != nil {
			return models.StoredImage{}, err
		}
		if animated {
			decoded, err := parseAnimatedDataURL(value)
			if err != nil {
				return models.StoredImage{}, err
			}
			if decoded.Ext != "gif" {
				return models.StoredImage{}, os.ErrInvalid
			}
			info, err := gif.DecodeConfig(bytes.NewReader(decoded.Bytes))
			if err != nil || info.Width < 1 || info.Height < 1 || info.Width > 384 || info.Height > 384 {
				return models.StoredImage{}, os.ErrInvalid
			}
			if _, err := gif.Decode(bytes.NewReader(decoded.Bytes)); err != nil {
				return models.StoredImage{}, os.ErrInvalid
			}
			return s.saveDecodedImage(id, filepath.Join(batch, stem), decoded)
		}
		decoded, err := parseDataURL(value)
		if err != nil {
			return models.StoredImage{}, err
		}
		if decoded.Ext != "jpg" && decoded.Ext != "png" {
			return models.StoredImage{}, os.ErrInvalid
		}
		return s.saveDecodedImage(id, filepath.Join(batch, stem), decoded)
	}
	final, err := save("final-digital", body.FinalImage, false)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Could not save the framed photo.")
		return
	}
	images := []string{final.URL}
	if body.LiveImage != "" {
		live, err := save("live-framed", body.LiveImage, true)
		if err != nil {
			writeError(w, http.StatusBadRequest, "Could not save the framed LIVE.")
			return
		}
		images = append(images, live.URL)
	}
	session.AnimatedImage = nil
	if body.AnimatedImage != "" {
		gif, err := save("pose-slideshow", body.AnimatedImage, true)
		if err != nil {
			writeError(w, http.StatusBadRequest, "Could not save the pose GIF.")
			return
		}
		session.AnimatedImage = &gif
		images = append(images, gif.URL)
	}
	for i, value := range body.Images {
		image, err := save("image-"+itoa(i+1), value, false)
		if err != nil {
			writeError(w, http.StatusBadRequest, "Could not save every original pose.")
			return
		}
		images = append(images, image.URL)
	}
	if r.Context().Err() != nil {
		return
	}
	session.LayoutID = firstString(body.LayoutID, session.LayoutID)
	session.PaperSize = firstString(body.PaperSize, session.PaperSize)
	session.FrameID = firstString(body.FrameID, session.FrameID)
	session.Images = images
	session.FinalImage = &final
	session.PrintImage = &final
	session.Status = "finalized"
	session.UpdatedAt = time.Now()
	guestURL := s.lanGalleryURL(session)
	if guestURL == "" {
		writeError(w, http.StatusServiceUnavailable, "Wi-Fi gallery is not enabled.")
		return
	}
	if err := s.store.FinalizeSessionWithQRReceipt(session, galleryURLFingerprint(guestURL)); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save gallery result.")
		return
	}
	committed = true
	s.audit(r, nil, "customer.session.finalize-qr", id, true)
	s.writeQRResult(w, session, guestURL)
}

func qrSessionBatch(session models.Session) string {
	if session.FinalImage == nil {
		return ""
	}
	prefix := "sessions/" + session.ID + "/"
	parts := strings.Split(strings.TrimPrefix(session.FinalImage.Key, prefix), "/")
	if !strings.HasPrefix(session.FinalImage.Key, prefix) || len(parts) != 2 ||
		!qrSavedBatch.MatchString(parts[0]) || !strings.HasPrefix(parts[1], "final-digital.") {
		return ""
	}
	return parts[0]
}

// Preserve exact old gallery DTOs. Only strict QR batches get relative paths
// for the phone's read-only host and a distinct live asset. The allowlisted
// relative URLs cannot escape this session's immutable batch.
func galleryPayload(session models.Session, publicBase string) models.Gallery {
	data := models.Gallery{SessionID: session.ID, Status: session.Status, FinalImage: session.FinalImage,
		AnimatedImage: session.AnimatedImage, Images: session.Images, DownloadURL: session.DownloadURL,
		ExpiresAt: session.ExpiresAt, GalleryVersion: 2}
	batch := qrSessionBatch(session)
	if batch == "" {
		return data
	}
	want := "/files/sessions/" + session.ID + "/" + batch + "/"
	base := strings.TrimRight(publicBase, "/")
	data.Images = make([]string, 0, len(session.Images))
	relative := func(url string) string {
		file := strings.TrimPrefix(url, base)
		if !strings.HasPrefix(file, want) || path.Clean(file) != file {
			return ""
		}
		name := strings.TrimPrefix(file, want)
		if name == "" || strings.Contains(name, "/") {
			return ""
		}
		return file
	}
	for _, url := range session.Images {
		file := relative(url)
		if file == "" {
			continue
		}
		data.Images = append(data.Images, file)
		if path.Base(file) == "live-framed.gif" {
			data.LiveImage = &models.StoredImage{URL: file, Key: strings.TrimPrefix(file, "/files/"), MimeType: "image/gif"}
		}
	}
	convert := func(image *models.StoredImage) *models.StoredImage {
		if image == nil {
			return nil
		}
		file := relative(image.URL)
		if file == "" {
			return nil
		}
		copy := *image
		copy.URL = file
		return &copy
	}
	data.FinalImage = convert(session.FinalImage)
	data.AnimatedImage = convert(session.AnimatedImage)
	data.DownloadURL = "/gallery/" + session.ID
	return data
}

func (s *Server) writeQRResult(w http.ResponseWriter, session models.Session, guestURL string) {
	w.Header().Set("Cache-Control", "no-store")
	data := struct {
		models.Gallery
		GuestURL string `json:"guestUrl"`
	}{Gallery: galleryPayload(session, s.cfg.PublicBaseURL), GuestURL: guestURL}
	writeJSON(w, http.StatusOK, response{Data: data})
}
