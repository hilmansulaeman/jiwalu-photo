package httpapi

import (
	"encoding/json"
	"net/http"
)

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	if r.URL.Query().Get("boothContext") == "1" {
		s.handleBoothContext(w, r)
		return
	}
	projectId := r.URL.Query().Get("projectId")
	if projectId != "" {
		p, found := s.store.GetProject(projectId)
		if !found {
			writeError(w, http.StatusNotFound, "Project not found.")
			return
		}
		writeJSON(w, http.StatusOK, response{Data: p.Settings})
		return
	}

	settings := s.store.GetDeviceSettings()
	writeJSON(w, http.StatusOK, response{Data: settings})
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	var newSettings map[string]any
	if err := json.NewDecoder(r.Body).Decode(&newSettings); err != nil || newSettings == nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON body")
		return
	}

	projectId := r.URL.Query().Get("projectId")
	if projectId != "" {
		// A legacy Device Setup browser cannot overwrite a project chosen by an Owner.
		if s.cfg.DataDir != "" {
			s.boothProjectLock.Lock()
			defer s.boothProjectLock.Unlock()
			state, err := s.readBoothBinding()
			if err != nil {
				writeError(w, http.StatusServiceUnavailable, "Booth project state is unavailable.")
				return
			}
			if state.Revision > 0 && !s.requireOwnerAccess(w, r) {
				return
			}
		}

		p, found := s.store.GetProject(projectId)
		if !found {
			writeError(w, http.StatusNotFound, "Project not found.")
			return
		}
		p.Settings = newSettings
		if err := s.store.UpdateProject(p); err != nil {
			writeError(w, http.StatusInternalServerError, "Failed to save project settings.")
			return
		}
		writeJSON(w, http.StatusOK, response{Data: newSettings})
		return
	}

	if err := s.store.UpdateDeviceSettings(newSettings); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save settings: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, response{Data: newSettings})
}

func (s *Server) handleSettings(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.handleGetSettings(w, r)
	case http.MethodPost:
		s.handleUpdateSettings(w, r)
	default:
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
	}
}
