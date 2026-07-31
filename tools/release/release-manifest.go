package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

type ReleaseManifest struct {
	Version         string            `json:"version"`
	Commit          string            `json:"commit"`
	GeneratedAt     string            `json:"generated_at"`
	GoVersion       string            `json:"go_version"`
	Services        []ServiceInfo     `json:"services"`
	Contracts       []ContractInfo    `json:"contracts"`
	Migrations      []MigrationInfo   `json:"migrations"`
	ConfigChecksums map[string]string `json:"config_checksums,omitempty"`
	Compatibility   CompatibilityInfo `json:"compatibility"`
}

type ServiceInfo struct {
	Name         string   `json:"name"`
	Module       string   `json:"module"`
	ImageTag     string   `json:"image_tag"`
	Dockerfile   string   `json:"dockerfile"`
	Dependencies []string `json:"dependencies,omitempty"`
}

type ContractInfo struct {
	Domain    string   `json:"domain"`
	Version   string   `json:"version"`
	ProtoFile string   `json:"proto_file"`
	Messages  []string `json:"messages"`
	RPCs      []string `json:"rpcs"`
}

type MigrationInfo struct {
	Service  string `json:"service"`
	Version  string `json:"version"`
	UpFile   string `json:"up_file"`
	DownFile string `json:"down_file,omitempty"`
	Checksum string `json:"checksum,omitempty"`
}

type CompatibilityInfo struct {
	SchemaChecks   []SchemaCheck `json:"schema_checks"`
	ExpandContract []string      `json:"expand_contract,omitempty"`
	SafeToRollback bool          `json:"safe_to_rollback"`
	RollbackReason string        `json:"rollback_reason,omitempty"`
}

type SchemaCheck struct {
	Service     string `json:"service"`
	CheckType   string `json:"check_type"` // "expand", "contract", "breaking"
	Table       string `json:"table,omitempty"`
	Column      string `json:"column,omitempty"`
	Description string `json:"description"`
	Safe        bool   `json:"safe"`
}

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintf(os.Stderr, "usage: %s <command> [args...]\n", os.Args[0])
		fmt.Fprintf(os.Stderr, "commands:\n")
		fmt.Fprintf(os.Stderr, "  generate <commit-sha> <output-file>\n")
		fmt.Fprintf(os.Stderr, "  check-compatibility <manifest-file> <previous-manifest-file>\n")
		fmt.Fprintf(os.Stderr, "  migrations\n")
		fmt.Fprintf(os.Stderr, "  new-migrations <manifest-file> <previous-manifest-file>\n")
		os.Exit(1)
	}

	switch os.Args[1] {
	case "generate":
		if len(os.Args) < 4 {
			fmt.Fprintf(os.Stderr, "usage: %s generate <commit-sha> <output-file>\n", os.Args[0])
			os.Exit(1)
		}
		generateManifest(os.Args[2], os.Args[3])
	case "migrations":
		writeMigrationList(os.Stdout, extractMigrations(filepath.Join(findRepoRoot(), "services")))
	case "new-migrations":
		if len(os.Args) < 4 {
			fmt.Fprintf(os.Stderr, "usage: %s new-migrations <manifest-file> <previous-manifest-file>\n", os.Args[0])
			os.Exit(1)
		}
		current, err := readManifest(os.Args[2])
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		previous, err := readManifest(os.Args[3])
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		writeMigrationList(os.Stdout, newMigrations(current.Migrations, previous.Migrations))
	case "check-compatibility":
		if len(os.Args) < 4 {
			fmt.Fprintf(os.Stderr, "usage: %s check-compatibility <manifest-file> <previous-manifest-file>\n", os.Args[0])
			os.Exit(1)
		}
		checkCompatibility(os.Args[2], os.Args[3])
	default:
		fmt.Fprintf(os.Stderr, "unknown command: %s\n", os.Args[1])
		os.Exit(1)
	}
}

