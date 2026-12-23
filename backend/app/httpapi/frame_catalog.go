package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"urbanmenphoto/backend/app/store"
)

func readFrameCatalogBody(w http.ResponseWriter, r *http.Request, dst any) bool {
	body := http.MaxBytesReader(w, r.Body, 512<<10)
	defer body.Close()
	decoder := json.NewDecoder(body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dst); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid frame catalog data.")
		return false
	}
	if err := decoder.Decode(new(json.RawMessage)); err != io.EOF {
		writeError(w, http.StatusBadRequest, "Invalid frame catalog data.")
		return false
	}
	return true
}

func (s *Server) handleAdminFrameMetadata(w http.ResponseWriter, r *http.Request) {
	noStoreBooth(w)
	admin, err := s.requireAdmin(r)
	if err != nil {
		writeError(w, http.StatusUnauthorized, err.Error())
		return
	}
	if admin.Role != "owner" {
		writeError(w, http.StatusForbidden, "Owner admin role is required.")
		return
	}
	id := strings.TrimPrefix(r.URL.Path, "/api/admin/frames/")
	if id == "" || strings.Contains(id, "/") {
		writeError(w, http.StatusNotFound, "Frame not found.")
		return
	}
	var body struct {
		Name   *string `json:"name"`
		Active *bool   `json:"active"`
	}
	if !readFrameCatalogBody(w, r, &body) {
		return
	}
	if body.Name == nil && body.Active == nil {
		writeError(w, http.StatusBadRequest, "Send a frame name or its active status.")
		return
	}
	if body.Name != nil {
		name := strings.TrimSpace(*body.Name)
		if name == "" || utf8.RuneCountInString(name) > 100 || strings.ContainsFunc(name, unicode.IsControl) {
			writeError(w, http.StatusBadRequest, "Frame name must contain 1–100 visible characters.")
			return
		}
		body.Name = &name
	}
	frame, err := s.store.PatchFrameMetadata(r.Context(), id, body.Name, body.Active)
	if errors.Is(err, os.ErrNotExist) {
		writeError(w, http.StatusNotFound, "Frame not found.")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Frame changes could not be saved.")
		return
	}
	metadata := map[string]any{}
	if body.Name != nil {
		metadata["name"] = frame.Name
	}
	if body.Active != nil {
		metadata["active"] = frame.Active
	}
	s.auditWithMetadata(r, &admin.ID, "admin.frame.metadata.update", frame.ID, true, metadata)
	writeJSON(w, http.StatusOK, response{Data: frame})
}

func (s *Server) handleAdminFrameOrder(w http.ResponseWriter, r *http.Request) {
	noStoreBooth(w)
	admin, err := s.requireAdmin(r)
	if err != nil {
		writeError(w, http.StatusUnauthorized, err.Error())
		return
	}
	if admin.Role != "owner" {
		writeError(w, http.StatusForbidden, "Owner admin role is required.")
		return
	}
	if r.Method != http.MethodPut {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
		return
	}
	var body struct {
		FrameIDs         []string `json:"frameIds"`
		ExpectedFrameIDs []string `json:"expectedFrameIds"`
	}
	if !readFrameCatalogBody(w, r, &body) {
		return
	}
	if body.FrameIDs == nil || body.ExpectedFrameIDs == nil {
		writeError(w, http.StatusBadRequest, "Both complete frame orders are required.")
		return
	}
	frames, err := s.store.SaveFrameOrder(r.Context(), body.ExpectedFrameIDs, body.FrameIDs)
	switch {
	case errors.Is(err, store.ErrFrameCatalogChanged):
		writeError(w, http.StatusConflict, "Daftar bingkai berubah. Muat ulang sebelum menyimpan urutan.")
		return
	case errors.Is(err, store.ErrInvalidFrameOrder):
		writeError(w, http.StatusBadRequest, "Include each frame exactly once.")
		return
	case err != nil:
		writeError(w, http.StatusInternalServerError, "Frame order could not be saved.")
		return
	}
	if !slices.Equal(body.ExpectedFrameIDs, body.FrameIDs) {
		s.auditWithMetadata(r, &admin.ID, "admin.frame.order.update", "photo-frame-catalog", true,
			map[string]any{"frameCount": len(frames)})
	}
	writeJSON(w, http.StatusOK, response{Data: frames})
}
