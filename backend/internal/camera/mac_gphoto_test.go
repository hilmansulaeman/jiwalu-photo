package camera

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"sync/atomic"
	"testing"
	"time"
)

func fixtureJPEG(path string) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	if err := jpeg.Encode(f, image.NewRGBA(image.Rect(0, 0, 32, 24)), nil); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

func TestMacGPhotoSingleCameraUsesFixedArgumentsAndCleansPrivateFiles(t *testing.T) {
	var invocations [][]string
	var workspace string
	provider := newMacGPhotoProvider(func(_ context.Context, dir string, args ...string) ([]byte, error) {
		invocations = append(invocations, args)
		workspace = dir
		if len(args) == 1 {
			return []byte("Model     Port\nCanon EOS 1200D      usb:001,063\n"), nil
		}
		return nil, fixtureJPEG(filepath.Join(dir, "capture.jpg"))
	})
	list, err := provider.List(context.Background())
	if err != nil || len(list) != 1 || list[0].Port != MacGPhotoSelector || list[0].Model != gphotoModel {
		t.Fatalf("unexpected stable device result: %+v, %v", list, err)
	}
	if _, err := os.Stat(workspace); !os.IsNotExist(err) {
		t.Fatal("detection workspace remains on disk")
	}
	img, err := provider.Capture(context.Background(), MacGPhotoSelector)
	expected := [][]string{
		{"--auto-detect"}, {"--auto-detect"},
		{"--keep", "--filename", "capture.jpg", "--capture-image-and-download"},
	}
	if err != nil || len(img) == 0 || !reflect.DeepEqual(invocations, expected) {
		t.Fatalf("unexpected capture command/result: %v %v", invocations, err)
	}
	if _, err := os.Stat(workspace); !os.IsNotExist(err) {
		t.Fatal("capture workspace remains on disk")
	}
}

func TestMacGPhotoRejectsUnpluggedAndAmbiguousWithoutShutter(t *testing.T) {
	cases := []struct {
		name   string
		output string
		want   error
	}{
		{"unplugged", "Model    Port\n", ErrMacCameraMissing},
		{"different model", "Canon EOS R50    usb:001,003\n", ErrMacCameraMissing},
		{"multiple matching", "Canon EOS 1200D  usb:001,002\nCanon EOS 1200D  usb:001,003\n", ErrMacCameraAmbiguous},
		{"different additional camera", "Canon EOS 1200D  usb:001,002\nCanon EOS R50  usb:003,003\n", ErrMacCameraAmbiguous},
		{"USB selector malformed", "Canon EOS 1200D    usb:dummy\n", ErrMacCameraMissing},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			provider := newMacGPhotoProvider(func(_ context.Context, _ string, args ...string) ([]byte, error) {
				calls++
				if !reflect.DeepEqual(args, []string{"--auto-detect"}) {
					t.Fatalf("attempted shutter: %v", args)
				}
				return []byte(tc.output), nil
			})
			if _, err := provider.Capture(context.Background(), "usb:001,002"); !errors.Is(err, ErrMacCameraSelection) {
				t.Fatal("arbitrary physical route was accepted")
			}
			if _, err := provider.Capture(context.Background(), MacGPhotoSelector); !errors.Is(err, tc.want) || calls != 1 {
				t.Fatalf("unexpected capture eligibility: %v, calls %d", err, calls)
			}
		})
	}
}

func TestMacGPhotoBusyDoesNotQueueOrRetryShutter(t *testing.T) {
	entered, release := make(chan struct{}), make(chan struct{})
	count := 0
	provider := newMacGPhotoProvider(func(_ context.Context, _ string, args ...string) ([]byte, error) {
		if len(args) == 1 {
			return []byte("Canon EOS 1200D  usb:001,027\n"), nil
		}
		count++
		close(entered)
		<-release
		return nil, ErrCameraBusy
	})
	didFinish := make(chan error)
	go func() {
		_, err := provider.Capture(context.Background(), MacGPhotoSelector)
		didFinish <- err
	}()
	<-entered
	_, concurrentErr := provider.Capture(context.Background(), MacGPhotoSelector)
	close(release)
	firstErr := <-didFinish
	if !errors.Is(concurrentErr, ErrMacCameraInFlight) || !errors.Is(firstErr, ErrCameraBusy) || count != 1 {
		t.Fatalf("unexpected busy behavior: %v %v shutter calls=%d", concurrentErr, firstErr, count)
	}
}

