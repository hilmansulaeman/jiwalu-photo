package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"urbanmenphoto/backend/app/models"
	"urbanmenphoto/backend/app/store"
)

type ledgerVoucher struct {
	State string `json:"state"`
	ID    string `json:"id,omitempty"`
	Code  string `json:"code,omitempty"`
}

type ledgerPayment struct {
	models.PaymentLedgerRecord
	Voucher ledgerVoucher         `json:"voucher"`
	Frame   *models.CapturedFrame `json:"frame,omitempty"`
}

func ledgerRow(record models.PaymentLedgerRecord, owner bool) ledgerPayment {
	row := ledgerPayment{PaymentLedgerRecord: record, Voucher: ledgerVoucher{State: "unrecorded"}}
	if record.VoucherID != nil && validSlug(*record.VoucherID, 128) {
		row.Voucher = ledgerVoucher{State: "used", ID: *record.VoucherID}
	}
	if record.VoucherSnapshot != nil {
		if *record.VoucherSnapshot == "" {
			row.Voucher = ledgerVoucher{State: "none"}
		} else if validVoucherCode(*record.VoucherSnapshot) {
			row.Voucher.State = "used"
			if owner {
				row.Voucher.Code = *record.VoucherSnapshot
			}
		}
	}
	frame := record.SelectedFrame
	if validSlug(frame.ID, 128) {
		// A later inconsistent legacy finalization must not relabel the frame
		// recorded at capture, or combine its name with a different frame ID.
		if record.SessionStatus == "finalized" && record.SessionFrameID != "" && record.SessionFrameID != frame.ID {
			frame.Name = ""
		}
		row.Frame = &frame
	} else if validSlug(record.SessionFrameID, 128) {
		row.Frame = &models.CapturedFrame{ID: record.SessionFrameID}
	}
	return row
}

func (s *Server) writeAdminPaymentLedger(w http.ResponseWriter, r *http.Request, admin models.AdminUser) {
	records, err := s.store.ListAdminPaymentRecords(r.Context())
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "Payment records are not available.")
		return
	}
	params := r.URL.Query()
	query := strings.ToLower(strings.TrimSpace(params.Get("q")))
	status := strings.ToLower(strings.TrimSpace(params.Get("status")))
	provider := strings.ToLower(strings.TrimSpace(params.Get("provider")))
	items := make([]ledgerPayment, 0, len(records))
	for _, record := range records {
		if status != "" && strings.ToLower(record.Status) != status {
			continue
		}
		if provider != "" && strings.ToLower(record.Provider) != provider {
			continue
		}
		if query != "" && !strings.Contains(strings.ToLower(record.ID+" "+record.SessionID+" "+record.Provider+" "+record.Status), query) {
			continue
		}
		items = append(items, ledgerRow(record, admin.Role == "owner"))
	}
	page, pageSize := parsePagination(r)
	start, end, totalPages := len(items), len(items), 0
	if len(items) > 0 {
		totalPages = (len(items) + pageSize - 1) / pageSize
		if page <= totalPages {
			start, end, _ = pageBounds(len(items), page, pageSize)
		}
	}
	writeJSON(w, http.StatusOK, response{Data: models.PaginatedResponse{
		Items: items[start:end], Total: len(items), Page: page, PageSize: pageSize, TotalPages: totalPages,
	}})
}

type businessPaymentEvent struct {
	ID           string    `json:"id"`
	PaymentID    string    `json:"paymentId"`
	SessionID    string    `json:"sessionId"`
	Event        string    `json:"event"`
	Provider     string    `json:"provider"`
	Amount       int64     `json:"amount"`
	Currency     string    `json:"currency"`
	StatusBefore *string   `json:"statusBefore"`
	StatusAfter  string    `json:"statusAfter"`
	CreatedAt    time.Time `json:"createdAt"`
}

func writeBusinessPaymentEvents(w http.ResponseWriter, logs []models.PaymentLog) {
	rows := make([]businessPaymentEvent, 0, len(logs))
	for _, log := range logs {
		rows = append(rows, businessPaymentEvent{
			ID: log.ID, PaymentID: log.PaymentID, SessionID: log.SessionID, Event: log.Event,
			Provider: log.Provider, Amount: log.Amount, Currency: log.Currency, StatusBefore: log.StatusBefore,
			StatusAfter: log.StatusAfter, CreatedAt: log.CreatedAt,
		})
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, response{Data: rows})
}

func (s *Server) recordCapturedFrame(w http.ResponseWriter, r *http.Request, id string) {
	if !validSlug(id, 128) {
		writeError(w, http.StatusNotFound, "Session not found.")
		return
	}
	// This is a small metadata checkpoint, never a placement or media upload.
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	var body struct {
		FrameID   string `json:"frameId"`
		FrameName string `json:"frameName"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&body); err != nil || decoder.Decode(&struct{}{}) != io.EOF ||
		!strings.HasPrefix(body.FrameID, "custom_") || !validSlug(body.FrameID, 128) ||
		!validSlug(strings.TrimPrefix(body.FrameID, "custom_"), 121) || len(body.FrameName) > 160 {
		writeError(w, http.StatusBadRequest, "Invalid captured frame reference.")
		return
	}
	mutex := s.qrFinalizeLock(id)
	mutex.Lock()
	defer mutex.Unlock()
	session, ok := s.store.FindSession(id)
	if !ok || session.ID != id {
		writeError(w, http.StatusNotFound, "Session not found.")
		return
	}
	if session.CustomerTokenHash == "" || requireCustomerSession(r, session) != nil {
		writeError(w, http.StatusUnauthorized, "Customer session token is required.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	now := time.Now()
	if !now.Before(session.ExpiresAt) || session.Status == "expired" {
		writeError(w, http.StatusGone, "Session has expired.")
		return
	}
	previous, exists, err := s.store.CapturedFrameBySession(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "Frame record could not be read.")
		return
	}
	if exists {
		if previous.ID != body.FrameID {
			writeError(w, http.StatusConflict, "The captured frame has already been recorded.")
			return
		}
		writeJSON(w, http.StatusOK, response{Data: previous})
		return
	}
	if session.Status != "paid" {
		writeError(w, http.StatusConflict, "An active paid session is required.")
		return
	}
	frames, err := s.store.ReadFrameCatalog(r.Context())
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "Frame catalog could not be read.")
		return
	}
	var selection models.CapturedFrame
	for _, frame := range frames {
		if "custom_"+frame.ID != body.FrameID {
			continue
		}
		selection.ID = body.FrameID
		// Allow a frozen session to finish if the frame was deactivated, but
		// never replace its frozen name with a newly edited catalog label.
		if body.FrameName == frame.Name && strings.TrimSpace(frame.Name) != "" {
			selection.Name = frame.Name
		}
		break
	}
	if selection.ID == "" {
		writeError(w, http.StatusNotFound, "Frame reference is unavailable.")
		return
	}
	recorded, err := s.store.RecordCapturedFrame(r.Context(), id, now, selection)
	if errors.Is(err, store.ErrCapturedFrameConflict) {
		writeError(w, http.StatusConflict, "The captured frame could not be recorded for this session.")
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "Frame record could not be saved.")
		return
	}
	writeJSON(w, http.StatusOK, response{Data: recorded})
}
