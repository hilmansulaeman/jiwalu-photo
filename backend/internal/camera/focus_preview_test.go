package camera

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"reflect"
	"runtime"
	"sync/atomic"
	"testing"
	"time"
)

func TestMacFocusCommandOnlyViewfinderDoAfSensorPreviewInOrder(t *testing.T) {
	dir := t.TempDir()
	cmd := newInstalledGPhotoFocusCommand(context.Background(), dir)
	want := []string{gphotoBinary, "--quiet", "--stdout", "--set-config-value", "viewfinder=1",
		"--set-config-value", "autofocusdrive=1", "--capture-movie=2s"}
	if !reflect.DeepEqual(cmd.Args, want) || cmd.Dir != dir || cmd.Cancel == nil || cmd.WaitDelay <= 0 {
		t.Fatalf("unexpected autofocus command (not executed): %v", cmd.Args)
	}
}

func focusJPEGFixture(t *testing.T, width int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, width, 20)), nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestMacFocusReturnsLastNewPreviewAndRejectsAnyFailedBurst(t *testing.T) {
	first, second := focusJPEGFixture(t, 18), focusJPEGFixture(t, 24)
	staged := append(append([]byte{}, first...), second...)
	got, err := lastFocusJPEG(bytes.NewReader(staged))
	if err != nil || !bytes.Equal(got, second) {
		t.Fatalf("didn't return the most recent complete sensor JPEG: %v", err)
	}
	staged = staged[:len(staged)-4]
	if got, err := lastFocusJPEG(bytes.NewReader(staged)); err == nil || got != nil {
		t.Fatal("focus failure fell back to an older frame")
	}
	for _, tc := range []struct {
		text    string
		process error
		want    error
	}{
		{"", nil, nil},
		{"Movie capture error... Exiting.", nil, ErrMacFocusFailed},
		{"Canon EOS auto-focus failed", nil, ErrMacFocusFailed},
		{"not supported on this camera", nil, ErrMacFocusUnsupported},
		{"(-110: Camera is busy)", nil, ErrCameraBusy},
		{"(-53: Could not claim USB)", nil, ErrMacCameraClaim},
		{"", errors.New("exit code 1"), ErrMacFocusFailed},
	} {
		if err := classifyMacFocusExit(tc.text, tc.process); !errors.Is(err, tc.want) {
			t.Fatalf("focus exit classification: %q → %v; want %v", tc.text, err, tc.want)
		}
	}
}

func TestMacFocusWaitsForExistingStreamReleaseAndNeverQueuesDuplicate(t *testing.T) {
	for _, abort := range []bool{false, true} {
		t.Run(map[bool]string{true: "cancel waiting focus", false: "finish existing preview then one autofocus"}[abort], func(t *testing.T) {
			ready, cleanUp, focused, release := make(chan struct{}), make(chan struct{}), make(chan struct{}), make(chan struct{})
			env, stop := context.WithTimeout(context.Background(), 2*time.Second)
			defer stop()
			var focuses, hardwareShutters atomic.Int32
			p := newMacGPhotoProvider(func(_ context.Context, _ string, args ...string) ([]byte, error) {
				if reflect.DeepEqual(args, []string{"--auto-detect"}) {
					return []byte("Canon EOS 1200D  usb:001,011\n"), nil
				}
				hardwareShutters.Add(1)
				return nil, errors.New("unexpected still command in focus mock")
			})
			p.stream = func(ctx context.Context, _ string, _ func([]byte) error) error {
				close(ready)
				<-ctx.Done()
				<-cleanUp
				return ctx.Err()
			}
			frame := focusJPEGFixture(t, 18)
			p.focus = func(ctx context.Context, _ string) ([]byte, error) {
				focuses.Add(1)
				close(focused)
				select {
				case <-release:
					return frame, nil
				case <-ctx.Done():
					return nil, ctx.Err()
				}
			}
			view, cancelView := context.WithCancel(env)
			defer cancelView()
			viewDone, focusDone := make(chan error, 1), make(chan error, 1)
			go func() { viewDone <- p.StreamPreview(view, func([]byte) error { return nil }) }()
			select {
			case <-ready:
			case <-env.Done():
				t.Fatal("mock preview never started")
			}
			ctx, cancelFocus := context.WithCancel(env)
			defer cancelFocus()
			go func() { _, err := p.FocusPreview(ctx, MacGPhotoSelector); focusDone <- err }()
			for {
				p.mu.Lock()
				held := p.focusing
				p.mu.Unlock()
				if held {
					break
				}
				if env.Err() != nil {
					t.Fatal("focus not reserved")
				}
				runtime.Gosched()
			}
			if _, err := p.FocusPreview(env, MacGPhotoSelector); !errors.Is(err, ErrMacFocusInFlight) {
				t.Fatal(err)
			}
			if _, err := p.Capture(env, MacGPhotoSelector); !errors.Is(err, ErrMacFocusInFlight) {
				t.Fatal(err)
			}
			if count := focuses.Load(); count != 0 {
				t.Fatal("AF overlapped existing preview")
			}
			if abort {
				cancelFocus()
				if err := <-focusDone; !errors.Is(err, context.Canceled) {
					t.Fatal(err)
				}
			}
			cancelView()
			close(cleanUp)
			if err := <-viewDone; !errors.Is(err, context.Canceled) {
				t.Fatal(err)
			}
			if !abort {
				select {
				case <-focused:
				case <-env.Done():
					t.Fatal("explicit autofocus not started")
				}
				close(release)
				if err := <-focusDone; err != nil {
					t.Fatal(err)
				}
			}
			if hardwareShutters.Load() != 0 || (focuses.Load() == 1) == abort {
				t.Fatalf("focus=%d shutters=%d", focuses.Load(), hardwareShutters.Load())
			}
		})
	}
}
