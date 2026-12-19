package camera

import (
	"bytes"
	"context"
	"errors"
	"image/jpeg"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

const (
	MacGPhotoSelector = "gphoto2:canon-eos-1200d"
	gphotoModel       = "Canon EOS 1200D"
	gphotoBinary      = "/opt/homebrew/bin/gphoto2"
	maxGPhotoJPEG     = 16 << 20
	maxMacPreviewJPEG = 2 << 20
)

var (
	ErrCameraBusy         = errors.New("Bodi Canon melaporkan sedang sibuk. Tunggu lampu aktivitas kartu berhenti, pastikan mode foto dan bukan Live View atau playback, lalu coba manual jika siap.")
	ErrMacCameraClaim     = errors.New("Akses USB Canon gagal dibuka. Tutup aplikasi kamera lain jika sedang terbuka, lalu coba manual.")
	ErrMacCameraInFlight  = errors.New("Satu permintaan foto masih berjalan. Tidak ada jepretan tambahan yang dijadwalkan.")
	ErrMacCameraInventory = errors.New("Pengecekan USB belum selesai. Belum ada perintah jepret; coba manual setelah pengecekan selesai.")
	ErrMacPreviewActive   = errors.New("Satu frame USB masih berjalan. Tutup live preview di tab lain sebelum memulai lagi.")
	ErrMacPreviewInvalid  = errors.New("Canon tidak mengirim frame JPEG live preview yang valid. Cek mode foto dan layar kamera sebelum mencoba lagi.")
	ErrMacCameraTimeout   = errors.New("Komunikasi kamera melebihi waktu tunggu. Cek hasil di kamera sebelum mencoba lagi.")
	ErrMacCameraMissing   = errors.New("Canon EOS 1200D belum terdeteksi lewat USB.")
	ErrMacCameraAmbiguous = errors.New("Ada lebih dari satu perangkat gPhoto. Sambungkan hanya Canon EOS 1200D yang akan dipakai.")
	ErrMacCameraSelection = errors.New("Pilih ulang Canon EOS 1200D USB di Device Setup.")
	ErrMacCameraTransfer  = errors.New("Pengambilan atau transfer foto Canon gagal; jangan ulangi otomatis. Cek kamera dan gunakan mode JPEG.")
	detectedCamera        = regexp.MustCompile(`^\s*(.*?)\s+([a-zA-Z][a-zA-Z0-9]*:[^[:space:]]*)\s*$`)
	detectedUSB           = regexp.MustCompile(`^usb:[0-9]{1,3},[0-9]{1,3}$`)
)

type gphotoRunner func(ctx context.Context, workspace string, args ...string) ([]byte, error)

type macInventory struct {
	done  chan struct{}
	found bool
	err   error
}

type MacGPhotoProvider struct {
	run       gphotoRunner
	stream    gphotoStreamRunner
	focus     gphotoFocusRunner
	mu        sync.Mutex
	inventory *macInventory
	preview   *macPreviewSession
	shooting  bool
	focusing  bool
}

func NewMacGPhotoProvider() *MacGPhotoProvider {
	p := newMacGPhotoProvider(runInstalledGPhoto)
	p.stream = runInstalledGPhotoStream
	p.focus = runInstalledGPhotoFocus
	return p
}

func newMacGPhotoProvider(run gphotoRunner) *MacGPhotoProvider {
	return &MacGPhotoProvider{run: run}
}

func inMacWorkspace(ctx context.Context, action func(context.Context, string) error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	dir, err := os.MkdirTemp("", "jiwalu-gphoto-")
	if err != nil {
		return errors.New("Tidak bisa menyiapkan penyimpanan sementara kamera.")
	}
	defer os.RemoveAll(dir)
	return action(ctx, dir)
}

func (p *MacGPhotoProvider) detect(ctx context.Context, dir string) (bool, error) {
	probeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	text, err := p.run(probeCtx, dir, "--auto-detect")
	if err != nil {
		return false, err
	}

	choices := 0
	matched := false
	for _, line := range strings.Split(string(text), "\n") {
		fields := detectedCamera.FindStringSubmatch(line)
		if len(fields) != 3 {
			continue
		}
		choices++
		if strings.TrimSpace(fields[1]) == gphotoModel && detectedUSB.MatchString(fields[2]) {
			matched = true
		}
	}
	if matched && choices != 1 {
		return false, ErrMacCameraAmbiguous
	}
	return matched, nil
}

func (p *MacGPhotoProvider) List(ctx context.Context) ([]Info, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	p.mu.Lock()
	if p.focusing {
		p.mu.Unlock()
		return nil, ErrMacFocusInFlight
	}
	if p.shooting {
		p.mu.Unlock()
		return nil, ErrMacCameraInFlight
	}
	if p.preview != nil {
		p.mu.Unlock()
		return nil, ErrMacPreviewActive
	}
	probe := p.inventory
	if probe == nil {
		probe = &macInventory{done: make(chan struct{})}
		p.inventory = probe
		// One bounded read-only probe serves all concurrent callers. A
		// closed tab does not cancel the result for the other live callers.
		go func() {
			probeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			probe.err = inMacWorkspace(probeCtx, func(ctx context.Context, dir string) error {
				var err error
				probe.found, err = p.detect(ctx, dir)
				return err
			})
			p.mu.Lock()
			p.inventory = nil
			close(probe.done)
			p.mu.Unlock()
		}()
	}
	p.mu.Unlock()

	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-probe.done:
		if probe.err != nil {
			return nil, macStageError{"detect", probe.err}
		}
		if probe.found {
			return []Info{{Model: gphotoModel, Port: MacGPhotoSelector}}, nil
		}
		return []Info{}, nil
	}
}

