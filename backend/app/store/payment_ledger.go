package store

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"urbanmenphoto/backend/app/models"
)

var ErrCapturedFrameConflict = errors.New("the paid session cannot accept this captured frame")

func (s *JSONStore) ListAdminPaymentRecords(ctx context.Context) ([]models.PaymentLedgerRecord, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// Match the stored payment's exact session ID. Never resolve a short code,
	// hydrate gallery media, or return any records besides the payment ledger.
	sessions := make(map[string]models.Session, len(s.data.Sessions))
	for _, session := range s.data.Sessions {
		sessions[session.ID] = session
	}
	rows := make([]models.PaymentLedgerRecord, 0, len(s.data.Payments))
	for _, payment := range s.data.Payments {
		session := sessions[payment.SessionID]
		row := models.PaymentLedgerRecord{
			ID: payment.ID, SessionID: payment.SessionID, Provider: payment.Provider, Amount: payment.Amount,
			Currency: payment.Currency, Status: payment.Status, OriginalAmount: payment.OriginalAmount,
			DiscountAmount: payment.DiscountAmount, CreatedAt: payment.CreatedAt, UpdatedAt: payment.UpdatedAt,
			VoucherID: payment.VoucherID, SessionStatus: session.Status, SelectedFrame: s.data.CapturedFrames[session.ID],
		}
		if session.FrameID != nil {
			row.SessionFrameID = *session.FrameID
		}
		if saved, ok := s.data.PaymentVoucherSnapshots[payment.ID]; ok {
			row.VoucherSnapshot = &saved
		}
		rows = append(rows, row)
	}
	return rows, nil
}

func (s *JSONStore) RecordCapturedFrame(ctx context.Context, sessionID string, now time.Time, frame models.CapturedFrame) (models.CapturedFrame, error) {
	if err := ctx.Err(); err != nil {
		return models.CapturedFrame{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, session := range s.data.Sessions {
		if session.ID != sessionID {
			continue
		}
		if saved, ok := s.data.CapturedFrames[sessionID]; ok {
			if saved.ID != frame.ID {
				return models.CapturedFrame{}, ErrCapturedFrameConflict
			}
			return saved, nil
		}
		if session.Status != "paid" || !now.Before(session.ExpiresAt) || session.CustomerTokenHash == "" {
			break
		}
		if s.data.CapturedFrames == nil {
			s.data.CapturedFrames = map[string]models.CapturedFrame{}
		}
		s.data.CapturedFrames[sessionID] = frame
		if err := s.persist(); err != nil {
			delete(s.data.CapturedFrames, sessionID)
			return models.CapturedFrame{}, err
		}
		return frame, nil
	}
	return models.CapturedFrame{}, ErrCapturedFrameConflict
}

func (s *PostgresStore) ListAdminPaymentRecords(ctx context.Context) ([]models.PaymentLedgerRecord, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT p.id, p.session_id, p.provider, p.amount, p.currency, p.status,
		       p.original_amount, p.discount_amount, p.created_at, p.updated_at,
		       p.voucher_id, p.voucher_snapshot_code, COALESCE(s.status,''), COALESCE(s.frame_id,''),
		       COALESCE(f.frame_id,''), COALESCE(f.frame_name,'')
		FROM payments p
		LEFT JOIN sessions s ON s.id=p.session_id
		LEFT JOIN session_captured_frames f ON f.session_id=s.id
		ORDER BY p.created_at DESC
		LIMIT 500
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	output := []models.PaymentLedgerRecord{}
	for rows.Next() {
		var row models.PaymentLedgerRecord
		var voucherID, snapshot sql.NullString
		if err := rows.Scan(&row.ID, &row.SessionID, &row.Provider, &row.Amount, &row.Currency, &row.Status,
			&row.OriginalAmount, &row.DiscountAmount, &row.CreatedAt, &row.UpdatedAt, &voucherID, &snapshot,
			&row.SessionStatus, &row.SessionFrameID, &row.SelectedFrame.ID, &row.SelectedFrame.Name); err != nil {
			return nil, err
		}
		row.VoucherID = nullableStringPtr(voucherID)
		row.VoucherSnapshot = nullableStringPtr(snapshot)
		output = append(output, row)
	}
	return output, rows.Err()
}

func (s *PostgresStore) RecordCapturedFrame(ctx context.Context, sessionID string, now time.Time, frame models.CapturedFrame) (models.CapturedFrame, error) {
	// The single statement checks the exact session and writes no session/media
	// fields. A concurrent selection cannot change a prior committed snapshot.
	result, err := s.db.ExecContext(ctx, `
		INSERT INTO session_captured_frames (session_id,frame_id,frame_name)
		SELECT id,$2,$3 FROM sessions
		WHERE id=$1 AND status='paid' AND expires_at>$4 AND COALESCE(customer_token_hash,'') <> ''
		ON CONFLICT (session_id) DO NOTHING
	`, sessionID, frame.ID, frame.Name, now)
	if err != nil {
		return models.CapturedFrame{}, err
	}
	if count, err := result.RowsAffected(); err != nil {
		return models.CapturedFrame{}, err
	} else if count == 1 {
		return frame, nil
	}
	var saved models.CapturedFrame
	err = s.db.QueryRowContext(ctx, "SELECT frame_id,frame_name FROM session_captured_frames WHERE session_id=$1", sessionID).Scan(&saved.ID, &saved.Name)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && saved.ID != frame.ID) {
		return models.CapturedFrame{}, ErrCapturedFrameConflict
	}
	return saved, err
}

func (s *JSONStore) CapturedFrameBySession(ctx context.Context, id string) (models.CapturedFrame, bool, error) {
	if err := ctx.Err(); err != nil {
		return models.CapturedFrame{}, false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	frame, ok := s.data.CapturedFrames[id]
	return frame, ok, nil
}

func (s *PostgresStore) CapturedFrameBySession(ctx context.Context, id string) (models.CapturedFrame, bool, error) {
	var frame models.CapturedFrame
	err := s.db.QueryRowContext(ctx, "SELECT frame_id,frame_name FROM session_captured_frames WHERE session_id=$1", id).Scan(&frame.ID, &frame.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return models.CapturedFrame{}, false, nil
	}
	return frame, err == nil, err
}