func TestMacGPhotoRejectsIncompleteAndNonJPEG(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "capture.jpg")
	if err := fixtureJPEG(path); err != nil {
		t.Fatal(err)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Run("no end marker", func(t *testing.T) {
		if err := os.WriteFile(path, contents[:len(contents)-2], 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readGPhotoJPEG(path); !errors.Is(err, ErrMacCameraTransfer) {
			t.Fatal("incomplete camera transfer accepted")
		}
	})
	t.Run("other file", func(t *testing.T) {
		if err := os.WriteFile(path, []byte("not a picture"), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readGPhotoJPEG(path); !errors.Is(err, ErrMacCameraTransfer) {
			t.Fatal("non-JPEG transfer accepted")
		}
	})
}

func TestMacGPhotoCaptureWaitsOnlyForInventoryWithoutQueuingSecondShutter(t *testing.T) {
	t.Run("one authorized request can follow a read", func(t *testing.T) {
		testMacInventoryThenCapture(t, false)
	})
	t.Run("aborted request never fires after the read", func(t *testing.T) {
		testMacInventoryThenCapture(t, true)
	})
}

func testMacInventoryThenCapture(t *testing.T, abort bool) {
	var probes, shots atomic.Int32
	entered, release := make(chan struct{}), make(chan struct{})
	env, stop := context.WithTimeout(context.Background(), 2*time.Second)
	defer stop()
	provider := newMacGPhotoProvider(func(ctx context.Context, dir string, args ...string) ([]byte, error) {
		if len(args) == 1 {
			if probes.Add(1) == 1 {
				close(entered)
				<-release
			}
			return []byte("Canon EOS 1200D  usb:001,027\n"), nil
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		shots.Add(1)
		return nil, fixtureJPEG(filepath.Join(dir, "capture.jpg"))
	})
	listed := make(chan error, 2)
	list := func() {
		devices, err := provider.List(env)
		if err == nil && len(devices) != 1 {
			err = errors.New("single fixture camera not listed")
		}
		listed <- err
	}
	go list()
	select {
	case <-entered:
	case <-env.Done():
		t.Fatal("fixture inventory never started")
	}
	// A concurrent list joins the already active read, verified below.
	// The join occurs synchronously until the caller reaches its select.
	listCtx, cancelList := context.WithCancel(env)
	go func() {
		_, err := provider.List(listCtx)
		listed <- err
	}()
	time.Sleep(time.Millisecond)
	cancelList()
	if err := <-listed; !errors.Is(err, context.Canceled) {
		t.Fatalf("a canceled caller must not cancel shared discovery: %v", err)
	}
	ctx, cancel := context.WithCancel(env)
	defer cancel()
	captured := make(chan error, 1)
	go func() {
		_, err := provider.Capture(ctx, MacGPhotoSelector)
		captured <- err
	}()
	for {
		provider.mu.Lock()
		reserved := provider.shooting
		provider.mu.Unlock()
		if reserved {
			break
		}
		if env.Err() != nil {
			t.Fatal("explicit shutter never reserved its spot")
		}
		runtime.Gosched()
	}
	if _, err := provider.Capture(env, MacGPhotoSelector); !errors.Is(err, ErrMacCameraInFlight) {
		t.Fatalf("another shutter was not rejected immediately: %v", err)
	}
	if _, err := provider.List(env); !errors.Is(err, ErrMacCameraInFlight) {
		t.Fatalf("new discovery did not yield to the reserved capture: %v", err)
	}
	if shots.Load() != 0 {
		t.Fatal("shutter overlapped inventory")
	}
	if abort {
		cancel()
		if err := <-captured; !errors.Is(err, context.Canceled) {
			t.Fatalf("canceled capture: %v", err)
		}
	}
	close(release)
	if err := <-listed; err != nil {
		t.Fatal(err)
	}
	if abort {
		if shots.Load() != 0 || probes.Load() != 1 {
			t.Fatalf("aborted shot reran inventory or capture: %d %d", probes.Load(), shots.Load())
		}
		return
	}
	if err := <-captured; err != nil || probes.Load() != 2 || shots.Load() != 1 {
		t.Fatalf("expected shared inventory then one re-check and shutter: %v, %d probes, %d shutters", err, probes.Load(), shots.Load())
	}
}

func TestMacGPhotoSeparatesBodyBusyUSBClaimAndTransfer(t *testing.T) {
	for _, tc := range []struct{ raw, category string }{
		{"*** Error (-110: Camera is busy) ***", "camera_body_busy"},
		{"PTP Device Busy", "camera_body_busy"},
		{"*** Error (-53: Could not claim the USB device) ***", "usb_claim_failed"},
		{"Could not lock the device", "usb_claim_failed"},
		{"Failed to download Canon file at /private/path", "failed"},
	} {
		stage, category := MacDiagnostic(macStageError{"capture_or_download", classifyMacGPhotoFailure(tc.raw)})
		if stage != "capture_or_download" || category != tc.category {
			t.Errorf("wrong safe classification: %s/%s, want %s", stage, category, tc.category)
		}
	}
}

func TestMacPreviewProcessFixedNonShutterCommand(t *testing.T) {
	dir := t.TempDir()
	cmd := newInstalledGPhotoStreamCommand(context.Background(), dir)
	if !reflect.DeepEqual(cmd.Args, []string{gphotoBinary, "--quiet", "--stdout", "--capture-movie=600s"}) ||
		cmd.Dir != dir || cmd.Cancel == nil || cmd.WaitDelay <= 0 {
		t.Fatalf("Unexpected sensor preview launch, not executed: %v", cmd.Args)
	}
}

func TestMacPreviewParserBoundsExactJPEGPayloadIncludingEmbeddedMarkers(t *testing.T) {
	var out bytes.Buffer
	if err := jpeg.Encode(&out, image.NewRGBA(image.Rect(0, 0, 24, 20)), nil); err != nil {
		t.Fatal(err)
	}
	raw := out.Bytes()
	// An APP segment containing thumbnail-looking SOI/EOI is not the end of this frame.
	withAPP := append(append(append([]byte{}, raw[:2]...), 0xff, 0xe1, 0, 10, 0xff, 0xd8, 42, 0xff, 0xd9, 2, 3, 4), raw[2:]...)
	reader := bufio.NewReader(bytes.NewReader(append(append([]byte{}, withAPP...), raw...)))
	frame, err := readPreviewJPEG(reader, nil)
	if err != nil || !bytes.Equal(frame, withAPP) || !validGPhotoJPEG(frame, 4_000_000) {
		t.Fatalf("APP frame: %v", err)
	}
	frame, err = readPreviewJPEG(reader, frame[:0])
	if err != nil || !bytes.Equal(frame, raw) {
		t.Fatalf("next frame: %v", err)
	}
	if _, err := readPreviewJPEG(reader, frame[:0]); !errors.Is(err, io.EOF) {
		t.Fatalf("clean EOF: %v", err)
	}
	for _, bad := range [][]byte{raw[:len(raw)-3], {0xff, 0xd8, 0xff, 0xe1, 0, 1},
		append([]byte{0xff, 0xd8, 0xff, 0xda, 0, 2}, make([]byte, maxMacPreviewJPEG)...)} {
		frame, err := readPreviewJPEG(bufio.NewReader(bytes.NewReader(bad)), nil)
		if !errors.Is(err, ErrMacPreviewInvalid) || len(frame) > maxMacPreviewJPEG {
			t.Fatalf("invalid frame %d accepted: %v", len(frame), err)
		}
	}
}

func TestMacPreviewDoesNotQueueStillUntilStreamStopped(t *testing.T) {
	entered, leave := make(chan struct{}), make(chan struct{})
	var shots atomic.Int32
	p := newMacGPhotoProvider(func(_ context.Context, dir string, args ...string) ([]byte, error) {
		if len(args) == 1 {
			return []byte("Canon EOS 1200D  usb:001,027\n"), nil
		}
		shots.Add(1)
		return nil, fixtureJPEG(filepath.Join(dir, "capture.jpg"))
	})
	p.stream = func(ctx context.Context, _ string, send func([]byte) error) error {
		close(entered)
		<-ctx.Done()
		<-leave // simulates cooperative child cleanup after HTTP cancellation
		return ctx.Err()
	}
	env, stop := context.WithTimeout(context.Background(), 2*time.Second)
	defer stop()
	viewCtx, cancel := context.WithCancel(env)
	defer cancel()
	view := make(chan error, 1)
	go func() { view <- p.StreamPreview(viewCtx, func([]byte) error { return nil }) }()
	select {
	case <-entered:
	case <-env.Done():
		t.Fatal("mock stream did not start")
	}
	if _, err := p.Capture(env, MacGPhotoSelector); !errors.Is(err, ErrMacPreviewActive) {
		t.Fatalf("active stream should refuse not queue: %v", err)
	}
	if err := p.StreamPreview(env, func([]byte) error { return nil }); !errors.Is(err, ErrMacPreviewActive) {
		t.Fatalf("second stream accepted: %v", err)
	}
	if shots.Load() != 0 {
		t.Fatal("preview made a still")
	}
	cancel()
	shot := make(chan error, 1)
	go func() { _, err := p.Capture(env, MacGPhotoSelector); shot <- err }()
	for {
		p.mu.Lock()
		reserved := p.shooting
		p.mu.Unlock()
		if reserved {
			break
		}
		if env.Err() != nil {
			t.Fatal("photo could not reserve while stopped stream closed")
		}
		runtime.Gosched()
	}
	if _, err := p.Capture(env, MacGPhotoSelector); !errors.Is(err, ErrMacCameraInFlight) {
		t.Fatalf("duplicate requested shutter accepted: %v", err)
	}
	if shots.Load() != 0 {
		t.Fatal("shot overlapped teardown")
	}
	close(leave)
	if err := <-view; !errors.Is(err, context.Canceled) {
		t.Fatalf("live close: %v", err)
	}
	if err := <-shot; err != nil || shots.Load() != 1 {
		t.Fatalf("exactly one explicit post-stop shot required: %v %d", err, shots.Load())
	}
}
