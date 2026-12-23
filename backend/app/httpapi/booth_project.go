package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"

	"urbanmenphoto/backend/app/models"
)

// Each Jiwalu backend installation runs one booth. Keep its explicitly chosen
// project separate from both editable settings documents and project records.
const boothProjectVersion = 1
const boothBindingFile = "booth-project.json"
const maxBoothRevision uint64 = 1<<53 - 1

type boothProjectBinding struct {
	Revision  uint64  `json:"revision"`
	ProjectID *string `json:"projectId"`
}

type boothProjectSummary struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type boothProjectView struct {
	Version    int                  `json:"boothProjectVersion"`
	Configured bool                 `json:"configured"`
	Revision   uint64               `json:"revision"`
	Project    *boothProjectSummary `json:"project"`
}

func (s *Server) readBoothBinding() (boothProjectBinding, error) {
	if s.cfg.DataDir == "" {
		return boothProjectBinding{}, errors.New("booth project storage is not configured")
	}
	name := filepath.Join(s.cfg.DataDir, boothBindingFile)
	f, err := os.Open(name)
	if errors.Is(err, os.ErrNotExist) {
		return boothProjectBinding{}, nil // Existing installations are not silently switched.
	}
	if err != nil {
		return boothProjectBinding{}, err
	}
	defer f.Close()
	var saved boothProjectBinding
	data, err := io.ReadAll(io.LimitReader(f, 4097))
	if err != nil {
		return saved, err
	}
	if len(data) > 4096 || json.Unmarshal(data, &saved) != nil || saved.Revision == 0 || saved.Revision > maxBoothRevision ||
		(saved.ProjectID != nil && !validSlug(*saved.ProjectID, 128)) {
		return boothProjectBinding{}, errors.New("invalid booth project record")
	}
	return saved, nil
}

func (s *Server) writeBoothBinding(b boothProjectBinding) error {
	dir := s.cfg.DataDir
	if dir == "" {
		return errors.New("booth project storage is not configured")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".booth-project-*") // Private file 0600 on the same filesystem.
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err := json.NewEncoder(f).Encode(b); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(dir, boothBindingFile))
}

func boothBindingView(b boothProjectBinding, p *models.Project) boothProjectView {
	view := boothProjectView{Version: boothProjectVersion, Configured: b.Revision > 0, Revision: b.Revision}
	if p != nil {
		view.Project = &boothProjectSummary{ID: p.ID, Name: p.Name}
	}
	return view
}

func (s *Server) currentBoothProject(b boothProjectBinding) (*models.Project, error) {
	if b.ProjectID == nil {
		return nil, nil
	}
	project, ok := s.store.GetProject(*b.ProjectID)
	if !ok {
		return nil, errors.New("active booth project no longer exists")
	}
	return &project, nil
}

func noStoreBooth(w http.ResponseWriter) { w.Header().Set("Cache-Control", "no-store") }

func (s *Server) handleAdminBoothProject(w http.ResponseWriter, r *http.Request) {
	noStoreBooth(w)
	if r.Method != http.MethodGet && r.Method != http.MethodPut {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
		return
	}
	actor, authErr := s.requireAdmin(r)
	if authErr != nil {
		writeError(w, http.StatusUnauthorized, "Unauthorized.")
		return
	}
	if r.Method == http.MethodPut && actor.Role != "owner" {
		writeError(w, http.StatusForbidden, "Owner admin role is required.")
		return
	}
	s.boothProjectLock.Lock()
	defer s.boothProjectLock.Unlock()
	existing, err := s.readBoothBinding()
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "Booth project state is unavailable.")
		return
	}
	if r.Method == http.MethodGet {
		current, err := s.currentBoothProject(existing)
		if err != nil {
			writeError(w, http.StatusServiceUnavailable, "The active project could not be read.")
			return
		}
		writeJSON(w, http.StatusOK, response{Data: boothBindingView(existing, current)})
		return
	}

	input := struct {
		ProjectID        json.RawMessage `json:"projectId"`
		ExpectedRevision *uint64         `json:"expectedRevision"`
	}{}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	decoder.DisallowUnknownFields()
	var trailing any
	if decoder.Decode(&input) != nil || decoder.Decode(&trailing) != io.EOF ||
		input.ExpectedRevision == nil || input.ProjectID == nil {
		writeError(w, http.StatusBadRequest, "Confirm a project or explicit global scope with the current revision.")
		return
	}
	var requested *string
	if err := json.Unmarshal(input.ProjectID, &requested); err != nil ||
		(requested != nil && !validSlug(*requested, 128)) {
		writeError(w, http.StatusBadRequest, "Project ID is invalid.")
		return
	}
	if *input.ExpectedRevision != existing.Revision {
		writeError(w, http.StatusConflict, "Booth project changed. Reload before confirming again.")
		return
	}
	next := boothProjectBinding{ProjectID: requested, Revision: existing.Revision}
	project, err := s.currentBoothProject(next)
	if err != nil {
		writeError(w, http.StatusNotFound, "Project not found.")
		return
	}
	same := existing.Revision > 0 && ((existing.ProjectID == nil && requested == nil) ||
		(existing.ProjectID != nil && requested != nil && *existing.ProjectID == *requested))
	if !same {
		if next.Revision >= maxBoothRevision {
			writeError(w, http.StatusServiceUnavailable, "Booth project state cannot be saved.")
			return
		}
		next.Revision++
		if err := s.writeBoothBinding(next); err != nil {
			writeError(w, http.StatusServiceUnavailable, "Booth project state could not be saved.")
			return
		}
	}
	writeJSON(w, http.StatusOK, response{Data: boothBindingView(next, project)})
}

