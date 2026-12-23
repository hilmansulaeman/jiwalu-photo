package store

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"time"

	"urbanmenphoto/backend/app/models"
)

var ErrGifArtworkConflict = errors.New("GIF artwork selection changed")

func (s *JSONStore) ReadGifArtwork(ctx context.Context) ([]models.FrameGif, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return s.ListFramesGif(), nil
}

// nil expected is a deliberate empty-collection creation, never an upsert.
func (s *JSONStore) SaveGifArtwork(ctx context.Context, id string, expected *time.Time, art string) (models.FrameGif, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var empty models.FrameGif
	if err := ctx.Err(); err != nil {
		return empty, err
	}
	old := s.data.FramesGif
	now := time.Now().UTC()
	for i, v := range old {
		if v.ID != id {
			continue
		}
		if expected == nil {
			if v.ImageURL == art && v.Name == "Frame GIF" && v.Active && v.SlotJSON == "[]" {
				return v, nil
			}
			return empty, ErrGifArtworkConflict
		}
		if !v.UpdatedAt.Equal(*expected) {
			return empty, ErrGifArtworkConflict
		}
		if v.ImageURL == art {
			return v, nil
		}
		if !now.After(v.UpdatedAt) {
			now = v.UpdatedAt.Add(time.Microsecond)
		}
		next := slices.Clone(old)
		v.ImageURL = art
		v.UpdatedAt = now
		next[i] = v
		s.data.FramesGif = next
		if err := s.persist(); err != nil {
			s.data.FramesGif = old
			return empty, err
		}
		return v, nil
	}
	if expected != nil || len(old) != 0 {
		return empty, ErrGifArtworkConflict
	}
	v := models.FrameGif{ID: id, Name: "Frame GIF", ImageURL: art, SlotJSON: "[]", Active: true, CreatedAt: now, UpdatedAt: now}
	s.data.FramesGif = []models.FrameGif{v}
	if err := s.persist(); err != nil {
		s.data.FramesGif = old
		return empty, err
	}
	return v, nil
}

const gifArtCols = "id, name, image_url, slot_json, active, created_at, updated_at"

func scanGifArt(scanner interface{ Scan(...any) error }) (models.FrameGif, error) {
	var f models.FrameGif
	err := scanner.Scan(&f.ID, &f.Name, &f.ImageURL, &f.SlotJSON, &f.Active, &f.CreatedAt, &f.UpdatedAt)
	return f, err
}
func (s *PostgresStore) ReadGifArtwork(ctx context.Context) ([]models.FrameGif, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+gifArtCols+" FROM frames_gif ORDER BY created_at, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	frames := []models.FrameGif{}
	for rows.Next() {
		f, e := scanGifArt(rows)
		if e != nil {
			return nil, e
		}
		frames = append(frames, f)
	}
	return frames, rows.Err()
}
func (s *PostgresStore) SaveGifArtwork(ctx context.Context, id string, expected *time.Time, art string) (models.FrameGif, error) {
	var f models.FrameGif
	if expected != nil {
		// One version-matched UPDATE: never re-create a deleted row or replace name/slots/status.
		v, err := scanGifArt(s.db.QueryRowContext(ctx, `UPDATE frames_gif SET
    updated_at=CASE WHEN image_url=$2 THEN updated_at ELSE GREATEST(clock_timestamp(),updated_at+interval '1 microsecond') END,
    image_url=$2 WHERE id=$1 AND updated_at=$3 RETURNING `+gifArtCols, id, art, *expected))
		if errors.Is(err, sql.ErrNoRows) {
			err = ErrGifArtworkConflict
		}
		return v, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return f, err
	}
	defer tx.Rollback()
	// Excludes competing inserts/deletes from the pre-existing collection editor as well.
	if _, err = tx.ExecContext(ctx, "LOCK TABLE frames_gif IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return f, err
	}
	var exists bool
	if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM frames_gif)").Scan(&exists); err != nil {
		return f, err
	}
	if exists {
		f, err = scanGifArt(tx.QueryRowContext(ctx, "SELECT "+gifArtCols+" FROM frames_gif WHERE id=$1", id))
		if errors.Is(err, sql.ErrNoRows) || (err == nil && (f.ImageURL != art || f.Name != "Frame GIF" || !f.Active || f.SlotJSON != "[]")) {
			return models.FrameGif{}, ErrGifArtworkConflict
		}
	} else {
		f, err = scanGifArt(tx.QueryRowContext(ctx, `INSERT INTO frames_gif(id,name,image_url,slot_json,active)
   VALUES($1,'Frame GIF',$2,'[]',true) RETURNING `+gifArtCols, id, art))
	}
	if err != nil {
		return models.FrameGif{}, err
	}
	if err = tx.Commit(); err != nil {
		return models.FrameGif{}, err
	}
	return f, nil
}
