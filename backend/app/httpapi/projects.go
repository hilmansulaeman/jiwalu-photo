package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"urbanmenphoto/backend/app/models"
)

func (s *Server) handleAdminProjects(w http.ResponseWriter, r *http.Request) {
	actor, err := s.requireAdmin(r)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}

	if r.Method == http.MethodGet {
		projects := s.store.ListProjects()
		writeJSON(w, http.StatusOK, response{Data: projects})
		return
	}

	if r.Method == http.MethodPost {
		if actor.Role != "owner" {
			writeError(w, http.StatusForbidden, "Owner admin role is required.")
			return
		}
		var p models.Project
		if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
			writeError(w, http.StatusBadRequest, "Invalid request body")
			return
		}

		p.Name = strings.TrimSpace(p.Name)
		if p.Name == "" {
			writeError(w, http.StatusBadRequest, "Project name is required.")
			return
		}
		if p.ID == "" {
			p.ID = newID()
		}
		p.CreatedAt = time.Now()
		p.UpdatedAt = p.CreatedAt
		if p.Settings == nil {
			p.Settings = make(map[string]any)
		}

		if err := s.store.CreateProject(p); err != nil {
			writeError(w, http.StatusInternalServerError, "Failed to create project.")
			return
		}

		writeJSON(w, http.StatusOK, response{Data: p})
		return
	}

	writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
}

func (s *Server) handleAdminProjectByID(w http.ResponseWriter, r *http.Request) {
	actor, err := s.requireAdmin(r)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}

	if (r.Method == http.MethodPatch || r.Method == http.MethodPut || r.Method == http.MethodDelete) && actor.Role != "owner" {
		writeError(w, http.StatusForbidden, "Owner admin role is required.")
		return
	}

	id := strings.TrimPrefix(r.URL.Path, "/api/admin/projects/")
	if id == "" {
		writeError(w, http.StatusBadRequest, "Project ID is required")
		return
	}

	if r.Method == http.MethodGet {
		p, found := s.store.GetProject(id)
		if !found {
			writeError(w, http.StatusNotFound, "Project not found")
			return
		}
		writeJSON(w, http.StatusOK, response{Data: p})
		return
	}

	if r.Method == http.MethodPatch || r.Method == http.MethodPut {
		var updates struct {
			Name     *string        `json:"name"`
			Cover    *string        `json:"coverImage"`
			Settings map[string]any `json:"settings"`
		}
		if err := json.NewDecoder(r.Body).Decode(&updates); err != nil {
			writeError(w, http.StatusBadRequest, "Invalid request body")
			return
		}

		p, found := s.store.GetProject(id)
		if !found {
			writeError(w, http.StatusNotFound, "Project not found")
			return
		}

		if updates.Name != nil {
			p.Name = strings.TrimSpace(*updates.Name)
			if p.Name == "" {
				writeError(w, http.StatusBadRequest, "Project name is required.")
				return
			}
		}
		if updates.Cover != nil {
			p.Cover = *updates.Cover
		}
		if updates.Settings != nil {
			p.Settings = updates.Settings
		}

		p.UpdatedAt = time.Now()
		if err := s.store.UpdateProject(p); err != nil {
			writeError(w, http.StatusInternalServerError, "Failed to update project.")
			return
		}

		writeJSON(w, http.StatusOK, response{Data: p})
		return
	}

	if r.Method == http.MethodDelete {
		s.boothProjectLock.Lock()
		defer s.boothProjectLock.Unlock()
		if s.cfg.DataDir != "" {
			current, err := s.readBoothBinding()
			if err != nil {
				writeError(w, http.StatusServiceUnavailable, "Booth project state is unavailable.")
				return
			}
			if current.ProjectID != nil && *current.ProjectID == id {
				writeError(w, http.StatusConflict, "Choose a different booth project before deleting the active project.")
				return
			}
		}
		if err := s.store.DeleteProject(id); err != nil {
			if errors.Is(err, os.ErrNotExist) {
				writeError(w, http.StatusNotFound, "Project not found.")
			} else {
				writeError(w, http.StatusInternalServerError, "Failed to delete project.")
			}
			return
		}
		writeJSON(w, http.StatusOK, response{Data: map[string]bool{"success": true}})
		return
	}

	writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
}

func (s *Server) handlePublicProjects(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	projects := s.store.ListProjects()
	type publicProject struct {
		ID    string `json:"id"`
		Name  string `json:"name"`
		Cover string `json:"coverImage,omitempty"`
	}
	options := make([]publicProject, 0, len(projects))
	for _, project := range projects {
		options = append(options, publicProject{ID: project.ID, Name: project.Name, Cover: project.Cover})
	}
	writeJSON(w, http.StatusOK, response{Data: options})
}