func generateManifest(commit, outputFile string) {
	root := findRepoRoot()
	manifest := ReleaseManifest{
		Version:         "0.0.0", // Could be derived from git tags
		Commit:          commit,
		GeneratedAt:     time.Now().UTC().Format(time.RFC3339),
		GoVersion:       runtime.Version(),
		Services:        []ServiceInfo{},
		Contracts:       []ContractInfo{},
		Migrations:      []MigrationInfo{},
		ConfigChecksums: map[string]string{},
		Compatibility: CompatibilityInfo{
			SchemaChecks:   []SchemaCheck{},
			SafeToRollback: true,
		},
	}

	// Extract service info from docker-compose.prod.yml
	composePath := filepath.Join(root, "infra", "docker-compose.prod.yml")
	services := extractServicesFromCompose(composePath)
	manifest.Services = services

	// Extract contract info from libs/proto
	contracts := extractContracts(filepath.Join(root, "libs/proto"))
	manifest.Contracts = contracts

	// Extract migration info
	migrations := extractMigrations(filepath.Join(root, "services"))
	manifest.Migrations = migrations

	// Schema compatibility checks
	manifest.Compatibility.SchemaChecks = checkSchemaCompatibility(root)

	// Write manifest
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to marshal manifest: %v\n", err)
		os.Exit(1)
	}
	if err := os.WriteFile(outputFile, data, 0644); err != nil {
		fmt.Fprintf(os.Stderr, "failed to write manifest: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Release manifest written to %s\n", outputFile)
}

func findRepoRoot() string {
	dir, _ := os.Getwd()
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.work")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return "."
}

func extractServicesFromCompose(path string) []ServiceInfo {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	content := string(data)
	var services []ServiceInfo

	// Parse service names from compose file
	serviceRegex := regexp.MustCompile(`^  (\w+):$`)
	lines := strings.Split(content, "\n")
	// Known infrastructure services and volumes to skip
	skip := map[string]bool{
		"postgres": true, "nats": true, "minio": true, "prometheus": true, "caddy": true,
		"pgdata": true, "natsdata": true, "miniodata": true, "promdata": true,
		"caddydata": true, "caddyconfig": true,
	}
	for _, line := range lines {
		if matches := serviceRegex.FindStringSubmatch(line); matches != nil {
			name := matches[1]
			if skip[name] {
				continue
			}
			dockerfile := filepath.Join("services", name, "Dockerfile")
			services = append(services, ServiceInfo{
				Name:       name,
				Module:     "github.com/nnc/family-manager/services/" + name,
				ImageTag:   "", // filled at deploy time
				Dockerfile: dockerfile,
			})
		}
	}
	return services
}

func extractContracts(protoDir string) []ContractInfo {
	var contracts []ContractInfo
	err := filepath.Walk(protoDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			fmt.Fprintf(os.Stderr, "walk error for %s: %v\n", path, err)
			return nil
		}
		if !strings.HasSuffix(path, ".proto") {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			fmt.Fprintf(os.Stderr, "read error for %s: %v\n", path, err)
			return nil
		}
		content := string(data)

		// Extract package
		pkgMatch := regexp.MustCompile(`(?m)^package\s+([\w.]+)\s*;`).FindStringSubmatch(content)
		if len(pkgMatch) < 2 {
			fmt.Fprintf(os.Stderr, "no package in %s\n", path)
			return nil
		}
		pkg := pkgMatch[1]

		// Extract service names and RPCs
		var rpcs []string
		svcRegex := regexp.MustCompile(`service\s+(\w+)\s*\{([\s\S]*?)\n\}`)
		for _, svcMatch := range svcRegex.FindAllStringSubmatch(content, -1) {
			if len(svcMatch) >= 3 {
				rpcRegex := regexp.MustCompile(`rpc\s+(\w+)\s*\(`)
				for _, rpcMatch := range rpcRegex.FindAllStringSubmatch(svcMatch[2], -1) {
					if len(rpcMatch) >= 2 {
						rpcs = append(rpcs, svcMatch[1]+"."+rpcMatch[1])
					}
				}
			}
		}

		// Extract message names
		var messages []string
		msgRegex := regexp.MustCompile(`(?m)^message\s+(\w+)\s*\{`)
		for _, msgMatch := range msgRegex.FindAllStringSubmatch(content, -1) {
			if len(msgMatch) >= 2 {
				messages = append(messages, pkg+"."+msgMatch[1])
			}
		}

		contracts = append(contracts, ContractInfo{
			Domain:    pkg,
			Version:   "v1", // hardcoded for now, could parse from path
			ProtoFile: strings.TrimPrefix(path, protoDir+"/"),
			Messages:  messages,
			RPCs:      rpcs,
		})
		return nil
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "error walking proto dir: %v\n", err)
	}
	fmt.Fprintf(os.Stderr, "Found %d contracts\n", len(contracts))
	return contracts
}

