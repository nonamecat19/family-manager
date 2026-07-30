package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"os/signal"
	"sort"
	"strings"
	"syscall"
	"time"
)

const image = "postgres:16-alpine"
const sampleCount = 30

type planNode struct {
	NodeType         string     `json:"Node Type"`
	IndexName        string     `json:"Index Name"`
	ActualRows       float64    `json:"Actual Rows"`
	SharedHitBlocks  int64      `json:"Shared Hit Blocks"`
	SharedReadBlocks int64      `json:"Shared Read Blocks"`
	Plans            []planNode `json:"Plans"`
}

type explainResult struct {
	Plan        planNode `json:"Plan"`
	ExecutionMS float64  `json:"Execution Time"`
	PlanningMS  float64  `json:"Planning Time"`
}

type queryProfile struct {
	name  string
	query string
}

type sample struct {
	executionMS float64
	hitBlocks   int64
	readBlocks  int64
	indexes     []string
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "finance SQL profile: %v\n", err)
		os.Exit(1)
	}
}

func run(parent context.Context) error {
	ctx, cancel := context.WithTimeout(parent, 30*time.Minute)
	defer cancel()
	if err := command(ctx, nil, "docker", "image", "inspect", image); err != nil {
		return fmt.Errorf("local image %s is required; the runner will not pull images: %w", image, err)
	}
	id, err := startPostgres(ctx)
	if err != nil {
		return err
	}
	defer stopPostgres(ctx, id)
	if err := waitForPostgres(ctx, id); err != nil {
		return err
	}
	fixture, err := readSQL("fixture.sql.fixture")
	if err != nil {
		return err
	}
	if output, err := psql(ctx, id, fixture); err != nil {
		return fmt.Errorf("seed disposable finance fixture: %w: %s", err, strings.TrimSpace(string(output)))
	}
	coverageSQL, err := readSQL("viewer-private-coverage.sql.fixture")
	if err != nil {
		return err
	}
	coverageOutput, err := psql(ctx, id, coverageSQL)
	if err != nil {
		return fmt.Errorf("check viewer-owned private account coverage: %w: %s", err, strings.TrimSpace(string(coverageOutput)))
	}
	var annualCoverage, monthlyCoverage, memberFilteredCoverage int
	if _, err := fmt.Sscanf(strings.TrimSpace(string(coverageOutput)), "%d|%d|%d", &annualCoverage, &monthlyCoverage, &memberFilteredCoverage); err != nil {
		return fmt.Errorf("parse viewer-owned private account coverage %q: %w", coverageOutput, err)
	}
	if annualCoverage < 1 || monthlyCoverage < 1 || memberFilteredCoverage < 1 {
		return fmt.Errorf("viewer-owned private account rows missing from profiled aggregate ranges: annual=%d monthly=%d member-filtered=%d", annualCoverage, monthlyCoverage, memberFilteredCoverage)
	}
	queries := []queryProfile{}
	for _, definition := range []struct {
		name string
		file string
	}{
		{name: "annual category aggregate (no member filter)", file: "annual-category.sql.fixture"},
		{name: "monthly family total", file: "monthly-total.sql.fixture"},
		{name: "annual category aggregate (two members)", file: "member-filtered-category.sql.fixture"},
	} {
		query, err := readSQL(definition.file)
		if err != nil {
			return err
		}
		queries = append(queries, queryProfile{name: definition.name, query: strings.TrimSuffix(strings.TrimSpace(query), ";")})
	}
	if _, err := fmt.Fprintln(os.Stdout, "fixture: postgres:16-alpine in a disposable --network=none container"); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintln(os.Stdout, "seed: 3 families; 450000 transactions over 2100 days; 12 accounts/family (10 shared, 2 private; private account 11 is viewer member 1's); 5 members; 6 groups and 48 categories/family; independent salted hash dimensions target 65% expense, 20% income, 15% transfer and 70% UAH, 20% EUR, 10% USD"); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintf(os.Stdout, "viewer-owned private account rows included: annual category=%d monthly total=%d two-member category=%d\n", annualCoverage, monthlyCoverage, memberFilteredCoverage); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintln(os.Stdout, "SQL shapes: SumByCategory no member filter; SumVisibleTransactions monthly total; SumByCategory filtered to two members. Date, currency, transfer exclusion, visibility, joins, and grouping match service query semantics."); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	profiles := make(map[string][2][]sample, len(queries))
	for _, profile := range queries {
		before, err := profileRead(ctx, id, profile)
		if err != nil {
			return err
		}
		profiles[profile.name] = [2][]sample{before, nil}
	}
	if err := printPlans(ctx, id, "existing finance indexes", queries); err != nil {
		return err
	}
	candidateIndex, err := readSQL("candidate-index.sql.fixture")
	if err != nil {
		return err
	}
	if _, err := psql(ctx, id, candidateIndex); err != nil {
		return fmt.Errorf("create disposable candidate index: %w", err)
	}
	for _, profile := range queries {
		after, err := profileRead(ctx, id, profile)
		if err != nil {
			return err
		}
		pair := profiles[profile.name]
		pair[1] = after
		profiles[profile.name] = pair
	}
	if err := printPlans(ctx, id, "disposable partial covering index candidate", queries); err != nil {
		return err
	}
	for _, profile := range queries {
		pair := profiles[profile.name]
		if err := printReadComparison(profile.name, pair[0], pair[1]); err != nil {
			return err
		}
	}
	baselineIndexBytes, candidateIndexBytes, baseInsert, candidateInsert, err := profileWrites(ctx, id)
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(os.Stdout, "\nwrite comparison: median of %d x 30000-row batches per table\n", len(baseInsert)); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintf(os.Stdout, "baseline median=%.1f ms p95=%.1f ms indexes=%s\n", median(baseInsert), percentile(baseInsert, 0.95), size(baselineIndexBytes)); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintf(os.Stdout, "candidate median=%.1f ms p95=%.1f ms indexes=%s delta=%+.1f%% extra_index=%s\n", median(candidateInsert), percentile(candidateInsert, 0.95), size(candidateIndexBytes), percentDelta(median(baseInsert), median(candidateInsert)), size(candidateIndexBytes-baselineIndexBytes)); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintln(os.Stdout, "The candidate exists only inside the disposable database; this runner does not edit finance migrations or apply indexes to any existing database."); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	return nil
}