func (p *MacGPhotoProvider) Capture(ctx context.Context, selector string) ([]byte, error) {
	if selector != MacGPhotoSelector {
		return nil, ErrMacCameraSelection
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	p.mu.Lock()
	if p.focusing {
		p.mu.Unlock()
		return nil, ErrMacFocusInFlight
	}
	if p.shooting {
		p.mu.Unlock()
		return nil, ErrMacCameraInFlight
	}
	if p.preview != nil && p.preview.ctx.Err() == nil {
		p.mu.Unlock()
		return nil, ErrMacPreviewActive // do not queue behind a live stream in any tab
	}
	p.shooting = true // reserve before waiting; never defer a second shutter
	var pending <-chan struct{}
	if p.inventory != nil {
		pending = p.inventory.done
	} else if p.preview != nil {
		pending = p.preview.done // only a canceled stream's bounded cleanup
	}
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.shooting = false
		p.mu.Unlock()
	}()
	if pending != nil {
		wait := time.NewTimer(6 * time.Second)
		defer wait.Stop()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-wait.C:
			return nil, ErrMacCameraInventory
		case <-pending:
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 35*time.Second)
	defer cancel()

	var image []byte
	err := inMacWorkspace(ctx, func(ctx context.Context, dir string) error {
		found, err := p.detect(ctx, dir)
		if err != nil {
			return macStageError{"detect", err}
		}
		if !found {
			return macStageError{"detect", ErrMacCameraMissing}
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		// This Darwin build rejects its own numeric USB path (-5). After
		// confirming one and only one PTP camera, use its automatic selection.
		// Do not retry the shutter, and keep the camera's SD card copy.
		_, err = p.run(ctx, dir, "--keep", "--filename", "capture.jpg", "--capture-image-and-download")
		if err != nil {
			return macStageError{"capture_or_download", err}
		}
		image, err = readGPhotoJPEG(filepath.Join(dir, "capture.jpg"))
		if err != nil {
			return macStageError{"jpeg_validation", err}
		}
		return nil
	})
	return image, err
}

type macStageError struct {
	stage string
	err   error
}

func (e macStageError) Error() string { return e.err.Error() }
func (e macStageError) Unwrap() error { return e.err }

// MacDiagnostic returns low-cardinality diagnostics only, never the camera or
// user data that a command or a request might contain.
func MacDiagnostic(err error) (stage, result string) {
	stage = "gate"
	var e macStageError
	if errors.As(err, &e) {
		stage = e.stage
	}
	switch {
	case err == nil:
		return "done", "ok"
	case errors.Is(err, ErrMacCameraInFlight):
		return stage, "photo_in_progress"
	case errors.Is(err, ErrMacFocusInFlight):
		return stage, "focus_in_progress"
	case errors.Is(err, ErrMacFocusUnsupported):
		return stage, "focus_unsupported"
	case errors.Is(err, ErrMacFocusFailed):
		return stage, "focus_command_failed"
	case errors.Is(err, ErrMacCameraInventory):
		return stage, "usb_wait_timeout"
	case errors.Is(err, ErrMacPreviewActive):
		return stage, "preview_in_progress"
	case errors.Is(err, ErrMacPreviewInvalid):
		return stage, "preview_invalid_jpeg"
	case errors.Is(err, ErrCameraBusy):
		return stage, "camera_body_busy"
	case errors.Is(err, ErrMacCameraClaim):
		return stage, "usb_claim_failed"
	case errors.Is(err, ErrMacCameraMissing):
		return stage, "not_detected"
	case errors.Is(err, ErrMacCameraAmbiguous):
		return stage, "ambiguous_usb"
	case errors.Is(err, ErrMacCameraSelection):
		return stage, "invalid_selection"
	case errors.Is(err, ErrMacCameraTimeout), errors.Is(err, context.DeadlineExceeded):
		return stage, "communication_timeout"
	case errors.Is(err, context.Canceled):
		return stage, "request_canceled"
	default:
		return stage, "failed"
	}
}

func (p *MacGPhotoProvider) LiveViewFrame(context.Context) ([]byte, string, error) {
	return nil, "", ErrLiveViewUnsupported
}

func readGPhotoJPEG(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 4 || info.Size() > maxGPhotoJPEG {
		return nil, ErrMacCameraTransfer
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, ErrMacCameraTransfer
	}
	defer file.Close()
	img, err := io.ReadAll(io.LimitReader(file, maxGPhotoJPEG+1))
	if err != nil || len(img) > maxGPhotoJPEG {
		return nil, ErrMacCameraTransfer
	}
	if !validGPhotoJPEG(img, 40_000_000) {
		return nil, ErrMacCameraTransfer
	}
	return img, nil
}

func validGPhotoJPEG(img []byte, maxPixels int64) bool {
	// A valid header alone also matches some interrupted transfers.
	end := bytes.LastIndex(img, []byte{0xff, 0xd9})
	if end < 2 || len(img)-end > 66 || len(bytes.Trim(img[end+2:], "\x00\xff")) != 0 {
		return false
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(img))
	return err == nil && cfg.Width > 0 && cfg.Height > 0 && int64(cfg.Width)*int64(cfg.Height) <= maxPixels
}

type limitedGPhotoLog struct {
	bytes.Buffer
	limit int
}

func (b *limitedGPhotoLog) Write(data []byte) (int, error) {
	if space := b.limit - b.Len(); space > 0 {
		_, _ = b.Buffer.Write(data[:min(len(data), space)])
	}
	return len(data), nil
}

func runInstalledGPhoto(ctx context.Context, dir string, args ...string) ([]byte, error) {
	if runtime.GOOS != "darwin" {
		return nil, errors.New("Mode gPhoto USB ini hanya tersedia di Mac.")
	}
	if _, err := os.Stat(gphotoBinary); err != nil {
		return nil, errors.New("gPhoto2 Homebrew belum tersedia di Mac booth ini.")
	}
	stdout, stderr := limitedGPhotoLog{limit: 32 << 10}, limitedGPhotoLog{limit: 32 << 10}
	cmd := exec.CommandContext(ctx, gphotoBinary, args...)
	setGPhotoEnvironment(cmd, dir)
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	cmd.WaitDelay = time.Second
	if err := cmd.Run(); err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, ErrMacCameraTimeout
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, classifyMacGPhotoFailure(stdout.String() + "\n" + stderr.String())
	}
	return stdout.Bytes(), nil
}

func setGPhotoEnvironment(cmd *exec.Cmd, dir string) {
	cmd.Dir = dir
	// An empty per-session HOME prevents inherited settings, hooks, or
	// user-supplied library paths for both stills and live frames.
	cmd.Env = []string{"PATH=/opt/homebrew/bin:/usr/bin:/bin", "HOME=" + dir, "TMPDIR=" + dir, "LC_ALL=C"}
}

func classifyMacGPhotoFailure(output string) error {
	message := strings.ToLower(output)
	if strings.Contains(message, "(-53:") || strings.Contains(message, "could not claim") ||
		strings.Contains(message, "could not lock") {
		return ErrMacCameraClaim
	}
	if strings.Contains(message, "(-110:") || strings.Contains(message, "camera is busy") || strings.Contains(message, "ptp device busy") {
		return ErrCameraBusy
	}
	return ErrMacCameraTransfer
}
