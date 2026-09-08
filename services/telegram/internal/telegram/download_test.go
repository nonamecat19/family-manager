package telegram_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

func TestDownloadIsBoundedAndNeverLeaksTheToken(t *testing.T) {
	const token = "123:secret-token"
	var other atomic.Int32
	elsewhere := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { other.Add(1) }))
	t.Cleanup(elsewhere.Close)

	var path atomic.Value
	path.Store("photos/ok")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/getFile"):
			_, _ = fmt.Fprintf(w, `{"ok":true,"result":{"file_id":"f","file_path":%q}}`, path.Load())
		case strings.HasSuffix(r.URL.Path, "/photos/ok"):
			_, _ = w.Write([]byte("12345"))
		case strings.HasSuffix(r.URL.Path, "/photos/moved"):
			http.Redirect(w, r, elsewhere.URL, http.StatusFound)
		default:
			panic(http.ErrAbortHandler)
		}
	}))
	t.Cleanup(srv.Close)
	client, err := telegram.New(telegram.Options{Token: token, APIBase: srv.URL})
	if err != nil {
		t.Fatal(err)
	}

	if data, err := client.Download(context.Background(), "f", 5); err != nil || string(data) != "12345" {
		t.Fatalf("Download = %q, %v", data, err)
	}
	if _, err := client.Download(context.Background(), "f", 4); !errors.Is(err, telegram.ErrFileTooLarge) {
		t.Fatalf("err = %v, want too large", err)
	}
	for _, next := range []string{"photos/moved", "photos/cut", "../getMe", ""} {
		path.Store(next)
		_, err := client.Download(context.Background(), "f", 5)
		if err == nil || strings.Contains(err.Error(), "secret-token") || strings.Contains(err.Error(), "photos/") {
			t.Fatalf("%q: err = %v", next, err)
		}
	}
	if other.Load() != 0 {
		t.Fatal("a file redirect was followed")
	}
}