func startPostgres(ctx context.Context) (string, error) {
	var token [8]byte
	if _, err := rand.Read(token[:]); err != nil {
		return "", fmt.Errorf("generate disposable container label: %w", err)
	}
	label := hex.EncodeToString(token[:])
	name := "fm-finance-perftest-" + label
	output, err := exec.CommandContext(ctx, "docker", "run", "--rm", "--detach", "--name", name, "--network", "none", "--label", "com.family-manager.perftest=finance", "--label", "com.family-manager.perftest.run="+label, "--env", "POSTGRES_PASSWORD=finance-perftest-local-only", "--env", "POSTGRES_DB=finance_perf", image).CombinedOutput()
	if err != nil {
		cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		_ = command(cleanupCtx, nil, "docker", "rm", "--force", name)
		return "", fmt.Errorf("start isolated disposable Postgres: %w: %s", err, strings.TrimSpace(string(output)))
	}
	return strings.TrimSpace(string(output)), nil
}

func stopPostgres(parent context.Context, id string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), 30*time.Second)
	defer cancel()
	if err := command(ctx, nil, "docker", "stop", id); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "stop disposable Postgres %s: %v\n", id, err)
	}
}

func waitForPostgres(ctx context.Context, id string) error {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		if err := command(ctx, nil, "docker", "exec", id, "psql", "-X", "-qAt", "-U", "postgres", "-d", "finance_perf", "-c", "SELECT 1"); err == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("wait for disposable Postgres: %w", ctx.Err())
		case <-ticker.C:
		}
	}
}

func psql(ctx context.Context, id, script string) ([]byte, error) {
	command := exec.CommandContext(ctx, "docker", "exec", "-i", id, "psql", "-X", "-qAt", "-U", "postgres", "-d", "finance_perf", "-v", "ON_ERROR_STOP=1", "-f", "-")
	command.Stdin = strings.NewReader(script)
	return command.CombinedOutput()
}

