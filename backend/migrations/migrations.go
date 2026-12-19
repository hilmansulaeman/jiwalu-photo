// Package migrations embeds the same SQL files used for manual migrations.
package migrations

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
)

//go:embed *.sql
var scripts embed.FS

func sqlMigrations() ([]string, error) {
	// Glob returns sorted paths. Three-digit filenames define migration order.
	return fs.Glob(scripts, "[0-9][0-9][0-9]_*.sql")
}

// Apply upgrades a database exactly once per migration. Installations which
// already ran the old SQL manually can safely replay its guarded DDL once.
func Apply(ctx context.Context, db *sql.DB) error {
	names, err := sqlMigrations()
	if err != nil {
		return fmt.Errorf("list embedded database migrations: %w", err)
	}
	if len(names) == 0 {
		return fmt.Errorf("no embedded database migrations")
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin database migrations: %w", err)
	}
	defer tx.Rollback()

	// This application-specific transaction lock also serializes first-time
	// ledger creation when two backend processes start together.
	const migrationLockID int64 = 0x4a6977616c755068
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock($1)", migrationLockID); err != nil {
		return fmt.Errorf("lock database migrations: %w", err)
	}
	if _, err = tx.ExecContext(ctx, `
		CREATE TABLE IF NOT EXISTS jiwalu_schema_migrations (
			name TEXT PRIMARY KEY,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)
	`); err != nil {
		return fmt.Errorf("prepare database migration ledger: %w", err)
	}

	for _, name := range names {
		var applied bool
		if err = tx.QueryRowContext(ctx,
			"SELECT EXISTS (SELECT 1 FROM jiwalu_schema_migrations WHERE name = $1)", name,
		).Scan(&applied); err != nil {
			return fmt.Errorf("check database migration %s: %w", name, err)
		}
		if applied {
			continue
		}

		query, err := scripts.ReadFile(name)
		if err != nil {
			return fmt.Errorf("read database migration %s: %w", name, err)
		}
		if _, err = tx.ExecContext(ctx, string(query)); err != nil {
			return fmt.Errorf("apply database migration %s: %w", name, err)
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO jiwalu_schema_migrations (name) VALUES ($1)", name); err != nil {
			return fmt.Errorf("record database migration %s: %w", name, err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit database migrations: %w", err)
	}
	return nil
}