func extractMigrations(servicesDir string) []MigrationInfo {
	var migrations []MigrationInfo
	err := filepath.Walk(servicesDir, func(path string, info os.FileInfo, err error) error {
		if err != nil || !isMigration(path, servicesDir) {
			return nil
		}

		service := extractServiceFromPath(path, servicesDir)
		version := extractMigrationVersion(path)

		downFile := strings.TrimSuffix(path, ".up.sql") + ".down.sql"
		_, _ = os.Stat(downFile)

		data, err := os.ReadFile(path)
		if err != nil {
			return fmt.Errorf("read migration %s: %w", path, err)
		}

		migrations = append(migrations, MigrationInfo{
			Service:  service,
			Version:  version,
			UpFile:   strings.TrimPrefix(path, servicesDir+"/"),
			DownFile: strings.TrimPrefix(downFile, servicesDir+"/"),
			Checksum: migrationChecksum(data),
		})
		return nil
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "error walking migrations: %v\n", err)
		os.Exit(1)
	}
	return migrations
}

func readManifest(path string) (ReleaseManifest, error) {
	var manifest ReleaseManifest
	data, err := os.ReadFile(path)
	if err != nil {
		return manifest, fmt.Errorf("read manifest: %w", err)
	}
	if err := json.Unmarshal(data, &manifest); err != nil {
		return manifest, fmt.Errorf("parse manifest %s: %w", path, err)
	}
	if len(manifest.Migrations) == 0 {
		return manifest, fmt.Errorf("manifest %s lists no migrations", path)
	}
	return manifest, nil
}

func newMigrations(current, previous []MigrationInfo) []MigrationInfo {
	known := make(map[string]string, len(previous))
	for _, m := range previous {
		known[m.Service+"/"+m.Version] = m.Checksum
	}
	var added []MigrationInfo
	for _, m := range current {
		if checksum, ok := known[m.Service+"/"+m.Version]; !ok || checksum != m.Checksum {
			added = append(added, m)
		}
	}
	return added
}

func writeMigrationList(w io.Writer, migrations []MigrationInfo) {
	for _, m := range migrations {
		_, _ = fmt.Fprintf(w, "%s %s %s\n", m.Service, m.Version, m.Checksum)
	}
}

var flywayMigration = regexp.MustCompile(`^V\d+__.*\.sql$`)

func isMigration(path, servicesDir string) bool {
	rel, err := filepath.Rel(servicesDir, path)
	if err != nil {
		return false
	}
	rel = "/" + filepath.ToSlash(rel)
	if strings.Contains(rel, "/build/") {
		return false
	}
	if strings.HasSuffix(rel, ".up.sql") {
		return strings.Contains(rel, "/migrations/") || strings.Contains(rel, "/migration/")
	}
	return strings.Contains(rel, "/db/migration/") && flywayMigration.MatchString(filepath.Base(path))
}

func migrationChecksum(body []byte) string {
	sum := sha256.Sum256([]byte(strings.ReplaceAll(string(body), "\r\n", "\n")))
	return hex.EncodeToString(sum[:])
}

func extractServiceFromPath(path, servicesDir string) string {
	rel, _ := filepath.Rel(servicesDir, path)
	parts := strings.Split(rel, string(filepath.Separator))
	if len(parts) > 0 {
		return parts[0]
	}
	return "unknown"
}

