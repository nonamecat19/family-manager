package storage

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

func privateConfig() Config {
	return Config{Endpoint: "store.internal:9000", AccessKey: "key", SecretKey: "secret"}
}

func TestNewPrivateRefusesIncompleteConfig(t *testing.T) {
	cases := map[string]func(*Config){
		"no endpoint":      func(c *Config) { c.Endpoint = " " },
		"no access key":    func(c *Config) { c.AccessKey = "" },
		"no secret key":    func(c *Config) { c.SecretKey = "" },
		"unknown provider": func(c *Config) { c.Provider = "s3" },
		"r2 public url":    func(c *Config) { c.Provider = ProviderR2; c.PublicURL = "https://cdn.example.test" },
		"public url path":  func(c *Config) { c.PublicURL = "https://files.example.test/store" },
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			cfg := privateConfig()
			change(&cfg)
			if _, err := NewPrivate(cfg, "attachments"); err == nil {
				t.Fatal("NewPrivate accepted the config")
			}
		})
	}
	if _, err := NewPrivate(privateConfig(), " "); err == nil {
		t.Fatal("NewPrivate accepted an empty bucket name")
	}
}

func TestNewPrivateR2NeedsNoPublicURL(t *testing.T) {
	cfg := privateConfig()
	cfg.Provider = ProviderR2
	p, err := NewPrivate(cfg, "attachments")
	if err != nil {
		t.Fatalf("NewPrivate(r2): %v", err)
	}
	if !p.ready {
		t.Fatal("an r2 private bucket is expected to exist already")
	}
}

func TestPresignPutSignsTheLength(t *testing.T) {
	p, err := NewPrivate(privateConfig(), "attachments")
	if err != nil {
		t.Fatal(err)
	}
	p.ready = true
	raw, err := p.PresignPut(context.Background(), "uploads/abc", 10*time.Minute, 1234)
	if err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	if u.Scheme != "http" || u.Host != "store.internal:9000" || u.Path != "/attachments/uploads/abc" {
		t.Fatalf("upload URL %s is not path style on the endpoint", raw)
	}
	if q.Get("X-Amz-SignedHeaders") != "content-length;host" {
		t.Fatalf("signed headers = %q, want content-length;host", q.Get("X-Amz-SignedHeaders"))
	}
	if q.Get("X-Amz-Expires") != "600" || q.Get("X-Amz-Algorithm") != "AWS4-HMAC-SHA256" || q.Get("X-Amz-Signature") == "" {
		t.Fatalf("upload URL is not a 600s SigV4 presign: %s", raw)
	}
	if !strings.Contains(q.Get("X-Amz-Credential"), "/us-east-1/s3/") {
		t.Fatalf("credential scope = %q, want us-east-1", q.Get("X-Amz-Credential"))
	}
}

func TestPresignUsesThePublicURL(t *testing.T) {
	cfg := privateConfig()
	cfg.PublicURL = "https://files.example.test/"
	p, err := NewPrivate(cfg, "attachments")
	if err != nil {
		t.Fatal(err)
	}
	p.ready = true
	raw, err := p.PresignGet(context.Background(), "fam/1/obj", 5*time.Minute, "image/png", "inline; filename*=UTF-8''a.png")
	if err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	if u.Scheme != "https" || u.Host != "files.example.test" || u.Path != "/attachments/fam/1/obj" {
		t.Fatalf("download URL %s is not on the public URL", raw)
	}
	if q.Get("response-content-type") != "image/png" || q.Get("response-content-disposition") != "inline; filename*=UTF-8''a.png" {
		t.Fatalf("download URL lost its response overrides: %s", raw)
	}
	if q.Get("X-Amz-Expires") != "300" || q.Get("X-Amz-SignedHeaders") != "host" {
		t.Fatalf("download URL is not a 300s presign signing only the host: %s", raw)
	}
}

func liveStore(t *testing.T) *Private {
	t.Helper()
	endpoint := os.Getenv("STORAGE_TEST_ENDPOINT")
	if endpoint == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("STORAGE_TEST_ENDPOINT is not set, and REQUIRE_INTEGRATION is set")
		}
		t.Skip("STORAGE_TEST_ENDPOINT is not set")
	}
	suffix := make([]byte, 4)
	if _, err := rand.Read(suffix); err != nil {
		t.Fatal(err)
	}
	p, err := NewPrivate(Config{
		Endpoint:  endpoint,
		AccessKey: os.Getenv("STORAGE_TEST_ACCESS_KEY"),
		SecretKey: os.Getenv("STORAGE_TEST_SECRET_KEY"),
	}, "private-test-"+hex.EncodeToString(suffix))
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func putTo(t *testing.T, target string, body []byte, length int64) int {
	t.Helper()
	req, err := http.NewRequest(http.MethodPut, target, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.ContentLength = length
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0
	}
	_, _ = io.Copy(io.Discard, res.Body)
	_ = res.Body.Close()
	return res.StatusCode
}

