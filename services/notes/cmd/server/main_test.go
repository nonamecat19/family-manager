package main

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
	"github.com/nnc/family-manager/services/notes/internal/handler"
)

type okPinger struct{}

type oneToken struct{}

func (oneToken) Verify(_ context.Context, token string) (*fmauth.Claims, error) {
	if token != "good" {
		return nil, fmauth.ErrInvalidToken
	}
	return &fmauth.Claims{UserID: "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d", FamilyID: "6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60"}, nil
}

func (okPinger) Ping(context.Context) error { return nil }

func TestRunMissingConfig(t *testing.T) {
	t.Setenv("NOTES_DATABASE_URL", "")
	t.Setenv("NOTES_DB_URL", "postgres://not-jdbc/notes")
	if err := run(); err == nil {
		t.Fatal("expected an error from a bad database URL")
	}
}

func TestPublicMuxServesTheNotesContract(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	mux := publicMux(handler.New(handler.Options{Log: log}), oneToken{}, okPinger{}, log)
	for token, want := range map[string]int{"": http.StatusUnauthorized, "bad": http.StatusUnauthorized, "good": 0} {
		req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceListNotebooksProcedure, strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if want == 0 && (rec.Code == http.StatusUnauthorized || rec.Code == http.StatusNotFound) {
			t.Fatalf("ListNotebooks with token %q = %d %s, want it past auth and routed", token, rec.Code, rec.Body.String())
		}
		if want != 0 && rec.Code != want {
			t.Fatalf("ListNotebooks with token %q = %d %s, want %d", token, rec.Code, rec.Body.String(), want)
		}
	}
	rec := httptest.NewRecorder()
	for _, path := range []string{"/healthz", "/livez", "/readyz"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("GET %s = %d", path, rec.Code)
		}
	}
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
