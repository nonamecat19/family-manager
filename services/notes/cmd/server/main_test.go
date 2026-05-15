package main

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
)

type okPinger struct{}

func (okPinger) Ping(context.Context) error { return nil }

func TestRunMissingConfig(t *testing.T) {
	t.Setenv("NOTES_DATABASE_URL", "")
	t.Setenv("NOTES_DB_URL", "postgres://not-jdbc/notes")
	if err := run(); err == nil {
		t.Fatal("expected an error from a bad database URL")
	}
}

func TestPublicMuxServesTheNotesContract(t *testing.T) {
	mux := publicMux(notesv1connect.UnimplementedNotesServiceHandler{}, okPinger{}, slog.New(slog.DiscardHandler))
	req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceListNotebooksProcedure, strings.NewReader("{}"))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotImplemented || !strings.Contains(rec.Body.String(), `"code":"unimplemented"`) {
		t.Fatalf("ListNotebooks = %d %s", rec.Code, rec.Body.String())
	}
	for _, path := range []string{"/healthz", "/livez", "/readyz"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("GET %s = %d", path, rec.Code)
		}
	}
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	if rec.Code == http.StatusOK {
		t.Error("metrics must not be served on the public listener")
	}
}

func TestInternalMuxServesMetricsButNotTheContract(t *testing.T) {
	mux := internalMux(okPinger{})
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s = %d", rpc.MetricsPath, rec.Code)
	}
	req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceListNotebooksProcedure, strings.NewReader("{}"))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("the internal listener answered a notes procedure with %d", rec.Code)
	}
}
