package models

import "time"

// CapturedFrame is a write-time snapshot, not an inference from today's catalog.
type CapturedFrame struct {
	ID   string `json:"id"`
	Name string `json:"name,omitempty"`
}

// PaymentLedgerRecord excludes provider credentials, contact, media and event payloads.
// Snapshot fields are internal until the API has applied the caller's access.
type PaymentLedgerRecord struct {
	ID             string    `json:"id"`
	SessionID      string    `json:"sessionId"`
	Provider       string    `json:"provider"`
	Amount         int64     `json:"amount"`
	Currency       string    `json:"currency"`
	Status         string    `json:"status"`
	OriginalAmount int64     `json:"originalAmount"`
	DiscountAmount int64     `json:"discountAmount"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`

	VoucherID       *string       `json:"-"`
	VoucherSnapshot *string       `json:"-"`
	SessionStatus   string        `json:"-"`
	SessionFrameID  string        `json:"-"`
	SelectedFrame   CapturedFrame `json:"-"`
}