func readSQL(name string) (string, error) {
	path := "internal/perftest/" + name
	content, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read profiling SQL %s: %w", path, err)
	}
	return string(content), nil
}

func command(ctx context.Context, input io.Reader, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Stdin = input
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%s %s: %w: %s", name, strings.Join(args, " "), err, strings.TrimSpace(string(output)))
	}
	return nil
}

func profileRead(ctx context.Context, id string, profile queryProfile) ([]sample, error) {
	const warmups = 3
	script := strings.Builder{}
	for range warmups + sampleCount {
		script.WriteString("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)\n")
		script.WriteString(profile.query)
		script.WriteString(";\n")
	}
	output, err := psql(ctx, id, script.String())
	if err != nil {
		return nil, fmt.Errorf("profile %s: %w: %s", profile.name, err, strings.TrimSpace(string(output)))
	}
	decoder := json.NewDecoder(bytes.NewReader(output))
	results := make([]sample, 0, sampleCount)
	documentsSeen := 0
	for {
		var document []explainResult
		if err := decoder.Decode(&document); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			return nil, fmt.Errorf("decode EXPLAIN JSON for %s: %w; output %s", profile.name, err, string(output))
		}
		if len(document) != 1 {
			return nil, fmt.Errorf("EXPLAIN for %s returned %d root records", profile.name, len(document))
		}
		if documentsSeen >= warmups {
			root := document[0].Plan
			indexes := map[string]struct{}{}
			collectIndexes(root, indexes)
			results = append(results, sample{
				executionMS: document[0].ExecutionMS,
				hitBlocks:   root.SharedHitBlocks,
				readBlocks:  root.SharedReadBlocks,
				indexes:     sortedKeys(indexes),
			})
		}
		documentsSeen++
	}
	if len(results) != sampleCount {
		return nil, fmt.Errorf("profile %s returned %d samples, expected %d", profile.name, len(results), sampleCount)
	}
	return results, nil
}

func printPlans(ctx context.Context, id, label string, queries []queryProfile) error {
	if _, err := fmt.Fprintf(os.Stdout, "\n%s: full representative EXPLAIN ANALYZE / BUFFERS plans\n", label); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	for _, profile := range queries {
		if _, err := fmt.Fprintf(os.Stdout, "\n%s SQL:\n%s;\n", profile.name, profile.query); err != nil {
			return fmt.Errorf("write finance profile: %w", err)
		}
		output, err := psql(ctx, id, "EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS)\n"+profile.query+";\n")
		if err != nil {
			return fmt.Errorf("print %s plan: %w: %s", profile.name, err, strings.TrimSpace(string(output)))
		}
		if _, err := fmt.Fprintf(os.Stdout, "\n%s\n%s", profile.name, output); err != nil {
			return fmt.Errorf("write finance profile: %w", err)
		}
	}
	return nil
}

func collectIndexes(node planNode, indexes map[string]struct{}) {
	if node.IndexName != "" {
		indexes[node.IndexName] = struct{}{}
	}
	for _, child := range node.Plans {
		collectIndexes(child, indexes)
	}
}

func sortedKeys(values map[string]struct{}) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func printReadComparison(name string, baseline, candidate []sample) error {
	baseTimes := sampleTimes(baseline)
	candidateTimes := sampleTimes(candidate)
	if _, err := fmt.Fprintf(os.Stdout, "\nread comparison: %s\n", name); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintf(os.Stdout, "baseline median=%.3f ms p95=%.3f ms mean_hit=%.1f mean_read=%.1f indexes=%s\n", median(baseTimes), percentile(baseTimes, 0.95), meanHits(baseline), meanReads(baseline), strings.Join(baseline[0].indexes, ",")); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	if _, err := fmt.Fprintf(os.Stdout, "candidate median=%.3f ms p95=%.3f ms mean_hit=%.1f mean_read=%.1f indexes=%s delta=%+.1f%%\n", median(candidateTimes), percentile(candidateTimes, 0.95), meanHits(candidate), meanReads(candidate), strings.Join(candidate[0].indexes, ","), percentDelta(median(baseTimes), median(candidateTimes))); err != nil {
		return fmt.Errorf("write finance profile: %w", err)
	}
	return nil
}

