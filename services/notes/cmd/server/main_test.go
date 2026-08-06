package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/rpc"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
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

func TestEveryNotesProcedureIsImplemented(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	mux := publicMux(handler.New(handler.Options{Log: log}), oneToken{}, okPinger{}, log)
	service := notesv1.File_notes_v1_notes_proto.Services().ByName("NotesService")
	if service == nil {
		t.Fatal("notes.v1 declares no NotesService")
	}
	methods := service.Methods()
	if methods.Len() != 35 {
		t.Errorf("NotesService declares %d procedures, want 35", methods.Len())
	}
	for i := range methods.Len() {
		procedure := "/" + string(service.FullName()) + "/" + string(methods.Get(i).Name())
		req := httptest.NewRequest(http.MethodPost, procedure, strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer good")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code == http.StatusNotFound {
			t.Errorf("%s is not routed: %d %s", procedure, rec.Code, rec.Body.String())
			continue
		}
		var body struct {
			Code string `json:"code"`
		}
		if rec.Code != http.StatusOK {
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Errorf("%s answered %d with a body that is not a Connect error: %s", procedure, rec.Code, rec.Body.String())
				continue
			}
		}
		if body.Code == "unimplemented" {
			t.Errorf("%s answers unimplemented", procedure)
		}
	}
}

func TestMalformedBodiesAnswerLikeJava(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	mux := publicMux(handler.New(handler.Options{Log: log}), oneToken{}, okPinger{}, log)
	cases := []struct {
		contentType string
		body        string
	}{
		{"application/json", "{"},
		{"application/json", "[]"},
		{"application/json; charset=utf-8", `{"blocks": "x"}`},
		{"application/proto", "\x0a\x05a"},
	}
	for _, c := range cases {
		for _, token := range []string{"good", ""} {
			req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceCreateNoteProcedure, strings.NewReader(c.body))
			req.Header.Set("Content-Type", c.contentType)
			if token != "" {
				req.Header.Set("Authorization", "Bearer "+token)
			}
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			var body struct {
				Code    string            `json:"code"`
				Message string            `json:"message"`
				Details []json.RawMessage `json:"details"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("%s %q: %d %s", c.contentType, c.body, rec.Code, rec.Body.String())
			}
			if token == "" {
				if rec.Code != http.StatusUnauthorized || body.Code != "unauthenticated" {
					t.Errorf("%s %q without a token = %d %s, want unauthenticated first", c.contentType, c.body, rec.Code, rec.Body.String())
				}
				continue
			}
			if rec.Code != http.StatusBadRequest || body.Code != "invalid_argument" ||
				body.Message != "the request body does not match this procedure" || len(body.Details) != 0 {
				t.Errorf("%s %q = %d %s", c.contentType, c.body, rec.Code, rec.Body.String())
			}
		}
	}
}
