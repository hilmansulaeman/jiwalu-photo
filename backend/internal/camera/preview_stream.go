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

// GPhoto's --capture-movie command calls gp_camera_capture_preview in a
// single PTP session. With fixed --stdout no movie is recorded or saved.
// Failure can still exit zero, so only a valid frame counts as startup.
const (
	macPreviewWindow        = 10 * time.Minute
	macPreviewIdle          = 10 * time.Second
	macPreviewFrameInterval = 125 * time.Millisecond
)

type gphotoStreamRunner func(ctx context.Context, dir string, send func([]byte) error) error

type macPreviewSession struct {
	ctx  context.Context
	done chan struct{}
}

type MacPreviewStreamer interface {
	StreamPreview(context.Context, func([]byte) error) error
}

func (p *MacGPhotoProvider) StreamPreview(ctx context.Context, send func([]byte) error) error {
	if p.stream == nil {
		return ErrLiveViewUnsupported
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	p.mu.Lock()
	if p.shooting || p.focusing || p.preview != nil || p.inventory != nil {
		err := ErrMacPreviewActive
		if p.shooting {
			err = ErrMacCameraInFlight
		} else if p.focusing {
			err = ErrMacFocusInFlight
		} else if p.inventory != nil {
			err = ErrMacCameraInventory
		}
		p.mu.Unlock()
		return err
	}
	done := make(chan struct{})
	p.preview = &macPreviewSession{ctx: ctx, done: done}
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.preview = nil
		close(done)
		p.mu.Unlock()
	}()

	// The shutter gate waits on done (after child exit), never a frame.
	// This worker has no function/arguments capable of actual photography.
	return inMacWorkspace(ctx, func(ctx context.Context, dir string) error {
		found, err := p.detect(ctx, dir)
		if err != nil {
			return macStageError{"detect", err}
		}
		if !found {
			return macStageError{"detect", ErrMacCameraMissing}
		}
		if err := p.stream(ctx, dir, send); err != nil {
			return macStageError{"preview", err}
		}
		return nil
	})
}

func runInstalledGPhotoStream(request context.Context, dir string, send func([]byte) error) error {
	if runtime.GOOS != "darwin" {
		return ErrLiveViewUnsupported
	}
	if err := request.Err(); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(request, macPreviewWindow+macPreviewIdle)
	defer cancel()
	var stderr limitedGPhotoLog
	stderr.limit = 32 << 10
	cmd := newInstalledGPhotoStreamCommand(ctx, dir)
	cmd.Stderr = &stderr
	out, err := cmd.StdoutPipe()
	if err != nil {
		return ErrMacPreviewInvalid
	}
	if err := cmd.Start(); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return ErrMacPreviewInvalid
	}
	start := time.Now()
	lastSent := time.Time{}
	// Child cleanup is bounded even if the USB layer produces no frame.
	idle := time.AfterFunc(macPreviewIdle, cancel)
	defer idle.Stop()
	reader := bufio.NewReaderSize(out, 64<<10)
	var buffer []byte
	var result error
	for {
		buffer, result = readPreviewJPEG(reader, buffer[:0])
		if result != nil || ctx.Err() != nil {
			break
		}
		idle.Reset(macPreviewIdle)
		if time.Since(lastSent) < macPreviewFrameInterval {
			continue
		}
		if !validGPhotoJPEG(buffer, 4_000_000) {
			result = ErrMacPreviewInvalid
			break
		}
		if result = send(buffer); result != nil {
			break
		}
		lastSent = time.Now()
	}
	previewStalled := ctx.Err() != nil
	// On normal EOF let gp_camera_exit finish. On malformed data or write
	// failure request cooperative stop; never release the gate before Wait.
	if result != io.EOF {
		cancel()
	}
	// A closed pipe with a stuck child must still be covered by the idle timer.
	waitErr := cmd.Wait()
	if request.Err() != nil {
		return request.Err()
	}
	if previewStalled {
		return ErrMacCameraTimeout
	}
	if result != nil && result != io.EOF && !errors.Is(result, os.ErrClosed) {
		return result
	}
	if ctx.Err() != nil {
		return ErrMacCameraTimeout
	}
	// The upstream CLI can exit success when preview failed. Only a clean,
	// full budget that delivered frames renews an already opted-in browser.
	if result == io.EOF && waitErr == nil && !lastSent.IsZero() && time.Since(start) >= macPreviewWindow-2*time.Second {
		return nil
	}
	if strings.Contains(strings.ToLower(stderr.String()), "movie capture error") {
		err := classifyMacGPhotoFailure(stderr.String())
		if !errors.Is(err, ErrMacCameraTransfer) {
			return err
		}
	}
	return ErrMacPreviewInvalid
}

func newInstalledGPhotoStreamCommand(ctx context.Context, dir string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, gphotoBinary, "--quiet", "--stdout", "--capture-movie=600s")
	setGPhotoEnvironment(cmd, dir)
	cmd.Cancel = func() error { return cmd.Process.Signal(os.Interrupt) }
	cmd.WaitDelay = 1200 * time.Millisecond
	return cmd
}

// Follow JPEG markers instead of splitting on arbitrary FF D9: APP/EXIF
// segments can contain embedded JPEG thumbnails. Entropy data can contain
// stuffed bytes and restart markers. Nothing is written to files.
func readPreviewJPEG(r *bufio.Reader, frame []byte) ([]byte, error) {
	first, err := r.ReadByte()
	if err != nil {
		return frame, err // clean EOF only before a new frame
	}
	second, err := r.ReadByte()
	if err != nil || first != 0xff || second != 0xd8 {
		return frame, ErrMacPreviewInvalid
	}
	frame = append(frame, first, second)
	read := func() (byte, error) {
		if len(frame) >= maxMacPreviewJPEG {
			return 0, ErrMacPreviewInvalid
		}
		b, err := r.ReadByte()
		if err != nil {
			if errors.Is(err, os.ErrClosed) {
				return 0, err
			}
			return 0, ErrMacPreviewInvalid
		}
		frame = append(frame, b)
		return b, nil
	}
	scan := false
	for {
		b, err := read()
		if err != nil {
			return frame, err
		}
		if b != 0xff {
			if scan {
				continue
			}
			return frame, ErrMacPreviewInvalid
		}
		var marker byte
		for {
			marker, err = read()
			if err != nil {
				return frame, err
			}
			if marker != 0xff {
				break
			}
		}
		if scan && (marker == 0 || (marker >= 0xd0 && marker <= 0xd7)) {
			continue
		}
		switch marker {
		case 0xd9:
			return frame, nil
		case 0, 0x01, 0xd8, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7:
			return frame, ErrMacPreviewInvalid
		}
		high, err := read()
		if err != nil {
			return frame, err
		}
		low, err := read()
		if err != nil {
			return frame, err
		}
		length := int(high)<<8 | int(low)
		if length < 2 || len(frame)+length-2 > maxMacPreviewJPEG {
			return frame, ErrMacPreviewInvalid
		}
		i := len(frame)
		frame = append(frame, make([]byte, length-2)...)
		if _, err := io.ReadFull(r, frame[i:]); err != nil {
			if errors.Is(err, os.ErrClosed) {
				return frame, err
			}
			return frame, ErrMacPreviewInvalid
		}
		scan = marker == 0xda
	}
}