func TestPrivateRefusesAnOversizedPut(t *testing.T) {
	p := liveStore(t)
	ctx := context.Background()
	declared := []byte(strings.Repeat("a", 1024))
	target, err := p.PresignPut(ctx, "uploads/sized", 10*time.Minute, int64(len(declared)))
	if err != nil {
		t.Fatal(err)
	}
	larger := bytes.Repeat([]byte("b"), 8<<20)
	if status := putTo(t, target, larger, int64(len(larger))); status >= 200 && status < 300 {
		t.Fatalf("an 8 MiB PUT on a 1 KiB URL was accepted (%d)", status)
	}
	if status := putTo(t, target, declared[:512], 512); status >= 200 && status < 300 {
		t.Fatalf("a shorter PUT was accepted (%d)", status)
	}
	if _, found, err := p.Size(ctx, "uploads/sized"); err != nil || found {
		t.Fatalf("a refused PUT left an object (found=%v err=%v)", found, err)
	}
	if status := putTo(t, target, declared, int64(len(declared))); status != http.StatusOK {
		t.Fatalf("the declared PUT answered %d", status)
	}
	size, found, err := p.Size(ctx, "uploads/sized")
	if err != nil || !found || size != int64(len(declared)) {
		t.Fatalf("stored size = %d found=%v err=%v", size, found, err)
	}
}

func TestPrivateObjects(t *testing.T) {
	p := liveStore(t)
	ctx := context.Background()
	if err := p.Put(ctx, "a/b.txt", strings.NewReader("hello world"), 11, "text/plain"); err != nil {
		t.Fatal(err)
	}
	head, err := p.Head(ctx, "a/b.txt", 5)
	if err != nil || string(head) != "hello" {
		t.Fatalf("Head = %q, %v", head, err)
	}
	all, err := p.Head(ctx, "a/b.txt", 64)
	if err != nil || string(all) != "hello world" {
		t.Fatalf("Head past the end = %q, %v", all, err)
	}
	if _, err := p.Head(ctx, "missing", 5); err == nil {
		t.Fatal("Head of a missing object answered no error")
	}
	if err := p.Copy(ctx, "a/b.txt", "c/d.txt"); err != nil {
		t.Fatal(err)
	}
	if size, found, err := p.Size(ctx, "c/d.txt"); err != nil || !found || size != 11 {
		t.Fatalf("copied size = %d found=%v err=%v", size, found, err)
	}
	link, err := p.PresignGet(ctx, "c/d.txt", time.Minute, "text/plain", "attachment; filename*=UTF-8''d.txt")
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.Get(link)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	_ = res.Body.Close()
	if res.StatusCode != http.StatusOK || string(body) != "hello world" ||
		res.Header.Get("Content-Disposition") != "attachment; filename*=UTF-8''d.txt" {
		t.Fatalf("download: %d %q %q", res.StatusCode, body, res.Header.Get("Content-Disposition"))
	}
	unsigned, _ := url.Parse(link)
	unsigned.RawQuery = ""
	if res, err := http.Get(unsigned.String()); err == nil {
		_ = res.Body.Close()
		if res.StatusCode == http.StatusOK {
			t.Fatal("the private bucket serves objects without a signature")
		}
	}
	for _, key := range []string{"a/b.txt", "c/d.txt", "missing"} {
		if err := p.Delete(ctx, key); err != nil {
			t.Fatalf("Delete(%s): %v", key, err)
		}
	}
	if _, found, err := p.Size(ctx, "a/b.txt"); err != nil || found {
		t.Fatalf("a deleted object is still there (found=%v err=%v)", found, err)
	}
}

func TestPrivateRefusesAPublicBucket(t *testing.T) {
	p := liveStore(t)
	ctx := context.Background()
	public, err := New(Config{
		Endpoint:  os.Getenv("STORAGE_TEST_ENDPOINT"),
		AccessKey: os.Getenv("STORAGE_TEST_ACCESS_KEY"),
		SecretKey: os.Getenv("STORAGE_TEST_SECRET_KEY"),
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := public.EnsureBucket(ctx, p.Bucket()); err != nil {
		t.Fatal(err)
	}
	if _, _, err := p.Size(ctx, "x"); !errors.Is(err, ErrBucketGrantsAccess) {
		t.Fatalf("a bucket with a public policy was used: %v", err)
	}
}
