package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"urbanmenphoto/backend/internal/camera"
)

type dslrCamera struct {
	Model string `json:"model"`
	Port  string `json:"port"`
}

type dslrCaptureRequest struct {
	Port      string `json:"port"`
	SessionID string `json:"sessionId,omitempty"`
}

func (s *Server) handleDSLRCameras(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
		return
	}
	var trace *macCameraTrace
	if s.macGPhoto {
		var finish func()
		trace, finish = traceMacCamera(w, "list")
		w = trace
		defer finish()
		if !s.allowLocalMacCamera(w, r, false) {
			return
		}
	}
	cameras, err := s.detectDSLRCameras(r.Context())
	if trace != nil {
		trace.stage, trace.outcome = camera.MacDiagnostic(err)
		if err == nil && len(cameras) == 0 {
			trace.stage, trace.outcome = "detect", "not_detected"
		}
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, response{Data: cameras})
}

func (s *Server) handleDSLRLiveView(w http.ResponseWriter, r *http.Request) {
	if s.macGPhoto {
		s.handleLocalMacPreview(w, r)
		return
	}
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
		return
	}
	frame, contentType, err := s.cameraProvider.LiveViewFrame(r.Context())
	if err != nil {
		if errors.Is(err, camera.ErrLiveViewUnsupported) {
			writeError(w, http.StatusNotImplemented, "Live view tidak didukung provider kamera ini.")
			return
		}
		writeError(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(frame)
}

func (s *Server) handleLocalMacPreview(w http.ResponseWriter, r *http.Request) {
	trace, finish := traceMacCamera(w, "preview")
	w = trace
	defer finish()
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		writeError(w, http.StatusMethodNotAllowed, "Aktifkan live preview dari booth lokal.")
		return
	}
	if !s.allowLocalMacCamera(w, r, true) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	var body dslrCaptureRequest
	if err := readJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Permintaan live preview tidak valid.")
		return
	}
	expires, ok := s.requireLocalMacCameraClient(w, r, body)
	if !ok {
		return
	}
	streamer, ok := s.cameraProvider.(camera.MacPreviewStreamer)
	if !ok {
		writeError(w, http.StatusNotImplemented, camera.ErrLiveViewUnsupported.Error())
		return
	}
	ctx, cancel := context.WithDeadline(r.Context(), expires)
	defer cancel()
	ctrl := http.NewResponseController(w)
	defer func() { _ = ctrl.SetWriteDeadline(time.Time{}) }()
	sent := false
	setDeadline := func() error {
		deadline := minTime(time.Now().Add(1500*time.Millisecond), expires)
		if err := ctrl.SetWriteDeadline(deadline); err != nil && !errors.Is(err, http.ErrNotSupported) {
			return err
		}
		return nil
	}
	writeFrame := func(frame []byte) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := setDeadline(); err != nil {
			return err
		}
		// Bound writes, not the delay between valid frames.
		defer func() { _ = ctrl.SetWriteDeadline(time.Time{}) }()
		if !sent {
			w.Header().Set("Content-Type", "application/vnd.jiwalu.jpeg-stream")
			w.WriteHeader(http.StatusOK)
			sent = true
		}
		var length [4]byte
		binary.BigEndian.PutUint32(length[:], uint32(len(frame)))
		if _, err := w.Write(length[:]); err != nil {
			return err
		}
		if len(frame) != 0 {
			if _, err := w.Write(frame); err != nil {
				return err
			}
		}
		return ctrl.Flush()
	}
	err := streamer.StreamPreview(ctx, func(frame []byte) error {
		if len(frame) > 2<<20 || http.DetectContentType(frame) != "image/jpeg" {
			return camera.ErrMacPreviewInvalid
		}
		return writeFrame(frame)
	})
	if err == nil && !sent {
		err = camera.ErrMacPreviewInvalid
	}
	if err == nil {
		// Empty length is only sent at a clean window end. On failure the
		// browser sees EOF without the terminator and does not reopen USB.
		err = writeFrame(nil)
	}
	trace.stage, trace.outcome = camera.MacDiagnostic(err)
	if err != nil && !sent {
		writeError(w, http.StatusServiceUnavailable, err.Error())
	}
}

func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

