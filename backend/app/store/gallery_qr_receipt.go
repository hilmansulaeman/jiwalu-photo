package store

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"regexp"

	"urbanmenphoto/backend/app/models"
)

var galleryReceiptPattern = regexp.MustCompile("^[a-f0-9]{64}$")

func validGalleryReceipt(receipt string) bool { return galleryReceiptPattern.MatchString(receipt) }

// Narrow exact-ID projection: no short-code fallback, contacts, tokens, original photos,
// payment records, other sessions, or unrestricted store DTO in the Admin QR endpoint.
func (s *JSONStore) ReadIssuedGalleryQR(ctx context.Context, id string) (models.Session, string, error) {
	if err := ctx.Err(); err != nil {
		return models.Session{}, "", err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, item := range s.data.Sessions {
		if item.ID == id {
			return models.Session{ID: item.ID, Status: item.Status, CreatedAt: item.CreatedAt, ExpiresAt: item.ExpiresAt, FinalImage: item.FinalImage}, s.data.GalleryQRReceipts[id], nil
		}
	}
	return models.Session{}, "", os.ErrNotExist
}

func (s *PostgresStore) ReadIssuedGalleryQR(ctx context.Context, id string) (models.Session, string, error) {
	var item models.Session
	var key, url, receipt sql.NullString
	err := s.db.QueryRowContext(ctx, `SELECT id, status, created_at, expires_at, final_image_key, final_image_url, gallery_qr_receipt_sha256
 FROM sessions WHERE id=$1`, id).Scan(&item.ID, &item.Status, &item.CreatedAt, &item.ExpiresAt, &key, &url, &receipt)
	if errors.Is(err, sql.ErrNoRows) {
		err = os.ErrNotExist
	}
	if err != nil {
		return models.Session{}, "", err
	}
	if key.Valid && url.Valid {
		item.FinalImage = &models.StoredImage{Key: key.String, URL: url.String}
	}
	return item, receipt.String, nil
}
