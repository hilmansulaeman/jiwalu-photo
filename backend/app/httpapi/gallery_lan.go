package httpapi

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"html/template"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"urbanmenphoto/backend/app/models"
)

type lanGalleryConfig struct {
	address string
	prefix  netip.Prefix
	secret  []byte
	ready   func() bool // checks the existing listener and original interface; never opens a connection
}

var qrCapSyntax = regexp.MustCompile("^[a-zA-Z0-9_-]{43}$")
var qrMediaSyntax = regexp.MustCompile("^(final-digital[.](jpg|png)|live-framed[.]gif|pose-slideshow[.]gif|image-[1-6][.](jpg|png))$")

// No general proxy, SPA, session lookup API, static directory, configuration,
// camera, credentials, or writes are mounted on this private gallery listener.
func (s *Server) StartLANGallery(address, subnet, interfaceName, keyHex string) error {
	if s.lanGallery != nil {
		return errors.New("gallery already configured")
	}
	addr, e := netip.ParseAddrPort(address)
	host, e2 := netip.ParseAddr(s.cfg.Host)
	prefix, e3 := netip.ParsePrefix(subnet)
	key, e4 := hex.DecodeString(keyHex)
	if e != nil || e2 != nil || e3 != nil || e4 != nil || len(key) != 32 || !host.IsLoopback() ||
		!addr.Addr().Is4() || !addr.Addr().IsPrivate() || addr.Port() < 1024 ||
		prefix != prefix.Masked() || !prefix.Addr().Is4() || prefix.Bits() < 16 || prefix.Bits() > 30 || !prefix.Contains(addr.Addr()) {
		return errors.New("gallery requires a private IPv4 address/subnet and a 32-byte key; booth API must remain loopback")
	}
	if !galleryInterfaceMatches(interfaceName, addr.Addr(), prefix) {
		return errors.New("gallery address and subnet must match the active selected interface")
	}
	listener, err := net.Listen("tcp4", addr.String())
	if err != nil {
		return err
	}
	var stopped atomic.Bool
	s.lanGallery = &lanGalleryConfig{address: addr.String(), prefix: prefix, secret: key,
		ready: func() bool { return !stopped.Load() && galleryInterfaceMatches(interfaceName, addr.Addr(), prefix) }}
	api := &http.Server{Handler: http.HandlerFunc(s.serveLANGallery), ReadHeaderTimeout: 4 * time.Second,
		ReadTimeout: 8 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 10 * time.Second, MaxHeaderBytes: 8192}
	go func() { defer stopped.Store(true); _ = api.Serve(listener) }()
	return nil
}

func galleryInterfaceMatches(name string, addr netip.Addr, prefix netip.Prefix) bool {
	iface, err := net.InterfaceByName(name)
	if err != nil || iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
		return false
	}
	addrs, err := iface.Addrs()
	if err != nil {
		return false
	}
	for _, entry := range addrs {
		if p, err := netip.ParsePrefix(entry.String()); err == nil && p.Addr() == addr && p.Masked() == prefix {
			return true
		}
	}
	return false
}

func (s *Server) lanGalleryOrigin() string {
	if s.lanGallery == nil {
		return ""
	}
	return "http://" + s.lanGallery.address
}