func (s *Server) handleMacFocusPreview(w http.ResponseWriter, r *http.Request) {
	if !s.macGPhoto {
		writeError(w, http.StatusNotFound, "Autofocus USB tidak tersedia di booth ini.")
		return
	}
	trace, finish := traceMacCamera(w, "focus")
	w = trace
	defer finish()
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeError(w, http.StatusMethodNotAllowed, "Autofocus memerlukan pilihan Foto di booth lokal.")
		return
	}
	if !s.allowLocalMacCamera(w, r, true) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	var body dslrCaptureRequest
	if err := readJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Permintaan autofocus tidak valid.")
		return
	}
	expires, ok := s.requireLocalMacCameraClient(w, r, body)
	if !ok {
		return
	}
	focuser, ok := s.cameraProvider.(camera.MacPreviewFocuser)
	if !ok {
		writeError(w, http.StatusNotImplemented, camera.ErrMacFocusUnsupported.Error())
		return
	}
	ctx, cancel := context.WithDeadline(r.Context(), minTime(expires, time.Now().Add(15*time.Second)))
	defer cancel()
	frame, err := focuser.FocusPreview(ctx, body.Port)
	if err == nil && ctx.Err() != nil {
		err = ctx.Err()
	}
	trace.stage, trace.outcome = camera.MacDiagnostic(err)
	if err != nil {
		message := err.Error()
		if errors.Is(err, camera.ErrCameraBusy) {
			message = "Canon sedang sibuk saat autofocus. Tidak ada pose tersimpan. Nyalakan live lagi lalu gunakan Foto tanpa AF jika perlu."
		}
		writeError(w, http.StatusServiceUnavailable, message)
		return
	}
	if len(frame) > 2<<20 || http.DetectContentType(frame) != "image/jpeg" {
		trace.stage, trace.outcome = "jpeg_validation", "preview_invalid_jpeg"
		writeError(w, http.StatusServiceUnavailable, camera.ErrMacPreviewInvalid.Error())
		return
	}
	trace.stage, trace.outcome = "focus_preview", "lock_unverified"
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("X-Jiwalu-Focus", "requested-lock-unverified")
	ctrl := http.NewResponseController(w)
	_ = ctrl.SetWriteDeadline(minTime(expires, time.Now().Add(1500*time.Millisecond)))
	defer func() { _ = ctrl.SetWriteDeadline(time.Time{}) }()
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(frame)
}

func (s *Server) handleDSLRCapture(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
		return
	}
	if s.macGPhoto {
		trace, finish := traceMacCamera(w, "capture")
		w = trace
		defer finish()
		if !s.allowLocalMacCamera(w, r, true) {
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	}
	var body dslrCaptureRequest
	if err := readJSON(r, &body); err != nil || strings.TrimSpace(body.Port) == "" {
		writeError(w, http.StatusBadRequest, "DSLR port is required.")
		return
	}
	if s.macGPhoto {
		s.captureLocalMacPhoto(w, r, body)
		return
	}
	url, err := s.captureDSLR(r.Context(), body.Port)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, response{Data: map[string]string{"url": url}})
}

// Only the local Mac DSLR routes use this metadata-only access log.
type macCameraTrace struct {
	http.ResponseWriter
	status  int
	stage   string
	outcome string
}

func traceMacCamera(w http.ResponseWriter, action string) (*macCameraTrace, func()) {
	trace := &macCameraTrace{ResponseWriter: w, status: http.StatusOK, stage: "request", outcome: "rejected"}
	w.Header().Set("Cache-Control", "no-store")
	started := time.Now()
	return trace, func() {
		log.Printf("mac_dslr op=%s status=%d stage=%s result=%s elapsed_ms=%d",
			action, trace.status, trace.stage, trace.outcome, time.Since(started).Milliseconds())
	}
}

func (w *macCameraTrace) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (w *macCameraTrace) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// Mac preview and shutter access are limited to the explicitly enabled direct
// loopback web kiosk. CORS response headers alone are not authorization.
func (s *Server) allowLocalMacCamera(w http.ResponseWriter, r *http.Request, action bool) bool {
	host := net.JoinHostPort("127.0.0.1", s.cfg.Port)
	origin := "http://" + host
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	if s.cfg.Host != "127.0.0.1" || s.cfg.Port == "" || strings.TrimRight(s.cfg.PublicBaseURL, "/") != origin ||
		err != nil || !net.ParseIP(peer).IsLoopback() || r.Host != host || r.TLS != nil ||
		r.Header.Get("Forwarded") != "" || r.Header.Get("X-Forwarded-For") != "" ||
		r.Header.Get("X-Forwarded-Host") != "" || r.Header.Get("X-Forwarded-Proto") != "" {
		writeError(w, http.StatusForbidden, "Kamera USB Mac hanya tersedia di booth lokal 127.0.0.1.")
		return false
	}
	actual := r.Header.Get("Origin")
	if (action || actual != "") && actual != origin {
		writeError(w, http.StatusForbidden, "Buka Jiwalu melalui alamat booth lokal yang sama.")
		return false
	}
	if action {
		if mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
			writeError(w, http.StatusUnsupportedMediaType, "Permintaan kamera harus menggunakan JSON.")
			return false
		}
	}
	return true
}

