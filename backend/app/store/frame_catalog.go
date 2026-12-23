package store

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"slices"
	"time"

	"urbanmenphoto/backend/app/models"
)

var (
	ErrFrameCatalogChanged = errors.New("frame catalog changed")
	ErrInvalidFrameOrder   = errors.New("frame order must contain each frame exactly once")
)

// frameOrder applies only a complete permutation of the current authoritative
// order. Filtering active rows is a publication decision, not a write rule.
func frameOrder(current []models.Frame, expectedIDs, requestedIDs []string) ([]models.Frame, error) {
	byID := make(map[string]models.Frame, len(current))
	currentIDs := make([]string, 0, len(current))
	for _, frame := range current {
		currentIDs = append(currentIDs, frame.ID)
		byID[frame.ID] = frame
	}
	if !slices.Equal(currentIDs, expectedIDs) {
		return nil, ErrFrameCatalogChanged
	}
	if len(requestedIDs) != len(current) {
		return nil, ErrInvalidFrameOrder
	}
	ordered := make([]models.Frame, 0, len(current))
	for _, id := range requestedIDs {
		frame, ok := byID[id]
		if !ok {
			return nil, ErrInvalidFrameOrder
		}
		ordered = append(ordered, frame)
		delete(byID, id)
	}
	return ordered, nil
}

func (s *JSONStore) ReadFrameCatalog(ctx context.Context) ([]models.Frame, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return s.ListFrames(), nil
}

func (s *JSONStore) PatchFrameMetadata(ctx context.Context, id string, name *string, active *bool) (models.Frame, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return models.Frame{}, err
	}
	for i, frame := range s.data.Frames {
		if frame.ID != id {
			continue
		}
		next := frame
		if name != nil {
			next.Name = *name
		}
		if active != nil {
			next.Active = *active
		}
		if next == frame {
			return frame, nil
		}
		next.UpdatedAt = time.Now()
		s.data.Frames[i] = next
		if err := s.persist(); err != nil {
			s.data.Frames[i] = frame
			return models.Frame{}, err
		}
		return next, nil
	}
	return models.Frame{}, os.ErrNotExist
}

func (s *JSONStore) SaveFrameOrder(ctx context.Context, expectedIDs, requestedIDs []string) ([]models.Frame, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	ordered, err := frameOrder(s.data.Frames, expectedIDs, requestedIDs)
	if err != nil || slices.Equal(expectedIDs, requestedIDs) {
		return ordered, err
	}
	previous := s.data.Frames
	s.data.Frames = ordered
	if err := s.persist(); err != nil {
		s.data.Frames = previous
		return nil, err
	}
	return slices.Clone(ordered), nil
}

const frameCatalogColumns = `
	id, name, category, layout_count, image_url, COALESCE(slot_json::text, ''),
	COALESCE(template_type, 'strip'), COALESCE(paper_size, 'strip-2x6'),
	COALESCE(orientation, 'portrait'), COALESCE(print_mode, 'auto'),
	COALESCE(print_copies, 2), active, created_at, updated_at`

type frameCatalogQueryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

type frameCatalogScanner interface{ Scan(...any) error }

func scanCatalogFrame(row frameCatalogScanner) (models.Frame, error) {
	var frame models.Frame
	err := row.Scan(
		&frame.ID, &frame.Name, &frame.Category, &frame.LayoutCount, &frame.ImageURL, &frame.SlotJSON,
		&frame.TemplateType, &frame.PaperSize, &frame.Orientation, &frame.PrintMode, &frame.PrintCopies,
		&frame.Active, &frame.CreatedAt, &frame.UpdatedAt,
	)
	return frame, err
}

func readPostgresFrameCatalog(ctx context.Context, q frameCatalogQueryer) ([]models.Frame, error) {
	rows, err := q.QueryContext(ctx, "SELECT "+frameCatalogColumns+`
		FROM frames ORDER BY display_order ASC NULLS FIRST, created_at DESC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	frames := []models.Frame{}
	for rows.Next() {
		frame, err := scanCatalogFrame(rows)
		if err != nil {
			return nil, err
		}
		frames = append(frames, frame)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return frames, nil
}

func (s *PostgresStore) ReadFrameCatalog(ctx context.Context) ([]models.Frame, error) {
	return readPostgresFrameCatalog(ctx, s.db)
}

func (s *PostgresStore) PatchFrameMetadata(ctx context.Context, id string, name *string, active *bool) (models.Frame, error) {
	frame, err := scanCatalogFrame(s.db.QueryRowContext(ctx, `
		UPDATE frames SET name=COALESCE($2,name), active=COALESCE($3,active),
			updated_at=CASE WHEN name IS DISTINCT FROM COALESCE($2,name)
				OR active IS DISTINCT FROM COALESCE($3,active) THEN now() ELSE updated_at END
		WHERE id=$1 RETURNING `+frameCatalogColumns, id, name, active))
	if errors.Is(err, sql.ErrNoRows) {
		err = os.ErrNotExist
	}
	return frame, err
}

func (s *PostgresStore) SaveFrameOrder(ctx context.Context, expectedIDs, requestedIDs []string) ([]models.Frame, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// Serialize the catalog check/writes with other reorder operations,
	// metadata edits and creates/deletes, including the existing API paths.
	// Reads may continue and see the last committed catalog.
	if _, err = tx.ExecContext(ctx, "LOCK TABLE frames IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return nil, err
	}
	current, err := readPostgresFrameCatalog(ctx, tx)
	if err != nil {
		return nil, err
	}
	ordered, err := frameOrder(current, expectedIDs, requestedIDs)
	if err != nil {
		return nil, err
	}
	if !slices.Equal(expectedIDs, requestedIDs) {
		stmt, err := tx.PrepareContext(ctx, "UPDATE frames SET display_order = $1 WHERE id = $2")
		if err != nil {
			return nil, err
		}
		defer stmt.Close()
		for index, frame := range ordered {
			if _, err := stmt.ExecContext(ctx, index+1, frame.ID); err != nil {
				return nil, err
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return ordered, nil
}