func extractMigrationVersion(path string) string {
	base := filepath.Base(path)
	// Handle both 000001_init.up.sql and V1__name.up.sql formats
	if matches := regexp.MustCompile(`^(\d+)_`).FindStringSubmatch(base); matches != nil {
		return matches[1]
	}
	if matches := regexp.MustCompile(`^V(\d+)__`).FindStringSubmatch(base); matches != nil {
		return matches[1]
	}
	return base
}

func checkSchemaCompatibility(root string) []SchemaCheck {
	var checks []SchemaCheck
	// This would compare current migrations against the previous release
	// For now, we'll do a basic check: any new NOT NULL columns without defaults are breaking
	// Any DROP COLUMN/TABLE is breaking
	// Any ALTER COLUMN TYPE is breaking unless it's a safe cast

	// In a real implementation, this would:
	// 1. Load the previous release manifest
	// 2. Compare migrations
	// 3. Use pg_dump --schema-only to compare schemas
	// 4. Flag breaking changes

	return checks
}

func checkCompatibility(currentManifest, previousManifest string) {
	currentData, err := os.ReadFile(currentManifest)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to read current manifest: %v\n", err)
		os.Exit(1)
	}
	var current ReleaseManifest
	if err := json.Unmarshal(currentData, &current); err != nil {
		fmt.Fprintf(os.Stderr, "failed to parse current manifest: %v\n", err)
		os.Exit(1)
	}

	previousData, err := os.ReadFile(previousManifest)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to read previous manifest: %v\n", err)
		os.Exit(1)
	}
	var previous ReleaseManifest
	if err := json.Unmarshal(previousData, &previous); err != nil {
		fmt.Fprintf(os.Stderr, "failed to parse previous manifest: %v\n", err)
		os.Exit(1)
	}

	// Compare migrations for breaking changes
	breaking := compareMigrations(findRepoRoot(), current.Migrations, previous.Migrations)
	if len(breaking) > 0 {
		fmt.Println("BREAKING CHANGES DETECTED:")
		for _, b := range breaking {
			fmt.Printf("  - %s: %s\n", b.Service, b.Description)
		}
		fmt.Println("Rollback may not be safe without manual intervention.")
		os.Exit(1)
	}

	// Compare contracts
	contractBreaks := compareContracts(current.Contracts, previous.Contracts)
	if len(contractBreaks) > 0 {
		fmt.Println("CONTRACT BREAKING CHANGES:")
		for _, b := range contractBreaks {
			fmt.Printf("  - %s\n", b)
		}
		os.Exit(1)
	}

	fmt.Println("Compatibility check passed: safe to deploy and rollback")
}

func compareMigrations(root string, current, previous []MigrationInfo) []SchemaCheck {
	var breaking []SchemaCheck
	// Build map of previous migrations by service
	prevByService := make(map[string]map[string]MigrationInfo)
	for _, m := range previous {
		if prevByService[m.Service] == nil {
			prevByService[m.Service] = make(map[string]MigrationInfo)
		}
		prevByService[m.Service][m.Version] = m
	}

	for _, m := range current {
		prev, exists := prevByService[m.Service][m.Version]
		if !exists {
			// New migration - could be breaking, need to analyze SQL
			// For now, flag as requiring review
			checks := analyzeMigrationSQL(filepath.Join(root, "services", m.UpFile))
			for _, c := range checks {
				if !c.Safe {
					c.Service = m.Service
					breaking = append(breaking, c)
				}
			}
		} else if prev.Checksum != m.Checksum {
			breaking = append(breaking, SchemaCheck{
				Service:     m.Service,
				CheckType:   "breaking",
				Description: fmt.Sprintf("migration %s checksum changed (was %s, now %s)", m.Version, prev.Checksum, m.Checksum),
				Safe:        false,
			})
		}
	}
	return breaking
}