func (s *Server) requireLocalMacCameraClient(w http.ResponseWriter, r *http.Request, body dslrCaptureRequest) (time.Time, bool) {
	if body.Port != camera.MacGPhotoSelector {
		writeError(w, http.StatusBadRequest, camera.ErrMacCameraSelection.Error())
		return time.Time{}, false
	}
	if r.Header.Get("Authorization") != "" {
		if !s.requireOwnerAccess(w, r) {
			return time.Time{}, false
		}
		tokenHash, err := adminTokenHashFromRequest(r)
		if err == nil {
			if token, ok := s.store.FindAdminTokenByHash(tokenHash); ok && time.Now().Before(token.ExpiresAt) {
				return token.ExpiresAt, true
			}
		}
		writeError(w, http.StatusUnauthorized, "Sesi admin sudah berakhir.")
		return time.Time{}, false
	}
	if !validSlug(body.SessionID, 128) {
		writeError(w, http.StatusUnauthorized, "Sesi booth aktif diperlukan untuk membuka kamera.")
		return time.Time{}, false
	}
	session, found := s.store.FindSession(body.SessionID)
	if !found || session.CustomerTokenHash == "" || !time.Now().Before(session.ExpiresAt) ||
		(session.Status != "paid" && session.Status != "success") || requireCustomerSession(r, session) != nil {
		writeError(w, http.StatusUnauthorized, "Sesi booth tidak valid atau sudah berakhir.")
		return time.Time{}, false
	}
	return session.ExpiresAt, true
}

func (s *Server) captureLocalMacPhoto(w http.ResponseWriter, r *http.Request, body dslrCaptureRequest) {
	if _, ok := s.requireLocalMacCameraClient(w, r, body); !ok {
		return
	}

	image, err := s.cameraProvider.Capture(r.Context(), body.Port)
	if trace, ok := w.(*macCameraTrace); ok {
		trace.stage, trace.outcome = camera.MacDiagnostic(err)
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	if len(image) == 0 || http.DetectContentType(image) != "image/jpeg" {
		if trace, ok := w.(*macCameraTrace); ok {
			trace.stage, trace.outcome = "jpeg_validation", "failed"
		}
		writeError(w, http.StatusServiceUnavailable, camera.ErrMacCameraTransfer.Error())
		return
	}
	// Keep the freshly captured photo in the requesting local browser only.
	// In this mode nothing goes into /files, persistent storage, or Supabase.
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, response{Data: map[string]string{
		"url": "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(image),
	}})
}

// detectDSLRCameras and captureDSLR know nothing about the Canon EDSDK bridge
// HTTP contract — that's all behind s.cameraProvider (see internal/camera).
// Only the storage decision
// (Supabase vs local /files/tether) stays here, since it's shared by every
// provider.

func (s *Server) detectDSLRCameras(ctx context.Context) ([]dslrCamera, error) {
	infos, err := s.cameraProvider.List(ctx)
	if err != nil {
		return nil, err
	}
	cameras := make([]dslrCamera, 0, len(infos))
	for _, info := range infos {
		cameras = append(cameras, dslrCamera{Model: info.Model, Port: info.Port})
	}
	return cameras, nil
}

func (s *Server) captureDSLR(ctx context.Context, port string) (string, error) {
	if strings.ContainsAny(port, "\r\n") {
		return "", errors.New("DSLR camera ID is invalid")
	}

	content, err := s.cameraProvider.Capture(ctx, port)
	if err != nil {
		return "", err
	}
	if len(content) == 0 {
		return "", errors.New("Kamera tidak mengembalikan foto")
	}

	dir := filepath.Join(s.cfg.StorageDir, "tether")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", fmt.Errorf("prepare tether storage: %w", err)
	}
	cleanupTetherFiles(dir, time.Now().Add(-24*time.Hour))
	name := fmt.Sprintf("dslr-%d.jpg", time.Now().UnixNano())

	if s.hasSupabaseStorage() {
		key := filepath.ToSlash(filepath.Join("tether", name))
		publicURL, err := s.uploadSupabaseObject(key, "image/jpeg", content)
		if err != nil {
			return "", err
		}
		return publicURL, nil
	}

	filePath := filepath.Join(dir, name)
	if err := os.WriteFile(filePath, content, 0644); err != nil {
		return "", fmt.Errorf("save DSLR capture: %w", err)
	}
	return strings.TrimRight(s.cfg.PublicBaseURL, "/") + "/files/tether/" + name, nil
}

func cleanupTetherFiles(dir string, before time.Time) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasPrefix(entry.Name(), "dslr-") {
			continue
		}
		info, err := entry.Info()
		if err == nil && info.ModTime().Before(before) {
			_ = os.Remove(filepath.Join(dir, entry.Name()))
		}
	}
}
