package camera

import (
	"bufio"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

var (
	ErrMacFocusInFlight    = errors.New("Satu permintaan autofocus masih diproses.")
	ErrMacFocusUnsupported = errors.New("Autofocus USB tidak tersedia. Cek sakelar lensa AF, atau gunakan Foto tanpa AF.")
	ErrMacFocusFailed      = errors.New("Perintah autofocus tidak berhasil atau tidak menghasilkan frame baru. Belum ada foto yang disimpan.")
)

type gphotoFocusRunner func(context.Context, string) ([]byte, error)

type MacPreviewFocuser interface {
	FocusPreview(context.Context, string) ([]byte, error)
}

func (p *MacGPhotoProvider) FocusPreview(ctx context.Context, selector string) ([]byte, error) {
	if selector != MacGPhotoSelector {
		return nil, ErrMacCameraSelection
	}
	if p.focus == nil {
		return nil, ErrMacFocusUnsupported
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	p.mu.Lock()
	if p.focusing || p.shooting {
		err := ErrMacFocusInFlight
		if p.shooting {
			err = ErrMacCameraInFlight
		}
		p.mu.Unlock()
		return nil, err
	}
	// A client stops its owned view first. Bound the wait for that stream
	// to finish its own cooperative USB teardown. Never interrupt or take
	// over a stream (including another tab's preview) from this route.
	p.focusing = true
	var closing <-chan struct{}
	if p.preview != nil {
		closing = p.preview.done
	} else if p.inventory != nil {
		closing = p.inventory.done
	}
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.focusing = false
		p.mu.Unlock()
	}()
	if closing != nil {
		wait := time.NewTimer(4 * time.Second)
		defer wait.Stop()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-wait.C:
			return nil, ErrMacPreviewActive
		case <-closing:
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	var frame []byte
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
		frame, err = p.focus(ctx, dir)
		if err != nil {
			return macStageError{"focus_preview", err}
		}
		if len(frame) > maxMacPreviewJPEG || !validGPhotoJPEG(frame, 4_000_000) {
			return macStageError{"jpeg_validation", ErrMacPreviewInvalid}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return frame, nil
}

func newInstalledGPhotoFocusCommand(ctx context.Context, dir string) *exec.Cmd {
	// gPhoto 2.5.32 runs actions in order, stops on a negative gPhoto result.
	// Exact libgphoto2 2.5.34 Canon viewfinder + DoAf, then bounded stdout
	// sensor previews in the SAME session. No release/trigger/still operation.
	// config.c's AFDrive acknowledges DoAf and checks events, but never
	// exposes a reliable optical lock. A human must approve the fresh frame.
	cmd := exec.CommandContext(ctx, gphotoBinary, "--quiet", "--stdout",
		"--set-config-value", "viewfinder=1",
		"--set-config-value", "autofocusdrive=1",
		"--capture-movie=2s")
	setGPhotoEnvironment(cmd, dir)
	cmd.Cancel = func() error { return cmd.Process.Signal(os.Interrupt) }
	cmd.WaitDelay = 1200 * time.Millisecond
	return cmd
}

func runInstalledGPhotoFocus(parent context.Context, dir string) ([]byte, error) {
	if runtime.GOOS != "darwin" {
		return nil, ErrMacFocusUnsupported
	}
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	cmd := newInstalledGPhotoFocusCommand(ctx, dir)
	stderr := limitedGPhotoLog{limit: 32 << 10}
	cmd.Stderr = &stderr
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, ErrMacFocusFailed
	}
	if err := cmd.Start(); err != nil {
		if parent.Err() != nil {
			return nil, parent.Err()
		}
		return nil, ErrMacFocusFailed
	}
	last, readErr := lastFocusJPEG(out)
	if readErr != nil {
		cancel()
	}
	waitErr := cmd.Wait()
	if parent.Err() != nil {
		return nil, parent.Err()
	}
	if err := classifyMacFocusExit(stderr.String(), waitErr); err != nil {
		return nil, err
	}
	if readErr != nil || len(last) == 0 {
		return nil, ErrMacFocusFailed
	}
	return last, nil
}

func lastFocusJPEG(out io.Reader) ([]byte, error) {
	reader := bufio.NewReaderSize(out, 64<<10)
	var scratch, last []byte
	total := 0
	for count := 0; count < 90; count++ {
		view, err := readPreviewJPEG(reader, scratch[:0])
		if err == io.EOF {
			return last, nil
		}
		if err != nil || !validGPhotoJPEG(view, 4_000_000) {
			return nil, ErrMacPreviewInvalid
		}
		total += len(view)
		if total > 48<<20 {
			return nil, ErrMacPreviewInvalid
		}
		scratch, last = last, view
	}
	return nil, ErrMacPreviewInvalid
}

func classifyMacFocusExit(output string, processErr error) error {
	message := strings.ToLower(output)
	classified := classifyMacGPhotoFailure(output)
	switch {
	case strings.Contains(message, "auto-focus failed"), strings.Contains(message, "autofocus failed"),
		strings.Contains(message, "could not focus"), strings.Contains(message, "out of focus"):
		return ErrMacFocusFailed
	case strings.Contains(message, "no camera found"), strings.Contains(message, "no camera detected"):
		return ErrMacCameraMissing
	case strings.Contains(message, "not supported"), strings.Contains(message, "not found"), strings.Contains(message, "(-6:"):
		return ErrMacFocusUnsupported
	case errors.Is(classified, ErrCameraBusy), errors.Is(classified, ErrMacCameraClaim):
		return classified
	case processErr != nil, strings.Contains(message, "movie capture error"), strings.Contains(message, "*** error"):
		return ErrMacFocusFailed
	default:
		return nil
	}
}