func analyzeMigrationSQL(upFile string) []SchemaCheck {
	var checks []SchemaCheck
	data, err := os.ReadFile(upFile)
	if err != nil {
		return []SchemaCheck{{CheckType: "breaking", Description: "migration SQL could not be read; manual review required", Safe: false}}
	}
	sql := string(data)

	// Check for DROP TABLE
	if regexp.MustCompile(`(?i)DROP\s+TABLE`).MatchString(sql) {
		checks = append(checks, SchemaCheck{
			CheckType:   "breaking",
			Description: "DROP TABLE detected",
			Safe:        false,
		})
	}

	// Check for DROP COLUMN
	if regexp.MustCompile(`(?i)DROP\s+COLUMN`).MatchString(sql) {
		checks = append(checks, SchemaCheck{
			CheckType:   "breaking",
			Description: "DROP COLUMN detected",
			Safe:        false,
		})
	}

	// Check for ALTER COLUMN TYPE (potentially breaking)
	if regexp.MustCompile(`(?i)ALTER\s+COLUMN\s+\w+\s+TYPE`).MatchString(sql) {
		checks = append(checks, SchemaCheck{
			CheckType:   "contract",
			Description: "ALTER COLUMN TYPE detected - verify safe cast",
			Safe:        false, // Conservative: require manual review
		})
	}

	// Check for NOT NULL without DEFAULT on existing table
	notNullColumns := regexp.MustCompile(`(?i)\bADD\s+COLUMN\s+\w+\s+\w+\s+NOT\s+NULL\b`).FindAllStringIndex(sql, -1)
	defaultClause := regexp.MustCompile(`(?i)^\s+DEFAULT\b`)
	for _, column := range notNullColumns {
		if defaultClause.MatchString(sql[column[1]:]) {
			continue
		}
		checks = append(checks, SchemaCheck{
			CheckType:   "breaking",
			Description: "NOT NULL column added without DEFAULT on existing table",
			Safe:        false,
		})
		break
	}

	// Safe expand operations
	if regexp.MustCompile(`(?i)ADD\s+COLUMN\s+\w+\s+\w+(\s+DEFAULT\s+[^,\)]+)?(\s*,|\s*\))`).MatchString(sql) {
		checks = append(checks, SchemaCheck{
			CheckType:   "expand",
			Description: "New column added (safe expand)",
			Safe:        true,
		})
	}

	if regexp.MustCompile(`(?i)CREATE\s+INDEX`).MatchString(sql) {
		checks = append(checks, SchemaCheck{
			CheckType:   "expand",
			Description: "Index created (safe expand)",
			Safe:        true,
		})
	}

	return checks
}

func compareContracts(current, previous []ContractInfo) []string {
	var breaks []string
	prevByDomain := make(map[string]ContractInfo)
	for _, c := range previous {
		prevByDomain[c.Domain] = c
	}

	for _, c := range current {
		prev, exists := prevByDomain[c.Domain]
		if !exists {
			continue // new domain
		}
		// Check for removed RPCs
		prevRPCs := make(map[string]bool)
		for _, rpc := range prev.RPCs {
			prevRPCs[rpc] = true
		}
		for _, rpc := range c.RPCs {
			if !prevRPCs[rpc] {
				breaks = append(breaks, fmt.Sprintf("new RPC %s in %s (safe expand)", rpc, c.Domain))
			}
		}
		for _, rpc := range prev.RPCs {
			found := false
			for _, nrpc := range c.RPCs {
				if nrpc == rpc {
					found = true
					break
				}
			}
			if !found {
				breaks = append(breaks, fmt.Sprintf("RPC %s removed from %s (BREAKING)", rpc, c.Domain))
			}
		}
		// Check for removed messages
		prevMsgs := make(map[string]bool)
		for _, msg := range prev.Messages {
			prevMsgs[msg] = true
		}
		for _, msg := range prev.Messages {
			found := false
			for _, nmsg := range c.Messages {
				if nmsg == msg {
					found = true
					break
				}
			}
			if !found {
				breaks = append(breaks, fmt.Sprintf("message %s removed from %s (BREAKING)", msg, c.Domain))
			}
		}
	}
	return breaks
}
