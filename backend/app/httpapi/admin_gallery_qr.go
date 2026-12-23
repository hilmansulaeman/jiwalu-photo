package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"urbanmenphoto/backend/app/models"
)

func galleryURLFingerprint(issuedURL string) string {
	sum := sha256.Sum256([]byte(issuedURL))
	return hex.EncodeToString(sum[:])
}

// Confirm the published framed photo is still a regular file in this exact batch.
// The request neither opens the guest URL nor reads photos, contacts or checkout data.
func (s *Server) issuedGalleryFramePresent(session models.Session, batch string) bool {
	if session.FinalImage == nil {
		return false
	}
	key := session.FinalImage.Key
	name := path.Base(key)
	if name != "final-digital.jpg" && name != "final-digital.png" {
		return false
	}
	if key != "sessions/"+session.ID+"/"+batch+"/"+name || session.FinalImage.URL != strings.TrimRight(s.cfg.PublicBaseURL, "/")+"/files/"+key {
		return false
	}
	storage, err := filepath.EvalSymlinks(s.cfg.StorageDir)
	if err != nil {
		return false
	}
	file := filepath.Join(storage, filepath.FromSlash(key))
	resolved, err := filepath.EvalSymlinks(file)
	if err != nil || resolved != file {
		return false
	}
	stat, err := os.Stat(resolved)
	return err == nil && stat.Mode().IsRegular() && stat.Size() > 0
}

func (s *Server) handleAdminGalleryQR(w http.ResponseWriter, r *http.Request, rest string) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Del("Access-Control-Allow-Origin")
	w.Header().Add("Vary", "Authorization")
	parts := strings.Split(rest, "/")
	if len(parts) != 2 || !validSlug(parts[0], 128) || parts[1] != "gallery-qr" || r.URL.RawPath != "" || r.URL.RawQuery != "" || r.URL.ForceQuery {
		writeError(w, 404, "Route not found.")
		return
	}
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		writeError(w, 405, "Method not allowed.")
		return
	}
	if r.Header.Get("Sec-Fetch-Site") == "cross-site" || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+r.Host && r.Header.Get("Origin") != "https://"+r.Host) {
		writeError(w, 403, "Access denied.")
		return
	}
	user, err := s.authenticatedAdmin(r, false)
	if err != nil {
		writeError(w, 401, "Admin login required.")
		return
	}
	if user.Role != "owner" && user.Role != "staff" {
		writeError(w, 403, "Access denied.")
		return
	}
	id := parts[0]
	session, receipt, err := s.store.ReadIssuedGalleryQR(r.Context(), id)
	if errors.Is(err, os.ErrNotExist) {
		writeError(w, 404, "Session not found.")
		return
	}
	if err != nil {
		writeError(w, 500, "Gallery state could not be verified.")
		return
	}
	if session.ID != id {
		writeError(w, 404, "Session not found.")
		return
	}
	now := time.Now()
	if session.Status == "expired" || !now.Before(session.ExpiresAt) {
		writeError(w, 410, "Gallery access has expired.")
		return
	}
	batch := qrSessionBatch(session)
	if session.Status != "finalized" || session.CreatedAt.IsZero() || session.CreatedAt.After(now) || batch == "" || receipt == "" {
		writeError(w, 409, "No confirmed original QR for this session.")
		return
	}
	if s.lanGallery == nil || s.lanGallery.ready == nil || !s.lanGallery.ready() {
		writeError(w, 503, "Original Wi-Fi gallery is unavailable.")
		return
	}
	url := s.lanGalleryURL(session)
	if url == "" || galleryURLFingerprint(url) != receipt || !s.issuedGalleryFramePresent(session, batch) {
		writeError(w, 409, "Original QR is no longer confirmed.")
		return
	}
	writeJSON(w, 200, response{Data: struct {
		SessionID string    `json:"sessionId"`
		GuestURL  string    `json:"guestUrl"`
		ExpiresAt time.Time `json:"expiresAt"`
	}{id, url, session.ExpiresAt}})
}