func (s *Server) lanGalleryCapability(id, batch string) string {
	mac := hmac.New(sha256.New, s.lanGallery.secret)
	_, _ = mac.Write([]byte("jiwalu-gallery-v1\n" + id + "\n" + batch))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (s *Server) lanGalleryURL(session models.Session) string {
	batch := qrSessionBatch(session)
	if s.lanGallery == nil || batch == "" || !validSlug(session.ID, 128) {
		return ""
	}
	return s.lanGalleryOrigin() + "/g/" + session.ID + "/" + s.lanGalleryCapability(session.ID, batch)
}

type lanAsset struct {
	Title, URL, Name string
	Motion           bool
}

var lanPage = template.Must(template.New("guest").Parse(`<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>Hasil foto Jiwalu</title><style>
*{box-sizing:border-box}body{margin:0 auto;padding:1.2rem;max-width:64rem;background:#f8f6f0;color:#16202b;font:16px system-ui}
h1{margin:.25rem 0 1rem}section{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))}
article{display:flex;flex-direction:column;gap:.55rem;padding:.7rem;border:1px solid #ddd7ca;border-radius:.8rem;background:#fffdf9}
h2{font-size:1.06rem;margin:0}img{display:block;width:100%;height:19rem;object-fit:contain;background:#efede6;border-radius:.4rem}
a{background:#16202b;color:#fff;text-align:center;text-decoration:none;font-weight:700;border-radius:.4rem;padding:.55rem}
@media(prefers-reduced-motion:reduce){.motion img{display:none}}
</style></head><body><h1>Hasil foto Jiwalu</h1><section>{{range .Assets}}<article{{if .Motion}} class="motion"{{end}}>
<h2>{{.Title}}</h2><img src="{{.URL}}" alt="{{.Title}}" loading="lazy"><a href="{{.URL}}" download="{{.Name}}">Unduh</a>
</article>{{end}}</section>{{if .NoLive}}<p>Cuplikan LIVE berbingkai tidak tersedia untuk sesi ini.</p>{{end}}</body></html>`))

func (s *Server) serveLANGallery(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
	if s.lanGallery == nil || r.Host != s.lanGallery.address || (r.Method != http.MethodGet && r.Method != http.MethodHead) ||
		r.URL.RawQuery != "" || r.URL.ForceQuery || r.URL.RawPath != "" {
		http.NotFound(w, r)
		return
	}
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	peerIP, e := netip.ParseAddr(peer)
	if err != nil || e != nil || !peerIP.Is4() || !s.lanGallery.prefix.Contains(peerIP) {
		http.NotFound(w, r)
		return
	}
	parts := strings.Split(r.URL.Path, "/")
	if (len(parts) != 4 && len(parts) != 6) || parts[0] != "" || parts[1] != "g" || !validSlug(parts[2], 128) || !qrCapSyntax.MatchString(parts[3]) {
		http.NotFound(w, r)
		return
	}
	session, ok := s.store.FindSession(parts[2])
	batch := qrSessionBatch(session)
	if !ok || session.Status != "finalized" || batch == "" || !time.Now().Before(session.ExpiresAt) ||
		!hmac.Equal([]byte(parts[3]), []byte(s.lanGalleryCapability(session.ID, batch))) {
		http.NotFound(w, r)
		return
	}
	data := galleryPayload(session, s.cfg.PublicBaseURL)
	if data.FinalImage == nil {
		http.NotFound(w, r)
		return
	}
	home := "/g/" + parts[2] + "/" + parts[3]
	images := []lanAsset{{Title: "Foto berbingkai", Name: path.Base(data.FinalImage.URL)}}
	if data.LiveImage != nil {
		images = append(images, lanAsset{Title: "LIVE berbingkai", Name: path.Base(data.LiveImage.URL), Motion: true})
	}
	if data.AnimatedImage != nil {
		images = append(images, lanAsset{Title: "GIF tiga jepretan", Name: path.Base(data.AnimatedImage.URL), Motion: true})
	}
	count := 0
	for _, item := range data.Images {
		name := path.Base(item)
		if strings.HasPrefix(name, "image-") && qrMediaSyntax.MatchString(name) {
			count++
			images = append(images, lanAsset{Title: "Foto original " + strconv.Itoa(count), Name: name})
		}
	}
	for i := range images {
		images[i].URL = home + "/asset/" + strconv.Itoa(i)
	}
	if len(parts) == 4 {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if r.Method == http.MethodHead {
			w.WriteHeader(http.StatusOK)
			return
		}
		_ = lanPage.Execute(w, struct {
			Assets []lanAsset
			NoLive bool
		}{images, data.LiveImage == nil})
		return
	}
	index, e := strconv.Atoi(parts[5])
	if parts[4] != "asset" || e != nil || index < 0 || index >= len(images) || parts[5] != strconv.Itoa(index) {
		http.NotFound(w, r)
		return
	}
	name := images[index].Name
	if !qrMediaSyntax.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	baseDir := filepath.Join(s.cfg.StorageDir, "sessions", session.ID, batch)
	resolved, err := filepath.EvalSymlinks(baseDir)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	filePath, err := filepath.EvalSymlinks(filepath.Join(baseDir, name))
	if err != nil || filePath != filepath.Join(resolved, name) {
		http.NotFound(w, r)
		return
	}
	storageRoot, err := filepath.EvalSymlinks(s.cfg.StorageDir)
	if err != nil || resolved != filepath.Join(storageRoot, "sessions", session.ID, batch) {
		http.NotFound(w, r)
		return
	}
	file, err := os.Open(filePath)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	mime := map[string]string{".gif": "image/gif", ".jpg": "image/jpeg", ".png": "image/png"}[path.Ext(name)]
	w.Header().Set("Content-Type", mime)
	http.ServeContent(w, r, name, info.ModTime(), file)
}
