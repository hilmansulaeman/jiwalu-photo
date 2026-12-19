package config

import (
	"bufio"
	"os"
	"path/filepath"
	"strings"
)

type Config struct {
	Host                   string
	Port                   string
	PublicBaseURL          string
	PaymentWebhookSecret   string
	MidtransServerKey      string
	MidtransClientKey      string
	MidtransEnvironment    string
	AllowPaymentSimulation bool
	AllowedOrigins         []string
	DatabaseURL            string
	DataDir                string
	StorageDir             string
	SupabaseURL            string
	SupabaseServiceRoleKey string
	SupabaseBucket         string
	FrontendDistDir        string
	BootstrapAdminEmail    string
	BootstrapAdminPass     string
	SMTPHost               string
	SMTPPort               string
	SMTPUsername           string
	SMTPPassword           string
	MailFrom               string
	SessionTTLDays         int
	AdminTokenTTLHrs       int
	MaxBodyBytes           int64
	CleanupIntervalMins    int
	CanonBridgeURL         string
	CameraProvider         string
}

const SessionRetentionDays = 7

func Load() Config {
	loadDotEnv()

	port := getEnv("BACKEND_PORT", getEnv("PORT", "8787"))
	host := getEnv("BACKEND_HOST", "127.0.0.1")
	defaultDataDir, defaultStorageDir := defaultRuntimeDirs()

	return Config{
		Host:                   host,
		Port:                   port,
		PublicBaseURL:          getEnv("PUBLIC_BASE_URL", "http://localhost:"+port),
		PaymentWebhookSecret:   os.Getenv("PAYMENT_WEBHOOK_SECRET"),
		MidtransServerKey:      os.Getenv("MIDTRANS_SERVER_KEY"),
		MidtransClientKey:      os.Getenv("MIDTRANS_CLIENT_KEY"),
		MidtransEnvironment:    getEnv("MIDTRANS_ENVIRONMENT", "sandbox"),
		AllowPaymentSimulation: strings.EqualFold(strings.TrimSpace(os.Getenv("ALLOW_PAYMENT_SIMULATION")), "true"),
		AllowedOrigins:         splitCSV(os.Getenv("ALLOWED_ORIGINS")),
		DatabaseURL:            os.Getenv("DATABASE_URL"),
		DataDir:                getEnv("BACKEND_DATA_DIR", defaultDataDir),
		StorageDir:             getEnv("BACKEND_STORAGE_DIR", defaultStorageDir),
		SupabaseURL:            strings.TrimRight(strings.TrimSpace(os.Getenv("SUPABASE_URL")), "/"),
		SupabaseServiceRoleKey: strings.TrimSpace(os.Getenv("SUPABASE_SERVICE_ROLE_KEY")),
		SupabaseBucket:         getEnv("SUPABASE_BUCKET", "potobox-galleries"),
		FrontendDistDir:        getEnv("FRONTEND_DIST_DIR", defaultFrontendDistDir()),
		BootstrapAdminEmail:    strings.ToLower(strings.TrimSpace(os.Getenv("BOOTSTRAP_ADMIN_EMAIL"))),
		BootstrapAdminPass:     os.Getenv("BOOTSTRAP_ADMIN_PASSWORD"),
		SMTPHost:               os.Getenv("SMTP_HOST"),
		SMTPPort:               getEnv("SMTP_PORT", "587"),
		SMTPUsername:           os.Getenv("SMTP_USERNAME"),
		SMTPPassword:           os.Getenv("SMTP_PASSWORD"),
		MailFrom:               getEnv("MAIL_FROM", os.Getenv("SMTP_USERNAME")),
		SessionTTLDays:         SessionRetentionDays,
		AdminTokenTTLHrs:       getEnvInt("ADMIN_TOKEN_TTL_HOURS", 12),
		MaxBodyBytes:           int64(getEnvInt("MAX_BODY_BYTES", 40*1024*1024)),
		CleanupIntervalMins:    getEnvIntAllowZero("CLEANUP_INTERVAL_MINUTES", 60),
		CameraProvider:         strings.ToLower(strings.TrimSpace(os.Getenv("BOOTH_CAMERA_PROVIDER"))),
		CanonBridgeURL:         strings.TrimRight(getEnv("CANON_BRIDGE_URL", "http://127.0.0.1:8788"), "/"),
	}
}

func defaultFrontendDistDir() string {
	cwd, err := os.Getwd()
	if err == nil && strings.EqualFold(filepath.Base(cwd), "backend") {
		return filepath.Join("..", "dist")
	}
	return "dist"
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	result := []string{}
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			result = append(result, part)
		}
	}
	return result
}

func loadDotEnv() {
	for _, envPath := range dotEnvPaths() {
		file, err := os.Open(envPath)
		if err != nil {
			continue
		}
		defer file.Close()

		scanner := bufio.NewScanner(file)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			key, value, ok := strings.Cut(line, "=")
			if !ok {
				continue
			}
			key = strings.TrimSpace(key)
			value = strings.Trim(strings.TrimSpace(value), `"'`)
			if key == "" || os.Getenv(key) != "" {
				continue
			}
			_ = os.Setenv(key, value)
		}
		return
	}
}

func dotEnvPaths() []string {
	cwd, err := os.Getwd()
	if err == nil && strings.EqualFold(filepath.Base(cwd), "backend") {
		return []string{".env", filepath.Join("..", ".env")}
	}
	return []string{filepath.Join("backend", ".env"), ".env"}
}

// defaultRuntimeDirs assumes the process always runs with cwd = backend/
// (every script in package.json does "cd backend && ..." first). A cwd-name
// guess here previously caused "backend/data" to resolve to "backend/backend/data"
// whenever that guess failed (e.g. os.Getwd() erroring).
func defaultRuntimeDirs() (string, string) {
	if os.Getenv("VERCEL") != "" {
		return filepath.Join(os.TempDir(), "urbanmenphoto", "data"), filepath.Join(os.TempDir(), "urbanmenphoto", "storage")
	}
	return "data", "storage"
}

func getEnv(key string, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	var parsed int
	for _, char := range value {
		if char < '0' || char > '9' {
			return fallback
		}
		parsed = parsed*10 + int(char-'0')
	}

	if parsed <= 0 {
		return fallback
	}
	return parsed
}

func getEnvIntAllowZero(key string, fallback int) int {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	var parsed int
	for _, char := range value {
		if char < '0' || char > '9' {
			return fallback
		}
		parsed = parsed*10 + int(char-'0')
	}

	return parsed
}