// Never include PIN, credentials, event/operator metadata, or endpoint URLs.
func boothCustomerSettings(base map[string]any, project *models.Project) map[string]any {
	out := make(map[string]any)
	top := []string{"cameraProfiles", "cameraDeviceId", "cameraDeviceLabel", "defaultCamera", "mirrorCamera", "cameraTimer", "sessionTimer"}
	apply := func(settings map[string]any) {
		for _, key := range top {
			if val, ok := settings[key]; ok {
				out[key] = val
			}
		}
	}
	apply(base)
	if project != nil {
		// A project that explicitly picks a camera must not inherit an ID
		// or label that could act as another device's recovery source.
		_, profiles := project.Settings["cameraProfiles"]
		_, id := project.Settings["cameraDeviceId"]
		_, label := project.Settings["cameraDeviceLabel"]
		if profiles || id || label {
			for _, field := range []string{"cameraProfiles", "cameraDeviceId", "cameraDeviceLabel", "defaultCamera", "mirrorCamera"} {
				delete(out, field)
			}
		}

		apply(project.Settings)
	}
	for _, key := range []string{"cameraDeviceId", "cameraDeviceLabel", "defaultCamera"} {
		if val, exists := out[key]; exists {
			if _, ok := val.(string); !ok {
				delete(out, key)
			}
		}
	}
	if val, exists := out["mirrorCamera"]; exists {
		if _, ok := val.(bool); !ok {
			delete(out, "mirrorCamera")
		}
	}
	for _, key := range []string{"cameraTimer", "sessionTimer"} {
		switch out[key].(type) {
		case string, float64, float32, int, int64, json.Number:
		default:
			delete(out, key)
		}
	}
	if val, exists := out["cameraProfiles"]; exists {
		// JSONStore, PostgreSQL and old project files store JSON arrays as []any.
		profiles, _ := val.([]any)
		clean := make([]any, 0, 2)
		for _, row := range profiles {
			if len(clean) == 2 {
				break
			}
			p, ok := row.(map[string]any)
			if !ok {
				continue
			}
			next := make(map[string]any)
			for _, key := range []string{"id", "name", "deviceId", "deviceLabel", "captureMode", "tetherPort", "facingMode"} {
				if val, ok := p[key].(string); ok {
					next[key] = val
				}
			}
			for _, key := range []string{"useBrowserDefault", "mirror", "enabled"} {
				if val, ok := p[key].(bool); ok {
					next[key] = val
				}
			}
			clean = append(clean, next)
		}
		out["cameraProfiles"] = clean
	}
	return out
}

func (s *Server) handlePublicBoothProjectStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
		return
	}
	s.writeBoothContext(w, r, true, false)
}

func (s *Server) handleBoothContext(w http.ResponseWriter, r *http.Request) {
	s.writeBoothContext(w, r, false, r.URL.Query().Get("cameraOnly") != "1")
}

func (s *Server) writeBoothContext(w http.ResponseWriter, r *http.Request, summary, includeFrames bool) {
	noStoreBooth(w)
	s.boothProjectLock.Lock()
	defer s.boothProjectLock.Unlock()
	b, err := s.readBoothBinding()
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "Booth project context is unavailable.")
		return
	}
	project, err := s.currentBoothProject(b)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "The active project could not be read.")
		return
	}
	view := boothBindingView(b, project)
	if summary || (!view.Configured && !includeFrames) {
		writeJSON(w, http.StatusOK, response{Data: view})
		return
	}
	var frames []models.Frame
	if includeFrames {
		frames, err = s.publishedPhotoFrames(r.Context())
		if err != nil {
			writeError(w, http.StatusServiceUnavailable, "Frame catalog could not be read.")
			return
		}
	}
	var settings map[string]any
	if view.Configured {
		settings = boothCustomerSettings(s.store.GetDeviceSettings(), project)
	}
	writeJSON(w, http.StatusOK, response{Data: struct {
		boothProjectView
		Settings           map[string]any `json:"settings,omitempty"`
		Frames             []models.Frame `json:"frames"`
		FrameChoiceVersion int            `json:"frameChoiceVersion,omitempty"`
	}{view, settings, frames, 1}})
}