func profileWrites(ctx context.Context, id string) (int64, int64, []float64, []float64, error) {
	setup, err := readSQL("write-comparison-setup.sql.fixture")
	if err != nil {
		return 0, 0, nil, nil, err
	}
	if output, err := psql(ctx, id, setup); err != nil {
		return 0, 0, nil, nil, fmt.Errorf("prepare index write comparison: %w: %s", err, strings.TrimSpace(string(output)))
	}
	baseTimes := make([]float64, 0, 4)
	candidateTimes := make([]float64, 0, 4)
	writeTemplate, err := readSQL("write-batch.sql.fixture")
	if err != nil {
		return 0, 0, nil, nil, err
	}
	for batch := range 4 {
		targets := []string{"baseline", "candidate"}
		if batch%2 == 1 {
			targets[0], targets[1] = targets[1], targets[0]
		}
		for _, target := range targets {
			start := batch*30000 + 1
			var table string
			if target == "baseline" {
				table = "tx_write_base"
			} else {
				table = "tx_write_candidate"
			}
			query := strings.NewReplacer(
				"{{table}}", table,
				"{{target}}", target,
				"{{batch}}", fmt.Sprint(batch),
				"{{offset}}", fmt.Sprint(start-1),
			).Replace(writeTemplate)
			output, err := psql(ctx, id, query)
			if err != nil {
				return 0, 0, nil, nil, fmt.Errorf("measure %s write batch %d: %w: %s", target, batch+1, err, strings.TrimSpace(string(output)))
			}
			var document []explainResult
			if err := json.Unmarshal(output, &document); err != nil || len(document) != 1 {
				return 0, 0, nil, nil, fmt.Errorf("decode %s write batch %d EXPLAIN: %w", target, batch+1, err)
			}
			if target == "baseline" {
				baseTimes = append(baseTimes, document[0].ExecutionMS)
			} else {
				candidateTimes = append(candidateTimes, document[0].ExecutionMS)
			}
		}
	}
	indexSizes, err := readSQL("write-index-sizes.sql.fixture")
	if err != nil {
		return 0, 0, nil, nil, err
	}
	output, err := psql(ctx, id, indexSizes)
	if err != nil {
		return 0, 0, nil, nil, fmt.Errorf("read write benchmark index sizes: %w: %s", err, strings.TrimSpace(string(output)))
	}
	var baseBytes, candidateBytes int64
	if _, err := fmt.Sscanf(strings.TrimSpace(string(output)), "%d|%d", &baseBytes, &candidateBytes); err != nil {
		return 0, 0, nil, nil, fmt.Errorf("parse write benchmark index sizes %q: %w", output, err)
	}
	return baseBytes, candidateBytes, baseTimes, candidateTimes, nil
}

func sampleTimes(samples []sample) []float64 {
	times := make([]float64, len(samples))
	for i, value := range samples {
		times[i] = value.executionMS
	}
	return times
}

func median(values []float64) float64 {
	ordered := append([]float64(nil), values...)
	sort.Float64s(ordered)
	if len(ordered)%2 == 1 {
		return ordered[len(ordered)/2]
	}
	return (ordered[len(ordered)/2-1] + ordered[len(ordered)/2]) / 2
}

func percentile(values []float64, quantile float64) float64 {
	ordered := append([]float64(nil), values...)
	sort.Float64s(ordered)
	index := int(math.Ceil(float64(len(ordered))*quantile)) - 1
	if index < 0 {
		index = 0
	}
	return ordered[index]
}

func meanHits(samples []sample) float64 {
	var total int64
	for _, value := range samples {
		total += value.hitBlocks
	}
	return float64(total) / float64(len(samples))
}

func meanReads(samples []sample) float64 {
	var total int64
	for _, value := range samples {
		total += value.readBlocks
	}
	return float64(total) / float64(len(samples))
}

func percentDelta(base, candidate float64) float64 {
	if base == 0 {
		return 0
	}
	return (candidate - base) / base * 100
}

func size(value int64) string {
	return fmt.Sprintf("%.1f MiB", float64(value)/(1024*1024))
}
