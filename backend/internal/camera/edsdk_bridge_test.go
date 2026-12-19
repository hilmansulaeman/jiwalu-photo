package camera

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

type testRoundTripper func(*http.Request) (*http.Response, error)

func (fn testRoundTripper) RoundTrip(r *http.Request) (*http.Response, error) {
	return fn(r)
}

func TestEdsdkPassesRawPort(t *testing.T) {
	const rawPort = " device/Camera#1? slot=2 "
	p := NewEdsdkBridgeProvider("http://bridge.invalid")
	calls := 0
	p.client.Transport = testRoundTripper(func(req *http.Request) (*http.Response, error) {
		calls++
		var body string
		switch calls {
		case 1:
			if req.Method != http.MethodPost || req.URL.EscapedPath() != "/api/cameras/"+url.PathEscape(rawPort)+"/capture" {
				t.Fatalf("unexpected bridge request: %s %s", req.Method, req.URL.EscapedPath())
			}
			body = `{"success":true,"url":"http://bridge.invalid/fake.jpg"}`
		case 2:
			if req.Method != http.MethodGet || req.URL.Path != "/fake.jpg" {
				t.Fatalf("unexpected fixture request: %s %s", req.Method, req.URL.Path)
			}
			body = "mock-photo"
		default:
			t.Fatalf("unexpected bridge calls: %d", calls)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	got, err := p.Capture(context.Background(), rawPort)
	if err != nil || string(got) != "mock-photo" || calls != 2 {
		t.Fatalf("capture fixture: got %q, error %v, calls %d", got, err, calls)
	}
}
