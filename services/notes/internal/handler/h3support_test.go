package handler

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net/url"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
)

type h3Person struct {
	id     string
	user   pgtype.UUID
	family string
}

func h3NewPerson(t *testing.T, family string) h3Person {
	t.Helper()
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		t.Fatal(err)
	}
	raw[6] = raw[6]&0x0f | 0x40
	raw[8] = raw[8]&0x3f | 0x80
	id := pgconv.UUIDString(pgtype.UUID{Bytes: raw, Valid: true})
	user, err := pgconv.UUID(id)
	if err != nil {
		t.Fatal(err)
	}
	return h3Person{id: id, user: user, family: family}
}

func h3NewFamily(t *testing.T) string {
	return h3NewPerson(t, "").id
}

func (p h3Person) ctx(parent context.Context) context.Context {
	return fmauth.WithClaims(parent, &fmauth.Claims{UserID: p.id, FamilyID: p.family})
}

func h3Database(t *testing.T) (context.Context, *pgxpool.Pool) {
	t.Helper()
	admin := os.Getenv("NOTES_TEST_DATABASE_URL")
	if admin == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("NOTES_TEST_DATABASE_URL is not set, and REQUIRE_INTEGRATION is set")
		}
		t.Skip("NOTES_TEST_DATABASE_URL (a role that may create databases) is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	t.Cleanup(cancel)
	conn, err := pgx.Connect(ctx, admin)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(context.WithoutCancel(ctx)) })
	var suffix [6]byte
	if _, err := rand.Read(suffix[:]); err != nil {
		t.Fatal(err)
	}
	name := "notes_handler_" + hex.EncodeToString(suffix[:])
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create scratch database: %v", err)
	}
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	pool, err := pgxpool.New(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		drop, stop := context.WithTimeout(context.Background(), 30*time.Second)
		defer stop()
		_, _ = conn.Exec(drop, "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	schema, err := os.ReadFile("../db/schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(schema)); err != nil {
		t.Fatalf("apply schema.sql: %v", err)
	}
	return ctx, pool
}

func h3InsertNote(ctx context.Context, t *testing.T, pool *pgxpool.Pool, owner h3Person, title, blocks, content string) int64 {
	t.Helper()
	var blocksArg, contentArg *string
	if blocks != "" {
		blocksArg = &blocks
	}
	if content != "" {
		contentArg = &content
	}
	var id int64
	if err := pool.QueryRow(ctx, `INSERT INTO notes (title, content, status, priority, version, created_at, updated_at,
		family_id, owner_user_id, blocks) VALUES ($1, $2, 'DEFAULT', 'DEFAULT', 0, now(), now(), $3, $4, $5) RETURNING id`,
		title, contentArg, owner.family, owner.user, blocksArg).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func h3ShareNote(ctx context.Context, t *testing.T, pool *pgxpool.Pool, owner h3Person, note int64, to h3Person, permission int) {
	t.Helper()
	if _, err := pool.Exec(ctx, `INSERT INTO shares (family_id, note_id, subject, member_user_id, permission,
		granted_by_user_id, version, created_at, updated_at) VALUES ($1, $2, 1, $3, $4, $5, 0, now(), now())`,
		owner.family, note, to.user, permission, owner.user); err != nil {
		t.Fatal(err)
	}
}

type h3Want struct {
	code    connect.Code
	reason  string
	message string
}

func h3Expect(t *testing.T, err error, want h3Want) {
	t.Helper()
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("error = %v, want a connect error %v %q", err, want.code, want.message)
	}
	if cerr.Code() != want.code || cerr.Message() != want.message {
		t.Fatalf("error = %v %q, want %v %q", cerr.Code(), cerr.Message(), want.code, want.message)
	}
	reason, _, _ := rpc.ReasonOf(err)
	if reason != want.reason {
		t.Fatalf("reason = %q, want %q", reason, want.reason)
	}
}

type h3MemoryStore struct {
	mu        sync.Mutex
	objects   map[string][]byte
	calls     []string
	failWith  error
	duringOps func(string)
}

func newH3MemoryStore() *h3MemoryStore {
	return &h3MemoryStore{objects: map[string][]byte{}}
}

func (s *h3MemoryStore) record(op string) error {
	s.mu.Lock()
	s.calls = append(s.calls, op)
	hook := s.duringOps
	fail := s.failWith
	s.mu.Unlock()
	if hook != nil {
		hook(op)
	}
	return fail
}

func (s *h3MemoryStore) PresignPut(_ context.Context, key string, expires time.Duration, size int64) (string, error) {
	if err := s.record("sign put " + key); err != nil {
		return "", err
	}
	return "http://store.test/attachments/" + key + "?expires=" + expires.String() + "&size=" + strconv.FormatInt(size, 10), nil
}

func (s *h3MemoryStore) PresignGet(_ context.Context, key string, _ time.Duration, contentType, disposition string) (string, error) {
	if err := s.record("sign get " + key); err != nil {
		return "", err
	}
	return "http://store.test/attachments/" + key + "?type=" + url.QueryEscape(contentType) + "&disposition=" + url.QueryEscape(disposition), nil
}

func (s *h3MemoryStore) Put(_ context.Context, key string, r io.Reader, _ int64, _ string) error {
	if err := s.record("put " + key); err != nil {
		return err
	}
	data, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.objects[key] = data
	return nil
}

func (s *h3MemoryStore) Size(_ context.Context, key string) (int64, bool, error) {
	if err := s.record("size " + key); err != nil {
		return 0, false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	data, ok := s.objects[key]
	return int64(len(data)), ok, nil
}

func (s *h3MemoryStore) Head(_ context.Context, key string, n int) ([]byte, error) {
	if err := s.record("head " + key); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	data, ok := s.objects[key]
	if !ok {
		return nil, errors.New("no such key")
	}
	if len(data) > n {
		data = data[:n]
	}
	return append([]byte{}, data...), nil
}

func (s *h3MemoryStore) Copy(_ context.Context, from, to string) error {
	if err := s.record("copy " + from); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	data, ok := s.objects[from]
	if !ok {
		return errors.New("no such key")
	}
	s.objects[to] = append([]byte{}, data...)
	return nil
}

func (s *h3MemoryStore) Delete(_ context.Context, key string) error {
	if err := s.record("delete " + key); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.objects, key)
	return nil
}

func (s *h3MemoryStore) set(key string, data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.objects[key] = data
}

func (s *h3MemoryStore) has(key string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := s.objects[key]
	return ok
}
